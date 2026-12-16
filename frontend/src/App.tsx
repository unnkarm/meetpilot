import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useAuth, useUser } from '@clerk/clerk-react';
import { LandingPage } from './components/LandingPage';
import { ProductInfoDialog } from './components/ProductInfoDialog';
import { AuthModal } from './components/AuthModal';
const AppWorkspace = lazy(() => import('./components/AppWorkspace').then(module => ({ default: module.AppWorkspace })));
import { IntegrationCallback } from './components/IntegrationCallback';
import { ProtectedRoute } from './components/ProtectedRoute';
import { LegalPage } from './components/LegalPage';
import { SharedMeetingView } from './components/SharedMeetingView';
import { PricingModal } from './components/PricingModal';
import { legalDocuments } from './utils/legal';
import { joinWorkspaceByCodeApi } from './services/api';

const PENDING_INVITE_KEY = 'huddleup_pending_invite_code';

export default function App() {
  const { isSignedIn } = useUser();
  const { getToken } = useAuth();
  const [path, setPath] = useState(window.location.pathname.toLowerCase().replace(/\/$/, '') || '/');
  const [rawPath, setRawPath] = useState(window.location.pathname.replace(/\/$/, '') || '/');
  const [view, setView] = useState<'landing' | 'app'>('landing');
  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [pricingOpen, setPricingOpen] = useState(false);
  const [info, setInfo] = useState<'guide' | null>(null);
  const callbackProvider = path.match(/^\/oauth\/(google|zoom)\/callback$/)?.[1] as 'google' | 'zoom' | undefined;
  const shareToken = rawPath.match(/^\/share\/([^/]+)$/)?.[1];
  const joinInviteCode = rawPath.match(/^\/join\/([^/]+)$/)?.[1];
  const legalDocument = legalDocuments.find(doc => path === `/${doc.id}`)?.id;
  const previousSignedIn = useRef<boolean | undefined>(undefined);
  const closeInfo = useCallback(() => setInfo(null), []);

  useEffect(() => {
    function route() {
      const current = window.location.pathname;
      const lower = current.toLowerCase();
      setRawPath(current.replace(/\/$/, '') || '/');
      setPath(lower.replace(/\/$/, '') || '/');
      if (/sign-up|signup|register/.test(lower)) { setAuthMode('signup'); setAuthOpen(true); }
      else if (/sign-in|signin|login/.test(lower)) { setAuthMode('signin'); setAuthOpen(true); }
      else if (/^\/(app|workspace|dashboard)(\/|$)/.test(lower)) setView('app');
      else setView('landing');
    }
    route(); window.addEventListener('popstate', route);
    return () => window.removeEventListener('popstate', route);
  }, []);

  useEffect(() => {
    if (joinInviteCode) {
      sessionStorage.setItem(PENDING_INVITE_KEY, joinInviteCode);
      if (!isSignedIn) {
        setAuthMode('signup');
        setAuthOpen(true);
      }
    }
  }, [joinInviteCode, isSignedIn]);

  useEffect(() => {
    const pendingCode = sessionStorage.getItem(PENDING_INVITE_KEY);
    if (isSignedIn && pendingCode) {
      sessionStorage.removeItem(PENDING_INVITE_KEY);
      joinWorkspaceByCodeApi(pendingCode, getToken)
        .then(ws => {
          setAuthOpen(false);
          setView('app');
          setPath('/app');
          window.history.replaceState({}, '', `/app?workspace_id=${ws.id}`);
        })
        .catch(() => {
          setAuthOpen(false);
          setView('app');
          setPath('/app');
          window.history.replaceState({}, '', '/app');
        });
      return;
    }

    // A new sign-in opens the workspace; returning home remains possible afterwards.
    if (!callbackProvider && !legalDocument && !shareToken && isSignedIn && !previousSignedIn.current) {
      setAuthOpen(false); setView('app'); setPath('/app'); window.history.replaceState({}, '', '/app');
    }
    if (!legalDocument && !shareToken && isSignedIn === false && previousSignedIn.current) {
      setView('landing'); setPath('/'); window.history.replaceState({}, '', '/');
    }
    previousSignedIn.current = isSignedIn;
  }, [isSignedIn, callbackProvider, legalDocument, shareToken, getToken]);

  const launch = () => {
    setInfo(null);
    if (!isSignedIn) { setAuthMode('signin'); setAuthOpen(true); return; }
    setView('app'); setPath('/app'); window.history.pushState({}, '', '/app'); window.scrollTo(0, 0);
  };

  if (shareToken) {
    return (
      <SharedMeetingView
        shareToken={shareToken}
        onBackHome={() => {
          setRawPath('/');
          setPath('/');
          setView('landing');
          window.history.pushState({}, '', '/');
        }}
      />
    );
  }
  if (legalDocument) return <LegalPage document={legalDocument} />;
  if (callbackProvider) return <ProtectedRoute><IntegrationCallback provider={callbackProvider} /></ProtectedRoute>;
  if (view === 'app') return <ProtectedRoute><Suspense fallback={<div role="status" className="mp-empty min-h-screen">Loading workspace…</div>}><AppWorkspace onBackToLanding={() => { setView('landing'); setPath('/'); window.history.pushState({}, '', '/'); window.scrollTo(0, 0); }} /></Suspense></ProtectedRoute>;
  return (
    <>
      <LandingPage
        signedIn={!!isSignedIn}
        onLaunch={launch}
        onSignIn={() => { setAuthMode('signin'); setAuthOpen(true); }}
        onSignUp={() => { setAuthMode('signup'); setAuthOpen(true); }}
        onGuide={() => setInfo('guide')}
        onPricing={() => setPricingOpen(true)}
      />
      <AuthModal isOpen={authOpen} onClose={() => setAuthOpen(false)} initialMode={authMode} />
      <ProductInfoDialog mode={info} onClose={closeInfo} onLaunch={launch} />
      <PricingModal
        isOpen={pricingOpen}
        onClose={() => setPricingOpen(false)}
        onOpenGetStarted={() => {
          if (isSignedIn) launch();
          else { setAuthMode('signup'); setAuthOpen(true); }
        }}
      />
    </>
  );
}
