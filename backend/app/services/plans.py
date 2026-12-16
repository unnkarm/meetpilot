from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
import uuid

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.workspace import PlanTier, Workspace, WorkspaceMember


@dataclass(frozen=True)
class PlanSpec:
    tier: str
    name: str
    tagline: str
    monthly_price_usd: int
    annual_monthly_price_usd: int
    monthly_minutes_limit: int
    max_members: int
    history_days: int | None
    features: tuple[str, ...]


PLAN_CATALOG: dict[str, PlanSpec] = {
    PlanTier.free.value: PlanSpec(
        tier=PlanTier.free.value,
        name="Free / Club",
        tagline="Built for student clubs, capstone teams, and indie hackers.",
        monthly_price_usd=0,
        annual_monthly_price_usd=0,
        monthly_minutes_limit=180,
        max_members=5,
        history_days=30,
        features=(
            "180 meeting minutes / workspace / mo",
            "Up to 5 team members included",
            "AI summaries, tasks & consensus decisions",
            "Kanban board & timestamped meeting chat",
            "30-day searchable meeting history",
        ),
    ),
    PlanTier.startup.value: PlanSpec(
        tier=PlanTier.startup.value,
        name="Startup",
        tagline="Flat workspace pricing for fast-moving product & engineering squads.",
        monthly_price_usd=24,
        annual_monthly_price_usd=19,
        monthly_minutes_limit=1800,
        max_members=15,
        history_days=None,
        features=(
            "1,800 meeting minutes / workspace / mo",
            "Up to 15 team members included (no per-seat tax)",
            "Unlimited searchable meeting history",
            "Zoom cloud auto-import & Discord digest bot",
            "Read-only share links & email recaps",
        ),
    ),
    PlanTier.pro.value: PlanSpec(
        tier=PlanTier.pro.value,
        name="Pro / Scale",
        tagline="Higher minute pools and priority AI queue for growing orgs.",
        monthly_price_usd=59,
        annual_monthly_price_usd=49,
        monthly_minutes_limit=6000,
        max_members=50,
        history_days=None,
        features=(
            "6,000 meeting minutes / workspace / mo",
            "Up to 50 team members included",
            "Priority Celery processing queue",
            "Custom retention & workspace export",
            "Dedicated founder support",
        ),
    ),
}


def get_plan_spec(tier: str | None) -> PlanSpec:
    return PLAN_CATALOG.get(tier or PlanTier.free.value, PLAN_CATALOG[PlanTier.free.value])


def get_stripe_price_id(tier: str, interval: str = "monthly") -> str:
    if tier == PlanTier.startup.value:
        return settings.STRIPE_PRICE_STARTUP_ANNUAL if interval == "annual" else settings.STRIPE_PRICE_STARTUP_MONTHLY
    if tier == PlanTier.pro.value:
        return settings.STRIPE_PRICE_PRO_ANNUAL if interval == "annual" else settings.STRIPE_PRICE_PRO_MONTHLY
    return ""


def tier_for_stripe_price_id(price_id: str | None) -> str | None:
    if not price_id:
        return None
    mapping = {
        settings.STRIPE_PRICE_STARTUP_MONTHLY: PlanTier.startup.value,
        settings.STRIPE_PRICE_STARTUP_ANNUAL: PlanTier.startup.value,
        settings.STRIPE_PRICE_PRO_MONTHLY: PlanTier.pro.value,
        settings.STRIPE_PRICE_PRO_ANNUAL: PlanTier.pro.value,
    }
    return mapping.get(price_id)


def refresh_billing_cycle_if_needed(db: Session, workspace: Workspace) -> None:
    """Resets monthly minute counter once 30 days have elapsed since the cycle start."""
    now = datetime.now(timezone.utc)
    reset_at = workspace.billing_cycle_reset_at
    if reset_at is None:
        workspace.billing_cycle_reset_at = now
        db.flush()
        return

    if reset_at.tzinfo is None:
        reset_at = reset_at.replace(tzinfo=timezone.utc)

    if now - reset_at >= timedelta(days=30):
        workspace.monthly_minutes_used = 0
        workspace.billing_cycle_reset_at = now
        db.commit()
        db.refresh(workspace)


def check_workspace_quota(db: Session, workspace: Workspace, estimated_minutes: int = 1) -> None:
    refresh_billing_cycle_if_needed(db, workspace)
    limit = workspace.monthly_minutes_limit if workspace.monthly_minutes_limit is not None else 180
    used = workspace.monthly_minutes_used or 0
    if used + estimated_minutes > limit:
        raise HTTPException(
            status_code=status.HTTP_402_PAYMENT_REQUIRED,
            detail=(
                f"Workspace monthly limit reached ({used}/"
                f"{limit} mins used on {get_plan_spec(workspace.plan_tier).name} plan). "
                "Upgrade your workspace plan in Settings → Billing to continue processing meetings."
            ),
        )


def check_member_limit(db: Session, workspace: Workspace) -> None:
    current_count = db.query(WorkspaceMember).filter(WorkspaceMember.workspace_id == workspace.id).count()
    max_members = workspace.max_members if workspace.max_members is not None else 5
    if current_count >= max_members:
        raise HTTPException(
            status_code=status.HTTP_402_PAYMENT_REQUIRED,
            detail=(
                f"Workspace member limit reached ({current_count}/{max_members} seats on "
                f"{get_plan_spec(workspace.plan_tier).name} plan). Upgrade to add more teammates."
            ),
        )


def record_meeting_minutes(db: Session, workspace_id: uuid.UUID, duration_seconds: int) -> None:
    workspace = db.get(Workspace, workspace_id)
    if workspace is None:
        return
    refresh_billing_cycle_if_needed(db, workspace)
    minutes = max(1, (max(0, duration_seconds) + 59) // 60)
    workspace.monthly_minutes_used = (workspace.monthly_minutes_used or 0) + minutes


def apply_plan_to_workspace(
    workspace: Workspace,
    tier: str,
    stripe_customer_id: str | None = None,
    stripe_subscription_id: str | None = None,
    subscription_status: str = "active",
) -> None:
    spec = get_plan_spec(tier)
    workspace.plan_tier = spec.tier
    workspace.monthly_minutes_limit = spec.monthly_minutes_limit
    workspace.max_members = spec.max_members
    workspace.subscription_status = subscription_status
    if stripe_customer_id:
        workspace.stripe_customer_id = stripe_customer_id
    if stripe_subscription_id is not None:
        workspace.stripe_subscription_id = stripe_subscription_id
