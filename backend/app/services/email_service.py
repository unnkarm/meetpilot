import logging
import httpx

from app.core.config import settings

logger = logging.getLogger(__name__)
RESEND_EMAILS_URL = "https://api.resend.com/emails"


def _send_email(to_email: str, subject: str, html_body: str) -> bool:
    if not settings.RESEND_API_KEY:
        logger.info("Email skipped (RESEND_API_KEY not configured): to=%s subject=%s", to_email, subject)
        return False

    try:
        resp = httpx.post(
            RESEND_EMAILS_URL,
            headers={
                "Authorization": f"Bearer {settings.RESEND_API_KEY}",
                "Content-Type": "application/json",
            },
            json={
                "from": settings.RESEND_FROM_EMAIL,
                "to": [to_email],
                "subject": subject,
                "html": html_body,
            },
            timeout=10.0,
        )
        if resp.status_code in (200, 201):
            return True
        logger.warning("Resend API returned %s: %s", resp.status_code, resp.text)
        return False
    except Exception as exc:
        logger.warning("Failed sending email to %s: %s", to_email, exc)
        return False


def send_workspace_invite_email(
    to_email: str,
    workspace_name: str,
    inviter_name: str,
    invite_url: str,
) -> bool:
    subject = f"{inviter_name} invited you to {workspace_name} on huddleup"
    html = f"""
    <div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;background:#111113;color:#f7f3ea;border-radius:12px;">
      <h2 style="margin:0 0 12px;">You're invited to {workspace_name}</h2>
      <p style="color:#cbc5ba;line-height:1.6;">
        <strong>{inviter_name}</strong> added you to their team workspace on huddleup so you can search meeting transcripts, review decisions, and track extracted tasks.
      </p>
      <p style="margin:24px 0;">
        <a href="{invite_url}" style="background:#8B5CF6;color:#ffffff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:700;display:inline-block;">
          Join Workspace
        </a>
      </p>
      <p style="color:#8f897d;font-size:12px;">Or copy this link: {invite_url}</p>
    </div>
    """
    return _send_email(to_email, subject, html)


def send_meeting_ready_email(
    to_email: str,
    meeting_title: str,
    overview: str,
    tasks_count: int,
    decisions_count: int,
    meeting_url: str,
) -> bool:
    subject = f"Meeting ready: {meeting_title}"
    html = f"""
    <div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;background:#111113;color:#f7f3ea;border-radius:12px;">
      <h2 style="margin:0 0 12px;">{meeting_title} is ready</h2>
      <p style="color:#cbc5ba;line-height:1.6;">{overview[:450]}</p>
      <p style="color:#a1a1aa;font-size:14px;">
        <strong>{tasks_count}</strong> action item(s) and <strong>{decisions_count}</strong> decision(s) extracted.
      </p>
      <p style="margin:24px 0;">
        <a href="{meeting_url}" style="background:#8B5CF6;color:#ffffff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:700;display:inline-block;">
          Open Summary & Tasks
        </a>
      </p>
    </div>
    """
    return _send_email(to_email, subject, html)
