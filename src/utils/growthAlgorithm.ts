import type { ActiveWorkspaceTab, HfModelSummary } from '../types';
import { getTodayKey, hashSeed } from './dailyAlgorithm';

export const GROWTH_STORAGE_KEY = 'modeldeck_growth_v1';
export const BONUS_PER_SHARE = 2;
export const MAX_DAILY_BONUS_RUNS = 10;

export interface GrowthState {
  shareCode: string;
  referredBy: string | null;
  totalShares: number;
  bonusDate: string;
  bonusEarnedToday: number;
  sharedKeysToday: string[];
  lastSharedAt: number | null;
}

export interface GrowthMilestone {
  tier: string;
  nextTier: string | null;
  nextTarget: number | null;
  progressPct: number;
}

export interface ParsedDeepLink {
  modelId: string | null;
  tab: ActiveWorkspaceTab | null;
  compare: boolean;
  refCode: string | null;
}

const VALID_TABS = new Set<ActiveWorkspaceTab>([
  'overview',
  'system-prompt',
  'model-card',
  'benchmarks',
  'proof',
  'assistant',
]);

const REF_CODE_REGEX = /^[A-Z0-9-]{4,16}$/;
const REPO_ID_REGEX = /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/;

function generateShareCode(): string {
  const randomSeed = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const hash = hashSeed(randomSeed).toString(36).toUpperCase().padStart(6, '0').slice(0, 6);
  return `MD-${hash}`;
}

function defaultGrowthState(today = getTodayKey()): GrowthState {
  return {
    shareCode: generateShareCode(),
    referredBy: null,
    totalShares: 0,
    bonusDate: today,
    bonusEarnedToday: 0,
    sharedKeysToday: [],
    lastSharedAt: null,
  };
}

function readRawGrowthState(): GrowthState {
  const today = getTodayKey();
  try {
    const raw = localStorage.getItem(GROWTH_STORAGE_KEY);
    if (!raw) {
      const fresh = defaultGrowthState(today);
      writeGrowthState(fresh);
      return fresh;
    }
    const parsed = JSON.parse(raw) as Partial<GrowthState>;
    const sameDay = parsed.bonusDate === today;
    const shareCode =
      typeof parsed.shareCode === 'string' && REF_CODE_REGEX.test(parsed.shareCode)
        ? parsed.shareCode
        : generateShareCode();
    return {
      shareCode,
      referredBy:
        typeof parsed.referredBy === 'string' && REF_CODE_REGEX.test(parsed.referredBy)
          ? parsed.referredBy
          : null,
      totalShares:
        typeof parsed.totalShares === 'number' && parsed.totalShares >= 0
          ? Math.floor(parsed.totalShares)
          : 0,
      bonusDate: today,
      bonusEarnedToday:
        sameDay && typeof parsed.bonusEarnedToday === 'number' && parsed.bonusEarnedToday >= 0
          ? Math.min(MAX_DAILY_BONUS_RUNS, Math.floor(parsed.bonusEarnedToday))
          : 0,
      sharedKeysToday:
        sameDay && Array.isArray(parsed.sharedKeysToday)
          ? parsed.sharedKeysToday.filter((k): k is string => typeof k === 'string').slice(-30)
          : [],
      lastSharedAt:
        typeof parsed.lastSharedAt === 'number' && Number.isFinite(parsed.lastSharedAt)
          ? parsed.lastSharedAt
          : null,
    };
  } catch {
    return defaultGrowthState(today);
  }
}

function writeGrowthState(state: GrowthState): void {
  try {
    localStorage.setItem(GROWTH_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage errors
  }
}

export function loadGrowthState(): GrowthState {
  return readRawGrowthState();
}

export function parseInitialDeepLink(): ParsedDeepLink {
  if (typeof window === 'undefined') {
    return { modelId: null, tab: null, compare: false, refCode: null };
  }
  const params = new URLSearchParams(window.location.search);
  const rawModel = (params.get('model') ?? '').trim();
  const modelId = rawModel && REPO_ID_REGEX.test(rawModel) ? rawModel : null;

  const rawTab = (params.get('tab') ?? '').trim() as ActiveWorkspaceTab;
  const tab = VALID_TABS.has(rawTab) ? rawTab : null;

  const compare = params.get('view') === 'compare' || params.has('compare');

  const rawRef = (params.get('ref') ?? '').trim().toUpperCase();
  const refCode = rawRef && REF_CODE_REGEX.test(rawRef) ? rawRef : null;

  return { modelId, tab, compare, refCode };
}

export function captureReferralCode(refCode: string | null): GrowthState {
  const current = readRawGrowthState();
  if (!refCode || current.referredBy || refCode === current.shareCode) {
    return current;
  }
  const next: GrowthState = { ...current, referredBy: refCode };
  writeGrowthState(next);
  return next;
}

export function recordShareAction(
  state: GrowthState,
  actionKey: string
): { state: GrowthState; bonusGranted: number } {
  const today = getTodayKey();
  const currentKeys = state.bonusDate === today ? state.sharedKeysToday : [];
  const currentBonus = state.bonusDate === today ? state.bonusEarnedToday : 0;

  const isNewToday = !currentKeys.includes(actionKey);
  const remainingCap = Math.max(0, MAX_DAILY_BONUS_RUNS - currentBonus);
  const bonusGranted = isNewToday ? Math.min(BONUS_PER_SHARE, remainingCap) : 0;

  const next: GrowthState = {
    ...state,
    totalShares: state.totalShares + 1,
    bonusDate: today,
    bonusEarnedToday: currentBonus + bonusGranted,
    sharedKeysToday: isNewToday ? [...currentKeys, actionKey].slice(-30) : currentKeys,
    lastSharedAt: Date.now(),
  };
  writeGrowthState(next);
  return { state: next, bonusGranted };
}

export function getGrowthMilestone(totalShares: number): GrowthMilestone {
  if (totalShares >= 25) {
    return { tier: 'Trailblazer', nextTier: null, nextTarget: null, progressPct: 100 };
  }
  if (totalShares >= 10) {
    return {
      tier: 'Ambassador',
      nextTier: 'Trailblazer',
      nextTarget: 25,
      progressPct: Math.round(((totalShares - 10) / 15) * 100),
    };
  }
  if (totalShares >= 3) {
    return {
      tier: 'Curator',
      nextTier: 'Ambassador',
      nextTarget: 10,
      progressPct: Math.round(((totalShares - 3) / 7) * 100),
    };
  }
  if (totalShares >= 1) {
    return {
      tier: 'Contributor',
      nextTier: 'Curator',
      nextTarget: 3,
      progressPct: Math.round(((totalShares - 1) / 2) * 100),
    };
  }
  return { tier: 'Starter', nextTier: 'Contributor', nextTarget: 1, progressPct: 0 };
}

export function buildShareUrl(options: {
  refCode: string;
  modelId?: string | null;
  tab?: ActiveWorkspaceTab;
  compare?: boolean;
}): string {
  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://modeldeck.app';
  const url = new URL(origin);
  if (options.modelId) {
    url.searchParams.set('model', options.modelId);
    if (options.tab && options.tab !== 'overview') {
      url.searchParams.set('tab', options.tab);
    }
  } else if (options.compare) {
    url.searchParams.set('view', 'compare');
  }
  if (options.refCode) {
    url.searchParams.set('ref', options.refCode);
  }
  return url.toString();
}

export function buildShareCopyText(options: {
  modelId?: string | null;
  avgScore?: number | null;
  fineTuningMethod?: string | null;
  shareUrl: string;
}): string {
  if (options.modelId) {
    const scoreBit =
      typeof options.avgScore === 'number' && options.avgScore > 0
        ? ` — scored ${Math.round(options.avgScore)}/100 on live benchmarks`
        : '';
    const methodBit = options.fineTuningMethod ? ` (${options.fineTuningMethod})` : '';
    return `Inspected ${options.modelId}${methodBit} in ModelDeck${scoreBit}. Explore its weights, system prompt, and model card: ${options.shareUrl}`;
  }
  return `ModelDeck turns any Hugging Face model into a clean system prompt, model card, weight breakdown, and live benchmark report in seconds. Try it free: ${options.shareUrl}`;
}

export function buildReadmeBadgeMarkdown(modelId: string, shareUrl: string): string {
  const safeLabel = encodeURIComponent('Evaluated with');
  const safeValue = encodeURIComponent('ModelDeck');
  return `[![ModelDeck Card](https://img.shields.io/badge/${safeLabel}-${safeValue}-0071E3?style=flat-square)](${shareUrl}) <!-- ${modelId} -->`;
}

/**
 * Compute a momentum/shareability score for sorting & surfacing high-interest
 * models that users are most likely to inspect and share with peers.
 */
export function computeShareabilityScore(model: HfModelSummary): number {
  const downloadsScore = Math.log1p(Math.max(0, model.downloads));
  const likesScore = Math.log1p(Math.max(0, model.likes)) * 1.4;
  const modifiedMs = model.lastModified ? new Date(model.lastModified).getTime() : 0;
  const ageDays = modifiedMs > 0 ? Math.max(0, (Date.now() - modifiedMs) / 86_400_000) : 365;
  const recencyBoost = Math.max(0, 1 - ageDays / 90) * 4;
  const fineTuneBoost = model.isFineTunedHint ? 1.5 : 0;
  return downloadsScore + likesScore + recencyBoost + fineTuneBoost;
}
