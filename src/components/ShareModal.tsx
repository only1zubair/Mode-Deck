import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Gift,
  Image as ImageIcon,
  Share2,
  X,
} from 'lucide-react';
import type { ActiveWorkspaceTab, BenchmarkRun, HfModelDetails, ProofReport } from '../types';
import {
  BONUS_PER_SHARE,
  MAX_DAILY_BONUS_RUNS,
  buildReadmeBadgeMarkdown,
  buildShareCopyText,
  buildShareUrl,
  getGrowthMilestone,
  type GrowthState,
} from '../utils/growthAlgorithm';
import { formatCompactNumber, formatParameters } from '../utils/formatters';
import { renderProofCardDataUrl } from '../utils/proof';
import {
  copyShareCardImage,
  downloadShareCardPng,
  renderShareCardDataUrl,
} from '../utils/shareCard';

interface ShareModalProps {
  isOpen: boolean;
  onClose: () => void;
  growthState: GrowthState;
  model: HfModelDetails | null;
  activeTab: ActiveWorkspaceTab;
  runs: BenchmarkRun[];
  proofReport?: ProofReport | null;
  viewMode: 'workspace' | 'catalog' | 'compare' | 'settings';
  onRecordShare: (actionKey: string) => number;
}

export function ShareModal({
  isOpen,
  onClose,
  growthState,
  model,
  activeTab,
  runs,
  proofReport = null,
  viewMode,
  onRecordShare,
}: ShareModalProps) {
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedBadge, setCopiedBadge] = useState(false);
  const [copiedImage, setCopiedImage] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const avgScore = useMemo(() => {
    const scored = runs
      .map((r) => r.evaluation?.overall)
      .filter((n): n is number => typeof n === 'number' && n > 0);
    if (scored.length === 0) return null;
    return scored.reduce((a, b) => a + b, 0) / scored.length;
  }, [runs]);

  const shareUrl = useMemo(
    () =>
      buildShareUrl({
        refCode: growthState.shareCode,
        modelId: model?.id ?? null,
        tab: activeTab,
        compare: !model && viewMode === 'compare',
      }),
    [growthState.shareCode, model?.id, activeTab, viewMode]
  );

  const shareText = useMemo(
    () =>
      buildShareCopyText({
        modelId: model?.id ?? null,
        avgScore,
        fineTuningMethod: model?.fineTuningMethod ?? null,
        shareUrl,
      }),
    [model?.id, avgScore, model?.fineTuningMethod, shareUrl]
  );

  const badgeMarkdown = useMemo(
    () => (model ? buildReadmeBadgeMarkdown(model.id, shareUrl) : ''),
    [model?.id, shareUrl]
  );

  const cardPreview = useMemo(() => {
    if (!isOpen) return '';
    if (model && proofReport && proofReport.pairs.some((p) => p.base.evaluation && p.candidate.evaluation)) {
      return renderProofCardDataUrl(proofReport, shareUrl);
    }
    if (model) {
      const stats: Array<{ label: string; value: string }> = [
        { label: 'Downloads', value: formatCompactNumber(model.downloads) },
        { label: 'Likes', value: formatCompactNumber(model.likes) },
        {
          label: 'Parameters',
          value: model.safetensors?.total ? formatParameters(model.safetensors.total) : 'Hub Repo',
        },
        avgScore !== null
          ? { label: 'Avg Eval', value: `${Math.round(avgScore)} / 100` }
          : { label: 'Method', value: model.fineTuningMethod || 'Transformers' },
      ];
      return renderShareCardDataUrl({
        title: model.id,
        subtitle: model.baseModelDetected
          ? `Fine-tuned from ${model.baseModelDetected} · System prompt, card & live evals`
          : 'System prompt, model card, weight charts & live benchmarks',
        stats,
        shareUrl,
        eyebrow: 'Model Report',
      });
    }
    return renderShareCardDataUrl({
      title: 'ModelDeck',
      subtitle: 'Turn any Hugging Face model into system prompts, model cards, charts & evals.',
      stats: [
        { label: 'Setup', value: 'Zero config' },
        { label: 'Exports', value: 'ZIP & Hub' },
        { label: 'Benchmarks', value: 'Live SSE' },
        { label: 'Invite Code', value: growthState.shareCode },
      ],
      shareUrl,
      eyebrow: 'HF Workbench',
    });
  }, [isOpen, model, proofReport, avgScore, shareUrl, growthState.shareCode]);

  useEffect(() => {
    if (!isOpen) {
      setFeedback(null);
      setCopiedLink(false);
      setCopiedBadge(false);
      setCopiedImage(false);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const milestone = getGrowthMilestone(growthState.totalShares);
  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const targetScopeKey = model ? model.id : viewMode;

  const notifyShare = (channel: string, baseMsg: string) => {
    const bonus = onRecordShare(`${channel}:${targetScopeKey}`);
    if (bonus > 0) {
      setFeedback(`${baseMsg} +${bonus} bonus daily runs unlocked!`);
    } else {
      setFeedback(baseMsg);
    }
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      notifyShare('link', 'Share link copied.');
      setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      setFeedback('Could not copy automatically — select the link below.');
    }
  };

  const handleDownloadPng = () => {
    if (!cardPreview) return;
    const filename = model ? `modeldeck-${model.id.replace('/', '-')}.png` : 'modeldeck-share-card.png';
    downloadShareCardPng(cardPreview, filename);
    notifyShare('png', 'PNG share card downloaded.');
  };

  const handleCopyImage = async () => {
    if (!cardPreview) return;
    const ok = await copyShareCardImage(cardPreview);
    if (ok) {
      setCopiedImage(true);
      notifyShare('copy-img', 'Card image copied to clipboard.');
      setTimeout(() => setCopiedImage(false), 1800);
    } else {
      handleDownloadPng();
    }
  };

  const handleCopyBadge = async () => {
    if (!badgeMarkdown) return;
    try {
      await navigator.clipboard.writeText(badgeMarkdown);
      setCopiedBadge(true);
      notifyShare('badge', 'README badge copied.');
      setTimeout(() => setCopiedBadge(false), 1800);
    } catch {
      setFeedback('Could not copy badge automatically.');
    }
  };

  const handleNativeShare = async () => {
    if (!canNativeShare) return;
    try {
      await navigator.share({
        title: model ? `${model.id} on ModelDeck` : 'ModelDeck — Hugging Face Workbench',
        text: shareText,
        url: shareUrl,
      });
      notifyShare('native', 'Shared!');
    } catch {
      // User dismissed share sheet
    }
  };

  const xIntentUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}`;
  const linkedInIntentUrl = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(shareUrl)}`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 dark:bg-black/70 backdrop-blur-md p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-modal-title"
    >
      <div className="animate-modal-enter liquid-glass-sheet w-full max-w-2xl max-h-[92vh] overflow-y-auto workbench-scroll rounded-3xl">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-5 border-b border-black/[0.06] dark:border-white/[0.08] sticky top-0 z-10 liquid-glass">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-full bg-[#0071E3]/12 dark:bg-[#0A84FF]/18 flex items-center justify-center text-[#0071E3] dark:text-[#2997FF] shrink-0">
              <Share2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="share-modal-title"
                className="text-[17px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] truncate"
              >
                {model ? 'Share Model Report' : 'Share ModelDeck'}
              </h2>
              <p className="text-[12px] text-[#6E6E73] dark:text-[#A1A1A6] truncate">
                Earn +{BONUS_PER_SHARE} extra daily runs per channel you share (up to +{MAX_DAILY_BONUS_RUNS}/day).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share dialog"
            className="liquid-glass-pill w-8 h-8 rounded-full flex items-center justify-center text-[#6E6E73] dark:text-[#A1A1A6] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* Live generated PNG card preview */}
          {cardPreview && (
            <div className="rounded-2xl overflow-hidden border border-black/[0.08] dark:border-white/[0.12] bg-[#07090F]">
              <img
                src={cardPreview}
                alt={model ? `Share card for ${model.id}` : 'ModelDeck share card'}
                className="w-full h-auto block aspect-[1200/630] object-cover"
              />
            </div>
          )}

          {/* Give-to-Get Bonus & Milestone strip */}
          <div className="rounded-2xl bg-black/[0.03] dark:bg-white/[0.04] border border-black/[0.06] dark:border-white/[0.08] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
              <div className="inline-flex items-center gap-2 font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                <Gift className="w-4 h-4 text-[#0071E3] dark:text-[#2997FF]" />
                <span>
                  Today’s bonus:{' '}
                  <span className="tabular-nums">
                    +{growthState.bonusEarnedToday} / +{MAX_DAILY_BONUS_RUNS}
                  </span>{' '}
                  runs
                </span>
              </div>
              <span className="text-[12px] text-[#6E6E73] dark:text-[#A1A1A6] tabular-nums">
                {milestone.tier} · {growthState.totalShares} {growthState.totalShares === 1 ? 'share' : 'shares'}
                {milestone.nextTarget ? ` (${milestone.nextTarget - growthState.totalShares} to ${milestone.nextTier})` : ''}
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-black/[0.06] dark:bg-white/[0.08] overflow-hidden">
              <div
                className="h-full rounded-full bg-[#0071E3] dark:bg-[#2997FF] transition-[width] duration-300"
                style={{
                  width: `${Math.max(
                    growthState.bonusEarnedToday > 0 ? 12 : 0,
                    Math.round((growthState.bonusEarnedToday / MAX_DAILY_BONUS_RUNS) * 100)
                  )}%`,
                }}
              />
            </div>
            {growthState.referredBy && (
              <p className="text-[11px] text-[#86868B] dark:text-[#8E8E93]">
                Joined via invite code <span className="font-mono">{growthState.referredBy}</span>.
              </p>
            )}
          </div>

          {/* Direct deep link copy bar */}
          <div className="space-y-1.5">
            <label
              htmlFor="share-deep-link"
              className="block text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]"
            >
              Your personal share link (opens this exact view)
            </label>
            <div className="flex items-center gap-2">
              <input
                id="share-deep-link"
                type="text"
                readOnly
                value={shareUrl}
                onFocus={(e) => e.currentTarget.select()}
                className="flex-1 min-w-0 px-3.5 py-2 text-[12px] font-mono bg-[#F5F5F7] dark:bg-[#0D0D0F] border border-black/[0.06] dark:border-white/[0.08] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void handleCopyLink()}
                className="liquid-glass-blue inline-flex items-center gap-1.5 px-4 py-2 text-[12px] font-medium rounded-full whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedLink ? 'Copied' : 'Copy Link'}
              </button>
            </div>
          </div>

          {/* Action channels */}
          <div className="flex flex-wrap items-center gap-2.5">
            <a
              href={xIntentUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => notifyShare('x', 'Opened X post composer.')}
              className="liquid-glass-pill inline-flex items-center gap-1.5 px-4 py-2 text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] rounded-full whitespace-nowrap shrink-0"
            >
              Share on X
              <ExternalLink className="w-3 h-3 opacity-70" />
            </a>
            <a
              href={linkedInIntentUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => notifyShare('linkedin', 'Opened LinkedIn share dialog.')}
              className="liquid-glass-pill inline-flex items-center gap-1.5 px-4 py-2 text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] rounded-full whitespace-nowrap shrink-0"
            >
              Share on LinkedIn
              <ExternalLink className="w-3 h-3 opacity-70" />
            </a>
            <button
              type="button"
              onClick={handleDownloadPng}
              className="liquid-glass-pill inline-flex items-center gap-1.5 px-4 py-2 text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] rounded-full whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Download PNG
            </button>
            <button
              type="button"
              onClick={() => void handleCopyImage()}
              className="liquid-glass-pill inline-flex items-center gap-1.5 px-4 py-2 text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] rounded-full whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedImage ? <Check className="w-3.5 h-3.5" /> : <ImageIcon className="w-3.5 h-3.5" />}
              {copiedImage ? 'Image Copied' : 'Copy Card Image'}
            </button>
            {canNativeShare && (
              <button
                type="button"
                onClick={() => void handleNativeShare()}
                className="liquid-glass-pill inline-flex items-center gap-1.5 px-4 py-2 text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] rounded-full whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5" />
                More…
              </button>
            )}
          </div>

          {/* Copyable README badge for Hugging Face / GitHub organic backlink loop */}
          {model && (
            <div className="pt-4 border-t border-black/[0.06] dark:border-white/[0.08] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                  <Code2 className="w-3.5 h-3.5 text-[#0071E3] dark:text-[#2997FF]" />
                  Hugging Face / GitHub README badge
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyBadge()}
                  className="inline-flex items-center gap-1 text-[12px] font-medium text-[#0071E3] dark:text-[#2997FF] hover:underline underline-offset-2 cursor-pointer whitespace-nowrap shrink-0"
                >
                  {copiedBadge ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedBadge ? 'Copied' : 'Copy Markdown'}
                </button>
              </div>
              <pre className="p-3 rounded-xl bg-[#F5F5F7] dark:bg-[#0D0D0F] border border-black/[0.06] dark:border-white/[0.08] text-[11px] font-mono text-[#6E6E73] dark:text-[#A1A1A6] overflow-x-auto whitespace-pre-wrap break-all">
                {badgeMarkdown}
              </pre>
            </div>
          )}

          {feedback && (
            <p className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#248A3D] dark:text-[#30D158]">
              <Check className="w-4 h-4 shrink-0" />
              {feedback}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
