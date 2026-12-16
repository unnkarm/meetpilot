/* Local Vexa login & per-workspace Google profile service (private Docker network only). */
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { createRequire } = require('node:module');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;

const AUTH_ROOT = process.env.BOT_AUTH_DIR || '/meetpilot_bot_auth';
const PORT = Number(process.env.BOT_AUTH_PORT || 8099);

function readAdminToken() {
  if (process.env.ADMIN_API_TOKEN) return process.env.ADMIN_API_TOKEN;
  try {
    const raw = fs.readFileSync('/run/meetpilot-vexa.env', 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const idx = line.indexOf('=');
      if (idx > 0 && line.slice(0, idx).trim() === 'ADMIN_API_TOKEN') {
        return line.slice(idx + 1).trim();
      }
    }
  } catch {}
  return '';
}

function authorized(req, expected) {
  const provided = String(req.headers['x-admin-api-key'] || '');
  if (!expected || !provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function workspaceDir(workspaceId) {
  if (!UUID_RE.test(String(workspaceId || ''))) return null;
  return path.join(AUTH_ROOT, 'vexa', 'workspaces', String(workspaceId).toLowerCase());
}

function readStatus(workspaceId) {
  const dir = workspaceDir(workspaceId);
  if (!dir) return null;
  const statusPath = path.join(dir, 'status.json');
  const hasCookies = fs.existsSync(path.join(dir, 'Default', 'Cookies'));
  let stored = {};
  try {
    stored = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
  } catch {}
  return {
    workspace_id: workspaceId,
    state: stored.state || (hasCookies ? 'connected' : 'idle'),
    email: stored.email || null,
    detail: stored.detail || null,
    connected_at: stored.connected_at || null,
    has_profile: hasCookies,
  };
}

function writeStatus(workspaceId, payload) {
  const dir = workspaceDir(workspaceId);
  if (!dir) return;
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'status.json'),
    JSON.stringify({ ...payload, updated_at: new Date().toISOString() }, null, 2),
    'utf8'
  );
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > 32768) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {});
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function verifyAssignedEmail(observedText, expectedEmail) {
  const matches = (observedText || '').match(EMAIL_RE) || [];
  const unique = [...new Set(matches.map(m => m.toLowerCase()))];
  if (unique.length === 0) return { ok: true, found: null };
  const target = expectedEmail.trim().toLowerCase();
  if (unique.includes(target)) return { ok: true, found: target };
  return { ok: false, found: unique[0] };
}

let activeLogin = null;

async function closeActiveLogin() {
  if (!activeLogin) return;
  const current = activeLogin;
  activeLogin = null;
  current.cancelled = true;
  try {
    if (current.context) await current.context.close();
  } catch {}
  try {
    if (current.tempDir && fs.existsSync(current.tempDir)) {
      fs.rmSync(current.tempDir, { recursive: true, force: true });
    }
  } catch {}
}

async function runLoginSession(workspaceId, email, deps) {
  const { chromium, getBrowserSessionArgs, validateLoggedIn, saveSessionLocal, loadSessionLocal, cleanStaleLocks } = deps;
  const wsDir = workspaceDir(workspaceId);
  const tempDir = fs.mkdtempSync('/tmp/meetpilot-bot-login-');
  const session = { workspaceId, email, tempDir, context: null, cancelled: false };
  activeLogin = session;

  writeStatus(workspaceId, {
    state: 'pending',
    email,
    detail: 'Sign in with Google in the local VNC window, then wait a moment for verification.',
    connected_at: null,
  });

  try {
    if (fs.existsSync(path.join(wsDir, 'Default', 'Cookies'))) {
      loadSessionLocal(wsDir, tempDir);
    }
    cleanStaleLocks(tempDir);
    const context = await chromium.launchPersistentContext(tempDir, {
      headless: false,
      ignoreDefaultArgs: ['--enable-automation'],
      args: getBrowserSessionArgs(),
      viewport: null,
      locale: 'en-US',
    });
    session.context = context;
    const page = context.pages()[0] || (await context.newPage());
    const loginUrl =
      `https://accounts.google.com/ServiceLogin?Email=${encodeURIComponent(email)}` +
      `&continue=${encodeURIComponent('https://myaccount.google.com/')}`;
    await page.goto(loginUrl, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});

    const onAuthPage = u => !u || /about:blank|\/signin|\/login|accounts\.google\.com/i.test(u);
    const deadline = Date.now() + 300000;
    let verified = null;
    while (Date.now() < deadline && !session.cancelled) {
      await page.waitForTimeout(2000);
      if (session.cancelled) break;
      let url = '';
      try { url = page.url(); } catch {}
      if (onAuthPage(url)) continue;

      const status = await validateLoggedIn(page, 'google');
      if (!status.loggedIn) continue;

      const bodyText = await page.evaluate(() => document.body?.innerText || '').catch(() => '');
      const attrEmails = await page
        .evaluate(() =>
          Array.from(document.querySelectorAll('[aria-label*="@"], [data-email]'))
            .map(el => `${el.getAttribute('aria-label') || ''} ${el.getAttribute('data-email') || ''}`)
            .join(' ')
        )
        .catch(() => '');
      const check = verifyAssignedEmail(`${attrEmails} ${bodyText}`, email);
      if (!check.ok) {
        writeStatus(workspaceId, {
          state: 'failed',
          email,
          detail: `Signed in as ${check.found} instead of assigned email ${email}. Please sign in with ${email}.`,
          connected_at: null,
        });
        verified = false;
        break;
      }
      verified = true;
      break;
    }

    if (session.cancelled) return;
    if (verified) {
      await context.close().catch(() => {});
      session.context = null;
      saveSessionLocal(wsDir, tempDir);
      writeStatus(workspaceId, {
        state: 'connected',
        email,
        detail: `Connected as ${email}`,
        connected_at: new Date().toISOString(),
      });
    } else if (verified === null) {
      writeStatus(workspaceId, {
        state: 'failed',
        email,
        detail: 'Google sign-in timed out after 5 minutes. Try again.',
        connected_at: null,
      });
    }
  } catch (err) {
    if (!session.cancelled) {
      writeStatus(workspaceId, {
        state: 'failed',
        email,
        detail: `Google sign-in failed: ${err && err.message ? err.message : String(err)}`,
        connected_at: null,
      });
    }
  } finally {
    if (activeLogin === session) activeLogin = null;
    try { if (session.context) await session.context.close(); } catch {}
    try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {}
  }
}

function createServer(deps) {
  const adminToken = deps.adminToken ?? readAdminToken();
  return http.createServer(async (req, res) => {
    if (!authorized(req, adminToken)) {
      return sendJson(res, 401, { detail: 'Unauthorized' });
    }
    const url = new URL(req.url || '/', 'http://localhost');
    if (req.method === 'GET' && url.pathname === '/login/status') {
      const workspaceId = url.searchParams.get('workspace_id') || '';
      const status = readStatus(workspaceId);
      if (!status) return sendJson(res, 422, { detail: 'Invalid workspace_id' });
      if (status.state === 'pending' && (!activeLogin || activeLogin.workspaceId !== workspaceId)) {
        status.state = status.has_profile ? 'connected' : 'idle';
      }
      return sendJson(res, 200, status);
    }
    if (req.method === 'POST' && url.pathname === '/login/start') {
      let body;
      try { body = await readBody(req); } catch (err) { return sendJson(res, 400, { detail: err.message }); }
      const workspaceId = String(body.workspace_id || '').trim();
      const email = String(body.email || '').trim();
      if (!workspaceDir(workspaceId) || !email || !email.includes('@')) {
        return sendJson(res, 422, { detail: 'Valid workspace_id and email are required' });
      }
      await closeActiveLogin();
      void runLoginSession(workspaceId, email, deps);
      return sendJson(res, 202, {
        workspace_id: workspaceId,
        state: 'pending',
        email,
        detail: 'Google sign-in browser opened on VNC (:6080).',
      });
    }
    if (req.method === 'POST' && url.pathname === '/login/cancel') {
      let body;
      try { body = await readBody(req); } catch (err) { return sendJson(res, 400, { detail: err.message }); }
      const workspaceId = String(body.workspace_id || '').trim();
      if (!workspaceDir(workspaceId)) return sendJson(res, 422, { detail: 'Invalid workspace_id' });
      if (activeLogin && activeLogin.workspaceId === workspaceId) {
        await closeActiveLogin();
      }
      const prev = readStatus(workspaceId);
      writeStatus(workspaceId, {
        state: prev?.has_profile ? 'connected' : 'idle',
        email: prev?.email || null,
        detail: 'Sign-in cancelled.',
        connected_at: prev?.connected_at || null,
      });
      return sendJson(res, 200, readStatus(workspaceId));
    }
    if (req.method === 'DELETE' && url.pathname === '/session') {
      const workspaceId = url.searchParams.get('workspace_id') || '';
      const dir = workspaceDir(workspaceId);
      if (!dir) return sendJson(res, 422, { detail: 'Invalid workspace_id' });
      if (activeLogin && activeLogin.workspaceId === workspaceId) {
        await closeActiveLogin();
      }
      try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
      return sendJson(res, 200, { workspace_id: workspaceId, state: 'idle', has_profile: false });
    }
    return sendJson(res, 404, { detail: 'Not found' });
  });
}

module.exports = { verifyAssignedEmail, createServer };

if (require.main === module) {
  const browserRequire = createRequire('/app/core/meetings/modules/remote-browser/package.json');
  const playwright = browserRequire('playwright');
  const { getBrowserSessionArgs, validateLoggedIn, saveSessionLocal, loadSessionLocal, cleanStaleLocks } =
    browserRequire('./dist/index.js');
  const server = createServer({
    chromium: playwright.chromium,
    getBrowserSessionArgs,
    validateLoggedIn,
    saveSessionLocal,
    loadSessionLocal,
    cleanStaleLocks,
  });
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[meetpilot] bot auth server listening on :${PORT}`);
  });
}
