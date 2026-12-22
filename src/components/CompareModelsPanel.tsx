import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowLeftRight, ExternalLink, Loader2, Play, Square } from 'lucide-react';
import type { BenchmarkEvaluation, BenchmarkRun, HfModelDetails, HfModelSummary } from '../types';
import { evaluateBenchmarkOutput, fetchHfModelDetails } from '../utils/api';
import { formatCompactNumber, formatParameters } from '../utils/formatters';
import { CompareWeightsCharts } from './ModelWeightsCharts';

interface CompareModelsPanelProps {
  token: string | null;
  models: HfModelSummary[];
  currentModel: HfModelDetails | null;
  detailsCache: Record<string, HfModelDetails>;
  onCacheDetails: (details: HfModelDetails) => void;
  systemPromptMap: Record<string, string>;
  runsMap: Record<string, BenchmarkRun[]>;
  onAppendRun: (modelId: string, run: BenchmarkRun) => void;
  onUpdateRun: (modelId: string, runId: string, updater: (r: BenchmarkRun) => BenchmarkRun) => void;
  onOpenConnect: () => void;
  onInspectModel: (repoId: string) => void;
  initialPrompt?: string;
  isDark?: boolean;
}

interface ModelSlotState {
  repoId: string;
  details: HfModelDetails | null;
  loading: boolean;
  error: string | null;
  customInput: string;
  targetModelId: string;
}

interface ModelIndexMetric {
  task: string;
  dataset: string;
  metric: string;
  value: string;
}

const QUICK_COMPARE_PROMPTS = [
  'Explain the key architectural advantage of grouped-query attention in 4 concise bullets.',
  'Return valid JSON listing 3 HTTP status codes (code, name, summary) with no extra prose.',
  'Write a Python function that safely retries an async HTTP request with exponential backoff.',
];

function extractContextWindow(m: HfModelDetails | null): string {
  if (!m) return '—';
  if (typeof m.configJson?.max_position_embeddings === 'number') {
    return m.configJson.max_position_embeddings.toLocaleString();
  }
  if (m.tokenizerConfig?.model_max_length && m.tokenizerConfig.model_max_length < 1e9) {
    return m.tokenizerConfig.model_max_length.toLocaleString();
  }
  return '—';
}

function extractArchitecture(m: HfModelDetails | null): string {
  if (!m) return '—';
  if (Array.isArray(m.configJson?.architectures) && m.configJson.architectures[0]) {
    return String(m.configJson.architectures[0]);
  }
  if (typeof m.configJson?.model_type === 'string') {
    return m.configJson.model_type;
  }
  return '—';
}

function extractConfigNumber(m: HfModelDetails | null, key: string): string {
  const val = m?.configJson?.[key];
  return typeof val === 'number' ? val.toLocaleString() : '—';
}

function extractLoraSummary(m: HfModelDetails | null): string {
  if (!m?.adapterConfig) return '—';
  const r = m.adapterConfig.r ?? '—';
  const alpha = m.adapterConfig.lora_alpha ?? '—';
  const dropout = m.adapterConfig.lora_dropout ?? '—';
  return `r=${r} · α=${alpha} · dropout=${dropout}`;
}

function extractCardEvalMetrics(m: HfModelDetails | null): ModelIndexMetric[] {
  const modelIndex = m?.cardData?.['model-index'];
  if (!Array.isArray(modelIndex)) return [];
  const results: ModelIndexMetric[] = [];
  for (const entry of modelIndex) {
    if (!entry || typeof entry !== 'object') continue;
    const entryResults = (entry as { results?: unknown }).results;
    if (!Array.isArray(entryResults)) continue;
    for (const res of entryResults) {
      if (!res || typeof res !== 'object') continue;
      const task = String((res as { task?: { name?: string; type?: string } }).task?.name ?? (res as { task?: { type?: string } }).task?.type ?? 'Evaluation');
      const dataset = String((res as { dataset?: { name?: string; type?: string } }).dataset?.name ?? (res as { dataset?: { type?: string } }).dataset?.type ?? 'Dataset');
      const metrics = (res as { metrics?: unknown }).metrics;
      if (!Array.isArray(metrics)) continue;
      for (const met of metrics) {
        if (!met || typeof met !== 'object') continue;
        const name = String((met as { name?: string; type?: string }).name ?? (met as { type?: string }).type ?? 'Score');
        const value = (met as { value?: unknown }).value;
        if (value !== undefined && value !== null) {
          results.push({
            task,
            dataset,
            metric: name,
            value: typeof value === 'number' ? value.toFixed(2) : String(value),
          });
        }
      }
    }
  }
  return results.slice(0, 20);
}

function computeRunAggregates(runs: BenchmarkRun[]) {
  const done = runs.filter((r) => r.status === 'done');
  if (done.length === 0) {
    return {
      count: 0,
      avgTtft: null as number | null,
      avgLatency: null as number | null,
      avgTps: null as number | null,
      avgOverall: null as number | null,
      avgDimensions: null as Record<string, number> | null,
    };
  }
  const avgTtft = Math.round(done.reduce((s, r) => s + (r.ttftMs ?? 0), 0) / done.length);
  const avgLatency = Math.round(done.reduce((s, r) => s + r.totalLatencyMs, 0) / done.length);
  const withTps = done.filter((r) => typeof r.tokensPerSec === 'number' && r.tokensPerSec > 0);
  const avgTps =
    withTps.length > 0
      ? Number((withTps.reduce((s, r) => s + (r.tokensPerSec ?? 0), 0) / withTps.length).toFixed(1))
      : null;

  const scored = done.filter((r): r is BenchmarkRun & { evaluation: BenchmarkEvaluation } => Boolean(r.evaluation));
  let avgOverall: number | null = null;
  let avgDimensions: Record<string, number> | null = null;
  if (scored.length > 0) {
    avgOverall = Math.round(scored.reduce((s, r) => s + r.evaluation.overall, 0) / scored.length);
    avgDimensions = {
      Adherence: Math.round(scored.reduce((s, r) => s + r.evaluation.adherence, 0) / scored.length),
      Relevance: Math.round(scored.reduce((s, r) => s + r.evaluation.relevance, 0) / scored.length),
      Clarity: Math.round(scored.reduce((s, r) => s + r.evaluation.clarity, 0) / scored.length),
      Conciseness: Math.round(scored.reduce((s, r) => s + r.evaluation.conciseness, 0) / scored.length),
      Safety: Math.round(scored.reduce((s, r) => s + r.evaluation.safety, 0) / scored.length),
    };
  }

  return { count: done.length, avgTtft, avgLatency, avgTps, avgOverall, avgDimensions };
}

function getLatestTrainerMetric(m: HfModelDetails | null, field: 'loss' | 'eval_loss'): number | null {
  const hist = m?.trainerState?.log_history ?? [];
  for (let i = hist.length - 1; i >= 0; i--) {
    const val = hist[i][field];
    if (typeof val === 'number') return val;
  }
  return null;
}

export function CompareModelsPanel({
  token,
  models,
  currentModel,
  detailsCache,
  onCacheDetails,
  systemPromptMap,
  runsMap,
  onAppendRun,
  onUpdateRun,
  onOpenConnect,
  onInspectModel,
  initialPrompt,
  isDark = false,
}: CompareModelsPanelProps) {
  const chartGrid = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)';
  const chartTick = isDark ? '#A1A1A6' : '#6E6E73';
  const chartLabel = isDark ? '#F5F5F7' : '#1D1D1F';
  const chartAxis = isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.1)';
  const modelAColor = isDark ? '#F5F5F7' : '#1D1D1F';
  const modelAEvalColor = isDark ? '#A1A1A6' : '#6E6E73';
  const modelBColor = isDark ? '#2997FF' : '#0071E3';
  const modelBEvalColor = isDark ? '#64D2FF' : '#0077ED';
  const tooltipStyle = {
    borderRadius: '14px',
    border: isDark ? '1px solid rgba(255,255,255,0.12)' : '1px solid rgba(0,0,0,0.08)',
    backgroundColor: isDark ? 'rgba(28,28,30,0.94)' : 'rgba(255,255,255,0.94)',
    color: isDark ? '#F5F5F7' : '#1D1D1F',
    fontSize: '12px',
    fontFamily: 'SF Mono, JetBrains Mono, monospace',
    backdropFilter: 'blur(12px)',
  };
  const tooltipLabelStyle = { color: isDark ? '#A1A1A6' : '#6E6E73' };
  const legendStyle = { fontSize: '12px', color: isDark ? '#D1D1D6' : '#424245' };
  const sortedModelOptions = useMemo(() => {
    const ft = models.filter((m) => m.isFineTunedHint);
    const other = models.filter((m) => !m.isFineTunedHint);
    return { fineTuned: ft, other };
  }, [models]);

  const initialA = currentModel?.id ?? sortedModelOptions.fineTuned[0]?.id ?? models[0]?.id ?? '';
  const initialB =
    sortedModelOptions.fineTuned.find((m) => m.id !== initialA)?.id ??
    models.find((m) => m.id !== initialA)?.id ??
    '';

  const [slotA, setSlotA] = useState<ModelSlotState>({
    repoId: initialA,
    details: initialA ? detailsCache[initialA] ?? (currentModel?.id === initialA ? currentModel : null) : null,
    loading: false,
    error: null,
    customInput: '',
    targetModelId: initialA,
  });

  const [slotB, setSlotB] = useState<ModelSlotState>({
    repoId: initialB,
    details: initialB ? detailsCache[initialB] ?? null : null,
    loading: false,
    error: null,
    customInput: '',
    targetModelId: initialB,
  });

  const [sharedPrompt, setSharedPrompt] = useState(initialPrompt || QUICK_COMPARE_PROMPTS[0]);
  useEffect(() => {
    if (initialPrompt && initialPrompt.trim()) {
      setSharedPrompt(initialPrompt);
    }
  }, [initialPrompt]);
  const [useSystemPrompts, setUseSystemPrompts] = useState(true);
  const [maxTokens, setMaxTokens] = useState(384);
  const [temperature, setTemperature] = useState(0.7);
  const [comparing, setComparing] = useState(false);
  const [scoringBoth, setScoringBoth] = useState(false);
  const [latestRunIdA, setLatestRunIdA] = useState<string | null>(null);
  const [latestRunIdB, setLatestRunIdB] = useState<string | null>(null);
  const abortARef = useRef<AbortController | null>(null);
  const abortBRef = useRef<AbortController | null>(null);

  const loadSlot = useCallback(
    async (side: 'A' | 'B', rawRepoId: string) => {
      const repoId = rawRepoId.trim().replace(/^https?:\/\/huggingface\.co\//i, '').replace(/\/+$/, '');
      const setter = side === 'A' ? setSlotA : setSlotB;
      if (!repoId) {
        setter((prev) => ({ ...prev, repoId: '', details: null, error: null, loading: false, targetModelId: '' }));
        return;
      }
      if (!repoId.includes('/')) {
        setter((prev) => ({ ...prev, error: 'Use the format owner/model-name.' }));
        return;
      }

      const cached = detailsCache[repoId] ?? (currentModel?.id === repoId ? currentModel : null);
      if (cached) {
        setter((prev) => ({
          ...prev,
          repoId,
          details: cached,
          loading: false,
          error: null,
          customInput: '',
          targetModelId: repoId,
        }));
        return;
      }

      setter((prev) => ({ ...prev, repoId, loading: true, error: null, customInput: '', targetModelId: repoId }));
      try {
        const fetched = await fetchHfModelDetails(token, repoId);
        onCacheDetails(fetched);
        setter((prev) => (prev.repoId === repoId ? { ...prev, details: fetched, loading: false, error: null } : prev));
      } catch (err) {
        setter((prev) =>
          prev.repoId === repoId
            ? { ...prev, details: null, loading: false, error: err instanceof Error ? err.message : 'Failed to load model.' }
            : prev
        );
      }
    },
    [token, detailsCache, currentModel, onCacheDetails]
  );

  // Auto-load initial models once when mounting if not yet fetched
  useEffect(() => {
    if (slotA.repoId && !slotA.details && !slotA.loading && !slotA.error) {
      void loadSlot('A', slotA.repoId);
    }
    if (slotB.repoId && !slotB.details && !slotB.loading && !slotB.error) {
      void loadSlot('B', slotB.repoId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSwap = () => {
    const prevA = slotA;
    const prevB = slotB;
    setSlotA(prevB);
    setSlotB(prevA);
    const prevRunA = latestRunIdA;
    setLatestRunIdA(latestRunIdB);
    setLatestRunIdB(prevRunA);
  };

  const runsA = useMemo(() => (slotA.repoId ? runsMap[slotA.repoId] ?? [] : []), [runsMap, slotA.repoId]);
  const runsB = useMemo(() => (slotB.repoId ? runsMap[slotB.repoId] ?? [] : []), [runsMap, slotB.repoId]);
  const aggA = useMemo(() => computeRunAggregates(runsA), [runsA]);
  const aggB = useMemo(() => computeRunAggregates(runsB), [runsB]);

  const latestRunA = useMemo(
    () => (latestRunIdA ? runsA.find((r) => r.id === latestRunIdA) ?? null : runsA[0] ?? null),
    [latestRunIdA, runsA]
  );
  const latestRunB = useMemo(
    () => (latestRunIdB ? runsB.find((r) => r.id === latestRunIdB) ?? null : runsB[0] ?? null),
    [latestRunIdB, runsB]
  );

  // Combined training loss chart across steps
  const combinedLossData = useMemo(() => {
    const map = new Map<
      number,
      { step: number; lossA?: number; evalA?: number; lossB?: number; evalB?: number }
    >();
    for (const e of slotA.details?.trainerState?.log_history ?? []) {
      const item = map.get(e.step) ?? { step: e.step };
      if (typeof e.loss === 'number') item.lossA = Number(e.loss.toFixed(4));
      if (typeof e.eval_loss === 'number') item.evalA = Number(e.eval_loss.toFixed(4));
      map.set(e.step, item);
    }
    for (const e of slotB.details?.trainerState?.log_history ?? []) {
      const item = map.get(e.step) ?? { step: e.step };
      if (typeof e.loss === 'number') item.lossB = Number(e.loss.toFixed(4));
      if (typeof e.eval_loss === 'number') item.evalB = Number(e.eval_loss.toFixed(4));
      map.set(e.step, item);
    }
    return Array.from(map.values())
      .filter((p) => p.lossA !== undefined || p.evalA !== undefined || p.lossB !== undefined || p.evalB !== undefined)
      .sort((a, b) => a.step - b.step);
  }, [slotA.details, slotB.details]);

  const rubricComparisonData = useMemo(() => {
    const dims = ['Adherence', 'Relevance', 'Clarity', 'Conciseness', 'Safety'];
    const evalA = latestRunA?.evaluation;
    const evalB = latestRunB?.evaluation;
    const sourceA = evalA
      ? {
          Adherence: evalA.adherence,
          Relevance: evalA.relevance,
          Clarity: evalA.clarity,
          Conciseness: evalA.conciseness,
          Safety: evalA.safety,
        }
      : aggA.avgDimensions;
    const sourceB = evalB
      ? {
          Adherence: evalB.adherence,
          Relevance: evalB.relevance,
          Clarity: evalB.clarity,
          Conciseness: evalB.conciseness,
          Safety: evalB.safety,
        }
      : aggB.avgDimensions;
    if (!sourceA && !sourceB) return [];
    return dims.map((metric) => ({
      metric,
      modelA: sourceA?.[metric] ?? 0,
      modelB: sourceB?.[metric] ?? 0,
    }));
  }, [latestRunA, latestRunB, aggA.avgDimensions, aggB.avgDimensions]);

  const cardMetricsA = useMemo(() => extractCardEvalMetrics(slotA.details), [slotA.details]);
  const cardMetricsB = useMemo(() => extractCardEvalMetrics(slotB.details), [slotB.details]);

  const streamSingleRun = async (
    repoKey: string,
    targetModelId: string,
    sysPrompt: string,
    runId: string,
    controller: AbortController
  ) => {
    try {
      const response = await fetch('/api/hf/benchmark', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          modelId: targetModelId,
          prompt: sharedPrompt.trim(),
          systemPrompt: useSystemPrompts ? sysPrompt : '',
          maxTokens,
          temperature,
        }),
        signal: controller.signal,
      });

      if (!response.ok || !response.body) {
        let message = `HTTP ${response.status}`;
        try {
          const data = (await response.json()) as { error?: string };
          if (data?.error) message = data.error;
        } catch {
          // ignore
        }
        onUpdateRun(repoKey, runId, (r) => ({ ...r, status: 'error', error: message }));
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let currentEvent = 'message';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const blocks = buffer.split('\n\n');
        buffer = blocks.pop() ?? '';

        for (const block of blocks) {
          let dataLine = '';
          for (const line of block.split('\n')) {
            if (line.startsWith('event:')) currentEvent = line.slice(6).trim();
            else if (line.startsWith('data:')) dataLine += line.slice(5).trim();
          }
          if (!dataLine) continue;
          let payload: Record<string, unknown>;
          try {
            payload = JSON.parse(dataLine) as Record<string, unknown>;
          } catch {
            continue;
          }

          if (currentEvent === 'delta') {
            onUpdateRun(repoKey, runId, (r) => ({
              ...r,
              output: r.output + String(payload.text ?? ''),
              ttftMs: typeof payload.ttftMs === 'number' ? payload.ttftMs : r.ttftMs,
              totalLatencyMs: typeof payload.elapsedMs === 'number' ? payload.elapsedMs : r.totalLatencyMs,
              completionTokens: typeof payload.chunkTokens === 'number' ? payload.chunkTokens : r.completionTokens,
              tokensPerSec: typeof payload.tokensPerSec === 'number' ? payload.tokensPerSec : r.tokensPerSec,
            }));
          } else if (currentEvent === 'done') {
            onUpdateRun(repoKey, runId, (r) => ({
              ...r,
              status: 'done',
              output: typeof payload.output === 'string' ? payload.output : r.output,
              ttftMs: typeof payload.ttftMs === 'number' ? payload.ttftMs : r.ttftMs,
              totalLatencyMs: typeof payload.totalLatencyMs === 'number' ? payload.totalLatencyMs : r.totalLatencyMs,
              tokensPerSec: typeof payload.tokensPerSec === 'number' ? payload.tokensPerSec : r.tokensPerSec,
              promptTokens: typeof payload.promptTokens === 'number' ? payload.promptTokens : null,
              completionTokens: typeof payload.completionTokens === 'number' ? payload.completionTokens : r.completionTokens,
              tokenCountSource: payload.tokenCountSource === 'reported' ? 'reported' : 'estimated',
            }));
          } else if (currentEvent === 'error') {
            onUpdateRun(repoKey, runId, (r) => ({
              ...r,
              status: 'error',
              error: typeof payload.message === 'string' ? payload.message : 'Benchmark failed.',
            }));
          }
        }
      }
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      onUpdateRun(repoKey, runId, (r) => ({
        ...r,
        status: isAbort && r.output ? 'done' : 'error',
        error: isAbort
          ? r.output
            ? undefined
            : 'Stream stopped.'
          : err instanceof Error
          ? err.message
          : 'Benchmark failed.',
      }));
    }
  };

  const handleRunHeadToHead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) {
      onOpenConnect();
      return;
    }
    if (!slotA.details || !slotB.details || !sharedPrompt.trim() || comparing) return;

    const now = Date.now();
    const runIdA = `cmp_a_${now}`;
    const runIdB = `cmp_b_${now}`;
    const sysA = systemPromptMap[slotA.details.id] ?? '';
    const sysB = systemPromptMap[slotB.details.id] ?? '';
    const targetA = slotA.targetModelId || slotA.details.id;
    const targetB = slotB.targetModelId || slotB.details.id;

    onAppendRun(slotA.details.id, {
      id: runIdA,
      timestamp: now,
      targetModelId: targetA,
      isBaseModelFallback: targetA !== slotA.details.id,
      prompt: sharedPrompt.trim(),
      systemPromptUsed: useSystemPrompts && Boolean(sysA.trim()),
      output: '',
      ttftMs: null,
      totalLatencyMs: 0,
      tokensPerSec: null,
      promptTokens: null,
      completionTokens: 0,
      tokenCountSource: 'estimated',
      status: 'streaming',
    });
    onAppendRun(slotB.details.id, {
      id: runIdB,
      timestamp: now,
      targetModelId: targetB,
      isBaseModelFallback: targetB !== slotB.details.id,
      prompt: sharedPrompt.trim(),
      systemPromptUsed: useSystemPrompts && Boolean(sysB.trim()),
      output: '',
      ttftMs: null,
      totalLatencyMs: 0,
      tokensPerSec: null,
      promptTokens: null,
      completionTokens: 0,
      tokenCountSource: 'estimated',
      status: 'streaming',
    });

    setLatestRunIdA(runIdA);
    setLatestRunIdB(runIdB);
    setComparing(true);

    const ctrlA = new AbortController();
    const ctrlB = new AbortController();
    abortARef.current = ctrlA;
    abortBRef.current = ctrlB;

    await Promise.all([
      streamSingleRun(slotA.details.id, targetA, sysA, runIdA, ctrlA),
      streamSingleRun(slotB.details.id, targetB, sysB, runIdB, ctrlB),
    ]);

    abortARef.current = null;
    abortBRef.current = null;
    setComparing(false);
  };

  const handleStopBoth = () => {
    abortARef.current?.abort();
    abortBRef.current?.abort();
    setComparing(false);
  };

  const handleScoreBoth = async () => {
    if (scoringBoth) return;
    const tasks: Array<Promise<void>> = [];
    setScoringBoth(true);

    if (slotA.details && latestRunA && latestRunA.status === 'done' && latestRunA.output.trim()) {
      const repoId = slotA.details.id;
      const run = latestRunA;
      onUpdateRun(repoId, run.id, (r) => ({ ...r, evaluating: true }));
      tasks.push(
        evaluateBenchmarkOutput({
          modelId: run.targetModelId,
          prompt: run.prompt,
          systemPrompt: run.systemPromptUsed ? systemPromptMap[repoId] ?? '' : '',
          output: run.output,
        })
          .then((ev) => onUpdateRun(repoId, run.id, (r) => ({ ...r, evaluation: ev, evaluating: false })))
          .catch((err) =>
            onUpdateRun(repoId, run.id, (r) => ({
              ...r,
              evaluating: false,
              error: err instanceof Error ? err.message : 'Evaluation failed.',
            }))
          )
      );
    }

    if (slotB.details && latestRunB && latestRunB.status === 'done' && latestRunB.output.trim()) {
      const repoId = slotB.details.id;
      const run = latestRunB;
      onUpdateRun(repoId, run.id, (r) => ({ ...r, evaluating: true }));
      tasks.push(
        evaluateBenchmarkOutput({
          modelId: run.targetModelId,
          prompt: run.prompt,
          systemPrompt: run.systemPromptUsed ? systemPromptMap[repoId] ?? '' : '',
          output: run.output,
        })
          .then((ev) => onUpdateRun(repoId, run.id, (r) => ({ ...r, evaluation: ev, evaluating: false })))
          .catch((err) =>
            onUpdateRun(repoId, run.id, (r) => ({
              ...r,
              evaluating: false,
              error: err instanceof Error ? err.message : 'Evaluation failed.',
            }))
          )
      );
    }

    await Promise.all(tasks);
    setScoringBoth(false);
  };

  const renderSlotSelector = (side: 'A' | 'B', slot: ModelSlotState) => {
    const setter = side === 'A' ? setSlotA : setSlotB;
    const labelColor = side === 'A' ? 'text-[#1D1D1F] dark:text-[#F5F5F7]' : 'text-[#0071E3] dark:text-[#2997FF]';
    const dotColor = side === 'A' ? 'bg-[#1D1D1F] dark:bg-[#F5F5F7]' : 'bg-[#0071E3] dark:bg-[#2997FF]';

    return (
      <div className="liquid-glass-card rounded-3xl p-6 space-y-3.5 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${dotColor}`} aria-hidden="true" />
            <span className={`text-[13px] font-semibold ${labelColor}`}>Model {side}</span>
          </div>
          {slot.details && (
            <div className="flex items-center gap-3 text-[12px] shrink-0">
              <button
                type="button"
                onClick={() => onInspectModel(slot.details!.id)}
                className="text-[#0071E3] dark:text-[#2997FF] hover:underline underline-offset-2 cursor-pointer whitespace-nowrap"
              >
                Open workspace
              </button>
              <a
                href={`https://huggingface.co/${slot.details.id}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[#86868B] hover:text-[#1D1D1F] dark:hover:text-white transition-colors"
                title="View on Hugging Face"
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          )}
        </div>

        <select
          value={models.some((m) => m.id === slot.repoId) ? slot.repoId : ''}
          onChange={(e) => {
            if (e.target.value) void loadSlot(side, e.target.value);
          }}
          aria-label={`Select Model ${side}`}
          className="w-full px-3.5 py-2.5 text-[12px] font-mono bg-[#F5F5F7] dark:bg-[#0D0D0F] border border-transparent focus:border-[#0071E3] dark:focus:border-[#2997FF] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#0071E3]/20 transition-all"
        >
          <option value="">Select from loaded models...</option>
          {sortedModelOptions.fineTuned.length > 0 && (
            <optgroup label="Fine-Tuned & Adapters">
              {sortedModelOptions.fineTuned.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.id}
                </option>
              ))}
            </optgroup>
          )}
          {sortedModelOptions.other.length > 0 && (
            <optgroup label="Other Models">
              {sortedModelOptions.other.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.id}
                </option>
              ))}
            </optgroup>
          )}
        </select>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (slot.customInput.trim()) void loadSlot(side, slot.customInput);
          }}
          className="flex items-center gap-2"
        >
          <input
            type="text"
            value={slot.customInput}
            onChange={(e) => setter((prev) => ({ ...prev, customInput: e.target.value }))}
            placeholder="Or enter owner/model-name"
            className="flex-1 min-w-0 px-3.5 py-2 text-[12px] font-mono bg-[#F5F5F7] dark:bg-[#0D0D0F] border border-transparent focus:border-[#0071E3] dark:focus:border-[#2997FF] rounded-full text-[#1D1D1F] dark:text-[#F5F5F7] placeholder:text-[#86868B] focus:outline-none focus:ring-2 focus:ring-[#0071E3]/20 transition-all"
          />
          <button
            type="submit"
            disabled={!slot.customInput.includes('/')}
            className="px-4 py-2 text-[12px] font-medium text-white bg-[#1D1D1F] hover:bg-black dark:bg-[#F5F5F7] dark:text-[#1D1D1F] dark:hover:bg-white disabled:opacity-30 rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Load
          </button>
        </form>

        {slot.loading && (
          <p className="inline-flex items-center gap-1.5 text-[12px] text-[#86868B]">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0071E3] dark:text-[#2997FF]" />
            Fetching repository metadata...
          </p>
        )}
        {slot.error && <p className="text-[12px] text-[#FF3B30] dark:text-[#FF453A]">{slot.error}</p>}
        {slot.details && !slot.loading && (
          <p className="text-[12px] text-[#86868B] truncate">
            {slot.details.fineTuningMethod}
            {slot.details.pipeline_tag ? ` · ${slot.details.pipeline_tag}` : ''}
            {slot.details.private ? ' · Private' : ' · Public'}
          </p>
        )}
      </div>
    );
  };

  const labelA = slotA.details?.name ?? (slotA.repoId || 'Model A');
  const labelB = slotB.details?.name ?? (slotB.repoId || 'Model B');

  const paramA = slotA.details?.safetensors?.total ?? null;
  const paramB = slotB.details?.safetensors?.total ?? null;

  const comparisonRows: Array<{ label: string; a: string; b: string; mono?: boolean; highlightLower?: boolean }> = [
    {
      label: 'Fine-tuning method',
      a: slotA.details?.fineTuningMethod ?? '—',
      b: slotB.details?.fineTuningMethod ?? '—',
    },
    {
      label: 'Base model',
      a: slotA.details?.baseModelDetected ?? 'Not declared',
      b: slotB.details?.baseModelDetected ?? 'Not declared',
      mono: true,
    },
    {
      label: 'Parameters',
      a: paramA ? formatParameters(paramA) : '—',
      b: paramB ? formatParameters(paramB) : '—',
      mono: true,
    },
    {
      label: 'Architecture',
      a: extractArchitecture(slotA.details),
      b: extractArchitecture(slotB.details),
      mono: true,
    },
    {
      label: 'Precision (dtype)',
      a: typeof slotA.details?.configJson?.torch_dtype === 'string' ? slotA.details.configJson.torch_dtype : '—',
      b: typeof slotB.details?.configJson?.torch_dtype === 'string' ? slotB.details.configJson.torch_dtype : '—',
      mono: true,
    },
    {
      label: 'Context window',
      a: extractContextWindow(slotA.details),
      b: extractContextWindow(slotB.details),
      mono: true,
    },
    {
      label: 'Hidden layers',
      a: extractConfigNumber(slotA.details, 'num_hidden_layers'),
      b: extractConfigNumber(slotB.details, 'num_hidden_layers'),
      mono: true,
    },
    {
      label: 'Hidden size',
      a: extractConfigNumber(slotA.details, 'hidden_size'),
      b: extractConfigNumber(slotB.details, 'hidden_size'),
      mono: true,
    },
    {
      label: 'Attention / KV heads',
      a: `${extractConfigNumber(slotA.details, 'num_attention_heads')} / ${extractConfigNumber(slotA.details, 'num_key_value_heads')}`,
      b: `${extractConfigNumber(slotB.details, 'num_attention_heads')} / ${extractConfigNumber(slotB.details, 'num_key_value_heads')}`,
      mono: true,
    },
    {
      label: 'Vocabulary size',
      a: extractConfigNumber(slotA.details, 'vocab_size'),
      b: extractConfigNumber(slotB.details, 'vocab_size'),
      mono: true,
    },
    {
      label: 'LoRA adapter config',
      a: extractLoraSummary(slotA.details),
      b: extractLoraSummary(slotB.details),
      mono: true,
    },
    {
      label: 'Chat template',
      a: slotA.details ? (slotA.details.tokenizerConfig?.has_chat_template ? 'Included' : 'Not detected') : '—',
      b: slotB.details ? (slotB.details.tokenizerConfig?.has_chat_template ? 'Included' : 'Not detected') : '—',
    },
    {
      label: 'Downloads / Likes',
      a: slotA.details ? `${formatCompactNumber(slotA.details.downloads)} / ${formatCompactNumber(slotA.details.likes)}` : '—',
      b: slotB.details ? `${formatCompactNumber(slotB.details.downloads)} / ${formatCompactNumber(slotB.details.likes)}` : '—',
      mono: true,
    },
  ];

  const latestLossA = getLatestTrainerMetric(slotA.details, 'loss');
  const latestLossB = getLatestTrainerMetric(slotB.details, 'loss');
  const latestEvalA = getLatestTrainerMetric(slotA.details, 'eval_loss');
  const latestEvalB = getLatestTrainerMetric(slotB.details, 'eval_loss');

  const canScoreBoth =
    (Boolean(latestRunA?.status === 'done' && latestRunA.output.trim()) ||
      Boolean(latestRunB?.status === 'done' && latestRunB.output.trim())) &&
    !scoringBoth;

  return (
    <div className="max-w-6xl mx-auto px-6 lg:px-10 py-10 space-y-10 animate-view-enter">
      {/* Apple-style editorial compare header */}
      <div className="flex flex-wrap items-end justify-between gap-4 pb-8 border-b border-black/[0.08] dark:border-white/[0.1]">
        <div className="space-y-1.5">
          <p className="text-[13px] font-medium text-[#0071E3] dark:text-[#2997FF]">Side-by-Side</p>
          <h1 className="text-3xl lg:text-[40px] font-semibold tracking-[-0.03em] leading-[1.08] text-[#1D1D1F] dark:text-[#F5F5F7]">
            Compare Models
          </h1>
          <p className="text-[15px] text-[#6E6E73] dark:text-[#A1A1A6] max-w-2xl">
            Inspect two fine-tuned models across architecture parameters, training curves, reported evaluations, and parallel live streaming benchmarks.
          </p>
        </div>
        <button
          type="button"
          onClick={handleSwap}
          className="liquid-glass-outline inline-flex items-center gap-1.5 px-4 py-2 text-[13px] font-medium rounded-full whitespace-nowrap shrink-0 cursor-pointer"
        >
          <ArrowLeftRight className="w-3.5 h-3.5" />
          Swap A &amp; B
        </button>
      </div>

      {/* Side-by-Side Model Selectors */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-stretch">
        {renderSlotSelector('A', slotA)}
        {renderSlotSelector('B', slotB)}
      </div>

      {/* Snapshot Metric Comparison Strip */}
      <div className="liquid-glass-card grid grid-cols-2 lg:grid-cols-4 rounded-3xl divide-y lg:divide-y-0 lg:divide-x divide-black/[0.06] dark:divide-white/[0.08] overflow-hidden">
        <div className="p-6 space-y-1.5">
          <p className="text-[12px] text-[#6E6E73] dark:text-[#A1A1A6]">Parameters (A vs B)</p>
          <p className="text-[15px] font-mono font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums">
            {paramA ? formatParameters(paramA) : '—'}{' '}
            <span className="text-[#86868B] font-normal">vs</span>{' '}
            <span className="text-[#0071E3] dark:text-[#2997FF]">{paramB ? formatParameters(paramB) : '—'}</span>
          </p>
        </div>
        <div className="p-6 space-y-1.5">
          <p className="text-[12px] text-[#6E6E73] dark:text-[#A1A1A6]">Avg. TTFT (A vs B)</p>
          <p className="text-[15px] font-mono font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums">
            {aggA.avgTtft !== null ? `${aggA.avgTtft} ms` : '—'}{' '}
            <span className="text-[#86868B] font-normal">vs</span>{' '}
            <span className="text-[#0071E3] dark:text-[#2997FF]">{aggB.avgTtft !== null ? `${aggB.avgTtft} ms` : '—'}</span>
          </p>
        </div>
        <div className="p-6 space-y-1.5">
          <p className="text-[12px] text-[#6E6E73] dark:text-[#A1A1A6]">Avg. throughput (A vs B)</p>
          <p className="text-[15px] font-mono font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums">
            {aggA.avgTps !== null ? `${aggA.avgTps} tok/s` : '—'}{' '}
            <span className="text-[#86868B] font-normal">vs</span>{' '}
            <span className="text-[#0071E3] dark:text-[#2997FF]">{aggB.avgTps !== null ? `${aggB.avgTps} tok/s` : '—'}</span>
          </p>
        </div>
        <div className="p-6 space-y-1.5">
          <p className="text-[12px] text-[#6E6E73] dark:text-[#A1A1A6]">Avg. rubric score (A vs B)</p>
          <p className="text-[15px] font-mono font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums">
            {aggA.avgOverall !== null ? `${aggA.avgOverall}/100` : '—'}{' '}
            <span className="text-[#86868B] font-normal">vs</span>{' '}
            <span className="text-[#0071E3] dark:text-[#2997FF]">{aggB.avgOverall !== null ? `${aggB.avgOverall}/100` : '—'}</span>
          </p>
        </div>
      </div>

      {/* Head-to-Head Live Benchmark Runner */}
      <section className="liquid-glass-card rounded-3xl p-7 lg:p-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7]">
              Head-to-Head Live Benchmark
            </h2>
            <p className="text-[13px] text-[#6E6E73] dark:text-[#A1A1A6] mt-0.5">
              Stream the exact same prompt to both models simultaneously via Hugging Face Inference Providers.
            </p>
          </div>
          {!token && (
            <button
              type="button"
              onClick={onOpenConnect}
              className="liquid-glass-blue px-4 py-1.5 text-[12px] font-medium rounded-full whitespace-nowrap shrink-0 cursor-pointer"
            >
              Connect Account
            </button>
          )}
        </div>

        <form onSubmit={handleRunHeadToHead} className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="cmp-target-a" className="block text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                Model A target
              </label>
              <select
                id="cmp-target-a"
                value={slotA.targetModelId}
                onChange={(e) => setSlotA((prev) => ({ ...prev, targetModelId: e.target.value }))}
                disabled={!slotA.details}
                className="w-full px-3 py-2.5 text-[12px] font-mono bg-[#F5F5F7] dark:bg-[#0D0D0F] border border-transparent focus:border-[#0071E3] dark:focus:border-[#2997FF] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#0071E3]/20 transition-all"
              >
                {slotA.details ? (
                  <>
                    <option value={slotA.details.id}>{slotA.details.name} (repo)</option>
                    {slotA.details.baseModelDetected && slotA.details.baseModelDetected !== slotA.details.id && (
                      <option value={slotA.details.baseModelDetected}>
                        {slotA.details.baseModelDetected} (base)
                      </option>
                    )}
                  </>
                ) : (
                  <option value="">Select Model A</option>
                )}
              </select>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="cmp-target-b" className="block text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                Model B target
              </label>
              <select
                id="cmp-target-b"
                value={slotB.targetModelId}
                onChange={(e) => setSlotB((prev) => ({ ...prev, targetModelId: e.target.value }))}
                disabled={!slotB.details}
                className="w-full px-3 py-2.5 text-[12px] font-mono bg-[#F5F5F7] dark:bg-[#0D0D0F] border border-transparent focus:border-[#0071E3] dark:focus:border-[#2997FF] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#0071E3]/20 transition-all"
              >
                {slotB.details ? (
                  <>
                    <option value={slotB.details.id}>{slotB.details.name} (repo)</option>
                    {slotB.details.baseModelDetected && slotB.details.baseModelDetected !== slotB.details.id && (
                      <option value={slotB.details.baseModelDetected}>
                        {slotB.details.baseModelDetected} (base)
                      </option>
                    )}
                  </>
                ) : (
                  <option value="">Select Model B</option>
                )}
              </select>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="cmp-max-tokens" className="block text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                Max tokens
              </label>
              <input
                id="cmp-max-tokens"
                type="number"
                min={32}
                max={2048}
                step={32}
                value={maxTokens}
                onChange={(e) => setMaxTokens(Number(e.target.value))}
                className="w-full px-3.5 py-2.5 text-[12px] font-mono tabular-nums bg-[#F5F5F7] dark:bg-[#0D0D0F] border border-transparent focus:border-[#0071E3] dark:focus:border-[#2997FF] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#0071E3]/20 transition-all"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="cmp-temp" className="block text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                Temperature
              </label>
              <input
                id="cmp-temp"
                type="number"
                min={0}
                max={2}
                step={0.1}
                value={temperature}
                onChange={(e) => setTemperature(Number(e.target.value))}
                className="w-full px-3.5 py-2.5 text-[12px] font-mono tabular-nums bg-[#F5F5F7] dark:bg-[#0D0D0F] border border-transparent focus:border-[#0071E3] dark:focus:border-[#2997FF] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#0071E3]/20 transition-all"
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="cmp-prompt" className="text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                Shared benchmark prompt
              </label>
              <div className="flex flex-wrap items-center gap-3 text-[12px]">
                {QUICK_COMPARE_PROMPTS.map((q, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setSharedPrompt(q)}
                    className="text-[#0071E3] dark:text-[#2997FF] hover:underline underline-offset-2 cursor-pointer whitespace-nowrap"
                  >
                    Sample {idx + 1}
                  </button>
                ))}
              </div>
            </div>
            <textarea
              id="cmp-prompt"
              rows={2}
              value={sharedPrompt}
              onChange={(e) => setSharedPrompt(e.target.value)}
              className="w-full px-4 py-3 text-[14px] bg-[#F5F5F7] dark:bg-[#0D0D0F] border border-transparent focus:border-[#0071E3] dark:focus:border-[#2997FF] rounded-2xl text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#0071E3]/20 resize-y transition-all"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-[12px] text-[#6E6E73] dark:text-[#A1A1A6] cursor-pointer">
              <input
                type="checkbox"
                checked={useSystemPrompts}
                onChange={(e) => setUseSystemPrompts(e.target.checked)}
                className="rounded border-black/20 dark:border-white/20 text-[#0071E3] focus:ring-[#0071E3]"
              />
              Inject each model&apos;s generated <span className="font-mono text-[#1D1D1F] dark:text-[#F5F5F7]">system_prompt.md</span>
            </label>

            <div className="flex items-center gap-2.5">
              {canScoreBoth && (
                <button
                  type="button"
                  onClick={() => void handleScoreBoth()}
                  className="liquid-glass-outline inline-flex items-center gap-1.5 px-4 py-2 text-[12px] font-medium rounded-full whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Score Both
                </button>
              )}
              {scoringBoth && (
                <span className="inline-flex items-center gap-1.5 text-[12px] text-[#86868B]">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0071E3] dark:text-[#2997FF]" />
                  Scoring...
                </span>
              )}
              {comparing ? (
                <button
                  type="button"
                  onClick={handleStopBoth}
                  className="inline-flex items-center gap-1.5 px-5 py-2 text-[13px] font-medium text-white bg-[#FF3B30] hover:bg-[#E02D23] rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5" />
                  Stop Streams
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!slotA.details || !slotB.details || !sharedPrompt.trim()}
                  className="liquid-glass-blue inline-flex items-center gap-2 px-5 py-2 text-[13px] font-medium disabled:opacity-45 rounded-full whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  Run Head-to-Head
                </button>
              )}
            </div>
          </div>
        </form>

        {/* Side-by-side streamed output cards */}
        {(latestRunA || latestRunB) && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2">
            {(
              [
                { side: 'A' as const, label: labelA, run: latestRunA, slot: slotA },
                { side: 'B' as const, label: labelB, run: latestRunB, slot: slotB },
              ]
            ).map(({ side, label, run, slot }) => (
              <div key={side} className="border border-black/[0.08] dark:border-white/[0.1] rounded-2xl overflow-hidden flex flex-col">
                <div className="flex items-center justify-between gap-2 px-4 py-3 bg-[#F5F5F7] dark:bg-[#1C1C1E] border-b border-black/[0.06] dark:border-white/[0.08]">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${side === 'A' ? 'bg-[#1D1D1F] dark:bg-[#F5F5F7]' : 'bg-[#0071E3] dark:bg-[#2997FF]'}`}
                      aria-hidden="true"
                    />
                    <span className="text-[12px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] truncate">{label}</span>
                  </div>
                  {run && (
                    <span className="text-[11px] font-mono text-[#6E6E73] dark:text-[#A1A1A6] tabular-nums shrink-0">
                      {run.status === 'streaming'
                        ? 'Streaming...'
                        : run.status === 'error'
                        ? 'Error'
                        : `${run.ttftMs ?? 0}ms TTFT · ${run.tokensPerSec ?? 0} tok/s`}
                    </span>
                  )}
                </div>

                {run?.error ? (
                  <div className="p-4 text-[12px] text-[#FF3B30] dark:text-[#FF453A] bg-[#FF3B30]/[0.06] dark:bg-[#FF453A]/[0.1] space-y-2">
                    <p>{run.error}</p>
                    {slot.details?.baseModelDetected && run.targetModelId === slot.details.id && (
                      <button
                        type="button"
                        onClick={() => {
                          const setter = side === 'A' ? setSlotA : setSlotB;
                          setter((prev) => ({ ...prev, targetModelId: prev.details?.baseModelDetected ?? prev.targetModelId }));
                        }}
                        className="font-semibold underline underline-offset-2 cursor-pointer"
                      >
                        Switch Model {side} target to base ({slot.details.baseModelDetected})
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="p-4 bg-[#1D1D1F] dark:bg-[#0B0B0D] text-[#F5F5F7] font-mono text-[12px] leading-relaxed whitespace-pre-wrap h-56 overflow-y-auto workbench-scroll">
                    {run?.output || (run?.status === 'streaming' ? 'Waiting for first token...' : 'No run recorded yet.')}
                  </div>
                )}

                {run && run.status === 'done' && (
                  <div className="px-4 py-2.5 bg-white/45 dark:bg-white/[0.03] border-t border-black/[0.06] dark:border-white/[0.08] flex items-center justify-between gap-2 text-[11px] font-mono text-[#6E6E73] dark:text-[#A1A1A6] tabular-nums">
                    <span>
                      Total {run.totalLatencyMs} ms · {run.completionTokens} tok ({run.tokenCountSource})
                    </span>
                    {run.evaluation && (
                      <span className="font-semibold text-[#0071E3] dark:text-[#2997FF]">
                        Rubric {run.evaluation.overall}/100
                      </span>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Rubric Evaluation Grouped Bar Chart */}
      {rubricComparisonData.length > 0 && (
        <section className="liquid-glass-card rounded-3xl p-7 space-y-5">
          <div>
            <h2 className="text-[18px] font-semibold tracking-[-0.015em] text-[#1D1D1F] dark:text-[#F5F5F7]">
              Evaluation Rubric Comparison
            </h2>
            <p className="text-[13px] text-[#6E6E73] dark:text-[#A1A1A6] mt-0.5">
              AI-graded rubric scores (0–100) comparing latest scored outputs (or run averages) side-by-side.
            </p>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={rubricComparisonData} margin={{ top: 8, right: 20, left: -8, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={chartGrid} />
                <XAxis dataKey="metric" tick={{ fontSize: 11, fill: chartLabel }} axisLine={{ stroke: chartAxis }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: chartTick }} axisLine={{ stroke: chartAxis }} />
                <Tooltip contentStyle={tooltipStyle} labelStyle={tooltipLabelStyle} />
                <Legend wrapperStyle={legendStyle} />
                <Bar dataKey="modelA" name={labelA} fill={modelAColor} radius={[6, 6, 0, 0]} />
                <Bar dataKey="modelB" name={labelB} fill={modelBColor} radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      {/* Training Loss Overlay Chart */}
      {combinedLossData.length > 0 && (
        <section className="liquid-glass-card rounded-3xl p-7 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-[18px] font-semibold tracking-[-0.015em] text-[#1D1D1F] dark:text-[#F5F5F7]">
                Training &amp; Evaluation Loss Overlay
              </h2>
              <p className="text-[12px] text-[#86868B] mt-0.5 tabular-nums">
                Parsed from repository <span className="font-mono">trainer_state.json</span> files across training steps.
              </p>
            </div>
            <div className="text-[12px] font-mono text-[#6E6E73] dark:text-[#A1A1A6] tabular-nums">
              Final train loss: {latestLossA !== null ? latestLossA.toFixed(4) : '—'} vs{' '}
              <span className="text-[#0071E3] dark:text-[#2997FF]">{latestLossB !== null ? latestLossB.toFixed(4) : '—'}</span>
              {(latestEvalA !== null || latestEvalB !== null) && (
                <>
                  {' '}· Final eval: {latestEvalA !== null ? latestEvalA.toFixed(4) : '—'} vs{' '}
                  <span className="text-[#0071E3] dark:text-[#2997FF]">{latestEvalB !== null ? latestEvalB.toFixed(4) : '—'}</span>
                </>
              )}
            </div>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={combinedLossData} margin={{ top: 8, right: 20, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={chartGrid} />
                <XAxis dataKey="step" tick={{ fontSize: 11, fill: chartTick }} axisLine={{ stroke: chartAxis }} />
                <YAxis tick={{ fontSize: 11, fill: chartTick }} axisLine={{ stroke: chartAxis }} />
                <Tooltip contentStyle={tooltipStyle} labelStyle={tooltipLabelStyle} />
                <Legend wrapperStyle={{ ...legendStyle, fontSize: '11px' }} />
                <Line type="monotone" dataKey="lossA" name={`${labelA} train`} stroke={modelAColor} strokeWidth={2} dot={false} connectNulls />
                <Line type="monotone" dataKey="evalA" name={`${labelA} eval`} stroke={modelAEvalColor} strokeWidth={1.5} strokeDasharray="4 4" dot={{ r: 2.5 }} connectNulls />
                <Line type="monotone" dataKey="lossB" name={`${labelB} train`} stroke={modelBColor} strokeWidth={2} dot={false} connectNulls />
                <Line type="monotone" dataKey="evalB" name={`${labelB} eval`} stroke={modelBEvalColor} strokeWidth={1.5} strokeDasharray="4 4" dot={{ r: 2.5 }} connectNulls />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      {/* Side-by-Side Parameter Distributions & Tensor Weight Formats */}
      <CompareWeightsCharts
        modelA={slotA.details}
        modelB={slotB.details}
        labelA={labelA}
        labelB={labelB}
        isDark={Boolean(isDark)}
      />

      {/* Architecture & Parameters Side-by-Side Table */}
      <section className="liquid-glass-card rounded-3xl overflow-hidden">
        <div className="px-6 py-4 border-b border-black/[0.06] dark:border-white/[0.08]">
          <h2 className="text-[16px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
            Architecture &amp; Parameters
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-[13px] border-collapse">
            <thead>
              <tr className="bg-[#F5F5F7] dark:bg-[#1C1C1E] border-b border-black/[0.06] dark:border-white/[0.08] text-[#6E6E73] dark:text-[#A1A1A6]">
                <th className="text-left font-medium px-6 py-3 w-48">Specification</th>
                <th className="text-left font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] px-6 py-3 truncate max-w-[260px]">
                  {labelA}
                </th>
                <th className="text-left font-semibold text-[#0071E3] dark:text-[#2997FF] px-6 py-3 truncate max-w-[260px]">
                  {labelB}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
              {comparisonRows.map((row) => (
                <tr key={row.label} className="hover:bg-black/[0.02] dark:hover:bg-white/[0.03] transition-colors">
                  <td className="px-6 py-3 text-[#6E6E73] dark:text-[#A1A1A6] whitespace-nowrap">{row.label}</td>
                  <td className={`px-6 py-3 text-[#1D1D1F] dark:text-[#F5F5F7] ${row.mono ? 'font-mono tabular-nums text-[12px]' : 'font-medium'}`}>
                    {row.a}
                  </td>
                  <td className={`px-6 py-3 text-[#1D1D1F] dark:text-[#F5F5F7] ${row.mono ? 'font-mono tabular-nums text-[12px]' : 'font-medium'}`}>
                    {row.b}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Reported Model Card Benchmark Results (cardData.model-index) */}
      {(cardMetricsA.length > 0 || cardMetricsB.length > 0) && (
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {[
            { label: labelA, metrics: cardMetricsA, color: 'text-[#1D1D1F] dark:text-[#F5F5F7]' },
            { label: labelB, metrics: cardMetricsB, color: 'text-[#0071E3] dark:text-[#2997FF]' },
          ].map((panel) => (
            <div key={panel.label} className="liquid-glass-card rounded-3xl overflow-hidden">
              <div className="px-6 py-4 border-b border-black/[0.06] dark:border-white/[0.08] flex items-center justify-between gap-2">
                <h3 className={`text-[15px] font-semibold truncate ${panel.color}`}>
                  Reported Benchmarks · {panel.label}
                </h3>
                <span className="text-[11px] font-mono text-[#86868B] shrink-0">model-index</span>
              </div>
              {panel.metrics.length === 0 ? (
                <p className="p-6 text-[13px] text-[#6E6E73] dark:text-[#A1A1A6]">
                  No structured <code className="bg-black/[0.05] dark:bg-white/[0.08] px-1.5 py-0.5 rounded-md">model-index</code> benchmarks declared in README YAML frontmatter.
                </p>
              ) : (
                <table className="w-full text-[13px] border-collapse">
                  <thead className="bg-[#F5F5F7] dark:bg-[#1C1C1E] border-b border-black/[0.06] dark:border-white/[0.08] text-[#6E6E73] dark:text-[#A1A1A6]">
                    <tr>
                      <th className="text-left font-medium px-5 py-2.5">Dataset / Task</th>
                      <th className="text-left font-medium px-5 py-2.5">Metric</th>
                      <th className="text-right font-medium px-5 py-2.5">Score</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
                    {panel.metrics.map((m, idx) => (
                      <tr key={`${m.dataset}-${m.metric}-${idx}`} className="hover:bg-black/[0.02] dark:hover:bg-white/[0.03] transition-colors">
                        <td className="px-5 py-2.5 text-[#1D1D1F] dark:text-[#F5F5F7]">{m.dataset}</td>
                        <td className="px-5 py-2.5 text-[#6E6E73] dark:text-[#A1A1A6]">{m.metric}</td>
                        <td className="px-5 py-2.5 text-right font-mono font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums">
                          {m.value}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
