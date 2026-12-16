import hashlib
import hmac
import json
import logging
import time
import uuid

import httpx
from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.workspace import PlanTier, Workspace
from app.services.plans import (
    PLAN_CATALOG,
    apply_plan_to_workspace,
    get_plan_spec,
    get_stripe_price_id,
    tier_for_stripe_price_id,
)

logger = logging.getLogger(__name__)
STRIPE_API_BASE = "https://api.stripe.com/v1"


def _stripe_headers() -> dict[str, str]:
    return {"Authorization": f"Bearer {settings.STRIPE_SECRET_KEY}"}


def verify_stripe_signature(payload: bytes, sig_header: str | None, secret: str, tolerance_seconds: int = 300) -> dict:
    """Verifies Stripe-Signature HMAC-SHA256 header and returns the parsed event dict."""
    if not sig_header or not secret:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Missing Stripe signature or webhook secret")

    parts = {}
    signatures: list[str] = []
    for item in sig_header.split(","):
        k, _, v = item.strip().partition("=")
        if k == "t":
            parts["t"] = v
        elif k == "v1":
            signatures.append(v)

    timestamp = parts.get("t")
    if not timestamp or not signatures:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid Stripe-Signature header")

    try:
        ts_int = int(timestamp)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid Stripe timestamp") from exc

    if abs(int(time.time()) - ts_int) > tolerance_seconds:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Stripe webhook timestamp outside tolerance")

    signed_payload = f"{timestamp}.".encode("utf-8") + payload
    expected_sig = hmac.new(secret.encode("utf-8"), signed_payload, hashlib.sha256).hexdigest()

    if not any(hmac.compare_digest(expected_sig, s) for s in signatures):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid Stripe signature")

    return json.loads(payload.decode("utf-8"))


def create_checkout_session(
    workspace: Workspace,
    plan_tier: str,
    interval: str = "monthly",
    customer_email: str | None = None,
) -> dict[str, str]:
    if plan_tier not in (PlanTier.startup.value, PlanTier.pro.value):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Select 'startup' or 'pro' plan to checkout")

    if not settings.STRIPE_SECRET_KEY:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Stripe billing is not configured yet (missing STRIPE_SECRET_KEY).",
        )

    price_id = get_stripe_price_id(plan_tier, interval)
    base_url = settings.APP_BASE_URL.rstrip("/")
    success_url = f"{base_url}/app?billing=success&workspace_id={workspace.id}"
    cancel_url = f"{base_url}/app?billing=canceled&workspace_id={workspace.id}"

    form_data: dict[str, str] = {
        "mode": "subscription",
        "success_url": success_url,
        "cancel_url": cancel_url,
        "client_reference_id": str(workspace.id),
        "metadata[workspace_id]": str(workspace.id),
        "metadata[plan_tier]": plan_tier,
        "subscription_data[metadata][workspace_id]": str(workspace.id),
        "subscription_data[metadata][plan_tier]": plan_tier,
    }

    if workspace.stripe_customer_id:
        form_data["customer"] = workspace.stripe_customer_id
    elif customer_email:
        form_data["customer_email"] = customer_email

    if price_id:
        form_data["line_items[0][price]"] = price_id
        form_data["line_items[0][quantity]"] = "1"
    else:
        spec = get_plan_spec(plan_tier)
        unit_amount = (spec.annual_monthly_price_usd * 12 if interval == "annual" else spec.monthly_price_usd) * 100
        form_data["line_items[0][price_data][currency]"] = "usd"
        form_data["line_items[0][price_data][unit_amount]"] = str(unit_amount)
        form_data["line_items[0][price_data][recurring][interval]"] = "year" if interval == "annual" else "month"
        form_data["line_items[0][price_data][product_data][name]"] = f"huddleup {spec.name} Workspace"
        form_data["line_items[0][quantity]"] = "1"

    resp = httpx.post(
        f"{STRIPE_API_BASE}/checkout/sessions",
        headers=_stripe_headers(),
        data=form_data,
        timeout=15.0,
    )
    if resp.status_code >= 400:
        logger.error("Stripe checkout error: %s", resp.text)
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail="Failed to create Stripe checkout session")

    data = resp.json()
    return {"checkout_url": data["url"], "session_id": data["id"]}


def create_billing_portal_session(workspace: Workspace) -> dict[str, str]:
    if not settings.STRIPE_SECRET_KEY:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Stripe billing is not configured yet (missing STRIPE_SECRET_KEY).",
        )
    if not workspace.stripe_customer_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This workspace does not have an active Stripe billing profile yet.",
        )

    return_url = f"{settings.APP_BASE_URL.rstrip('/')}/app?workspace_id={workspace.id}"
    resp = httpx.post(
        f"{STRIPE_API_BASE}/billing_portal/sessions",
        headers=_stripe_headers(),
        data={"customer": workspace.stripe_customer_id, "return_url": return_url},
        timeout=15.0,
    )
    if resp.status_code >= 400:
        logger.error("Stripe portal error: %s", resp.text)
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail="Failed to open Stripe billing portal")

    data = resp.json()
    return {"portal_url": data["url"]}


def handle_stripe_webhook_event(db: Session, event: dict) -> dict[str, str]:
    event_type = event.get("type", "")
    obj = (event.get("data") or {}).get("object") or {}

    if event_type == "checkout.session.completed":
        metadata = obj.get("metadata") or {}
        ws_id_str = metadata.get("workspace_id") or obj.get("client_reference_id")
        plan_tier = metadata.get("plan_tier") or PlanTier.startup.value
        if ws_id_str:
            ws = db.get(Workspace, uuid.UUID(ws_id_str))
            if ws:
                apply_plan_to_workspace(
                    ws,
                    tier=plan_tier,
                    stripe_customer_id=obj.get("customer"),
                    stripe_subscription_id=obj.get("subscription"),
                    subscription_status="active",
                )
                db.commit()
                return {"status": "upgraded", "workspace_id": str(ws.id), "plan_tier": ws.plan_tier}

    elif event_type in ("customer.subscription.updated", "customer.subscription.created"):
        metadata = obj.get("metadata") or {}
        sub_id = obj.get("id")
        cust_id = obj.get("customer")
        ws = None
        if metadata.get("workspace_id"):
            ws = db.get(Workspace, uuid.UUID(metadata["workspace_id"]))
        if not ws and sub_id:
            ws = db.query(Workspace).filter(Workspace.stripe_subscription_id == sub_id).first()
        if not ws and cust_id:
            ws = db.query(Workspace).filter(Workspace.stripe_customer_id == cust_id).first()

        if ws:
            items = (obj.get("items") or {}).get("data") or []
            price_id = ((items[0].get("price") or {}).get("id")) if items else None
            inferred_tier = tier_for_stripe_price_id(price_id) or metadata.get("plan_tier") or ws.plan_tier
            sub_status = obj.get("status", "active")
            if sub_status in ("canceled", "unpaid", "incomplete_expired"):
                apply_plan_to_workspace(ws, PlanTier.free.value, cust_id, None, sub_status)
            else:
                apply_plan_to_workspace(ws, inferred_tier, cust_id, sub_id, sub_status)
            db.commit()
            return {"status": "synced", "workspace_id": str(ws.id), "plan_tier": ws.plan_tier}

    elif event_type == "customer.subscription.deleted":
        sub_id = obj.get("id")
        cust_id = obj.get("customer")
        ws = None
        if sub_id:
            ws = db.query(Workspace).filter(Workspace.stripe_subscription_id == sub_id).first()
        if not ws and cust_id:
            ws = db.query(Workspace).filter(Workspace.stripe_customer_id == cust_id).first()
        if ws:
            apply_plan_to_workspace(ws, PlanTier.free.value, cust_id, None, "canceled")
            db.commit()
            return {"status": "downgraded", "workspace_id": str(ws.id), "plan_tier": ws.plan_tier}

    return {"status": "ignored", "event_type": event_type}


def serialize_plans() -> list[dict]:
    return [
        {
            "tier": spec.tier,
            "name": spec.name,
            "tagline": spec.tagline,
            "monthly_price_usd": spec.monthly_price_usd,
            "annual_monthly_price_usd": spec.annual_monthly_price_usd,
            "monthly_minutes_limit": spec.monthly_minutes_limit,
            "max_members": spec.max_members,
            "history_days": spec.history_days,
            "features": list(spec.features),
        }
        for spec in PLAN_CATALOG.values()
    ]
