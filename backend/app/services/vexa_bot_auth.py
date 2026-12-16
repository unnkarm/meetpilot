"""Workspace-scoped Google bot account provisioning and session state."""
from datetime import datetime, timezone
import logging
from pathlib import Path
import shutil
import uuid

import httpx
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.workspace import Workspace
from app.services.vexa_client import VexaClient

logger = logging.getLogger(__name__)


class BotAuthError(RuntimeError):
    pass


def workspace_bot_profile_dir(workspace_id: uuid.UUID) -> Path:
    return Path(settings.BOT_AUTH_DIR) / "vexa" / "workspaces" / str(workspace_id).lower()


def has_local_bot_profile(workspace_id: uuid.UUID) -> bool:
    return (workspace_bot_profile_dir(workspace_id) / "Default" / "Cookies").is_file()


def _parse_iso(stamp: str | None) -> datetime | None:
    if not stamp:
        return None
    try:
        parsed = datetime.fromisoformat(stamp.replace("Z", "+00:00"))
        return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def _auth_request(method: str, path: str, **kwargs) -> dict:
    if not settings.VEXA_ADMIN_TOKEN:
        raise BotAuthError("Vexa admin token is missing. Run setup_vexa.py and restart Docker Compose.")
    try:
        response = httpx.request(
            method,
            settings.VEXA_BOT_AUTH_URL.rstrip("/") + path,
            headers={"X-Admin-API-Key": settings.VEXA_ADMIN_TOKEN},
            timeout=15,
            **kwargs,
        )
    except httpx.RequestError as exc:
        raise BotAuthError("Local Vexa bot-auth service is unavailable. Restart Docker Compose to apply Vexa updates.") from exc
    if response.status_code >= 400:
        detail = None
        try:
            detail = response.json().get("detail")
        except Exception:
            pass
        raise BotAuthError(detail or f"Vexa bot-auth rejected request (HTTP {response.status_code})")
    return response.json() if response.content else {}


def _sync_vexa_mapping_best_effort(workspace_id: uuid.UUID) -> None:
    if not settings.VEXA_ADMIN_TOKEN:
        return
    try:
        VexaClient(workspace_id).sync_workspace_bot_profile_mapping()
    except Exception:
        logger.warning("Could not sync Vexa user mapping workspace=%s", workspace_id, exc_info=True)


def get_bot_auth_status(db: Session, workspace: Workspace, *, is_owner: bool) -> dict:
    remote: dict | None = None
    if settings.VEXA_ADMIN_TOKEN:
        try:
            remote = _auth_request("GET", "/login/status", params={"workspace_id": str(workspace.id)})
        except BotAuthError:
            remote = None

    has_profile = has_local_bot_profile(workspace.id) or bool(remote and remote.get("has_profile"))
    state = (remote or {}).get("state") or ("connected" if workspace.bot_google_connected_at and has_profile else "idle")
    email = workspace.bot_google_email or (remote or {}).get("email")
    detail = (remote or {}).get("detail")

    if state == "connected" and has_profile and email:
        connected_at = _parse_iso((remote or {}).get("connected_at")) or workspace.bot_google_connected_at or datetime.now(timezone.utc)
        if workspace.bot_google_connected_at is None or workspace.bot_google_email != email:
            workspace.bot_google_email = email
            workspace.bot_google_connected_at = connected_at
            db.commit()
            db.refresh(workspace)
        _sync_vexa_mapping_best_effort(workspace.id)
    elif state in {"idle", "failed"} and not has_profile and workspace.bot_google_connected_at is not None:
        workspace.bot_google_connected_at = None
        db.commit()
        db.refresh(workspace)

    connected = bool(workspace.bot_google_email and workspace.bot_google_connected_at and has_profile)
    if connected and state not in {"pending", "failed"}:
        state = "connected"
    elif not connected and state == "connected":
        state = "idle"

    return {
        "workspace_id": str(workspace.id),
        "email": workspace.bot_google_email,
        "state": state,
        "connected": connected,
        "connected_at": workspace.bot_google_connected_at.isoformat() if workspace.bot_google_connected_at else None,
        "detail": detail,
        "can_manage": is_owner,
        "novnc_url": settings.VEXA_NOVNC_URL if is_owner else None,
    }


def start_bot_auth_login(db: Session, workspace: Workspace, email: str) -> dict:
    clean_email = email.strip().lower()
    workspace.bot_google_email = clean_email
    workspace.bot_google_connected_at = None
    db.commit()
    db.refresh(workspace)
    payload = _auth_request("POST", "/login/start", json={"workspace_id": str(workspace.id), "email": clean_email})
    return {
        "workspace_id": str(workspace.id),
        "email": clean_email,
        "state": payload.get("state", "pending"),
        "connected": False,
        "connected_at": None,
        "detail": payload.get("detail"),
        "can_manage": True,
        "novnc_url": settings.VEXA_NOVNC_URL,
    }


def cancel_bot_auth_login(db: Session, workspace: Workspace) -> dict:
    if settings.VEXA_ADMIN_TOKEN:
        try:
            _auth_request("POST", "/login/cancel", json={"workspace_id": str(workspace.id)})
        except BotAuthError:
            pass
    return get_bot_auth_status(db, workspace, is_owner=True)


def disconnect_bot_auth(db: Session, workspace: Workspace) -> dict:
    if settings.VEXA_ADMIN_TOKEN:
        try:
            _auth_request("DELETE", "/session", params={"workspace_id": str(workspace.id)})
        except BotAuthError:
            pass
    shutil.rmtree(workspace_bot_profile_dir(workspace.id), ignore_errors=True)
    workspace.bot_google_email = None
    workspace.bot_google_connected_at = None
    db.commit()
    db.refresh(workspace)
    _sync_vexa_mapping_best_effort(workspace.id)
    return {
        "workspace_id": str(workspace.id),
        "email": None,
        "state": "idle",
        "connected": False,
        "connected_at": None,
        "detail": "Bot Google account disconnected.",
        "can_manage": True,
        "novnc_url": settings.VEXA_NOVNC_URL,
    }


def invalidate_bot_google_session(db: Session, workspace_id: uuid.UUID) -> None:
    workspace = db.get(Workspace, workspace_id)
    if workspace and workspace.bot_google_connected_at is not None:
        workspace.bot_google_connected_at = None
        db.commit()


def ensure_bot_google_ready(db: Session, workspace: Workspace) -> dict:
    status = get_bot_auth_status(db, workspace, is_owner=False)
    if not status["connected"]:
        raise BotAuthError(
            "Workspace owner must assign and sign into a Google account for the bot in Settings → Bot Account before joining Google Meet."
        )
    return status
