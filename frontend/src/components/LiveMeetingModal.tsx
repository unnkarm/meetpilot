import { useEffect, useState } from 'react';
import { Video, Clipboard, Loader2, ShieldAlert, CheckCircle2 } from 'lucide-react';
import { startLiveMeeting, useWorkspaceBotAuth } from '../services/api';
import type { ApiMeetingDetail } from '../types';
import { MeetingLanguageSelect } from './workspace/MeetingLanguageDisplay';
import { Modal } from './Modal';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  workspaceId: string;
  getToken?: () => Promise<string | null>;
  onSuccess: (meeting: ApiMeetingDetail) => void;
  initialMeetingUrl?: string;
  onOpenBotSettings?: () => void;
}

export function LiveMeetingModal({
  isOpen,
  onClose,
  workspaceId,
  getToken,
  onSuccess,
  initialMeetingUrl,
  onOpenBotSettings,
}: Props) {
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [language, setLanguage] = useState('en');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { data: botAuth } = useWorkspaceBotAuth(isOpen && workspaceId ? workspaceId : null, getToken);

  useEffect(() => {
    if (isOpen) {
      setUrl(initialMeetingUrl || '');
      setError('');
    }
  }, [isOpen, initialMeetingUrl]);

  const trimmed = url.trim();
  const code = /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/i.test(trimmed);
  const isGoogleMeet =
    code ||
    (() => {
      try {
        return new URL(trimmed).hostname === 'meet.google.com';
      } catch {
        return false;
      }
    })();
  const valid =
    code ||
    (() => {
      try {
        const parsed = new URL(trimmed);
        return (
          parsed.protocol === 'https:' &&
          parsed.pathname !== '/' &&
          ['meet.google.com', 'teams.microsoft.com', 'teams.live.com', 'zoom.us'].some(
            (host) => parsed.hostname === host || (host === 'zoom.us' && parsed.hostname.endsWith('.zoom.us'))
          )
        );
      } catch {
        return false;
      }
    })();

  const missingBotGoogleAuth = Boolean(isGoogleMeet && botAuth && !botAuth.connected);

  if (!isOpen) return null;

  return (
    <Modal label="Join a live meeting" onClose={onClose} busy={busy}>
      <span className="mp-modal-icon">
        <Video size={22} />
      </span>
      <p className="mp-eyebrow">Live assistant</p>
      <h2 className="mp-modal-title">Bring MeetPilot to your meeting.</h2>
      <p className="mp-modal-description">
        Capture the conversation and keep decisions, summaries and next steps together.
      </p>
      <form
        className="mp-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!valid || busy || missingBotGoogleAuth) return;
          setBusy(true);
          setError('');
          try {
            const created = await startLiveMeeting(
              workspaceId,
              code ? `https://meet.google.com/${trimmed}` : trimmed,
              title.trim() || undefined,
              getToken,
              language
            );
            onSuccess(created);
            onClose();
            setTitle('');
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not start the meeting assistant.');
          } finally {
            setBusy(false);
          }
        }}
      >
        <label>
          Meeting link
          <div className="flex gap-2">
            <input
              className="mp-field flex-1 min-w-0"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              required
              placeholder="https://meet.google.com/abc-defg-hij"
            />
            <button
              type="button"
              className="mp-button mp-button-secondary"
              aria-label="Paste meeting link"
              onClick={async () => {
                try {
                  setUrl((await navigator.clipboard.readText()).trim());
                } catch {
                  setError('Clipboard access unavailable. Paste the link into the field.');
                }
              }}
            >
              <Clipboard size={15} />
            </button>
          </div>
          <small>Google Meet, Microsoft Teams or Zoom web meeting.</small>
        </label>

        <label>
          Meeting title <span className="text-muted font-normal">(optional)</span>
          <input
            className="mp-field"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={200}
            placeholder="e.g. Weekly product review"
          />
        </label>

        <MeetingLanguageSelect value={language} onChange={setLanguage} />

        {botAuth && (
          botAuth.connected && botAuth.email ? (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
              <CheckCircle2 size={14} className="shrink-0" />
              <span>
                Google Meet bot account: <strong>{botAuth.email}</strong>
              </span>
            </div>
          ) : isGoogleMeet ? (
            <div className="rounded-xl border border-amber-500/40 bg-amber-50 p-3 text-xs text-amber-900 space-y-2">
              <div className="flex items-start gap-2">
                <ShieldAlert size={15} className="shrink-0 mt-0.5" />
                <span>
                  {botAuth.can_manage
                    ? 'Assign and sign into a Google email for the meeting bot before joining Google Meet.'
                    : 'Ask the workspace owner to assign and sign into a Google email for the bot in Settings → Bot Account.'}
                </span>
              </div>
              {botAuth.can_manage && onOpenBotSettings && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenBotSettings();
                  }}
                  className="rounded-lg bg-brand px-3 py-1.5 text-xs font-bold text-on-brand cursor-pointer"
                >
                  Configure Bot Google Account
                </button>
              )}
            </div>
          ) : null
        )}

        <div className="mp-admission-note">
          <strong>The host may need to admit the assistant.</strong>
          <p>
            Keep the call active. Restricted meetings may require an invited bot account configured by your workspace
            operator.
          </p>
        </div>

        {error && (
          <div role="alert" className="mp-error-state">
            {error}
          </div>
        )}

        <div className="mp-modal-actions">
          <button type="button" className="mp-button mp-button-secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="mp-button mp-button-primary" disabled={!valid || busy || missingBotGoogleAuth}>
            {busy ? (
              <>
                <Loader2 size={15} className="animate-spin" />
                Requesting assistant…
              </>
            ) : (
              <>
                <Video size={15} />
                Join meeting
              </>
            )}
          </button>
        </div>
      </form>
    </Modal>
  );
}
