from datetime import datetime, timedelta, timezone
import hashlib
import hmac
import json
import sys
import types
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock
import uuid

from fastapi import HTTPException
from fastapi.testclient import TestClient
import pytest

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

# Allow running unit tests outside Docker when optional DB drivers (pgvector/psycopg2) aren't installed on host Python
try:
    import pgvector.sqlalchemy  # noqa: F401
except ModuleNotFoundError:
    from sqlalchemy.types import UserDefinedType

    class _StubVector(UserDefinedType):
        def __init__(self, dim=None):
            self.dim = dim

        def get_col_spec(self, **kw):
            return f"VECTOR({self.dim or 768})"

    pgvec_mod = types.ModuleType("pgvector")
    pgvec_sa_mod = types.ModuleType("pgvector.sqlalchemy")
    pgvec_sa_mod.Vector = _StubVector
    pgvec_mod.sqlalchemy = pgvec_sa_mod
    sys.modules["pgvector"] = pgvec_mod
    sys.modules["pgvector.sqlalchemy"] = pgvec_sa_mod

try:
    import psycopg2  # noqa: F401
except ModuleNotFoundError:
    psycopg2_mod = types.ModuleType("psycopg2")
    psycopg2_mod.paramstyle = "pyformat"
    psycopg2_mod.Error = Exception
    psycopg2_mod.DatabaseError = Exception
    psycopg2_mod.OperationalError = Exception
    psycopg2_mod.InterfaceError = Exception
    psycopg2_mod.ProgrammingError = Exception
    psycopg2_mod.IntegrityError = Exception
    sys.modules["psycopg2"] = psycopg2_mod
    sys.modules["psycopg2.extras"] = types.ModuleType("psycopg2.extras")
    sys.modules["psycopg2.extensions"] = types.ModuleType("psycopg2.extensions")

from app.api.deps import get_current_user  # noqa: E402
from app.core.config import settings  # noqa: E402
from app.core.security import verify_clerk_token  # noqa: E402
from app.database.session import get_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models.meeting import MeetingStatus  # noqa: E402
from app.models.task import TaskPriority, TaskStatus  # noqa: E402
from app.models.user import User  # noqa: E402
from app.models.workspace import PlanTier, Workspace  # noqa: E402
from app.services import gemini_client, plans, storage  # noqa: E402
from app.services.billing_service import (  # noqa: E402
    handle_stripe_webhook_event,
    serialize_plans,
    verify_stripe_signature,
)
from app.services.sample_meeting import create_sample_meeting_for_workspace  # noqa: E402


def _make_workspace(**overrides) -> Workspace:
    defaults = dict(
        id=uuid.uuid4(),
        name="Acme Builders",
        owner_id=uuid.uuid4(),
        is_demo=False,
        created_at=datetime.now(timezone.utc),
        plan_tier=PlanTier.free.value,
        subscription_status="active",
        monthly_minutes_used=0,
        monthly_minutes_limit=180,
        max_members=5,
        billing_cycle_reset_at=datetime.now(timezone.utc),
        invite_code="join-acme-123",
    )
    defaults.update(overrides)
    return Workspace(**defaults)


def test_plan_catalog_and_quota_enforcement():
    serialized = serialize_plans()
    tiers = {p["tier"]: p for p in serialized}
    assert set(tiers.keys()) == {"free", "startup", "pro"}
    assert tiers["free"]["monthly_minutes_limit"] == 180
    assert tiers["free"]["max_members"] == 5
    assert tiers["startup"]["monthly_minutes_limit"] == 1800
    assert tiers["startup"]["max_members"] == 15

    db = MagicMock()
    ws = _make_workspace(monthly_minutes_used=179, monthly_minutes_limit=180)
    plans.check_workspace_quota(db, ws, estimated_minutes=1)

    with pytest.raises(HTTPException) as exc_info:
        plans.check_workspace_quota(db, ws, estimated_minutes=2)
    assert exc_info.value.status_code == 402


def test_quota_resets_after_30_days():
    db = MagicMock()
    old_reset = datetime.now(timezone.utc) - timedelta(days=31)
    ws = _make_workspace(monthly_minutes_used=180, monthly_minutes_limit=180, billing_cycle_reset_at=old_reset)

    plans.check_workspace_quota(db, ws, estimated_minutes=1)
    assert ws.monthly_minutes_used == 0
    db.commit.assert_called()


def test_record_meeting_minutes_rounds_up():
    ws = _make_workspace(monthly_minutes_used=10)
    db = MagicMock()
    db.get.return_value = ws

    plans.record_meeting_minutes(db, ws.id, duration_seconds=61)
    assert ws.monthly_minutes_used == 12


def test_stripe_signature_verification_and_webhook_lifecycle():
    secret = "whsec_test_secret"
    payload = json.dumps({
        "id": "evt_123",
        "type": "checkout.session.completed",
        "data": {
            "object": {
                "customer": "cus_abc",
                "subscription": "sub_xyz",
                "metadata": {"workspace_id": str(uuid.uuid4()), "plan_tier": "startup"},
            }
        },
    }).encode("utf-8")

    ts = str(int(datetime.now(timezone.utc).timestamp()))
    sig = hmac.new(secret.encode("utf-8"), f"{ts}.".encode("utf-8") + payload, hashlib.sha256).hexdigest()
    header = f"t={ts},v1={sig}"

    parsed = verify_stripe_signature(payload, header, secret)
    assert parsed["type"] == "checkout.session.completed"

    with pytest.raises(HTTPException) as bad_exc:
        verify_stripe_signature(payload, f"t={ts},v1=deadbeef", secret)
    assert bad_exc.value.status_code == 400

    ws = _make_workspace()
    db = MagicMock()
    db.get.return_value = ws
    parsed["data"]["object"]["metadata"]["workspace_id"] = str(ws.id)

    res = handle_stripe_webhook_event(db, parsed)
    assert res["status"] == "upgraded"
    assert ws.plan_tier == "startup"
    assert ws.monthly_minutes_limit == 1800
    assert ws.max_members == 15
    assert ws.stripe_customer_id == "cus_abc"

    # Cancellation downgrades back to free
    db.query.return_value.filter.return_value.first.return_value = ws
    downgrade_res = handle_stripe_webhook_event(
        db,
        {
            "type": "customer.subscription.deleted",
            "data": {"object": {"id": "sub_xyz", "customer": "cus_abc"}},
        },
    )
    assert downgrade_res["status"] == "downgraded"
    assert ws.plan_tier == "free"
    assert ws.monthly_minutes_limit == 180
    assert ws.max_members == 5


def test_storage_local_and_s3_presigned(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "STORAGE_BACKEND", "local")
    monkeypatch.setattr(settings, "STORAGE_DIR", str(tmp_path))

    mid = uuid.uuid4()
    local_hint = storage.create_presigned_upload_url(mid, "sync.mp3")
    assert local_hint["backend"] == "local"

    saved_url = storage.save_bytes(b"hello-audio", mid, ext=".mp3")
    assert saved_url.startswith("local://")
    with storage.materialize_audio_path(saved_url) as p:
        assert p.exists()
        assert p.read_bytes() == b"hello-audio"

    storage.delete_stored_audio(saved_url)
    assert not storage.resolve_local_path(saved_url).exists()

    # Mock S3/R2 mode
    fake_client = MagicMock()
    fake_client.generate_presigned_url.return_value = "https://r2.example.com/presigned-put"
    monkeypatch.setattr(settings, "STORAGE_BACKEND", "s3")
    monkeypatch.setattr(settings, "S3_BUCKET", "meetpilot-audio")
    monkeypatch.setattr(settings, "S3_ACCESS_KEY_ID", "ak")
    monkeypatch.setattr(settings, "S3_SECRET_ACCESS_KEY", "sk")
    monkeypatch.setattr(storage, "_get_s3_client", lambda: fake_client)

    s3_hint = storage.create_presigned_upload_url(mid, "call.m4a", "audio/mp4")
    assert s3_hint["backend"] == "s3"
    assert s3_hint["upload_url"] == "https://r2.example.com/presigned-put"
    assert s3_hint["storage_url"] == f"s3://meetpilot-audio/audio/{mid}.m4a"


def test_sample_meeting_seeder():
    db = MagicMock()
    user = User(id=uuid.uuid4(), clerk_id="clk_1", name="Alex Rivera", email="alex@startup.io")
    meeting = create_sample_meeting_for_workspace(db, uuid.uuid4(), user)
    assert meeting.is_sample is True
    assert meeting.status == MeetingStatus.completed
    assert db.add.call_count >= 2
    assert db.add_all.call_count == 4


def test_api_routes_plans_share_invite_and_zoom_webhook(monkeypatch):
    client = TestClient(app)

    # 1. Billing plans endpoint
    res = client.get("/api/v1/billing/plans")
    assert res.status_code == 200
    assert len(res.json()) == 3

    # 2. Zoom webhook URL validation
    monkeypatch.setattr(settings, "ZOOM_WEBHOOK_SECRET_TOKEN", "zoom-secret-123")
    zoom_res = client.post(
        "/api/v1/integrations/zoom/webhook",
        json={"event": "endpoint.url_validation", "payload": {"plainToken": "abc123"}},
    )
    assert zoom_res.status_code == 200
    expected_token = hmac.new(b"zoom-secret-123", b"abc123", hashlib.sha256).hexdigest()
    assert zoom_res.json() == {"plainToken": "abc123", "encryptedToken": expected_token}

    # 3. Public shared meeting endpoint (using dependency override)
    fake_meeting = SimpleNamespace(
        id=uuid.uuid4(),
        title="Sprint Retro",
        duration_seconds=900,
        created_at=datetime.now(timezone.utc),
        participants=[SimpleNamespace(name="Maya", role="PM")],
        summary=SimpleNamespace(overview="Great sprint.", key_takeaways=["Shipped R2"], next_steps=["Launch Friday"]),
        decisions=[SimpleNamespace(id=uuid.uuid4(), topic="Pricing", outcome="Flat workspace pricing", transcript_timestamp="04:12")],
        tasks=[
            SimpleNamespace(
                id=uuid.uuid4(),
                title="Enable Stripe webhook",
                assignee_name="Devon",
                due_date="Fri",
                priority=TaskPriority.high,
                status=TaskStatus.todo,
                transcript_timestamp="05:00",
            )
        ],
    )
    fake_db = MagicMock()
    fake_db.query.return_value.options.return_value.filter.return_value.first.return_value = fake_meeting

    app.dependency_overrides[get_db] = lambda: fake_db
    try:
        share_res = client.get("/api/v1/meetings/shared/valid-token")
        assert share_res.status_code == 200
        body = share_res.json()
        assert body["title"] == "Sprint Retro"
        assert body["summary"]["overview"] == "Great sprint."
        assert len(body["decisions"]) == 1
        assert len(body["tasks"]) == 1

        fake_db.query.return_value.options.return_value.filter.return_value.first.return_value = None
        missing_res = client.get("/api/v1/meetings/shared/bad-token")
        assert missing_res.status_code == 404
    finally:
        app.dependency_overrides.clear()

    # 4. Join workspace by invite link
    user = User(id=uuid.uuid4(), clerk_id="clk_join", name="Sam Lee", email="sam@club.edu")
    ws = _make_workspace(invite_code="club-999", max_members=5)
    join_db = MagicMock()
    join_db.query.return_value.filter.return_value.first.return_value = ws
    join_db.query.return_value.filter.return_value.count.return_value = 1
    join_db.get.return_value = None  # not a member yet

    app.dependency_overrides[get_db] = lambda: join_db
    app.dependency_overrides[get_current_user] = lambda: user
    try:
        join_res = client.post("/api/v1/workspaces/join/club-999")
        assert join_res.status_code == 200
        assert join_res.json()["invite_code"] == "club-999"
        join_db.add.assert_called_once()
    finally:
        app.dependency_overrides.clear()


def test_gemini_embeddings_request_768_dimensions(monkeypatch):
    captured_configs = []

    class _FakeEmb:
        def __init__(self, vals):
            self.values = vals

    class _FakeResp:
        def __init__(self, count):
            self.embeddings = [_FakeEmb([0.1] * 768) for _ in range(count)]

    class _FakeModels:
        def embed_content(self, model, contents, config):
            captured_configs.append((model, config))
            return _FakeResp(len(contents))

    fake_client = SimpleNamespace(models=_FakeModels())
    monkeypatch.setattr(settings, "USE_LOCAL_EMBEDDINGS", False)
    monkeypatch.setattr(gemini_client, "get_client", lambda: fake_client)
    monkeypatch.setattr(gemini_client.gemini_rate_limiter, "acquire", lambda timeout=30.0: True)

    vec = gemini_client.embed_text("hello world")
    assert len(vec) == 768
    vecs = gemini_client.embed_texts(["one", "two"])
    assert len(vecs) == 2
    assert all(len(v) == 768 for v in vecs)
    assert len(captured_configs) == 2
    for _, cfg in captured_configs:
        assert cfg.output_dimensionality == 768


def test_verify_clerk_token_rejects_unverified_by_default(monkeypatch):
    import base64

    header = base64.urlsafe_b64encode(b'{"alg":"RS256","typ":"JWT"}').decode().rstrip("=")
    payload = base64.urlsafe_b64encode(b'{"sub":"user_123"}').decode().rstrip("=")
    forged_token = f"{header}.{payload}.fakesig"

    # When JWKS is configured and verification fails, must reject (no unverified fallback)
    monkeypatch.setattr(settings, "CLERK_JWKS_URL", "https://example.clerk.accounts.dev/.well-known/jwks.json")
    monkeypatch.setattr(settings, "CLERK_ISSUER_URL", "https://example.clerk.accounts.dev")
    monkeypatch.setattr(settings, "ALLOW_UNVERIFIED_JWT", True)
    bad_jwk_client = MagicMock()
    bad_jwk_client.get_signing_key_from_jwt.side_effect = RuntimeError("bad sig")
    monkeypatch.setattr("app.core.security.get_jwk_client", lambda: bad_jwk_client)
    assert verify_clerk_token(forged_token) is None

    # When JWKS is not configured and ALLOW_UNVERIFIED_JWT is false, must reject
    monkeypatch.setattr(settings, "CLERK_JWKS_URL", "")
    monkeypatch.setattr(settings, "CLERK_ISSUER_URL", "")
    monkeypatch.setattr(settings, "ALLOW_UNVERIFIED_JWT", False)
    assert verify_clerk_token(forged_token) is None

    # Explicit offline dev override works only when JWKS is unconfigured
    monkeypatch.setattr(settings, "ALLOW_UNVERIFIED_JWT", True)
    decoded = verify_clerk_token(forged_token)
    assert decoded is not None
    assert decoded["sub"] == "user_123"
