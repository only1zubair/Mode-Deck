import { getTodayKey } from './dailyAlgorithm';

export type PlanTier = 'free' | 'pro' | 'team';
export type BillingInterval = 'monthly' | 'annual';
export type UsageMetric = 'analyze' | 'chat' | 'benchmark';

export interface DailyUsageSnapshot {
  date: string;
  analyze: number;
  chat: number;
  benchmark: number;
}

export interface PlanDefinition {
  id: PlanTier;
  name: string;
  audience: string;
  monthlyPrice: number;
  annualPrice: number;
  limits: string[];
}

export interface BillingConfig {
  provider: 'polar' | 'unconfigured';
  polarEnabled: boolean;
  mode?: 'sandbox' | 'production';
}

export const FREE_DAILY_LIMITS: Record<UsageMetric, number> = {
  analyze: 3,
  chat: 10,
  benchmark: 5,
};

export const PLAN_DEFINITIONS: PlanDefinition[] = [
  {
    id: 'free',
    name: 'Free',
    audience: 'For exploring & solo prototyping',
    monthlyPrice: 0,
    annualPrice: 0,
    limits: [
      '3 AI model analyses per day',
      '10 assistant messages per day',
      '5 live benchmark runs per day',
      'Unlimited Hub catalog & Daily Pulse',
      'Weight charts & manual doc editing',
    ],
  },
  {
    id: 'pro',
    name: 'Pro',
    audience: 'For active fine-tuners & builders',
    monthlyPrice: 19,
    annualPrice: 190,
    limits: [
      'Unlimited AI analyses & model cards',
      'Unlimited assistant refinements',
      'Unlimited head-to-head benchmarks',
      'Automated rubric scoring & evals',
      'Private repos, ZIP export & cloud sync',
    ],
  },
  {
    id: 'team',
    name: 'Team',
    audience: 'For AI startups & research labs',
    monthlyPrice: 79,
    annualPrice: 790,
    limits: [
      'Everything in Pro for your team',
      'Up to 10 seats across org repos',
      'Shared model card & prompt templates',
      'Org-wide benchmark audit history',
      'Priority email support',
    ],
  },
];

const USAGE_STORAGE_KEY = 'modeldeck_usage_v1';

function emptyUsage(date: string): DailyUsageSnapshot {
  return { date, analyze: 0, chat: 0, benchmark: 0 };
}

export function loadDailyUsage(): DailyUsageSnapshot {
  const today = getTodayKey();
  try {
    const raw = localStorage.getItem(USAGE_STORAGE_KEY);
    if (!raw) return emptyUsage(today);
    const parsed = JSON.parse(raw) as Partial<DailyUsageSnapshot>;
    if (!parsed || parsed.date !== today) {
      return emptyUsage(today);
    }
    return {
      date: today,
      analyze: typeof parsed.analyze === 'number' && parsed.analyze >= 0 ? Math.floor(parsed.analyze) : 0,
      chat: typeof parsed.chat === 'number' && parsed.chat >= 0 ? Math.floor(parsed.chat) : 0,
      benchmark: typeof parsed.benchmark === 'number' && parsed.benchmark >= 0 ? Math.floor(parsed.benchmark) : 0,
    };
  } catch {
    return emptyUsage(today);
  }
}

export function incrementDailyUsage(metric: UsageMetric): DailyUsageSnapshot {
  const current = loadDailyUsage();
  const next: DailyUsageSnapshot = {
    ...current,
    [metric]: current[metric] + 1,
  };
  try {
    localStorage.setItem(USAGE_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

export function isQuotaReached(
  snapshot: DailyUsageSnapshot,
  metric: UsageMetric,
  bonusRuns = 0
): boolean {
  const today = getTodayKey();
  if (snapshot.date !== today) return false;
  const effectiveLimit = FREE_DAILY_LIMITS[metric] + Math.max(0, bonusRuns);
  return snapshot[metric] >= effectiveLimit;
}

export async function fetchBillingConfig(): Promise<BillingConfig> {
  const res = await fetch('/api/billing/config');
  if (!res.ok) {
    return { provider: 'unconfigured', polarEnabled: false };
  }
  return (await res.json()) as BillingConfig;
}

export async function requestCheckoutSession(payload: {
  plan: 'pro' | 'team';
  interval: BillingInterval;
  email?: string;
}): Promise<{ url: string; provider: 'polar' }> {
  const res = await fetch('/api/billing/checkout', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    url?: string;
    provider?: 'polar';
    error?: string;
  };
  if (!res.ok || !data.url) {
    throw new Error(data.error || `Checkout could not start (HTTP ${res.status}).`);
  }
  // Ensure checkout destination is strictly HTTPS on polar.sh
  const parsed = new URL(data.url);
  const host = parsed.hostname.toLowerCase();
  if (parsed.protocol !== 'https:' || !(host === 'polar.sh' || host.endsWith('.polar.sh'))) {
    throw new Error('Checkout URL must be a valid HTTPS Polar.sh link.');
  }
  return { url: parsed.toString(), provider: 'polar' };
}
