"""Fail-closed verification of Clerk session JWTs."""

import base64
import json
import logging
from typing import Any
from urllib.parse import urlparse

import jwt
from jwt import PyJWKClient

from app.core.config import settings

logger = logging.getLogger(__name__)
_jwk_client: PyJWKClient | None = None
_jwk_client_url: str | None = None


def get_clerk_issuer() -> str | None:
    """Use the explicit issuer or derive it from Clerk's Frontend API JWKS URL."""
    if settings.CLERK_ISSUER_URL:
        return settings.CLERK_ISSUER_URL.rstrip("/")
    parsed = urlparse(settings.CLERK_JWKS_URL)
    if (parsed.scheme == "https" and parsed.netloc and
            parsed.path == "/.well-known/jwks.json" and
            not parsed.query and not parsed.fragment):
        return f"https://{parsed.netloc}"
    return None


def get_jwk_client() -> PyJWKClient | None:
    global _jwk_client, _jwk_client_url
    jwks_url = settings.CLERK_JWKS_URL or (
        f"{settings.CLERK_ISSUER_URL.rstrip('/')}/.well-known/jwks.json"
        if settings.CLERK_ISSUER_URL else ""
    )
    if not jwks_url or not jwks_url.startswith("https://"):
        return None
    if _jwk_client is not None and _jwk_client_url == jwks_url:
        return _jwk_client
    _jwk_client = PyJWKClient(jwks_url)
    _jwk_client_url = jwks_url
    return _jwk_client


def _decode_unverified_jwt(token: str) -> dict[str, Any] | None:
    """Decodes JWT payload without signature verification (strictly gated by ALLOW_UNVERIFIED_JWT)."""
    try:
        parts = token.split(".")
        if len(parts) < 2:
            return None
        payload_b64 = parts[1]
        padding = "=" * ((4 - len(payload_b64) % 4) % 4)
        decoded_bytes = base64.urlsafe_b64decode(payload_b64 + padding)
        data = json.loads(decoded_bytes.decode("utf-8"))
        return data if isinstance(data, dict) else None
    except Exception:
        return None


def verify_clerk_token(token: str) -> dict[str, Any] | None:
    """Return claims only after RS256 signature, expiry and issuer checks.

    Unverified decoding is disabled by default and only permitted when
    `ALLOW_UNVERIFIED_JWT=True` AND neither CLERK_JWKS_URL nor CLERK_ISSUER_URL is configured.
    """
    jwks_configured = bool(settings.CLERK_JWKS_URL or settings.CLERK_ISSUER_URL)
    if jwks_configured:
        try:
            client = get_jwk_client()
        except (ValueError, OSError) as exc:
            logger.warning("Clerk verifier initialization failed: %s", type(exc).__name__)
            return None
        issuer = get_clerk_issuer()
        if client is None or issuer is None:
            logger.error("Clerk JWKS URL or issuer cannot be determined")
            return None
        try:
            key = client.get_signing_key_from_jwt(token)
            return jwt.decode(
                token,
                key.key,
                algorithms=["RS256"],
                issuer=issuer,
                options={"verify_aud": False, "require": ["exp", "iss", "sub"]},
            )
        except (jwt.PyJWTError, ValueError, OSError) as exc:
            logger.warning("Clerk token verification failed: %s", type(exc).__name__)
            return None

    if not settings.ALLOW_UNVERIFIED_JWT:
        logger.warning("Rejecting JWT: CLERK_JWKS_URL/CLERK_ISSUER_URL not configured and ALLOW_UNVERIFIED_JWT is false.")
        return None

    return _decode_unverified_jwt(token)
