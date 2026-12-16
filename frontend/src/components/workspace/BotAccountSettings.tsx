import { FormEvent, useEffect, useState } from 'react';
import { CheckCircle2, Loader2, ShieldAlert, ShieldCheck, Unplug, X } from 'lucide-react';
import {
  cancelWorkspaceBotAuthApi,
  disconnectWorkspaceBotAuthApi,
  startWorkspaceBotAuthApi,
  useWorkspaceBotAuth,
} from '../../services/api';

export function BotAccountSettings({
  workspaceId,
  getToken,
}: {
  workspaceId: string;
  getToken: () => Promise<string | null>;
}) {
  const { data, error, mutate } = useWorkspaceBotAuth(workspaceId, getToken);
  const [emailInput, setEmailInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [signInModalOpen, setSignInModalOpen] = useState(false);
  const [frameKey, setFrameKey] = useState(0);

  useEffect(() => {
    setEmailInput(data?.email || '');
  }, [data?.email, workspaceId]);

  useEffect(() => {
    if (data?.connected || data?.state === 'failed') {
      setSignInModalOpen(false);
    }
  }, [data?.connected, data?.state]);

  const handleStart = async (event: FormEvent) => {
    event.preventDefault();
    const clean = emailInput.trim();
    if (!clean || busy) return;
    setBusy(true);
    setActionError('');
    try {
      const updated = await startWorkspaceBotAuthApi(workspaceId, clean, getToken);
      await mutate(updated, false);
      setFrameKey((k) => k + 1);
      setSignInModalOpen(true);
      void mutate();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not start bot Google sign-in.');
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async () => {
    setBusy(true);
    setActionError('');
    try {
      const updated = await cancelWorkspaceBotAuthApi(workspaceId, getToken);
      setSignInModalOpen(false);
      await mutate(updated, false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not cancel sign-in.');
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    setBusy(true);
    setActionError('');
    try {
      const updated = await disconnectWorkspaceBotAuthApi(workspaceId, getToken);
      setEmailInput('');
      setSignInModalOpen(false);
      await mutate(updated, false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not disconnect bot account.');
    } finally {
      setBusy(false);
    }
  };

  if (error) {
    return <p role="alert" className="text-sm text-red-700">Could not load bot Google account settings.</p>;
  }
  if (!data) {
    return <p className="text-sm text-muted">Loading bot Google account…</p>;
  }

  const isPending = data.state === 'pending';

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-ink uppercase tracking-wider">Bot Google Account</h3>
          <p className="text-sm text-muted mt-1">
            Assign the Google email ID this workspace&apos;s meeting bot uses to join Google Meet calls.
          </p>
        </div>
        {data.connected ? (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-500/30 text-emerald-700 text-xs font-bold">
            <CheckCircle2 className="w-3.5 h-3.5" />
            Connected
          </span>
        ) : isPending ? (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-50 border border-amber-500/30 text-amber-800 text-xs font-bold">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            Waiting for Google sign-in
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-50 border border-rose-500/30 text-rose-700 text-xs font-bold">
            <ShieldAlert className="w-3.5 h-3.5" />
            Not connected
          </span>
        )}
      </div>

      {data.connected && data.email && (
        <div className="p-4 rounded-xl bg-canvas border border-line text-sm space-y-1">
          <div className="text-muted text-xs font-mono">Assigned Bot Google Email</div>
          <div className="font-bold text-ink">{data.email}</div>
          {data.connected_at && (
            <div className="text-xs text-muted">
              Verified {new Date(data.connected_at).toLocaleString()}
            </div>
          )}
        </div>
      )}

      {data.can_manage ? (
        <form onSubmit={handleStart} className="space-y-4">
          <label className="block text-sm text-ink font-medium">
            Bot Google Email ID
            <input
              type="email"
              required
              value={emailInput}
              onChange={(event) => setEmailInput(event.target.value)}
              disabled={busy || isPending}
              placeholder="meetpilot-bot@gmail.com"
              className="mt-2 block w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none disabled:opacity-60"
            />
          </label>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={busy || isPending || !emailInput.trim()}
              className="rounded-lg bg-brand px-4 py-2 text-sm font-bold text-on-brand disabled:opacity-50 cursor-pointer"
            >
              {busy
                ? 'Preparing sign-in…'
                : data.connected
                  ? 'Reconnect / Switch Google Account'
                  : 'Assign Email & Sign In with Google'}
            </button>

            {isPending && data.novnc_url && (
              <button
                type="button"
                onClick={() => setSignInModalOpen(true)}
                className="rounded-lg border border-brand px-4 py-2 text-sm font-bold text-brand hover:bg-brand/5 cursor-pointer"
              >
                Resume Google Sign-In
              </button>
            )}

            {isPending && (
              <button
                type="button"
                onClick={handleCancel}
                disabled={busy}
                className="rounded-lg border border-line px-4 py-2 text-sm text-ink disabled:opacity-50 cursor-pointer"
              >
                Cancel
              </button>
            )}

            {(data.connected || data.email) && !isPending && (
              <button
                type="button"
                onClick={handleDisconnect}
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 px-4 py-2 text-sm text-rose-700 hover:bg-rose-50 disabled:opacity-50 cursor-pointer"
              >
                <Unplug className="w-4 h-4" />
                Disconnect
              </button>
            )}
          </div>
        </form>
      ) : (
        <p className="text-sm text-muted">
          {data.connected && data.email
            ? `This workspace joins Google Meet as ${data.email}. Only the workspace owner can change or sign in to this bot account.`
            : 'Only the workspace owner can assign and sign into a Google account for the meeting bot.'}
        </p>
      )}

      {data.detail && data.state === 'failed' && (
        <p role="alert" className="text-sm text-red-700">{data.detail}</p>
      )}
      {actionError && (
        <p role="alert" className="text-sm text-red-700">{actionError}</p>
      )}

      {signInModalOpen && isPending && data.novnc_url && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Connect Bot Google Account"
        >
          <div className="w-full max-w-5xl rounded-2xl border border-line bg-surface shadow-xl overflow-hidden flex flex-col">
            <div className="flex items-center justify-between gap-4 border-b border-line px-5 py-3.5 bg-canvas">
              <div className="flex items-center gap-2.5 min-w-0">
                <ShieldCheck className="w-5 h-5 text-brand shrink-0" />
                <div className="min-w-0">
                  <div className="text-sm font-bold text-ink truncate">
                    Sign in to Google as {data.email || emailInput}
                  </div>
                  <div className="text-xs text-muted">
                    Isolated workspace bot session · Automatically verifies and closes after sign-in
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Waiting for verification
                </span>
                <button
                  type="button"
                  onClick={handleCancel}
                  disabled={busy}
                  aria-label="Cancel Google sign-in"
                  className="rounded-lg p-1.5 text-muted hover:text-ink hover:bg-line/40 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="relative w-full h-[640px] max-h-[75vh] overflow-hidden bg-white">
              <iframe
                key={frameKey}
                title="Google Bot Sign-In"
                src={data.novnc_url}
                className="w-full border-0 -mt-[28px] h-[calc(100%+28px)]"
                allow="clipboard-read; clipboard-write"
              />
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-line px-5 py-2.5 bg-canvas text-xs text-muted">
              <span>Enter your password or pass 2FA inside the Google window above.</span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setFrameKey((k) => k + 1)}
                  className="font-semibold text-ink hover:underline cursor-pointer"
                >
                  Refresh view
                </button>
                <button
                  type="button"
                  onClick={handleCancel}
                  disabled={busy}
                  className="rounded-lg border border-line px-3 py-1 font-semibold text-ink hover:bg-line/40 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
