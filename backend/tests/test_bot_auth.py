import tempfile
import unittest
import uuid
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.deps import get_current_user
from app.api.routes import bot_auth, live_meetings
from app.core.config import settings
from app.database.base import Base
from app.database.session import get_db
from app.models.user import User
from app.models.workspace import Workspace, WorkspaceMember, WorkspaceRole
from app.services.legal_policies import POLICY_VERSION, accept_policies, policy_metadata


class BotAuthTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite:///:memory:",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(self.engine)
        SessionLocal = sessionmaker(bind=self.engine)
        self.db = SessionLocal()

        self.owner = User(id=uuid.uuid4(), clerk_id="clerk_owner", email="owner@example.com", name="Owner")
        self.admin = User(id=uuid.uuid4(), clerk_id="clerk_admin", email="admin@example.com", name="Admin")
        self.member = User(id=uuid.uuid4(), clerk_id="clerk_member", email="member@example.com", name="Member")
        self.outsider = User(id=uuid.uuid4(), clerk_id="clerk_outsider", email="outsider@example.com", name="Outsider")
        self.db.add_all([self.owner, self.admin, self.member, self.outsider])
        self.db.flush()

        self.workspace = Workspace(id=uuid.uuid4(), name="Acme", owner_id=self.owner.id)
        self.db.add(self.workspace)
        self.db.flush()
        self.db.add_all([
            WorkspaceMember(workspace_id=self.workspace.id, user_id=self.owner.id, role=WorkspaceRole.owner),
            WorkspaceMember(workspace_id=self.workspace.id, user_id=self.admin.id, role=WorkspaceRole.admin),
            WorkspaceMember(workspace_id=self.workspace.id, user_id=self.member.id, role=WorkspaceRole.member),
        ])
        accept_policies(self.db, self.owner.id, policy_metadata()["bundle"])
        self.db.commit()

        self.actor = self.owner
        app = FastAPI()
        app.include_router(bot_auth.router)
        app.include_router(live_meetings.router)
        app.dependency_overrides[get_current_user] = lambda: self.actor
        app.dependency_overrides[get_db] = lambda: self.db
        self.client = TestClient(app)
        self.temp_dir = tempfile.TemporaryDirectory()

    def tearDown(self):
        self.client.close()
        self.db.close()
        self.engine.dispose()
        self.temp_dir.cleanup()

    def test_owner_only_permissions_and_workspace_isolation(self):
        for non_owner in (self.admin, self.member):
            self.actor = non_owner
            res = self.client.get(f"/api/v1/workspaces/{self.workspace.id}/bot-auth")
            self.assertEqual(res.status_code, 200)
            self.assertFalse(res.json()["can_manage"])
            self.assertIsNone(res.json()["novnc_url"])

            start_res = self.client.post(
                f"/api/v1/workspaces/{self.workspace.id}/bot-auth/start",
                json={"email": "bot@example.com"},
            )
            self.assertEqual(start_res.status_code, 403)
            self.assertEqual(
                self.client.delete(f"/api/v1/workspaces/{self.workspace.id}/bot-auth").status_code,
                403,
            )

        self.actor = self.outsider
        self.assertEqual(self.client.get(f"/api/v1/workspaces/{self.workspace.id}/bot-auth").status_code, 403)
        self.assertEqual(
            self.client.post(
                f"/api/v1/workspaces/{self.workspace.id}/bot-auth/start",
                json={"email": "bot@example.com"},
            ).status_code,
            403,
        )

    def test_owner_start_sync_disconnect_and_live_meet_gate(self):
        with patch.object(settings, "BOT_AUTH_DIR", self.temp_dir.name), \
                patch.object(settings, "VEXA_ADMIN_TOKEN", "test-admin-token"), \
                patch("app.services.vexa_bot_auth._sync_vexa_mapping_best_effort"):
            with patch("app.services.vexa_bot_auth._auth_request") as mock_auth:
                mock_auth.return_value = {
                    "state": "pending",
                    "detail": "Google sign-in browser opened on VNC (:6080).",
                }
                start_res = self.client.post(
                    f"/api/v1/workspaces/{self.workspace.id}/bot-auth/start",
                    json={"email": "BotUser@Example.com"},
                )
                self.assertEqual(start_res.status_code, 200, start_res.text)
                self.assertEqual(start_res.json()["email"], "botuser@example.com")
                self.assertEqual(start_res.json()["state"], "pending")
                self.assertTrue(start_res.json()["can_manage"])
                self.assertIsNotNone(start_res.json()["novnc_url"])

                # Joining Google Meet before Google sign-in completes must fail with 428.
                mock_auth.return_value = {"state": "pending", "has_profile": False}
                blocked = self.client.post("/api/v1/meetings/live/start", json={
                    "workspace_id": str(self.workspace.id),
                    "meeting_url": "https://meet.google.com/abc-defg-hij",
                    "recording_authorized": True,
                    "recording_policy_version": POLICY_VERSION,
                })
                self.assertEqual(blocked.status_code, 428)

                # Simulate Vexa saving verified cookies into workspace's local profile directory.
                cookies = Path(self.temp_dir.name) / "vexa" / "workspaces" / str(self.workspace.id).lower() / "Default" / "Cookies"
                cookies.parent.mkdir(parents=True, exist_ok=True)
                cookies.write_bytes(b"sqlite-cookies")
                mock_auth.return_value = {
                    "state": "connected",
                    "email": "botuser@example.com",
                    "connected_at": datetime.now(timezone.utc).isoformat(),
                    "has_profile": True,
                }
                status_res = self.client.get(f"/api/v1/workspaces/{self.workspace.id}/bot-auth")
                self.assertEqual(status_res.status_code, 200)
                self.assertTrue(status_res.json()["connected"])
                self.assertEqual(status_res.json()["email"], "botuser@example.com")

                with patch.object(live_meetings.VexaClient, "preflight"), \
                        patch.object(live_meetings.run_vexa_meeting_bot_task, "apply_async"):
                    allowed = self.client.post("/api/v1/meetings/live/start", json={
                        "workspace_id": str(self.workspace.id),
                        "meeting_url": "https://meet.google.com/abc-defg-hij",
                        "recording_authorized": True,
                        "recording_policy_version": POLICY_VERSION,
                    })
                    self.assertEqual(allowed.status_code, 201, allowed.text)

                disconnect_res = self.client.delete(f"/api/v1/workspaces/{self.workspace.id}/bot-auth")
                self.assertEqual(disconnect_res.status_code, 200)
                self.assertFalse(disconnect_res.json()["connected"])
                self.assertIsNone(disconnect_res.json()["email"])
                self.assertFalse(cookies.exists())


if __name__ == "__main__":
    unittest.main()
