import uuid

from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.config import settings
from app.database.session import get_db
from app.models.user import User
from app.models.workspace import Workspace, WorkspaceMember, WorkspaceRole
from app.services.billing_service import (
    create_billing_portal_session,
    create_checkout_session,
    handle_stripe_webhook_event,
    serialize_plans,
    verify_stripe_signature,
)
from app.services.plans import refresh_billing_cycle_if_needed

router = APIRouter(prefix="/api/v1/billing", tags=["billing"])


class CheckoutRequest(BaseModel):
    workspace_id: uuid.UUID
    plan_tier: str
    interval: str = "monthly"


class PortalRequest(BaseModel):
    workspace_id: uuid.UUID


@router.get("/plans")
def list_plans():
    return serialize_plans()


@router.get("/workspace/{workspace_id}")
def get_workspace_billing(
    workspace_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    membership = db.get(WorkspaceMember, (workspace_id, current_user.id))
    if membership is None:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not a member of this workspace")

    workspace = db.get(Workspace, workspace_id)
    if workspace is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Workspace not found")

    refresh_billing_cycle_if_needed(db, workspace)
    members_count = db.query(WorkspaceMember).filter(WorkspaceMember.workspace_id == workspace_id).count()

    return {
        "workspace_id": str(workspace.id),
        "plan_tier": workspace.plan_tier,
        "subscription_status": workspace.subscription_status,
        "monthly_minutes_used": workspace.monthly_minutes_used,
        "monthly_minutes_limit": workspace.monthly_minutes_limit,
        "members_count": members_count,
        "max_members": workspace.max_members,
        "billing_cycle_reset_at": workspace.billing_cycle_reset_at.isoformat() if workspace.billing_cycle_reset_at else None,
        "has_stripe_customer": bool(workspace.stripe_customer_id),
        "stripe_configured": bool(settings.STRIPE_SECRET_KEY),
    }


@router.post("/checkout")
def create_workspace_checkout(
    payload: CheckoutRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    membership = db.get(WorkspaceMember, (payload.workspace_id, current_user.id))
    if membership is None or membership.role not in (WorkspaceRole.owner, WorkspaceRole.admin):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only workspace owners or admins can manage billing")

    workspace = db.get(Workspace, payload.workspace_id)
    if workspace is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Workspace not found")

    return create_checkout_session(
        workspace=workspace,
        plan_tier=payload.plan_tier,
        interval=payload.interval,
        customer_email=current_user.email,
    )


@router.post("/portal")
def create_workspace_portal(
    payload: PortalRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    membership = db.get(WorkspaceMember, (payload.workspace_id, current_user.id))
    if membership is None or membership.role not in (WorkspaceRole.owner, WorkspaceRole.admin):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only workspace owners or admins can manage billing")

    workspace = db.get(Workspace, payload.workspace_id)
    if workspace is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Workspace not found")

    return create_billing_portal_session(workspace)


@router.post("/webhook")
async def stripe_webhook(
    request: Request,
    stripe_signature: str | None = Header(default=None, alias="Stripe-Signature"),
    db: Session = Depends(get_db),
):
    raw_body = await request.body()
    event = verify_stripe_signature(raw_body, stripe_signature, settings.STRIPE_WEBHOOK_SECRET)
    return handle_stripe_webhook_event(db, event)
