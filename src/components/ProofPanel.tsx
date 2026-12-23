import React, { useMemo, useRef, useState } from 'react';
import {
  Award,
  Check,
  Copy,
  Download,
  FilePlus2,
  KeyRound,
  Link2,
  Loader2,
  Play,
  Square,
} from 'lucide-react';
import type { HfModelDetails, ProofPromptPair, ProofReport } from '../types';
import { evaluateBenchmarkOutput } from '../utils/api';
import { buildShareUrl } from '../utils/growthAlgorithm';
import { downloadShareCardPng } from '../utils/shareCard';
import {
  PROOF_PACKS,
  SUGGESTED_BASE_MODELS,
  buildProofMarkdownReport,
  computeProofSummary,
  renderProofCardDataUrl,
  streamProofCompletion,
  type ProofPack,
} from '../utils/proof';

interface ProofPanelProps {
  token: string | null;
  model: HfModelDetails;
  systemPrompt: string;
  report: ProofReport | null;
  shareCode: string;
  onReportChange: (next: ProofReport) => void;
  onInsertIntoReadme: (markdown: string) => void;
  onOpenConnect: () => void;
  onRecordShare: (actionKey: string) => number;
}

export function ProofPanel({
  token,
  model,
  systemPrompt,
  report,
  shareCode,
  onReportChange,
  onInsertIntoReadme,
  onOpenConnect,
  onRecordShare,
}: ProofPanelProps) {
  const [baseModelId, setBaseModelId] = useState<string>(
    report?.baseModelId || model.baseModelDetected || SUGGESTED_BASE_MODELS[0]
  );
  const [candidateModelId, setCandidateModelId] = useState<string>(
    report?.candidateModelId || model.id
  );
  const [selectedPackId, setSelectedPackId] = useState<ProofPack['id'] | 'custom'>('reasoning');
  const [customPrompt, setCustomPrompt] = useState<string>(
    'Explain the tradeoffs between LoRA and full fine-tuning in 4 concise bullets, ending with one concrete recommendation for a 16GB GPU.'
  );
  const [applySystemPrompt, setApplySystemPrompt] = useState<boolean>(Boolean(systemPrompt.trim()));
  const [running, setRunning] = useState(false);
  const [progressText, setProgressText] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedMd, setCopiedMd] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [insertedReadme, setInsertedReadme] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const cancelledRef = useRef(false);

  const summary = useMemo(() => (report ? computeProofSummary(report) : null), [report]);
  const shareUrl = useMemo(
    () => buildShareUrl({ refCode: shareCode, modelId: model.id, tab: 'proof' }),
    [shareCode, model.id]
  );

  const showNotice = (msg: string) => {
    setActionFeedback(msg);
    setTimeout(() => {
      setActionFeedback((curr) => (curr === msg ? null : curr));
    }, 3200);
  };

  const handleStop = () => {
    cancelledRef.current = true;
    abortRef.current?.abort();
    abortRef.current = null;
    setRunning(false);
    setProgressText(null);
  };

  const handleRunProof = async () => {
    if (!token) {
      onOpenConnect();
      return;
    }
    const cleanBase = baseModelId.trim();
    const cleanCandidate = candidateModelId.trim();
    if (!cleanBase || !cleanCandidate) {
      setError('Enter both a baseline model ID and a candidate model ID.');
      return;
    }

    const pack = PROOF_PACKS.find((p) => p.id === selectedPackId);
    const prompts =
      selectedPackId === 'custom'
        ? customPrompt.trim()
          ? [customPrompt.trim()]
          : []
        : pack?.prompts ?? [];
    if (prompts.length === 0) {
      setError('Enter a prompt to test.');
      return;
    }

    setError(null);
    setActionFeedback(null);
    setRunning(true);
    cancelledRef.current = false;

    const initialPairs: ProofPromptPair[] = prompts.map((prompt, idx) => ({
      id: `pair_${Date.now()}_${idx}`,
      prompt,
      base: {
        modelId: cleanBase,
        output: '',
        ttftMs: null,
        totalLatencyMs: 0,
        tokensPerSec: null,
        status: 'pending',
      },
      candidate: {
        modelId: cleanCandidate,
        output: '',
        ttftMs: null,
        totalLatencyMs: 0,
        tokensPerSec: null,
        status: 'pending',
      },
    }));

    let workingReport: ProofReport = {
      id: `proof_${Date.now()}`,
      createdAt: Date.now(),
      packName: selectedPackId === 'custom' ? 'Custom Proof' : pack?.name ?? 'Proof Suite',
      baseModelId: cleanBase,
      candidateModelId: cleanCandidate,
      systemPromptUsed: applySystemPrompt && Boolean(systemPrompt.trim()),
      pairs: initialPairs,
    };
    onReportChange(workingReport);

    const updatePairSide = (
      pairIdx: number,
      side: 'base' | 'candidate',
      patch: Partial<ProofPromptPair['base']>
    ) => {
      const nextPairs = workingReport.pairs.map((pair, idx) =>
        idx === pairIdx ? { ...pair, [side]: { ...pair[side], ...patch } } : pair
      );
      workingReport = { ...workingReport, pairs: nextPairs };
      onReportChange(workingReport);
    };

    const isPermanentModelError = (msg?: string) =>
      Boolean(
        msg &&
          /does not support chat|not a chat model|not currently served|no inference provider|permission denied/i.test(
            msg
          )
      );

    let baseBlockedError: string | null = null;
    let candBlockedError: string | null = null;

    try {
      for (let i = 0; i < prompts.length; i++) {
        if (cancelledRef.current) break;
        const prompt = prompts[i];

        // 1. Stream Base Model
        let baseRes: { output: string; status: 'done' | 'error'; error?: string };
        if (baseBlockedError) {
          updatePairSide(i, 'base', {
            status: 'error',
            error: `Skipped — ${baseBlockedError}`,
          });
          baseRes = { output: '', status: 'error', error: baseBlockedError };
        } else {
          const baseCtrl = new AbortController();
          abortRef.current = baseCtrl;
          setProgressText(`Prompt ${i + 1}/${prompts.length} · Running base model...`);
          updatePairSide(i, 'base', { status: 'streaming' });

          baseRes = await streamProofCompletion({
            token,
            modelId: cleanBase,
            prompt,
            systemPrompt: '',
            maxTokens: 512,
            temperature: 0.4,
            signal: baseCtrl.signal,
            onUpdate: (patch) => updatePairSide(i, 'base', patch),
          });
          if (baseRes.status === 'error' && isPermanentModelError(baseRes.error)) {
            baseBlockedError = baseRes.error ?? 'Model unavailable for live text inference.';
          }
        }

        if (cancelledRef.current) break;

        // 2. Stream Candidate Model
        let candRes: { output: string; status: 'done' | 'error'; error?: string };
        if (candBlockedError) {
          updatePairSide(i, 'candidate', {
            status: 'error',
            error: `Skipped — ${candBlockedError}`,
          });
          candRes = { output: '', status: 'error', error: candBlockedError };
        } else {
          const candCtrl = new AbortController();
          abortRef.current = candCtrl;
          setProgressText(`Prompt ${i + 1}/${prompts.length} · Running candidate model...`);
          updatePairSide(i, 'candidate', { status: 'streaming' });

          candRes = await streamProofCompletion({
            token,
            modelId: cleanCandidate,
            prompt,
            systemPrompt: applySystemPrompt ? systemPrompt : '',
            maxTokens: 512,
            temperature: 0.4,
            signal: candCtrl.signal,
            onUpdate: (patch) => updatePairSide(i, 'candidate', patch),
          });
          if (candRes.status === 'error' && isPermanentModelError(candRes.error)) {
            candBlockedError = candRes.error ?? 'Model unavailable for live text inference.';
          }
        }

        if (cancelledRef.current) break;

        // 3. Score both outputs with rubric evaluator
        if (baseRes.status === 'done' && baseRes.output.trim()) {
          setProgressText(`Prompt ${i + 1}/${prompts.length} · Scoring base model...`);
          updatePairSide(i, 'base', { status: 'scoring' });
          try {
            const evaluation = await evaluateBenchmarkOutput({
              modelId: cleanBase,
              prompt,
              systemPrompt: '',
              output: baseRes.output,
            });
            updatePairSide(i, 'base', { status: 'done', evaluation });
          } catch {
            updatePairSide(i, 'base', { status: 'done' });
          }
        }

        if (cancelledRef.current) break;

        if (candRes.status === 'done' && candRes.output.trim()) {
          setProgressText(`Prompt ${i + 1}/${prompts.length} · Scoring candidate model...`);
          updatePairSide(i, 'candidate', { status: 'scoring' });
          try {
            const evaluation = await evaluateBenchmarkOutput({
              modelId: cleanCandidate,
              prompt,
              systemPrompt: applySystemPrompt ? systemPrompt : '',
              output: candRes.output,
            });
            updatePairSide(i, 'candidate', { status: 'done', evaluation });
          } catch {
            updatePairSide(i, 'candidate', { status: 'done' });
          }
        }
      }
      if (!cancelledRef.current) {
        if (baseBlockedError && candBlockedError) {
          setError(
            'Neither selected model supports live chat or text-generation on Hugging Face Inference Providers. Switch to a hosted chat/instruct pair below to run a live proof.'
          );
        } else if (baseBlockedError || candBlockedError) {
          setError(
            'One of the selected models is not currently available for live chat/text-generation on Hugging Face. Try swapping it for a hosted instruct model.'
          );
        } else {
          showNotice('Proof report ready — share the PNG card or insert it into README.md.');
        }
      }
    } finally {
      abortRef.current = null;
      setRunning(false);
      setProgressText(null);
    }
  };

  const handleDownloadProofPng = () => {
    if (!report) return;
    const dataUrl = renderProofCardDataUrl(report, shareUrl);
    if (!dataUrl) return;
    downloadShareCardPng(dataUrl, `modeldeck-proof-${model.id.replace('/', '-')}.png`);
    const bonus = onRecordShare(`proof-png:${model.id}`);
    showNotice(bonus > 0 ? `Proof PNG downloaded. +${bonus} bonus daily runs unlocked!` : 'Proof PNG downloaded.');
  };

  const handleCopyMarkdown = async () => {
    if (!report) return;
    try {
      await navigator.clipboard.writeText(buildProofMarkdownReport(report, shareUrl));
      setCopiedMd(true);
      const bonus = onRecordShare(`proof-md:${model.id}`);
      showNotice(bonus > 0 ? `Markdown copied. +${bonus} bonus daily runs unlocked!` : 'Proof Markdown copied.');
      setTimeout(() => setCopiedMd(false), 1800);
    } catch {
      setError('Could not copy Markdown automatically.');
    }
  };

  const handleCopyProofLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      const bonus = onRecordShare(`proof-link:${model.id}`);
      showNotice(bonus > 0 ? `Proof link copied. +${bonus} bonus daily runs unlocked!` : 'Proof link copied.');
      setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      setError('Could not copy link automatically.');
    }
  };

  const handleInsertReadme = () => {
    if (!report) return;
    onInsertIntoReadme(buildProofMarkdownReport(report, shareUrl));
    setInsertedReadme(true);
    setTimeout(() => setInsertedReadme(false), 2200);
  };

  return (
    <div className="animate-view-enter max-w-5xl mx-auto p-6 lg:p-8 space-y-6 pb-20">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-[22px] font-semibold tracking-[-0.025em] text-[#1D1D1F] dark:text-[#F5F5F7]">
            Base vs. Fine-Tune Proof
          </h2>
          <p className="text-[13px] text-[#6E6E73] dark:text-[#A1A1A6] mt-0.5 max-w-2xl">
            Run identical live prompts against the base model and your release, score both on a 5-part rubric, and publish a proof-backed card directly to your README.md.
          </p>
        </div>
        {!token && (
          <button
            type="button"
            onClick={onOpenConnect}
            className="liquid-glass-pill inline-flex items-center gap-1.5 px-3.5 py-2 text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] rounded-full whitespace-nowrap shrink-0 cursor-pointer"
          >
            <KeyRound className="w-3.5 h-3.5 text-[#0071E3] dark:text-[#2997FF]" />
            Connect HF Token
          </button>
        )}
      </div>

      {/* Configuration card */}
      <section className="liquid-glass-card rounded-3xl p-5 lg:p-6 space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="proof-base-model"
                className="text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]"
              >
                Baseline (Base) model
              </label>
              {model.baseModelDetected && (
                <span className="text-[11px] text-[#0071E3] dark:text-[#2997FF]">Auto-detected</span>
              )}
            </div>
            <input
              id="proof-base-model"
              type="text"
              value={baseModelId}
              onChange={(e) => setBaseModelId(e.target.value)}
              disabled={running}
              placeholder="meta-llama/Llama-3.1-8B-Instruct"
              className="w-full px-3.5 py-2 text-[13px] font-mono bg-[#F5F5F7] dark:bg-[#0D0D0F] border border-transparent focus:border-[#0071E3] dark:focus:border-[#2997FF] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none"
            />
            {!model.baseModelDetected && (
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {SUGGESTED_BASE_MODELS.map((id) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setBaseModelId(id)}
                    className="text-[11px] text-[#6E6E73] dark:text-[#A1A1A6] hover:text-[#0071E3] dark:hover:text-[#2997FF] transition-colors cursor-pointer"
                  >
                    {id.split('/')[1]}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="proof-candidate-model"
              className="block text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]"
            >
              Candidate (Fine-tune) model
            </label>
            <input
              id="proof-candidate-model"
              type="text"
              value={candidateModelId}
              onChange={(e) => setCandidateModelId(e.target.value)}
              disabled={running}
              placeholder="owner/model"
              className="w-full px-3.5 py-2 text-[13px] font-mono bg-[#F5F5F7] dark:bg-[#0D0D0F] border border-transparent focus:border-[#0071E3] dark:focus:border-[#2997FF] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none"
            />
          </div>
        </div>

        {/* Pack selector */}
        <div className="space-y-2">
          <span className="block text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
            Proof evaluation pack
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {PROOF_PACKS.map((pack) => {
              const active = selectedPackId === pack.id;
              return (
                <button
                  key={pack.id}
                  type="button"
                  disabled={running}
                  onClick={() => setSelectedPackId(pack.id)}
                  className={`text-left px-3.5 py-3 rounded-2xl border transition-all cursor-pointer ${
                    active
                      ? 'bg-[#0071E3]/[0.09] dark:bg-[#2997FF]/[0.14] border-[#0071E3]/45 dark:border-[#2997FF]/50'
                      : 'bg-black/[0.02] dark:bg-white/[0.03] border-black/[0.06] dark:border-white/[0.07] hover:border-black/[0.15] dark:hover:border-white/[0.16]'
                  }`}
                >
                  <p className="text-[12px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                    {pack.name}
                  </p>
                  <p className="text-[11px] text-[#6E6E73] dark:text-[#A1A1A6] mt-0.5 line-clamp-2">
                    {pack.description}
                  </p>
                </button>
              );
            })}
            <button
              type="button"
              disabled={running}
              onClick={() => setSelectedPackId('custom')}
              className={`text-left px-3.5 py-3 rounded-2xl border transition-all cursor-pointer ${
                selectedPackId === 'custom'
                  ? 'bg-[#0071E3]/[0.09] dark:bg-[#2997FF]/[0.14] border-[#0071E3]/45 dark:border-[#2997FF]/50'
                  : 'bg-black/[0.02] dark:bg-white/[0.03] border-black/[0.06] dark:border-white/[0.07] hover:border-black/[0.15] dark:hover:border-white/[0.16]'
              }`}
            >
              <p className="text-[12px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                Custom Prompt
              </p>
              <p className="text-[11px] text-[#6E6E73] dark:text-[#A1A1A6] mt-0.5">
                Test one domain-specific prompt head-to-head
              </p>
            </button>
          </div>
        </div>

        {selectedPackId === 'custom' && (
          <textarea
            rows={2}
            value={customPrompt}
            onChange={(e) => setCustomPrompt(e.target.value)}
            disabled={running}
            placeholder="Write the exact prompt both models must answer..."
            className="w-full px-3.5 py-2.5 text-[13px] bg-[#F5F5F7] dark:bg-[#0D0D0F] border border-transparent focus:border-[#0071E3] dark:focus:border-[#2997FF] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none resize-none"
          />
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <label className="inline-flex items-center gap-2 text-[12px] text-[#1D1D1F] dark:text-[#F5F5F7] cursor-pointer">
            <input
              type="checkbox"
              checked={applySystemPrompt}
              disabled={!systemPrompt.trim() || running}
              onChange={(e) => setApplySystemPrompt(e.target.checked)}
              className="w-4 h-4 rounded accent-[#0071E3] dark:accent-[#0A84FF]"
            />
            <span>
              Apply draft <span className="font-mono">system_prompt.md</span> to candidate
              {!systemPrompt.trim() && (
                <span className="text-[#86868B] ml-1">(analyze model first to enable)</span>
              )}
            </span>
          </label>

          <div className="flex items-center gap-2.5">
            {running ? (
              <button
                type="button"
                onClick={handleStop}
                className="px-4 py-2 text-[12px] font-medium text-[#FF3B30] dark:text-[#FF453A] bg-[#FF3B30]/[0.09] hover:bg-[#FF3B30]/[0.15] rounded-full inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                Stop Proof
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleRunProof()}
                className="liquid-glass-blue inline-flex items-center gap-1.5 px-5 py-2 text-[13px] font-medium rounded-full whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                Run Proof Comparison
              </button>
            )}
          </div>
        </div>

        {progressText && (
          <div className="inline-flex items-center gap-2 text-[12px] text-[#0071E3] dark:text-[#2997FF]">
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            <span>{progressText}</span>
          </div>
        )}

        {error && (
          <div className="text-[13px] text-[#FF3B30] dark:text-[#FF453A] bg-[#FF3B30]/[0.08] dark:bg-[#FF453A]/[0.12] rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <span className="leading-relaxed">{error}</span>
            {/chat|text-generation|hosted|available/i.test(error) && (
              <button
                type="button"
                onClick={() => {
                  setBaseModelId('Qwen/Qwen2.5-7B-Instruct');
                  setCandidateModelId('meta-llama/Llama-3.1-8B-Instruct');
                  setError(null);
                }}
                className="liquid-glass-pill px-3.5 py-1.5 text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] rounded-full whitespace-nowrap shrink-0 cursor-pointer"
              >
                Use hosted chat pair
              </button>
            )}
          </div>
        )}
      </section>

      {/* Proof Verdict & Rubric Diff */}
      {report && summary && (
        <>
          <section className="liquid-glass-card rounded-3xl p-6 space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-black/[0.06] dark:border-white/[0.08]">
              <div className="space-y-1">
                <div className="inline-flex items-center gap-2 text-[12px] font-medium text-[#0071E3] dark:text-[#2997FF]">
                  <Award className="w-4 h-4" />
                  <span>{report.packName} · Proof Verdict</span>
                </div>
                <h3 className="text-[28px] font-semibold tracking-[-0.03em] text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums">
                  {summary.scoreDelta === null
                    ? running
                      ? 'Evaluating side-by-side...'
                      : 'Results recorded'
                    : summary.scoreDelta > 0
                    ? `+${summary.scoreDelta} pts vs Base`
                    : summary.scoreDelta < 0
                    ? `${summary.scoreDelta} pts vs Base`
                    : 'Even with Base'}
                </h3>
                <p className="text-[13px] text-[#6E6E73] dark:text-[#A1A1A6] tabular-nums">
                  Candidate {summary.candidateAvg ?? '—'}/100 vs Base {summary.baseAvg ?? '—'}/100
                  {summary.scoredPairs > 0
                    ? ` · ${summary.candidateWins}W / ${summary.ties}T / ${summary.baseWins}L`
                    : ''}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleInsertReadme}
                  disabled={running || summary.scoredPairs === 0}
                  className="liquid-glass-blue inline-flex items-center gap-1.5 px-4 py-2 text-[12px] font-medium rounded-full whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45"
                >
                  {insertedReadme ? <Check className="w-3.5 h-3.5" /> : <FilePlus2 className="w-3.5 h-3.5" />}
                  {insertedReadme ? 'Added to README' : 'Insert into README.md'}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadProofPng}
                  disabled={running}
                  className="liquid-glass-pill inline-flex items-center gap-1.5 px-3.5 py-2 text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] rounded-full whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45"
                >
                  <Download className="w-3.5 h-3.5" />
                  Proof PNG
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyMarkdown()}
                  disabled={running}
                  className="liquid-glass-pill inline-flex items-center gap-1.5 px-3.5 py-2 text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] rounded-full whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45"
                >
                  {copiedMd ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedMd ? 'Copied' : 'Markdown'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyProofLink()}
                  className="liquid-glass-pill inline-flex items-center gap-1.5 px-3.5 py-2 text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] rounded-full whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Link2 className="w-3.5 h-3.5" />}
                  {copiedLink ? 'Link Copied' : 'Share Link'}
                </button>
              </div>
            </div>

            {actionFeedback && (
              <p className="text-[13px] font-medium text-[#248A3D] dark:text-[#30D158] inline-flex items-center gap-1.5">
                <Check className="w-4 h-4 shrink-0" />
                {actionFeedback}
              </p>
            )}

            {/* 5-Dimension Dual Bars */}
            {summary.scoredPairs > 0 && (
              <div className="space-y-3.5">
                <div className="flex items-center justify-between text-[12px] text-[#6E6E73] dark:text-[#A1A1A6]">
                  <span className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                    Rubric breakdown (0–100)
                  </span>
                  <div className="flex items-center gap-4">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-sm bg-[#8E8E93]/60" />
                      Base
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-sm bg-[#0071E3] dark:bg-[#2997FF]" />
                      Candidate
                    </span>
                  </div>
                </div>
                <div className="space-y-3">
                  {summary.dimensions.map((d) => (
                    <div key={d.key} className="space-y-1">
                      <div className="flex items-center justify-between text-[12px]">
                        <span className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">{d.label}</span>
                        <span className="tabular-nums text-[#6E6E73] dark:text-[#A1A1A6]">
                          {d.base} →{' '}
                          <span className="text-[#1D1D1F] dark:text-[#F5F5F7] font-semibold">
                            {d.candidate}
                          </span>{' '}
                          <span
                            className={
                              d.delta > 0
                                ? 'text-[#248A3D] dark:text-[#30D158]'
                                : d.delta < 0
                                ? 'text-[#FF3B30] dark:text-[#FF453A]'
                                : ''
                            }
                          >
                            ({d.delta > 0 ? `+${d.delta}` : d.delta})
                          </span>
                        </span>
                      </div>
                      <div className="space-y-1">
                        <div className="h-1.5 rounded-full bg-black/[0.05] dark:bg-white/[0.07] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#8E8E93]/55 transition-[width] duration-300"
                            style={{ width: `${Math.min(100, d.base)}%` }}
                          />
                        </div>
                        <div className="h-1.5 rounded-full bg-black/[0.05] dark:bg-white/[0.07] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#0071E3] dark:bg-[#2997FF] transition-[width] duration-300"
                            style={{ width: `${Math.min(100, d.candidate)}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* Side-by-side receipts */}
          <div className="space-y-4">
            {report.pairs.map((pair, idx) => {
              const bScore = pair.base.evaluation?.overall;
              const cScore = pair.candidate.evaluation?.overall;
              const delta =
                typeof bScore === 'number' && typeof cScore === 'number' ? cScore - bScore : null;
              return (
                <article key={pair.id} className="liquid-glass-card rounded-3xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-black/[0.06] dark:border-white/[0.08] flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <span className="text-[11px] font-medium text-[#86868B] uppercase tracking-wider">
                        Prompt {idx + 1}
                      </span>
                      <p className="text-[13px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] mt-0.5 leading-relaxed">
                        {pair.prompt}
                      </p>
                    </div>
                    {delta !== null && (
                      <span
                        className={`text-[12px] font-semibold tabular-nums whitespace-nowrap shrink-0 ${
                          delta > 0
                            ? 'text-[#248A3D] dark:text-[#30D158]'
                            : delta < 0
                            ? 'text-[#FF3B30] dark:text-[#FF453A]'
                            : 'text-[#6E6E73] dark:text-[#A1A1A6]'
                        }`}
                      >
                        {delta > 0 ? `Candidate +${delta}` : delta < 0 ? `Base +${Math.abs(delta)}` : 'Tie'}
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-black/[0.06] dark:divide-white/[0.08]">
                    {[
                      { label: 'Base', data: pair.base, accent: false },
                      { label: 'Candidate', data: pair.candidate, accent: true },
                    ].map(({ label, data, accent }) => (
                      <div key={label} className="p-5 space-y-3 min-w-0">
                        <div className="flex items-center justify-between gap-2 text-[12px]">
                          <span
                            className={`font-semibold truncate ${
                              accent
                                ? 'text-[#0071E3] dark:text-[#2997FF]'
                                : 'text-[#6E6E73] dark:text-[#A1A1A6]'
                            }`}
                          >
                            {label} · {data.modelId.split('/')[1] || data.modelId}
                          </span>
                          <span className="tabular-nums text-[#6E6E73] dark:text-[#A1A1A6] whitespace-nowrap shrink-0">
                            {data.status === 'streaming' && 'Streaming...'}
                            {data.status === 'scoring' && 'Scoring...'}
                            {data.status === 'pending' && 'Queued'}
                            {data.status === 'error' && 'Error'}
                            {data.status === 'done' && (
                              <>
                                {data.evaluation ? `${data.evaluation.overall}/100` : 'Unscored'}
                                {data.totalLatencyMs > 0 ? ` · ${data.totalLatencyMs}ms` : ''}
                              </>
                            )}
                          </span>
                        </div>

                        {data.error ? (
                          <p className="text-[12px] text-[#FF3B30] dark:text-[#FF453A] leading-relaxed">
                            {data.error}
                          </p>
                        ) : (
                          <pre className="text-[12px] leading-relaxed whitespace-pre-wrap break-words font-sans text-[#1D1D1F] dark:text-[#F5F5F7] max-h-64 overflow-y-auto workbench-scroll">
                            {data.output || (data.status === 'pending' ? 'Waiting for turn...' : '')}
                          </pre>
                        )}

                        {data.evaluation?.rationale && (
                          <p className="text-[11px] text-[#86868B] dark:text-[#8E8E93] pt-2 border-t border-black/[0.05] dark:border-white/[0.06] leading-relaxed">
                            {data.evaluation.rationale}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
