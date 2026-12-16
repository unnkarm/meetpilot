"""Enable local voice on Vexa's existing invocation.v1 and run the upstream bot."""
import base64
import json
import os
import subprocess
from pathlib import Path
from voice_capture_config import configure_capture_environment


def _jwt_user_id(token: str | None) -> str | None:
    if not token or token.count(".") < 2:
        return None
    try:
        payload = token.split(".")[1]
        payload += "=" * (-len(payload) % 4)
        claims = json.loads(base64.urlsafe_b64decode(payload.encode("ascii")))
        uid = claims.get("user_id")
        return str(uid) if uid is not None else None
    except Exception:
        return None


def _workspace_profile_dir(invocation: dict, auth_root: Path = Path(os.getenv("BOT_AUTH_DIR", "/meetpilot_bot_auth"))) -> str | None:
    if invocation.get("platform") != "google_meet":
        return None
    user_id = invocation.get("user_id") or _jwt_user_id(invocation.get("token"))
    if not user_id:
        return None
    mapping = auth_root / "vexa" / "users" / f"{user_id}.json"
    if not mapping.is_file():
        return None
    try:
        workspace_id = str(json.loads(mapping.read_text(encoding="utf-8")).get("workspace_id") or "").strip().lower()
    except Exception:
        return None
    if not workspace_id:
        return None
    profile_dir = auth_root / "vexa" / "workspaces" / workspace_id
    if (profile_dir / "Default" / "Cookies").is_file():
        return str(profile_dir)
    return None


# runtime.v1 deliberately filters inherited secrets. This file is visible only
# inside the local container; neither it nor invocation credentials reach the UI.
with open("/run/meetpilot-vexa.env", encoding="utf-8") as stream:
    values = dict(line.strip().split("=", 1) for line in stream if "=" in line and not line.startswith("#"))
for name in ("TTS_SERVICE_URL", "TTS_API_TOKEN"):
    os.environ[name] = values[name]
bot_root = "/app/core/meetings/services/bot"
# Process runtimes can filter inherited env. Read only the supported non-secret
# capture controls from the same mounted config; explicit runtime values win.
configure_capture_environment(os.environ, values, bot_root, report=lambda message: print(message, flush=True))
invocation = json.loads(os.environ["VEXA_BOT_CONFIG"])
invocation["voiceAgentEnabled"] = True
profile_dir = _workspace_profile_dir(invocation)
if profile_dir:
    invocation["authenticated"] = True
    os.environ["MEETPILOT_BOT_PROFILE_DIR"] = profile_dir
os.environ["VEXA_BOT_CONFIG"] = json.dumps(invocation)
os.environ["DISPLAY"] = ":99"
# Chromium's remote meeting output must never feed the TTS virtual microphone.
subprocess.run(["pactl", "load-module", "module-null-sink", "sink_name=meeting_output"],
               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
subprocess.run(["pactl", "set-default-sink", "meeting_output"], check=True)
os.chdir(bot_root)
os.execvp("node", ["node", "--require", "/meetpilot/voice_events.cjs", "dist/index.js"])
