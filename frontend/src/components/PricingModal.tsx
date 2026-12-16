import React, { useState } from 'react';
import { X, Check, Sparkles, ArrowRight, Loader2 } from 'lucide-react';
import { createBillingCheckoutApi } from '../services/api';

interface PricingModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenGetStarted: () => void;
  workspaceId?: string | null;
  getToken?: () => Promise<string | null>;
}

export const PricingModal: React.FC<PricingModalProps> = ({
  isOpen,
  onClose,
  onOpenGetStarted,
  workspaceId,
  getToken,
}) => {
  const [annualBilling, setAnnualBilling] = useState(true);
  const [loadingTier, setLoadingTier] = useState<'startup' | 'pro' | null>(null);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handlePlanSelect = async (tier: 'free' | 'startup' | 'pro') => {
    setCheckoutError(null);
    if (tier === 'free' || !workspaceId || !getToken) {
      onClose();
      onOpenGetStarted();
      return;
    }

    setLoadingTier(tier);
    try {
      const { checkout_url } = await createBillingCheckoutApi(
        workspaceId,
        tier,
        annualBilling ? 'annual' : 'monthly',
        getToken
      );
      window.location.href = checkout_url;
    } catch (err: any) {
      setCheckoutError(err?.message || 'Unable to start Stripe checkout.');
    } finally {
      setLoadingTier(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-fadeIn">
      <div className="relative w-full max-w-5xl rounded-2xl bg-surface border border-line p-6 sm:p-8 shadow-2xl text-ink max-h-[90vh] overflow-y-auto">
        <button
          onClick={onClose}
          aria-label="Close pricing"
          className="absolute top-4 right-4 p-2 rounded-full text-muted hover:text-ink hover:bg-canvas transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Modal Header */}
        <div className="text-center space-y-3 mb-8">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-canvas border border-line text-muted text-xs font-semibold uppercase tracking-wider">
            <Sparkles className="w-3.5 h-3.5 text-brand" />
            <span>Flat Workspace Pricing · Zero Per-Seat Tax</span>
          </div>

          <h3 className="text-3xl sm:text-4xl font-semibold text-ink">
            Built for Small Startups & Builder Clubs
          </h3>

          <p className="text-xs sm:text-sm text-muted max-w-lg mx-auto">
            Pay per workspace, not per teammate. Start on our Free Club plan with a preloaded sample workspace in seconds.
          </p>

          {/* Billing Switch */}
          <div className="flex items-center justify-center gap-3 pt-2">
            <span className={`text-xs font-semibold ${!annualBilling ? 'text-ink' : 'text-muted'}`}>Monthly</span>
            <button
              type="button"
              onClick={() => setAnnualBilling(!annualBilling)}
              aria-label="Toggle annual billing"
              className="w-12 h-6 rounded-full bg-line border border-line p-1 flex items-center transition-colors cursor-pointer"
            >
              <div className={`w-4 h-4 rounded-full bg-brand transition-transform ${annualBilling ? 'translate-x-6' : 'translate-x-0'}`} />
            </button>
            <span className={`text-xs font-semibold flex items-center gap-1.5 ${annualBilling ? 'text-ink' : 'text-muted'}`}>
              Annual <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-brand/10 text-brand border border-brand/20">Save 20%</span>
            </span>
          </div>
          {checkoutError && (
            <p role="alert" className="text-xs text-rose-600 font-medium pt-1">{checkoutError}</p>
          )}
        </div>

        {/* Pricing Cards Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {/* Free / Club Plan */}
          <div className="p-6 rounded-2xl bg-canvas border border-line flex flex-col justify-between space-y-6">
            <div className="space-y-4">
              <div className="text-sm font-bold uppercase tracking-wider text-muted">Free / Club</div>
              <div className="flex items-baseline gap-1">
                <span className="text-4xl font-semibold text-ink">$0</span>
                <span className="text-xs text-muted">/ workspace / mo</span>
              </div>
              <p className="text-xs text-muted">Perfect for student clubs, capstone teams, and indie hackers.</p>

              <ul className="space-y-2.5 text-xs text-muted pt-2 border-t border-line">
                <li className="flex items-center gap-2"><Check className="w-4 h-4 text-brand shrink-0" /><span>180 meeting minutes / mo</span></li>
                <li className="flex items-center gap-2"><Check className="w-4 h-4 text-emerald-500 shrink-0" /><span>Up to 5 team members included</span></li>
                <li className="flex items-center gap-2"><Check className="w-4 h-4 text-emerald-500 shrink-0" /><span>AI summaries, tasks & decisions</span></li>
                <li className="flex items-center gap-2"><Check className="w-4 h-4 text-emerald-500 shrink-0" /><span>30-day searchable meeting history</span></li>
              </ul>
            </div>

            <button
              onClick={() => void handlePlanSelect('free')}
              className="w-full py-2.5 rounded-full bg-surface hover:bg-line border border-line font-semibold text-xs text-ink transition-colors cursor-pointer"
            >
              Start Free Workspace
            </button>
          </div>

          {/* Startup Plan (Highlighted) */}
          <div className="p-6 rounded-2xl bg-surface border-2 border-brand shadow-xl flex flex-col justify-between space-y-6 relative">
            <div className="absolute -top-3 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-brand text-on-brand font-bold text-[10px] tracking-wider uppercase">
              Most Popular
            </div>

            <div className="space-y-4">
              <div className="text-sm font-bold uppercase tracking-wider text-brand">Startup</div>
              <div className="flex items-baseline gap-1">
                <span className="text-4xl font-semibold text-ink">
                  ${annualBilling ? '19' : '24'}
                </span>
                <span className="text-xs text-muted">/ workspace / mo</span>
              </div>
              <p className="text-xs text-muted">For small product & dev teams replacing scattered notes.</p>

              <ul className="space-y-2.5 text-xs text-ink pt-2 border-t border-line">
                <li className="flex items-center gap-2"><Check className="w-4 h-4 text-brand shrink-0" /><span>1,800 meeting minutes / mo</span></li>
                <li className="flex items-center gap-2"><Check className="w-4 h-4 text-emerald-500 shrink-0" /><span>Up to 15 teammates included</span></li>
                <li className="flex items-center gap-2"><Check className="w-4 h-4 text-emerald-500 shrink-0" /><span>Zoom cloud auto-import & Discord digests</span></li>
                <li className="flex items-center gap-2"><Check className="w-4 h-4 text-emerald-500 shrink-0" /><span>Unlimited history & read-only share links</span></li>
              </ul>
            </div>

            <button
              disabled={loadingTier !== null}
              onClick={() => void handlePlanSelect('startup')}
              className="w-full py-3 rounded-full bg-brand hover:opacity-90 text-on-brand font-bold text-xs transition-opacity flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              {loadingTier === 'startup' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
              <span>{workspaceId ? 'Upgrade to Startup' : 'Launch Startup Workspace'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Pro / Scale Plan */}
          <div className="p-6 rounded-2xl bg-canvas border border-line flex flex-col justify-between space-y-6">
            <div className="space-y-4">
              <div className="text-sm font-bold uppercase tracking-wider text-muted">Pro / Scale</div>
              <div className="flex items-baseline gap-1">
                <span className="text-4xl font-semibold text-ink">
                  ${annualBilling ? '49' : '59'}
                </span>
                <span className="text-xs text-muted">/ workspace / mo</span>
              </div>
              <p className="text-xs text-muted">Higher minute pools and priority AI queue for growing orgs.</p>

              <ul className="space-y-2.5 text-xs text-muted pt-2 border-t border-line">
                <li className="flex items-center gap-2"><Check className="w-4 h-4 text-brand shrink-0" /><span>6,000 meeting minutes / mo</span></li>
                <li className="flex items-center gap-2"><Check className="w-4 h-4 text-emerald-500 shrink-0" /><span>Up to 50 teammates included</span></li>
                <li className="flex items-center gap-2"><Check className="w-4 h-4 text-emerald-500 shrink-0" /><span>Priority processing & custom retention</span></li>
                <li className="flex items-center gap-2"><Check className="w-4 h-4 text-emerald-500 shrink-0" /><span>Email digests & dedicated support</span></li>
              </ul>
            </div>

            <button
              disabled={loadingTier !== null}
              onClick={() => void handlePlanSelect('pro')}
              className="w-full py-2.5 rounded-full bg-surface hover:bg-line border border-line font-semibold text-xs text-ink transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              {loadingTier === 'pro' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
              <span>{workspaceId ? 'Upgrade to Pro' : 'Start Pro Workspace'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
