/* Launch Google Meet bots without StealthPlugin/isolation flags and load workspace Google sessions. */
const { createRequire } = require('node:module');

const STRIPPED_ARGS = new Set(['--disable-site-isolation-trials', '--incognito']);
const STRIPPED_FEATURES = new Set(['IsolateOrigins', 'site-per-process', 'VizDisplayCompositor']);
const CONTINUE_AS_GUEST_SELECTOR =
  'button:has-text("Continue as guest"):visible, [role="button"]:has-text("Continue as guest"):visible';
const NAME_INPUT_SELECTOR =
  'input[jsname][type="text"]:visible, input[type="text"]:not([aria-hidden="true"]):visible, input[aria-label="Your name"]:visible';

function sanitizeGoogleMeetArgs(args = []) {
  const out = [];
  for (const arg of args) {
    if (STRIPPED_ARGS.has(arg)) continue;
    if (arg.startsWith('--disable-features=')) {
      const kept = arg
        .slice('--disable-features='.length)
        .split(',')
        .map(part => part.trim())
        .filter(part => part && !STRIPPED_FEATURES.has(part));
      if (kept.length > 0) out.push(`--disable-features=${kept.join(',')}`);
      continue;
    }
    out.push(arg);
  }
  return out;
}

function installGoogleMeetBrowserLaunch({
  browserModule,
  indexModule,
  chromium,
  defaultDataDir,
  loadSessionLocal,
  saveSessionLocal,
  cleanStaleLocks,
  profileDirProvider = () => process.env.MEETPILOT_BOT_PROFILE_DIR || '',
}) {
  if (!browserModule || typeof browserModule.launchPersistentBrowser !== 'function') return;
  if (browserModule.launchPersistentBrowser.__meetpilotCleanLaunch) return;

  const cleanLaunch = async function launchPersistentBrowser(opts = {}) {
    const dataDir = opts.dataDir ?? defaultDataDir;
    const locale = opts.locale ?? ((process.env.BOT_UI_LOCALE || '').trim() || 'en-US');
    const profileDir = profileDirProvider();
    if (profileDir && typeof loadSessionLocal === 'function') {
      loadSessionLocal(profileDir, dataDir);
      if (typeof cleanStaleLocks === 'function') cleanStaleLocks(dataDir);
      console.log('[meetpilot] loaded workspace Google session into Chromium profile');
    }
    const context = await chromium.launchPersistentContext(dataDir, {
      headless: opts.headless ?? false,
      ignoreDefaultArgs: ['--enable-automation'],
      args: sanitizeGoogleMeetArgs(opts.args),
      viewport: null,
      locale,
    });
    if (profileDir && typeof saveSessionLocal === 'function' && typeof context.close === 'function') {
      const origClose = context.close.bind(context);
      let saved = false;
      context.close = async function closeWithSessionSave(...closeArgs) {
        const out = await origClose(...closeArgs);
        if (!saved) {
          saved = true;
          try { saveSessionLocal(profileDir, dataDir); } catch {}
        }
        return out;
      };
    }
    const pages = context.pages();
    const page = pages.length > 0 ? pages[0] : await context.newPage();
    console.log('[meetpilot] launched clean Google Meet browser context');
    return { context, page };
  };
  cleanLaunch.__meetpilotCleanLaunch = true;
  browserModule.launchPersistentBrowser = cleanLaunch;

  if (indexModule) {
    Object.defineProperty(indexModule, 'launchPersistentBrowser', {
      enumerable: true,
      configurable: true,
      get: () => cleanLaunch,
    });
  }
}

async function advanceContinueAsGuest(page, isActive, pollMs = 500) {
  while (isActive()) {
    try {
      if ((await page.locator(NAME_INPUT_SELECTOR).count()) > 0) return;
      const guestBtn = page.locator(CONTINUE_AS_GUEST_SELECTOR).first();
      if ((await guestBtn.count()) > 0) {
        const box = await guestBtn.boundingBox().catch(() => null);
        if (box && page.mouse) {
          await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 6 });
        }
        await guestBtn.click();
        console.log('[meetpilot] clicked Google Meet "Continue as guest"');
        await new Promise(resolve => setTimeout(resolve, 1500));
        continue;
      }
    } catch {}
    await new Promise(resolve => setTimeout(resolve, pollMs));
  }
}

function installContinueAsGuestHandler({ joinModule, pollMs = 500 }) {
  if (!joinModule || typeof joinModule.joinGoogleMeeting !== 'function') return;
  if (joinModule.joinGoogleMeeting.__meetpilotGuestHandler) return;

  const original = joinModule.joinGoogleMeeting;
  const wrapped = async function joinGoogleMeeting(page, meetingUrl, botName, botConfig) {
    if (botConfig && botConfig.authenticated) {
      return original.call(this, page, meetingUrl, botName, botConfig);
    }
    let active = true;
    const watcher = advanceContinueAsGuest(page, () => active, pollMs);
    try {
      return await original.call(this, page, meetingUrl, botName, botConfig);
    } finally {
      active = false;
      await watcher.catch(() => {});
    }
  };
  wrapped.__meetpilotGuestHandler = true;
  joinModule.joinGoogleMeeting = wrapped;
}

module.exports = {
  sanitizeGoogleMeetArgs,
  installGoogleMeetBrowserLaunch,
  installContinueAsGuestHandler,
};

if (process.env.VEXA_BOT_CONFIG) {
  let platform = '';
  try {
    platform = JSON.parse(process.env.VEXA_BOT_CONFIG).platform || '';
  } catch {}
  if (platform === 'google_meet') {
    const browserRequire = createRequire('/app/core/meetings/modules/remote-browser/package.json');
    const playwright = browserRequire('playwright');
    const sessionStore = browserRequire('./dist/session-store.js');
    const browserModule = browserRequire('./dist/browser.js');
    const indexModule = browserRequire('./dist/index.js');
    installGoogleMeetBrowserLaunch({
      browserModule,
      indexModule,
      chromium: playwright.chromium,
      defaultDataDir: sessionStore.BROWSER_DATA_DIR,
      loadSessionLocal: sessionStore.loadSessionLocal,
      saveSessionLocal: sessionStore.saveSessionLocal,
      cleanStaleLocks: sessionStore.cleanStaleLocks,
    });

    const joinRequire = createRequire('/app/core/meetings/modules/join/package.json');
    const joinModule = joinRequire('./dist/googlemeet/join.js');
    installContinueAsGuestHandler({ joinModule });
  }
}
