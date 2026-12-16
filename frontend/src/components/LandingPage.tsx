import { ThemeToggle } from './ThemeToggle';
import { LegalLinks } from './LegalLinks';
import { useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  CheckSquare,
  CheckSquare2,
  BookOpen,
  Video,
  FileText,
  Mic,
  Bot,
  Rocket,
  Menu,
  X,
  ChevronRight,
  Quote,
  Users,
  ShieldCheck,
} from 'lucide-react';
import { HuddleUpLogo } from './Logo';

interface Props {
  signedIn: boolean;
  onLaunch: () => void;
  onSignIn: () => void;
  onSignUp: () => void;
  onGuide: () => void;
  onPricing?: () => void;
}

export function LandingPage(p: Props) {
  const [menu, setMenu] = useState(false);

  const workflowSteps = [
    { title: 'Capture', detail: 'Join live calls or drop in Zoom, Meet, or Discord audio.', icon: Mic },
    { title: 'Diarize', detail: 'Separate speakers and timestamp every decision.', icon: Bot },
    { title: 'Decide & Assign', detail: 'Extract summaries, owners, and Kanban actions.', icon: CheckSquare },
    { title: 'Broadcast', detail: 'Share read-only recaps and sync team knowledge.', icon: Rocket },
  ];

  return (
    <div className="mp-landing">
      <header className="mp-public-header">
        <a href="#" aria-label="huddleup home">
          <HuddleUpLogo className="h-8" />
        </a>
        <nav className={menu ? 'is-open' : ''} aria-label="Main navigation">
          <a href="#product" onClick={() => setMenu(false)}>
            Product
          </a>
          <a href="#workflow" onClick={() => setMenu(false)}>
            How it works
          </a>
          {p.onPricing && (
            <button
              onClick={() => {
                p.onPricing?.();
                setMenu(false);
              }}
            >
              Pricing
            </button>
          )}
          <button
            onClick={() => {
              p.onGuide();
              setMenu(false);
            }}
          >
            Product guide
          </button>
        </nav>
        <div className="flex items-center gap-3">
          <ThemeToggle />
          <button className="mp-public-signin" onClick={p.signedIn ? p.onLaunch : p.onSignIn}>
            {p.signedIn ? 'Open workspace' : 'Sign in'}
          </button>
          <button
            className="mp-button mp-hero-cta-coral mp-public-start rounded-full"
            onClick={p.signedIn ? p.onLaunch : p.onSignUp}
          >
            Get started <ArrowUpRight size={14} />
          </button>
          <button
            className="mp-mobile-menu mp-icon-button"
            onClick={() => setMenu(!menu)}
            aria-label="Toggle navigation"
            aria-expanded={menu}
          >
            {menu ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
      </header>

      <main>
        {/* Split Editorial Hero (huddleup aesthetic) */}
        <section className="mp-split-hero">
          <div className="mp-split-hero-copy">
            <div>
              <span className="mp-public-kicker">
                <span />
                Meeting intelligence for fast-moving teams
              </span>
              <h1>
                Stop losing
                <em>decisions after the call.</em>
              </h1>
              <p>
                Drop in a Zoom, Meet, or Discord recording—or invite the live assistant. Get timestamped
                summaries, consensus decisions, and a live Kanban board searchable by AI.
              </p>
              <div className="mp-hero-actions">
                <button
                  className="mp-button mp-hero-cta-coral"
                  onClick={p.signedIn ? p.onLaunch : p.onSignUp}
                >
                  {p.signedIn ? 'Open workspace' : 'Create your workspace'} <ArrowRight size={16} />
                </button>
                <a className="mp-button mp-button-secondary" href="#product">
                  Explore the product
                </a>
              </div>
              <div className="mp-hero-checks">
                <span>
                  <Check size={14} /> Live calls &amp; uploads
                </span>
                <span>
                  <Check size={14} /> Answers with sources
                </span>
                <span>
                  <Check size={14} /> Read-only share links
                </span>
              </div>
            </div>
          </div>

          <div className="mp-split-hero-media">
            <img
              src="https://images.unsplash.com/photo-1521737604893-d14cc237f11d?auto=format&fit=crop&w=1600&q=88"
              alt="Team collaborating in a meeting"
            />
            <div className="mp-split-hero-scrim" aria-hidden="true" />
          </div>
        </section>

        {/* 4-Step Animated Workflow */}
        <section id="workflow" className="mp-workflow-band">
          <div className="text-center max-w-3xl mx-auto space-y-3">
            <p className="mp-eyebrow">From conversation to follow-through</p>
            <h2 className="text-3xl sm:text-5xl font-editorial font-normal text-ink tracking-tight">
              Meetings shouldn&apos;t disappear after they end.
            </h2>
            <p className="text-sm sm:text-base text-muted">
              Turn transient verbal chatter into permanent team memory and structured execution in four steps.
            </p>
          </div>

          <div className="mp-workflow-steps">
            <div
              className="workflow-line absolute left-[12.5%] right-[12.5%] top-10 hidden sm:block"
              aria-hidden="true"
            />
            {workflowSteps.map((step, idx) => {
              const Icon = step.icon;
              return (
                <div key={step.title} className="mp-workflow-step">
                  <div className="workflow-node mp-workflow-circle">
                    <Icon size={26} strokeWidth={1.7} />
                    <span className="mp-workflow-badge">0{idx + 1}</span>
                  </div>
                  <h3>{step.title}</h3>
                  <p>{step.detail}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* Product Pillars */}
        <section id="product" className="mp-public-section">
          <div className="mp-section-heading">
            <p className="mp-eyebrow">Built around the conversation</p>
            <h2>
              Everything your team needs
              <br />
              after &ldquo;let&apos;s follow up.&rdquo;
            </h2>
            <p>Capture what was said, understand what matters and find it when you need it.</p>
          </div>
          <div className="mp-feature-grid">
            {[
              {
                icon: Mic,
                number: '01',
                title: 'Capture the full context',
                body: 'Join live meetings or upload audio. Review speaker-labelled transcripts and jump back to the original moment.',
              },
              {
                icon: CheckSquare2,
                number: '02',
                title: 'Make the next step clear',
                body: 'Review summaries, decisions and action items together. Assign owners, track Kanban progress, and share read-only links.',
              },
              {
                icon: BookOpen,
                number: '03',
                title: 'Build a shared memory',
                body: 'Ask questions across meetings and company documents. Follow citations back to the supporting source.',
              },
            ].map((f) => (
              <article key={f.number}>
                <div className="mp-feature-top">
                  <f.icon size={23} />
                  <span>{f.number}</span>
                </div>
                <h3>{f.title}</h3>
                <p>{f.body}</p>
              </article>
            ))}
          </div>
        </section>

        {/* Illustrative Product Preview */}
        <section className="mp-workflow-section">
          <div>
            <p className="mp-eyebrow">Evidence-first meeting notes</p>
            <h2>
              A practical workflow.
              <br />A quieter workday.
            </h2>
            <p>
              No more searching through recordings to remember who agreed to what. Every summary claim,
              decision, and action item links straight back to the spoken evidence.
            </p>
            <button className="mp-text-button" onClick={p.onGuide}>
              Read the product guide <ArrowRight size={16} />
            </button>
          </div>

          <div className="mp-product-preview" aria-label="Illustrative meeting summary preview">
            <div className="mp-preview-top">
              <span>
                <span className="mp-preview-dot" />
                Product review
              </span>
              <span className="mp-status mp-status-success">
                <span />
                Ready
              </span>
            </div>
            <div className="mp-preview-meta">
              <Video size={14} />
              Example meeting · 24 min · 4 participants
            </div>
            <div className="mp-preview-tabs">
              <span className="is-active">Summary</span>
              <span>Transcript</span>
              <span>Actions</span>
            </div>
            <div className="mp-preview-content">
              <p className="mp-eyebrow">Key decision</p>
              <h3>A focused launch, with a clear owner.</h3>
              <p>The team agreed to prioritize the core onboarding flow and review the launch checklist on Friday.</p>
              <div className="mp-preview-quote">
                <Quote size={16} />
                <div>
                  &ldquo;Let&rsquo;s finish onboarding before expanding the release.&rdquo;
                  <small>
                    Alex · 08:42 <ArrowUpRight size={12} />
                  </small>
                </div>
              </div>
              <div className="mp-preview-task">
                <span className="mp-task-checkbox" />
                <div>
                  <strong>Review the launch checklist</strong>
                  <small>Sam · Friday</small>
                </div>
                <span className="mp-preview-task-tag">To do</span>
              </div>
            </div>
            <div className="mp-preview-bottom">
              <FileText size={14} />
              An illustrative preview. Your workspace starts with your meetings.
            </div>
          </div>
        </section>

        {/* Team Workspace Permissions */}
        <section className="mp-team-section">
          <div className="mp-team-icon">
            <Users size={28} />
          </div>
          <div>
            <p className="mp-eyebrow">Your team&apos;s workspace</p>
            <h2>Shared context. Clear permissions.</h2>
            <p>
              Managers control workspace documents, integrations, billing, and membership. Teammates can review
              workspace meetings, use company knowledge, and update their assigned actions.
            </p>
          </div>
          <div className="mp-permission-note">
            <ShieldCheck size={20} />
            <span>
              Join by invite link or approval code.
              <br />
              Keep workspace data isolated.
            </span>
          </div>
        </section>

        {/* Final CTA */}
        <section className="mp-public-cta">
          <div>
            <p className="mp-eyebrow">Make the next meeting count</p>
            <h2>
              Give good conversations
              <br />
              somewhere to go.
            </h2>
          </div>
          <button
            className="mp-button mp-hero-cta-coral"
            onClick={p.signedIn ? p.onLaunch : p.onSignUp}
          >
            Get started with huddleup <ArrowRight size={18} />
          </button>
        </section>
      </main>

      <footer className="mp-public-footer">
        <div>
          <HuddleUpLogo className="h-7" />
          <p>Conversations into progress.</p>
        </div>
        <nav aria-label="Footer">
          {p.onPricing && <button onClick={p.onPricing}>Pricing</button>}
          <button onClick={p.onGuide}>Product guide</button>
          <button onClick={p.signedIn ? p.onLaunch : p.onSignIn}>
            Workspace <ChevronRight size={14} />
          </button>
        </nav>
        <LegalLinks />
        <small>© {new Date().getFullYear()} huddleup</small>
      </footer>
    </div>
  );
}
