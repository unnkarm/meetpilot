import uuid
from sqlalchemy.orm import Session

from app.models.chat import ChatMessage, ChatRole
from app.models.decision import Decision
from app.models.meeting import Meeting, MeetingParticipant, MeetingStatus, MeetingSummary
from app.models.task import Task, TaskPriority, TaskStatus
from app.models.transcript import EMBEDDING_DIM, TranscriptSegment
from app.models.user import User


def _unit_placeholder_vector(seed: int) -> list[float]:
    """Deterministic unit-ish fallback vector so pgvector cosine queries stay valid in offline/demo mode."""
    vec = [0.0] * EMBEDDING_DIM
    vec[seed % EMBEDDING_DIM] = 1.0
    return vec


def create_sample_meeting_for_workspace(db: Session, workspace_id: uuid.UUID, creator: User) -> Meeting:
    """Seeds one ready-to-explore sample meeting so new signups experience summaries, tasks, and chat in 10 seconds."""
    meeting = Meeting(
        workspace_id=workspace_id,
        title="Sample Sync: Launch Checklist & Onboarding Flow",
        audio_url=None,
        duration_seconds=840,
        status=MeetingStatus.completed,
        is_sample=True,
        created_by=creator.id,
    )
    db.add(meeting)
    db.flush()

    participants = [
        MeetingParticipant(
            meeting_id=meeting.id,
            user_id=creator.id,
            name=creator.name or "You",
            avatar_url=creator.avatar_url,
            role="Host",
        ),
        MeetingParticipant(meeting_id=meeting.id, name="Maya Lin", role="Product"),
        MeetingParticipant(meeting_id=meeting.id, name="Devon Brooks", role="Engineering"),
    ]
    db.add_all(participants)

    segments_data = [
        ("Maya Lin", 12.0, 44.0, "Let's lock the onboarding flow before Friday's beta launch. New teams should see a working meeting immediately instead of an empty screen."),
        ("Devon Brooks", 45.0, 88.0, "Agreed. I'll wire direct-to-R2 presigned audio uploads today and connect the Discord webhook digest so recaps land in #standup automatically."),
        (creator.name or "You", 89.0, 130.0, "Awesome. Also let's switch pricing to flat per-workspace tiers so student clubs and early startups don't hit a per-seat wall."),
        ("Maya Lin", 131.0, 175.0, "Locked in: Free Club tier at 180 minutes per month, and Startup tier at $19 per workspace billed annually. I'll update the pricing page and send invite links to our first five teams."),
    ]
    for idx, (speaker, start_t, end_t, text) in enumerate(segments_data):
        db.add(
            TranscriptSegment(
                meeting_id=meeting.id,
                speaker=speaker,
                start_time=start_t,
                end_time=end_t,
                text=text,
                embedding=_unit_placeholder_vector(idx),
            )
        )

    db.add(
        MeetingSummary(
            meeting_id=meeting.id,
            overview=(
                "The team aligned on shipping a frictionless SaaS onboarding flow ahead of Friday's beta. "
                "Key agreements cover direct object-storage uploads, automatic Discord #standup digests, "
                "and flat workspace pricing tailored to clubs and early-stage startups."
            ),
            key_takeaways=[
                "Preload a sample meeting in every new workspace so users can test transcripts, tasks, and AI chat immediately.",
                "Move audio storage to presigned S3/R2 uploads for reliable multi-worker processing.",
                "Use flat workspace pricing ($0 Club, $19/mo Startup annual) instead of per-seat enterprise tiers.",
            ],
            next_steps=[
                "Devon to finish presigned S3/R2 upload integration and Discord digest formatting.",
                "Maya to update pricing modal and send 1-click invite links to 5 beta teams.",
            ],
        )
    )

    db.add_all(
        [
            Task(
                meeting_id=meeting.id,
                title="Wire presigned S3/R2 audio uploads for workers",
                assignee_name="Devon Brooks",
                due_date="Thursday",
                priority=TaskPriority.high,
                status=TaskStatus.doing,
                transcript_timestamp="00:45",
            ),
            Task(
                meeting_id=meeting.id,
                title="Connect Discord #standup webhook digest",
                assignee_name="Devon Brooks",
                due_date="Friday",
                priority=TaskPriority.medium,
                status=TaskStatus.todo,
                transcript_timestamp="00:58",
            ),
            Task(
                meeting_id=meeting.id,
                title="Share workspace invite links with 5 beta teams",
                assignee_name="Maya Lin",
                due_date="Friday",
                priority=TaskPriority.high,
                status=TaskStatus.todo,
                transcript_timestamp="02:11",
            ),
        ]
    )

    db.add_all(
        [
            Decision(
                meeting_id=meeting.id,
                topic="Workspace Pricing Model",
                outcome="Adopt flat per-workspace pricing ($0 Free/Club 180 mins, $19/mo Startup annual) instead of per-seat billing.",
                transcript_timestamp="02:11",
            ),
            Decision(
                meeting_id=meeting.id,
                topic="First-Time User Onboarding",
                outcome="Preload a ready-to-explore sample meeting in new workspaces so users see value before uploading audio.",
                transcript_timestamp="00:12",
            ),
        ]
    )

    db.add_all(
        [
            ChatMessage(
                meeting_id=meeting.id,
                user_id=creator.id,
                role=ChatRole.user,
                content="What pricing tiers did we agree on?",
            ),
            ChatMessage(
                meeting_id=meeting.id,
                user_id=creator.id,
                role=ChatRole.assistant,
                content="The team locked in a Free Club tier at 180 minutes/month and a Startup tier at $19/workspace/month billed annually, avoiding per-seat pricing.",
                cited_timestamp="02:11",
            ),
        ]
    )
    return meeting
