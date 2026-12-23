import React, { useEffect, useState } from 'react';
import { Check, ExternalLink, Loader2, ShieldCheck, X } from 'lucide-react';
import {
  FREE_DAILY_LIMITS,
  PLAN_DEFINITIONS,
  fetchBillingConfig,
  requestCheckoutSession,
  type BillingConfig,
  type BillingInterval,
  type DailyUsageSnapshot,
} from '../utils/billing';

interface PricingModalProps {
  isOpen: boolean;
  onClose: () => void;
  usage: DailyUsageSnapshot;
  reason?: string | null;
  userEmail?: string | null;
}

export function PricingModal({
  isOpen,
  onClose,
  usage,
  reason,
  userEmail,
}: PricingModalProps) {
  const [interval, setInterval] = useState<BillingInterval>('monthly');
  const [billingConfig, setBillingConfig] = useState<BillingConfig | null>(null);
  const [busyPlan, setBusyPlan] = useState<'pro' | 'team' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checkoutLink, setCheckoutLink] = useState<{ url: string; plan: 'pro' | 'team'; provider: string } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setCheckoutLink(null);
    fetchBillingConfig()
      .then(setBillingConfig)
      .catch(() => setBillingConfig({ provider: 'unconfigured', polarEnabled: false }));
  }, [isOpen]);

  if (!isOpen) return null;

  const handleCheckout = async (plan: 'pro' | 'team') => {
    setBusyPlan(plan);
    setError(null);
    setCheckoutLink(null);
    try {
      const result = await requestCheckoutSession({
        plan,
        interval,
        email: userEmail || undefined,
      });
      setCheckoutLink({ url: result.url, plan, provider: result.provider });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start checkout.');
    } finally {
      setBusyPlan(null);
    }
  };

  const usageRows: Array<{ label: string; used: number; limit: number }> = [
    { label: 'AI analyses today', used: usage.analyze, limit: FREE_DAILY_LIMITS.analyze },
    { label: 'Assistant messages today', used: usage.chat, limit: FREE_DAILY_LIMITS.chat },
    { label: 'Benchmark runs today', used: usage.benchmark, limit: FREE_DAILY_LIMITS.benchmark },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 dark:bg-black/70 backdrop-blur-md p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pricing-modal-title"
    >
      <div className="animate-modal-enter liquid-glass-sheet w-full max-w-4xl rounded-3xl overflow-hidden my-auto max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-6 sm:px-8 py-5 border-b border-black/[0.06] dark:border-white/[0.08] shrink-0">
          <div className="space-y-1">
            <h2
              id="pricing-modal-title"
              className="text-[22px] sm:text-[24px] font-semibold tracking-[-0.025em] text-[#1D1D1F] dark:text-[#F5F5F7]"
            >
              Plans &amp; Daily Usage
            </h2>
            <p className="text-[13.5px] text-[#6E6E73] dark:text-[#A1A1A6]">
              Start free with daily quotas, or upgrade when you need unlimited evaluations and documentation.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close pricing dialog"
            className="liquid-glass-pill w-8 h-8 rounded-full flex items-center justify-center text-[#6E6E73] dark:text-[#A1A1A6] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7] shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 sm:p-8 space-y-6 overflow-y-auto workbench-scroll">
          {reason && (
            <div className="rounded-2xl border border-[#0071E3]/25 dark:border-[#2997FF]/30 bg-[#0071E3]/[0.07] dark:bg-[#2997FF]/[0.1] px-4 py-3 text-[13px] text-[#1D1D1F] dark:text-[#F5F5F7]">
              {reason}
            </div>
          )}

          {/* Real today's usage meter + billing interval toggle */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5 pb-5 border-b border-black/[0.06] dark:border-white/[0.08]">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 flex-1">
              {usageRows.map((row) => {
                const pct = Math.min(100, Math.round((row.used / row.limit) * 100));
                const capped = row.used >= row.limit;
                return (
                  <div key={row.label} className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11.5px]">
                      <span className="text-[#6E6E73] dark:text-[#A1A1A6] truncate pr-2">{row.label}</span>
                      <span
                        className={`font-mono tabular-nums font-medium shrink-0 ${
                          capped ? 'text-[#FF3B30] dark:text-[#FF6961]' : 'text-[#1D1D1F] dark:text-[#F5F5F7]'
                        }`}
                      >
                        {row.used}/{row.limit}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-black/[0.07] dark:bg-white/[0.1] overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          capped ? 'bg-[#FF3B30] dark:bg-[#FF6961]' : 'bg-[#0071E3] dark:bg-[#2997FF]'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="liquid-glass-track inline-flex items-center gap-0.5 p-1 rounded-full self-start lg:self-center shrink-0">
              <button
                type="button"
                onClick={() => {
                  setInterval('monthly');
                  setCheckoutLink(null);
                  setError(null);
                }}
                className={`px-3.5 py-1.5 text-[12px] font-medium rounded-full whitespace-nowrap cursor-pointer ${
                  interval === 'monthly'
                    ? 'liquid-glass-thumb text-[#1D1D1F] dark:text-white'
                    : 'text-[#6E6E73] dark:text-[#A1A1A6] hover:text-[#1D1D1F] dark:hover:text-white'
                }`}
              >
                Monthly
              </button>
              <button
                type="button"
                onClick={() => {
                  setInterval('annual');
                  setCheckoutLink(null);
                  setError(null);
                }}
                className={`px-3.5 py-1.5 text-[12px] font-medium rounded-full whitespace-nowrap cursor-pointer ${
                  interval === 'annual'
                    ? 'liquid-glass-thumb text-[#1D1D1F] dark:text-white'
                    : 'text-[#6E6E73] dark:text-[#A1A1A6] hover:text-[#1D1D1F] dark:hover:text-white'
                }`}
              >
                Annual · Save 17%
              </button>
            </div>
          </div>

          {/* 3-column plan matrix */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-stretch">
            {PLAN_DEFINITIONS.map((plan) => {
              const isPro = plan.id === 'pro';
              const priceDisplay =
                plan.monthlyPrice === 0
                  ? '$0'
                  : interval === 'monthly'
                  ? `$${plan.monthlyPrice}`
                  : `$${(plan.annualPrice / 12).toFixed(2).replace(/\.00$/, '')}`;
              const cadenceNote =
                plan.monthlyPrice === 0
                  ? 'Free forever'
                  : interval === 'monthly'
                  ? 'per month'
                  : `per month · billed $${plan.annualPrice}/yr`;

              return (
                <div
                  key={plan.id}
                  className={`rounded-2xl p-6 flex flex-col justify-between gap-6 border transition-colors ${
                    isPro
                      ? 'bg-[#0071E3]/[0.06] dark:bg-[#2997FF]/[0.1] border-[#0071E3]/30 dark:border-[#2997FF]/35'
                      : 'bg-white/45 dark:bg-white/[0.03] border-black/[0.07] dark:border-white/[0.09]'
                  }`}
                >
                  <div className="space-y-4">
                    <div>
                      <h3 className="text-[17px] font-semibold tracking-[-0.015em] text-[#1D1D1F] dark:text-[#F5F5F7]">
                        {plan.name}
                      </h3>
                      <p className="text-[12px] text-[#6E6E73] dark:text-[#A1A1A6] mt-0.5">
                        {plan.audience}
                      </p>
                    </div>

                    <div>
                      <span className="text-[32px] font-semibold tracking-[-0.03em] text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums">
                        {priceDisplay}
                      </span>
                      <p className="text-[11.5px] text-[#86868B] mt-0.5">{cadenceNote}</p>
                    </div>

                    <ul className="space-y-2.5 pt-2 border-t border-black/[0.06] dark:border-white/[0.08]">
                      {plan.limits.map((item) => (
                        <li
                          key={item}
                          className="flex items-start gap-2 text-[12.5px] text-[#1D1D1F] dark:text-[#E5E5E7] leading-snug"
                        >
                          <Check className="w-3.5 h-3.5 text-[#0071E3] dark:text-[#2997FF] shrink-0 mt-0.5" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {plan.id === 'free' ? (
                    <button
                      type="button"
                      onClick={onClose}
                      className="liquid-glass-pill w-full py-2.5 text-[12.5px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] rounded-full cursor-pointer"
                    >
                      Current plan
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleCheckout(plan.id === 'team' ? 'team' : 'pro')}
                      disabled={busyPlan !== null}
                      className={`w-full py-2.5 text-[12.5px] font-medium rounded-full inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer ${
                        isPro ? 'liquid-glass-blue' : 'liquid-glass-outline'
                      }`}
                    >
                      {busyPlan === plan.id && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      {busyPlan === plan.id ? 'Preparing checkout...' : `Upgrade to ${plan.name}`}
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {/* Verified checkout redirect link when session is created */}
          {checkoutLink && (
            <div className="rounded-2xl border border-[#0071E3]/25 dark:border-[#2997FF]/30 bg-[#0071E3]/[0.07] dark:bg-[#2997FF]/[0.1] px-5 py-4 flex flex-wrap items-center justify-between gap-3">
              <div className="text-[13px] text-[#1D1D1F] dark:text-[#F5F5F7]">
                Your secure {checkoutLink.plan === 'pro' ? 'Pro' : 'Team'} checkout session is ready on{' '}
                <span className="font-medium">Polar.sh</span>.
              </div>
              <a
                href={checkoutLink.url}
                target="_blank"
                rel="noopener noreferrer"
                className="liquid-glass-blue inline-flex items-center gap-1.5 px-4 py-2 text-[12.5px] font-medium rounded-full whitespace-nowrap shrink-0"
              >
                Continue to Polar.sh
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          )}

          {error && (
            <div className="rounded-2xl border border-[#FF3B30]/20 dark:border-[#FF453A]/25 bg-[#FF3B30]/[0.06] dark:bg-[#FF453A]/[0.08] px-4 py-3 text-[12.5px] text-[#FF3B30] dark:text-[#FF6961] leading-relaxed">
              {error}
            </div>
          )}

          {/* Honest setup status footer */}
          <div className="flex items-start gap-2.5 text-[11.5px] text-[#86868B] pt-1">
            <ShieldCheck className="w-4 h-4 text-[#0071E3] dark:text-[#2997FF] shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              {billingConfig?.provider === 'polar'
                ? `Payments are processed securely via Polar.sh${billingConfig.mode === 'sandbox' ? ' (sandbox mode)' : ''}. Access tokens remain strictly on the server.`
                : 'Free daily quotas are active now. To accept live payments via Polar.sh, add POLAR_ACCESS_TOKEN and your Product IDs (or Polar checkout links) in your server secrets.'}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
