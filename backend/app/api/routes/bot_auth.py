"""Workspace-owner routes for assigning and signing into the bot's Google account."""
import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict, EmailStr
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_role
from app.database.session import get_db
from app.models.user import User
from app.models.workspace import Workspace, WorkspaceMember, WorkspaceRole
from app.services.vexa_bot_auth import (
    BotAuthError,
    cancel_bot_auth_login,
    disconnect_bot_auth,
    get_bot_auth_status,
    start_bot_auth_login,
)

router = APIRouter(prefix="/api/v1/workspaces/{workspace_id}/bot-auth", tags=["bot-auth"])


class BotAuthStartRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: EmailStr


def _workspace_or_404(db: Session, workspace_id: uuid.UUID) -> Workspace:
    workspace = db.get(Workspace, workspace_id)
    if workspace is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Workspace not found")
    return workspace


@router.get("")
def bot_auth_status(
    workspace_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    membership = db.get(WorkspaceMember, (workspace_id, current_user.id))
    if membership is None:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="You are not a member of this workspace")
    workspace = _workspace_or_404(db, workspace_id)
    return get_bot_auth_status(db, workspace, is_owner=(membership.role == WorkspaceRole.owner))


@router.post("/start")
def bot_auth_start(
    workspace_id: uuid.UUID,
    payload: BotAuthStartRequest,
    db: Session = Depends(get_db),
    _membership=Depends(require_role(WorkspaceRole.owner)),
) -> dict:
    workspace = _workspace_or_404(db, workspace_id)
    try:
        return start_bot_auth_login(db, workspace, str(payload.email))
    except BotAuthError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc


@router.post("/cancel")
def bot_auth_cancel(
    workspace_id: uuid.UUID,
    db: Session = Depends(get_db),
    _membership=Depends(require_role(WorkspaceRole.owner)),
) -> dict:
    workspace = _workspace_or_404(db, workspace_id)
    return cancel_bot_auth_login(db, workspace)


@router.delete("")
def bot_auth_disconnect(
    workspace_id: uuid.UUID,
    db: Session = Depends(get_db),
    _membership=Depends(require_role(WorkspaceRole.owner)),
) -> dict:
    workspace = _workspace_or_404(db, workspace_id)
    return disconnect_bot_auth(db, workspace)
