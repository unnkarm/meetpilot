const test = require('node:test');
const assert = require('node:assert/strict');
const {
  sanitizeGoogleMeetArgs,
  installGoogleMeetBrowserLaunch,
  installContinueAsGuestHandler,
} = require('./google_meet_browser.cjs');
const { verifyAssignedEmail } = require('./bot_auth_server.cjs');

test('sanitizeGoogleMeetArgs strips isolation, compositor, and incognito flags while preserving safe flags', () => {
  const input = [
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-blink-features=AutomationControlled',
    '--disable-gpu',
    '--disable-features=IsolateOrigins,site-per-process',
    '--disable-site-isolation-trials',
    '--in-process-gpu',
    '--disable-features=VizDisplayCompositor',
    '--disable-features=Translate,VizDisplayCompositor',
    '--incognito',
    '--lang=en-US',
    '--accept-lang=en-US,en',
  ];
  assert.deepEqual(sanitizeGoogleMeetArgs(input), [
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-blink-features=AutomationControlled',
    '--disable-gpu',
    '--in-process-gpu',
    '--disable-features=Translate',
    '--lang=en-US',
    '--accept-lang=en-US,en',
  ]);
});

test('installGoogleMeetBrowserLaunch loads and saves workspace session when MEETPILOT_BOT_PROFILE_DIR is set', async () => {
  const browserModule = { launchPersistentBrowser: async () => assert.fail('original stealth launch called') };
  const indexModule = {};
  Object.defineProperty(indexModule, 'launchPersistentBrowser', {
    enumerable: true,
    configurable: true,
    get: () => browserModule.launchPersistentBrowser,
  });

  const events = [];
  const fakePage = { id: 'page-1' };
  const fakeContext = {
    pages: () => [fakePage],
    close: async () => { events.push('close'); },
  };
  const chromium = {
    launchPersistentContext: async (dataDir, options) => {
      events.push({ launch: dataDir, args: options.args });
      return fakeContext;
    },
  };

  installGoogleMeetBrowserLaunch({
    browserModule,
    indexModule,
    chromium,
    defaultDataDir: '/tmp/default-profile',
    loadSessionLocal: (src, dst) => events.push({ load: [src, dst] }),
    saveSessionLocal: (dst, src) => events.push({ save: [dst, src] }),
    cleanStaleLocks: dir => events.push({ clean: dir }),
    profileDirProvider: () => '/meetpilot_bot_auth/vexa/workspaces/ws-1',
  });

  const result = await indexModule.launchPersistentBrowser({
    dataDir: '/tmp/ephemeral-1',
    args: ['--no-sandbox', '--incognito', '--disable-site-isolation-trials'],
  });
  await result.context.close();
  assert.deepEqual(events, [
    { load: ['/meetpilot_bot_auth/vexa/workspaces/ws-1', '/tmp/ephemeral-1'] },
    { clean: '/tmp/ephemeral-1' },
    { launch: '/tmp/ephemeral-1', args: ['--no-sandbox'] },
    'close',
    { save: ['/meetpilot_bot_auth/vexa/workspaces/ws-1', '/tmp/ephemeral-1'] },
  ]);
});

test('installContinueAsGuestHandler clicks Continue as guest before name input appears', async () => {
  let hasNameInput = false;
  let guestClicks = 0;

  const page = {
    mouse: { move: async () => {} },
    locator(selector) {
      if (selector.includes('Continue as guest')) {
        return {
          first: () => ({
            count: async () => (hasNameInput ? 0 : 1),
            boundingBox: async () => ({ x: 100, y: 200, width: 80, height: 30 }),
            click: async () => {
              guestClicks++;
              hasNameInput = true;
            },
          }),
        };
      }
      return { count: async () => (hasNameInput ? 1 : 0) };
    },
  };

  const joinModule = {
    async joinGoogleMeeting() {
      const deadline = Date.now() + 1000;
      while (!hasNameInput && Date.now() < deadline) {
        await new Promise(resolve => setTimeout(resolve, 10));
      }
      assert.equal(hasNameInput, true);
      return 'joined';
    },
  };

  installContinueAsGuestHandler({ joinModule, pollMs: 10 });
  const outcome = await joinModule.joinGoogleMeeting(page, 'https://meet.google.com/abc-defg-hij', 'Bot', {
    authenticated: false,
  });
  assert.equal(outcome, 'joined');
  assert.equal(guestClicks, 1);
});

test('verifyAssignedEmail checks that signed-in Google account matches assigned email', () => {
  assert.deepEqual(verifyAssignedEmail('Welcome Bot bot@example.com', 'bot@example.com'), {
    ok: true,
    found: 'bot@example.com',
  });
  assert.deepEqual(verifyAssignedEmail('Signed in as other@example.com', 'bot@example.com'), {
    ok: false,
    found: 'other@example.com',
  });
});
