import React, { useState } from 'react';
import { ChevronRight, ExternalLink, FileCode2, FileText, Loader2, ScanSearch } from 'lucide-react';
import type { HfModelDetails, ModelAnalysisResult, WorkspaceTab } from '../types';
import { formatBytes, formatCompactNumber, formatParameters } from '../utils/formatters';
import { OverviewWeightsCharts } from './ModelWeightsCharts';

interface OverviewPanelProps {
  model: HfModelDetails;
  analysis: ModelAnalysisResult | null;
  analyzing: boolean;
  analyzeProgressBytes?: number;
  analyzeError: string | null;
  onAnalyze: (notes: { userNotes: string; targetAudience: string; domainFocus: string }) => void;
  onNavigateTab: (tab: WorkspaceTab) => void;
  isDark?: boolean;
}

export function OverviewPanel({
  model,
  analysis,
  analyzing,
  analyzeProgressBytes = 0,
  analyzeError,
  onAnalyze,
  onNavigateTab,
  isDark = true,
}: OverviewPanelProps) {
  const [domainFocus, setDomainFocus] = useState('');
  const [targetAudience, setTargetAudience] = useState('');
  const [userNotes, setUserNotes] = useState('');
  const [showAllFiles, setShowAllFiles] = useState(false);

  const visibleFiles = showAllFiles ? model.siblings : model.siblings.slice(0, 10);
  const arch = Array.isArray(model.configJson?.architectures)
    ? String(model.configJson.architectures[0])
    : typeof model.configJson?.model_type === 'string'
    ? model.configJson.model_type
    : '—';
  const contextWindow =
    typeof model.configJson?.max_position_embeddings === 'number'
      ? model.configJson.max_position_embeddings.toLocaleString()
      : model.tokenizerConfig?.model_max_length && model.tokenizerConfig.model_max_length < 1e9
      ? model.tokenizerConfig.model_max_length.toLocaleString()
      : '—';

  const handleRunAnalysis = (e: React.FormEvent) => {
    e.preventDefault();
    onAnalyze({
      domainFocus: domainFocus.trim(),
      targetAudience: targetAudience.trim(),
      userNotes: userNotes.trim(),
    });
  };

  return (
    <div className="animate-view-enter max-w-5xl mx-auto px-6 lg:px-10 py-10 space-y-10">
      {/* Apple-style editorial model header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-6 pb-8 border-b border-black/[0.08] dark:border-white/[0.1]">
        <div className="space-y-2.5 min-w-0">
          <p className="text-[13px] font-medium text-[#0071E3] dark:text-[#2997FF]">
            {model.author}
            {model.pipeline_tag ? ` · ${model.pipeline_tag}` : ''}
            {model.library_name ? ` · ${model.library_name}` : ''}
            {model.private ? ' · Private' : ' · Public'}
          </p>
          <h1 className="text-3xl lg:text-[42px] font-semibold tracking-[-0.03em] leading-[1.08] text-[#1D1D1F] dark:text-[#F5F5F7] text-balance break-words">
            {model.name}
          </h1>
          <p className="text-[15px] text-[#6E6E73] dark:text-[#A1A1A6] max-w-2xl leading-[1.55]">
            {analysis
              ? analysis.summary
              : `${model.fineTuningMethod}${
                  model.baseModelDetected ? ` derived from ${model.baseModelDetected}` : ''
                }. Inspect the repository specifications below and run AI analysis to draft your system prompt and Hugging Face model card.`}
          </p>
        </div>

        <a
          href={`https://huggingface.co/${model.id}`}
          target="_blank"
          rel="noopener noreferrer"
          role="button"
          className="liquid-glass-outline inline-flex items-center gap-1.5 px-4 py-2 text-[13px] font-medium rounded-full whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          Open on Hub
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </div>

      {/* Spec strip — Liquid Glass stat band */}
      <div className="liquid-glass-card grid grid-cols-2 md:grid-cols-4 rounded-3xl divide-y md:divide-y-0 md:divide-x divide-black/[0.06] dark:divide-white/[0.08] overflow-hidden">
        <div className="p-6 space-y-1.5">
          <p className="text-[12px] text-[#6E6E73] dark:text-[#A1A1A6]">Parameters</p>
          <p className="text-2xl font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] font-mono tabular-nums">
            {model.safetensors?.total ? formatParameters(model.safetensors.total) : analysis?.estimatedParameters || '—'}
          </p>
        </div>
        <div className="p-6 space-y-1.5">
          <p className="text-[12px] text-[#6E6E73] dark:text-[#A1A1A6]">Architecture</p>
          <p className="text-[15px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] font-mono truncate pt-1.5" title={arch}>
            {arch}
          </p>
        </div>
        <div className="p-6 space-y-1.5">
          <p className="text-[12px] text-[#6E6E73] dark:text-[#A1A1A6]">Context length</p>
          <p className="text-2xl font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] font-mono tabular-nums">
            {contextWindow}
          </p>
        </div>
        <div className="p-6 space-y-1.5">
          <p className="text-[12px] text-[#6E6E73] dark:text-[#A1A1A6]">Downloads / Likes</p>
          <p className="text-2xl font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] font-mono tabular-nums">
            {formatCompactNumber(model.downloads)} / {formatCompactNumber(model.likes)}
          </p>
        </div>
      </div>

      {/* AI Model Analyzer */}
      <section className="liquid-glass-card rounded-3xl p-7 lg:p-8 space-y-6">
        <div className="space-y-1.5">
          <h2 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7]">
            AI Model Analyzer
          </h2>
          <p className="text-[14px] text-[#6E6E73] dark:text-[#A1A1A6] leading-relaxed">
            Reads config, adapter weights, tokenizer template, training state, and existing README to draft both{' '}
            <code className="text-[12px] bg-black/[0.05] dark:bg-white/[0.08] px-1.5 py-0.5 rounded-md text-[#1D1D1F] dark:text-[#F5F5F7]">
              system_prompt.md
            </code>{' '}
            and a Hugging Face compliant{' '}
            <code className="text-[12px] bg-black/[0.05] dark:bg-white/[0.08] px-1.5 py-0.5 rounded-md text-[#1D1D1F] dark:text-[#F5F5F7]">
              README.md
            </code>.
          </p>
        </div>

        <form onSubmit={handleRunAnalysis} className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="domain-focus" className="block text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                Domain or specialty <span className="text-[#86868B] font-normal">(optional)</span>
              </label>
              <input
                id="domain-focus"
                type="text"
                value={domainFocus}
                onChange={(e) => setDomainFocus(e.target.value)}
                placeholder="e.g. Legal contract review, Python debugging"
                className="w-full px-4 py-2.5 text-[13px] bg-[#F5F5F7] dark:bg-[#0D0D0F] border border-transparent focus:border-[#0071E3] dark:focus:border-[#2997FF] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7] placeholder:text-[#86868B] focus:outline-none focus:ring-2 focus:ring-[#0071E3]/20 dark:focus:ring-[#2997FF]/25 transition-all"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="target-audience" className="block text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                Target audience <span className="text-[#86868B] font-normal">(optional)</span>
              </label>
              <input
                id="target-audience"
                type="text"
                value={targetAudience}
                onChange={(e) => setTargetAudience(e.target.value)}
                placeholder="e.g. Backend engineers, clinicians, analysts"
                className="w-full px-4 py-2.5 text-[13px] bg-[#F5F5F7] dark:bg-[#0D0D0F] border border-transparent focus:border-[#0071E3] dark:focus:border-[#2997FF] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7] placeholder:text-[#86868B] focus:outline-none focus:ring-2 focus:ring-[#0071E3]/20 dark:focus:ring-[#2997FF]/25 transition-all"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="training-notes" className="block text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
              Dataset, training objective, or tone notes <span className="text-[#86868B] font-normal">(optional)</span>
            </label>
            <textarea
              id="training-notes"
              rows={2}
              value={userNotes}
              onChange={(e) => setUserNotes(e.target.value)}
              placeholder="Add any details not present in the repository (dataset name, license, formatting rules, refusal guidelines)..."
              className="w-full px-4 py-2.5 text-[13px] bg-[#F5F5F7] dark:bg-[#0D0D0F] border border-transparent focus:border-[#0071E3] dark:focus:border-[#2997FF] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7] placeholder:text-[#86868B] focus:outline-none focus:ring-2 focus:ring-[#0071E3]/20 dark:focus:ring-[#2997FF]/25 resize-y transition-all"
            />
          </div>

          {analyzeError && (
            <div className="text-[13px] text-[#FF3B30] dark:text-[#FF453A] bg-[#FF3B30]/[0.08] dark:bg-[#FF453A]/[0.12] rounded-2xl px-4 py-3">
              {analyzeError}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
            <p className="text-[12px] text-[#86868B]">
              Detected sources:{' '}
              {[
                model.configJson && 'config.json',
                model.adapterConfig && 'adapter_config.json',
                model.tokenizerConfig && 'tokenizer_config.json',
                model.trainerState && 'trainer_state.json',
                model.readme && 'README.md',
              ]
                .filter(Boolean)
                .join(', ') || 'repository metadata only'}
            </p>
            <button
              type="submit"
              disabled={analyzing}
              className="liquid-glass-blue inline-flex items-center gap-2 px-6 py-2.5 text-[14px] font-medium disabled:opacity-55 rounded-full whitespace-nowrap shrink-0 cursor-pointer"
            >
              {analyzing ? <Loader2 className="w-4 h-4 animate-spin" /> : <ScanSearch className="w-4 h-4" />}
              {analyzing
                ? analyzeProgressBytes > 0
                  ? `Analyzing... ${(analyzeProgressBytes / 1024).toFixed(1)} KB`
                  : 'Analyzing Model...'
                : analysis
                ? 'Re-analyze & Regenerate'
                : 'Analyze & Generate Files'}
            </button>
          </div>
        </form>
      </section>

      {/* Post-analysis findings */}
      {analysis && (
        <section className="animate-view-enter space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7]">
              Analysis Findings
            </h2>
            <div className="flex items-center gap-4 text-[13px] font-medium">
              <button
                type="button"
                onClick={() => onNavigateTab('system-prompt')}
                className="inline-flex items-center gap-1 text-[#0071E3] dark:text-[#2997FF] hover:underline underline-offset-2 whitespace-nowrap cursor-pointer"
              >
                <FileCode2 className="w-3.5 h-3.5" />
                System Prompt
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('model-card')}
                className="inline-flex items-center gap-1 text-[#0071E3] dark:text-[#2997FF] hover:underline underline-offset-2 whitespace-nowrap cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" />
                Model Card
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="liquid-glass-card rounded-3xl p-6 space-y-3">
              <h3 className="text-[14px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">Intended Use Cases</h3>
              <ul className="space-y-2 text-[13px] text-[#6E6E73] dark:text-[#A1A1A6] leading-relaxed list-disc pl-4">
                {analysis.intendedUseCases.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </div>
            <div className="liquid-glass-card rounded-3xl p-6 space-y-3">
              <h3 className="text-[14px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">Key Strengths</h3>
              <ul className="space-y-2 text-[13px] text-[#6E6E73] dark:text-[#A1A1A6] leading-relaxed list-disc pl-4">
                {analysis.strengths.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </div>
            <div className="liquid-glass-card rounded-3xl p-6 space-y-3">
              <h3 className="text-[14px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">Risks &amp; Limitations</h3>
              <ul className="space-y-2 text-[13px] text-[#6E6E73] dark:text-[#A1A1A6] leading-relaxed list-disc pl-4">
                {analysis.risksAndLimitations.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </div>
          </div>

          <div className="liquid-glass-card rounded-3xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                Recommended Inference Configuration
              </h3>
              <button
                type="button"
                onClick={() => onNavigateTab('benchmarks')}
                className="inline-flex items-center gap-0.5 text-[13px] font-medium text-[#0071E3] dark:text-[#2997FF] hover:underline underline-offset-2 cursor-pointer"
              >
                Benchmark now
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-5 text-[13px] pt-1">
              <div>
                <p className="text-[#86868B] text-[12px]">Temperature</p>
                <p className="font-mono font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums mt-1 text-lg">
                  {analysis.recommendedConfig.temperature}
                </p>
              </div>
              <div>
                <p className="text-[#86868B] text-[12px]">Top-p</p>
                <p className="font-mono font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums mt-1 text-lg">
                  {analysis.recommendedConfig.top_p}
                </p>
              </div>
              <div>
                <p className="text-[#86868B] text-[12px]">Max new tokens</p>
                <p className="font-mono font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums mt-1 text-lg">
                  {analysis.recommendedConfig.max_new_tokens}
                </p>
              </div>
              <div>
                <p className="text-[#86868B] text-[12px]">Repetition penalty</p>
                <p className="font-mono font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums mt-1 text-lg">
                  {analysis.recommendedConfig.repetition_penalty}
                </p>
              </div>
            </div>
            {analysis.recommendedConfig.stop_tokens.length > 0 && (
              <p className="text-[12px] text-[#86868B] pt-1">
                Stop tokens:{' '}
                <span className="font-mono text-[#1D1D1F] dark:text-[#F5F5F7]">
                  {analysis.recommendedConfig.stop_tokens.join(' · ')}
                </span>
              </p>
            )}
          </div>
        </section>
      )}

      {/* Parameter Distribution & Tensor Weight Formats */}
      <OverviewWeightsCharts model={model} isDark={isDark} />

      {/* Repository technical metadata */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="liquid-glass-card rounded-3xl overflow-hidden">
          <div className="px-6 py-4 border-b border-black/[0.06] dark:border-white/[0.08]">
            <h2 className="text-[15px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
              Fine-Tuning &amp; Adapter Details
            </h2>
          </div>
          <div className="divide-y divide-black/[0.05] dark:divide-white/[0.06] text-[13px]">
            <div className="flex justify-between gap-4 px-6 py-3">
              <span className="text-[#6E6E73] dark:text-[#A1A1A6]">Method</span>
              <span className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7] text-right">{model.fineTuningMethod}</span>
            </div>
            <div className="flex justify-between gap-4 px-6 py-3">
              <span className="text-[#6E6E73] dark:text-[#A1A1A6]">Base model</span>
              <span className="font-mono text-[#1D1D1F] dark:text-[#F5F5F7] text-right truncate">
                {model.baseModelDetected || 'Not declared'}
              </span>
            </div>
            <div className="flex justify-between gap-4 px-6 py-3">
              <span className="text-[#6E6E73] dark:text-[#A1A1A6]">Precision</span>
              <span className="font-mono text-[#1D1D1F] dark:text-[#F5F5F7] text-right">
                {typeof model.configJson?.torch_dtype === 'string' ? model.configJson.torch_dtype : '—'}
              </span>
            </div>
            <div className="flex justify-between gap-4 px-6 py-3">
              <span className="text-[#6E6E73] dark:text-[#A1A1A6]">Chat template</span>
              <span className="text-[#1D1D1F] dark:text-[#F5F5F7] text-right">
                {model.tokenizerConfig?.has_chat_template ? 'Included in tokenizer_config.json' : 'Not detected'}
              </span>
            </div>
            {model.adapterConfig && (
              <>
                <div className="flex justify-between gap-4 px-6 py-3">
                  <span className="text-[#6E6E73] dark:text-[#A1A1A6]">LoRA rank / alpha</span>
                  <span className="font-mono text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums">
                    r={String(model.adapterConfig.r ?? '—')} / α={String(model.adapterConfig.lora_alpha ?? '—')}
                  </span>
                </div>
                <div className="flex justify-between gap-4 px-6 py-3">
                  <span className="text-[#6E6E73] dark:text-[#A1A1A6]">Target modules</span>
                  <span className="font-mono text-[#1D1D1F] dark:text-[#F5F5F7] text-right truncate max-w-[240px]">
                    {Array.isArray(model.adapterConfig.target_modules)
                      ? model.adapterConfig.target_modules.join(', ')
                      : String(model.adapterConfig.target_modules ?? '—')}
                  </span>
                </div>
              </>
            )}
            <div className="flex justify-between gap-4 px-6 py-3">
              <span className="text-[#6E6E73] dark:text-[#A1A1A6]">Training log</span>
              <span className="text-[#1D1D1F] dark:text-[#F5F5F7] text-right">
                {model.trainerState
                  ? `${model.trainerState.log_history.length} logged points`
                  : 'No trainer_state.json'}
              </span>
            </div>
          </div>
        </div>

        <div className="liquid-glass-card rounded-3xl overflow-hidden">
          <div className="flex items-center justify-between px-6 py-4 border-b border-black/[0.06] dark:border-white/[0.08]">
            <h2 className="text-[15px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">Repository Files</h2>
            <span className="text-[12px] font-mono text-[#86868B] tabular-nums">{model.siblings.length} files</span>
          </div>
          <div className="divide-y divide-black/[0.05] dark:divide-white/[0.06] text-[12px]">
            {visibleFiles.map((file) => (
              <div key={file.rfilename} className="flex items-center justify-between gap-4 px-6 py-2.5">
                <span className="font-mono text-[#1D1D1F] dark:text-[#F5F5F7] truncate">{file.rfilename}</span>
                <span className="font-mono text-[#86868B] tabular-nums shrink-0">{formatBytes(file.size)}</span>
              </div>
            ))}
          </div>
          {model.siblings.length > 10 && (
            <button
              type="button"
              onClick={() => setShowAllFiles((prev) => !prev)}
              className="w-full py-3 text-[12px] font-medium text-[#0071E3] dark:text-[#2997FF] hover:bg-black/[0.03] dark:hover:bg-white/[0.04] border-t border-black/[0.06] dark:border-white/[0.08] transition-colors cursor-pointer"
            >
              {showAllFiles ? 'Show fewer files' : `Show all ${model.siblings.length} files`}
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
