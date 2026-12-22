import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { HfModelDetails } from '../types';
import { formatBytes, formatParameters } from '../utils/formatters';

export interface DistributionSlice {
  name: string;
  value: number;
  count?: number;
  percent: number;
  detail?: string;
}

const FORMAT_CATEGORIES: Array<{
  key: string;
  label: string;
  extensions: string[];
}> = [
  { key: 'safetensors', label: 'Safetensors', extensions: ['.safetensors'] },
  { key: 'pytorch', label: 'PyTorch (.bin/.pt)', extensions: ['.bin', '.pt', '.pth'] },
  { key: 'gguf', label: 'GGUF', extensions: ['.gguf'] },
  { key: 'onnx', label: 'ONNX', extensions: ['.onnx', '.onnx_data'] },
  { key: 'flax', label: 'Flax / MsgPack', extensions: ['.msgpack', '.h5', '.ckpt', '.pb'] },
  { key: 'config', label: 'Config & Tokenizer', extensions: ['.json', '.model', '.txt', '.tiktoken', '.vocab', '.merges'] },
];

const APPLE_PALETTE_LIGHT = ['#0071E3', '#5856D6', '#34C759', '#00A3C4', '#8E8E93', '#FF9500', '#AF52DE'];
const APPLE_PALETTE_DARK = ['#2997FF', '#7D7AFF', '#30D158', '#64D2FF', '#A1A1A6', '#FF9F0A', '#BF5AF2'];

function formatParamsAxis(val: number): string {
  if (!Number.isFinite(val) || val === 0) return '0';
  if (val >= 1e9) return `${(val / 1e9).toFixed(val >= 10e9 ? 0 : 1)}B`;
  if (val >= 1e6) return `${(val / 1e6).toFixed(val >= 100e6 ? 0 : 1)}M`;
  if (val >= 1e3) return `${(val / 1e3).toFixed(0)}K`;
  return String(Math.round(val));
}

function formatSizeAxis(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes === 0) return '0';
  const gb = bytes / (1024 ** 3);
  if (gb >= 1) return `${gb.toFixed(gb >= 10 ? 0 : 1)} GB`;
  const mb = bytes / (1024 ** 2);
  if (mb >= 1) return `${mb.toFixed(mb >= 10 ? 0 : 1)} MB`;
  const kb = bytes / 1024;
  if (kb >= 1) return `${kb.toFixed(0)} KB`;
  return `${Math.round(bytes)} B`;
}

function getNumericConfig(config: Record<string, unknown> | null, keys: string[]): number | null {
  if (!config) return null;
  for (const key of keys) {
    const val = config[key];
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
      return val;
    }
  }
  return null;
}

function getBooleanConfig(config: Record<string, unknown> | null, key: string): boolean | null {
  if (!config || typeof config[key] !== 'boolean') return null;
  return config[key] as boolean;
}

/**
 * Extracts exact tensor dtype counts from Hugging Face `safetensors.parameters`.
 */
export function extractDtypeDistribution(model: HfModelDetails | null): {
  total: number;
  items: DistributionSlice[];
  source: 'safetensors' | 'none';
} {
  const params = model?.safetensors?.parameters;
  if (!params || typeof params !== 'object') {
    return { total: 0, items: [], source: 'none' };
  }

  const entries = Object.entries(params).filter(
    ([, count]) => typeof count === 'number' && Number.isFinite(count) && count > 0
  );
  if (entries.length === 0) {
    return { total: 0, items: [], source: 'none' };
  }

  const total = entries.reduce((sum, [, count]) => sum + count, 0);
  const items = entries
    .sort((a, b) => b[1] - a[1])
    .map(([dtype, count]) => ({
      name: dtype,
      value: count,
      percent: total > 0 ? (count / total) * 100 : 0,
      detail: `${formatParameters(count)} params`,
    }));

  return { total, items, source: 'safetensors' };
}

/**
 * Computes analytical parameter distribution across transformer layer groups from `config.json`.
 * Returns null if required architecture dimensions are absent.
 */
export function estimateArchitectureParamDistribution(model: HfModelDetails | null): {
  total: number;
  items: DistributionSlice[];
  isGatedMlp: boolean;
  tiedEmbeddings: boolean;
} | null {
  const cfg = model?.configJson;
  if (!cfg) return null;

  const hiddenSize = getNumericConfig(cfg, ['hidden_size', 'd_model', 'n_embd']);
  const numLayers = getNumericConfig(cfg, ['num_hidden_layers', 'n_layer', 'num_layers']);
  if (!hiddenSize || !numLayers) return null;

  const vocabSize = getNumericConfig(cfg, ['vocab_size']) ?? 32000;
  const intermediateSize =
    getNumericConfig(cfg, ['intermediate_size', 'n_inner', 'ffn_dim']) ?? hiddenSize * 4;
  const numHeads = getNumericConfig(cfg, ['num_attention_heads', 'n_head', 'num_heads']) ?? 1;
  const kvHeads = getNumericConfig(cfg, ['num_key_value_heads', 'n_head_kv']) ?? numHeads;
  const headDim =
    getNumericConfig(cfg, ['head_dim']) ?? Math.max(1, Math.floor(hiddenSize / numHeads));

  const modelType = typeof cfg.model_type === 'string' ? cfg.model_type.toLowerCase() : '';
  const archName = Array.isArray(cfg.architectures) ? String(cfg.architectures[0]).toLowerCase() : '';
  const isGatedMlp =
    typeof cfg.hidden_act === 'string' && /silu|swish|gelu_pytorch_tanh|geglu/i.test(cfg.hidden_act) ||
    /llama|qwen|mistral|gemma|phi|deepseek|yi|granite|internlm|olmo/.test(`${modelType} ${archName}`);

  const tiedEmbeddings = getBooleanConfig(cfg, 'tie_word_embeddings') ?? false;

  const embeddings = vocabSize * hiddenSize;
  const qProj = hiddenSize * (numHeads * headDim);
  const kProj = hiddenSize * (kvHeads * headDim);
  const vProj = hiddenSize * (kvHeads * headDim);
  const oProj = numHeads * headDim * hiddenSize;
  const attention = numLayers * (qProj + kProj + vProj + oProj);

  const mlpPerLayer = isGatedMlp
    ? 3 * hiddenSize * intermediateSize
    : 2 * hiddenSize * intermediateSize;
  const mlp = numLayers * mlpPerLayer;

  const norms = (2 * numLayers + 1) * hiddenSize;
  const lmHead = tiedEmbeddings ? 0 : vocabSize * hiddenSize;
  const normsAndHead = norms + lmHead;

  const raw: Array<{ name: string; value: number; detail: string }> = [
    { name: 'Embeddings', value: embeddings, detail: `${vocabSize.toLocaleString()} × ${hiddenSize}` },
    { name: 'Self-Attention', value: attention, detail: `${numLayers}L · ${numHeads}Q/${kvHeads}KV` },
    { name: 'MLP / FFN', value: mlp, detail: `${numLayers}L · ${intermediateSize.toLocaleString()} dim` },
    {
      name: tiedEmbeddings ? 'Layer Norms' : 'Norms & LM Head',
      value: normsAndHead,
      detail: tiedEmbeddings ? 'Tied embeddings' : 'Untied output head',
    },
  ];

  const total = raw.reduce((sum, item) => sum + item.value, 0);
  if (total <= 0) return null;

  return {
    total,
    isGatedMlp,
    tiedEmbeddings,
    items: raw.map((item) => ({
      ...item,
      percent: (item.value / total) * 100,
    })),
  };
}

/**
 * Extracts tensor & repository file format distribution from `model.siblings`.
 */
export function extractWeightFormatDistribution(model: HfModelDetails | null): {
  mode: 'bytes' | 'count';
  totalBytes: number;
  totalFiles: number;
  items: DistributionSlice[];
} {
  const siblings = model?.siblings ?? [];
  if (siblings.length === 0) {
    return { mode: 'count', totalBytes: 0, totalFiles: 0, items: [] };
  }

  const buckets = new Map<string, { label: string; bytes: number; count: number }>();

  for (const file of siblings) {
    const lower = file.rfilename.toLowerCase();
    const matched = FORMAT_CATEGORIES.find((cat) =>
      cat.extensions.some((ext) => lower.endsWith(ext))
    );
    const key = matched?.key ?? 'other';
    const label = matched?.label ?? 'Other Assets';
    const prev = buckets.get(key) ?? { label, bytes: 0, count: 0 };
    prev.bytes += typeof file.size === 'number' && file.size > 0 ? file.size : 0;
    prev.count += 1;
    buckets.set(key, prev);
  }

  const totalBytes = Array.from(buckets.values()).reduce((sum, b) => sum + b.bytes, 0);
  const totalFiles = Array.from(buckets.values()).reduce((sum, b) => sum + b.count, 0);
  const mode: 'bytes' | 'count' = totalBytes > 0 ? 'bytes' : 'count';

  const items = Array.from(buckets.values())
    .sort((a, b) => (mode === 'bytes' ? b.bytes - a.bytes : b.count - a.count))
    .map((b) => {
      const value = mode === 'bytes' ? b.bytes : b.count;
      const denom = mode === 'bytes' ? totalBytes : totalFiles;
      return {
        name: b.label,
        value,
        count: b.count,
        percent: denom > 0 ? (value / denom) * 100 : 0,
        detail: `${b.count} file${b.count === 1 ? '' : 's'}`,
      };
    })
    .filter((item) => item.value > 0);

  return { mode, totalBytes, totalFiles, items };
}

function GlassTooltip({
  active,
  payload,
  label,
  valueFormatter,
  isDark,
}: {
  active?: boolean;
  payload?: Array<{
    name?: string;
    value?: number;
    color?: string;
    payload?: { detail?: string; percent?: number; count?: number };
  }>;
  label?: string;
  valueFormatter: (v: number) => string;
  isDark: boolean;
}) {
  if (!active || !payload || payload.length === 0) return null;

  return (
    <div
      style={{
        backgroundColor: isDark ? 'rgba(28, 28, 32, 0.88)' : 'rgba(255, 255, 255, 0.90)',
        backdropFilter: 'blur(20px)',
        WebkitBackdropFilter: 'blur(20px)',
        border: isDark ? '1px solid rgba(255,255,255,0.14)' : '1px solid rgba(0,0,0,0.08)',
        borderRadius: 14,
        padding: '10px 12px',
        boxShadow: isDark ? '0 12px 32px rgba(0,0,0,0.5)' : '0 10px 28px rgba(15,23,42,0.12)',
        color: isDark ? '#F5F5F7' : '#1D1D1F',
        fontSize: 12,
      }}
    >
      {label && <p className="font-semibold mb-1.5 text-[12px]">{label}</p>}
      <div className="space-y-1">
        {payload.map((entry, idx) => (
          <div key={idx} className="flex items-center justify-between gap-4 tabular-nums font-mono text-[11px]">
            <span className="inline-flex items-center gap-1.5 font-sans text-[#6E6E73] dark:text-[#A1A1A6]">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: entry.color || (isDark ? '#2997FF' : '#0071E3') }}
              />
              {entry.name}
            </span>
            <span className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
              {valueFormatter(typeof entry.value === 'number' ? entry.value : 0)}
              {typeof entry.payload?.percent === 'number' ? ` (${entry.payload.percent.toFixed(1)}%)` : ''}
            </span>
          </div>
        ))}
        {payload.length === 1 && payload[0].payload?.detail && (
          <p className="text-[11px] text-[#86868B] pt-1 border-t border-black/[0.06] dark:border-white/[0.08]">
            {payload[0].payload.detail}
          </p>
        )}
      </div>
    </div>
  );
}

interface OverviewWeightsChartsProps {
  model: HfModelDetails;
  isDark: boolean;
}

export function OverviewWeightsCharts({ model, isDark }: OverviewWeightsChartsProps) {
  const dtypeDist = useMemo(() => extractDtypeDistribution(model), [model]);
  const archDist = useMemo(() => estimateArchitectureParamDistribution(model), [model]);
  const formatDist = useMemo(() => extractWeightFormatDistribution(model), [model]);

  const hasDtype = dtypeDist.items.length > 0;
  const hasArch = Boolean(archDist && archDist.items.length > 0);
  const [paramView, setParamView] = useState<'architecture' | 'dtype'>(hasArch ? 'architecture' : 'dtype');

  const activeParamView: 'architecture' | 'dtype' =
    paramView === 'architecture' && hasArch ? 'architecture' : hasDtype ? 'dtype' : 'architecture';

  const palette = isDark ? APPLE_PALETTE_DARK : APPLE_PALETTE_LIGHT;
  const axisTick = isDark ? '#8E8E93' : '#6E6E73';
  const gridStroke = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)';

  const primaryBarColor = isDark ? '#2997FF' : '#0071E3';

  return (
    <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      {/* Card 1: Parameter & Tensor Dtype Distribution */}
      <div className="liquid-glass-card rounded-3xl p-6 lg:p-7 space-y-5 flex flex-col">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <h2 className="text-[16px] font-semibold tracking-[-0.015em] text-[#1D1D1F] dark:text-[#F5F5F7]">
              Parameter Distribution
            </h2>
            <p className="text-[12px] text-[#6E6E73] dark:text-[#A1A1A6]">
              {activeParamView === 'dtype' && hasDtype
                ? `Exact tensor precision counts · ${formatParameters(dtypeDist.total)} total`
                : archDist
                ? `Layer-group breakdown from config.json · ~${formatParameters(archDist.total)}${archDist.isGatedMlp ? ' · Gated MLP' : ''}`
                : 'No tensor or architecture dimensions reported'}
            </p>
          </div>

          {hasArch && hasDtype && (
            <div className="liquid-glass-track flex items-center gap-0.5 p-0.5 rounded-full shrink-0">
              <button
                type="button"
                onClick={() => setParamView('architecture')}
                className={`px-3 py-1 text-[11px] font-medium rounded-full whitespace-nowrap cursor-pointer ${
                  activeParamView === 'architecture'
                    ? 'liquid-glass-thumb text-[#1D1D1F] dark:text-white'
                    : 'text-[#6E6E73] dark:text-[#A1A1A6] hover:text-[#1D1D1F] dark:hover:text-white'
                }`}
              >
                Layers
              </button>
              <button
                type="button"
                onClick={() => setParamView('dtype')}
                className={`px-3 py-1 text-[11px] font-medium rounded-full whitespace-nowrap cursor-pointer ${
                  activeParamView === 'dtype'
                    ? 'liquid-glass-thumb text-[#1D1D1F] dark:text-white'
                    : 'text-[#6E6E73] dark:text-[#A1A1A6] hover:text-[#1D1D1F] dark:hover:text-white'
                }`}
              >
                Dtypes
              </button>
            </div>
          )}
        </div>

        {!hasArch && !hasDtype ? (
          <div className="flex-1 flex items-center justify-center py-12 text-center">
            <p className="text-[13px] text-[#86868B] max-w-xs leading-relaxed">
              This repository does not expose safetensors metadata or transformer dimensions in config.json.
            </p>
          </div>
        ) : activeParamView === 'dtype' && hasDtype ? (
          <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-4 flex-1">
            <div className="sm:col-span-6 h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={dtypeDist.items}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius="58%"
                    outerRadius="86%"
                    paddingAngle={dtypeDist.items.length > 1 ? 3 : 0}
                    stroke="none"
                  >
                    {dtypeDist.items.map((item, idx) => (
                      <Cell key={item.name} fill={palette[idx % palette.length]} />
                    ))}
                  </Pie>
                  <Tooltip
                    content={
                      <GlassTooltip
                        isDark={isDark}
                        valueFormatter={(v) => formatParameters(v)}
                      />
                    }
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="sm:col-span-6 space-y-2.5">
              {dtypeDist.items.map((item, idx) => (
                <div
                  key={item.name}
                  className="flex items-center justify-between gap-3 text-[12px] py-1.5 border-b border-black/[0.05] dark:border-white/[0.06] last:border-b-0"
                >
                  <span className="inline-flex items-center gap-2 font-mono font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: palette[idx % palette.length] }}
                    />
                    {item.name}
                  </span>
                  <span className="font-mono text-[#6E6E73] dark:text-[#A1A1A6] tabular-nums">
                    {formatParameters(item.value)} · {item.percent.toFixed(1)}%
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : archDist ? (
          <div className="space-y-4 flex-1 flex flex-col justify-between">
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={archDist.items} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                  <XAxis
                    dataKey="name"
                    tick={{ fontSize: 11, fill: axisTick }}
                    axisLine={{ stroke: gridStroke }}
                    tickLine={false}
                  />
                  <YAxis
                    tickFormatter={formatParamsAxis}
                    tick={{ fontSize: 11, fill: axisTick }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: isDark ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.03)' }}
                    content={
                      <GlassTooltip
                        isDark={isDark}
                        valueFormatter={(v) => `${formatParameters(v)} params`}
                      />
                    }
                  />
                  <Bar dataKey="value" name="Parameters" radius={[8, 8, 2, 2]} maxBarSize={52}>
                    {archDist.items.map((item, idx) => (
                      <Cell key={item.name} fill={palette[idx % palette.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-black/[0.06] dark:border-white/[0.08]">
              {archDist.items.map((item, idx) => (
                <div key={item.name} className="min-w-0">
                  <p className="inline-flex items-center gap-1.5 text-[11px] text-[#6E6E73] dark:text-[#A1A1A6] truncate">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: palette[idx % palette.length] }}
                    />
                    {item.name}
                  </p>
                  <p className="text-[13px] font-mono font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums mt-0.5">
                    {item.percent.toFixed(1)}%
                  </p>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>

      {/* Card 2: Tensor & Weight File Formats */}
      <div className="liquid-glass-card rounded-3xl p-6 lg:p-7 space-y-5 flex flex-col">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <h2 className="text-[16px] font-semibold tracking-[-0.015em] text-[#1D1D1F] dark:text-[#F5F5F7]">
              Weight &amp; File Formats
            </h2>
            <p className="text-[12px] text-[#6E6E73] dark:text-[#A1A1A6]">
              {formatDist.mode === 'bytes'
                ? `Repository storage footprint · ${formatBytes(formatDist.totalBytes)} across ${formatDist.totalFiles} files`
                : `File count distribution · ${formatDist.totalFiles} files reported`}
            </p>
          </div>
        </div>

        {formatDist.items.length === 0 ? (
          <div className="flex-1 flex items-center justify-center py-12 text-center">
            <p className="text-[13px] text-[#86868B]">No repository file metadata available.</p>
          </div>
        ) : (
          <div className="space-y-4 flex-1 flex flex-col justify-between">
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={formatDist.items}
                  layout="vertical"
                  margin={{ top: 4, right: 20, left: 6, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} horizontal={false} />
                  <XAxis
                    type="number"
                    tickFormatter={(v) =>
                      formatDist.mode === 'bytes' ? formatSizeAxis(Number(v)) : String(Math.round(Number(v)))
                    }
                    tick={{ fontSize: 11, fill: axisTick }}
                    axisLine={{ stroke: gridStroke }}
                    tickLine={false}
                  />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={118}
                    tick={{ fontSize: 11, fill: isDark ? '#F5F5F7' : '#1D1D1F' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: isDark ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.03)' }}
                    content={
                      <GlassTooltip
                        isDark={isDark}
                        valueFormatter={(v) =>
                          formatDist.mode === 'bytes' ? formatBytes(v) : `${v} file${v === 1 ? '' : 's'}`
                        }
                      />
                    }
                  />
                  <Bar
                    dataKey="value"
                    name={formatDist.mode === 'bytes' ? 'Size' : 'Files'}
                    fill={primaryBarColor}
                    radius={[0, 8, 8, 0]}
                    maxBarSize={26}
                  >
                    {formatDist.items.map((item, idx) => (
                      <Cell key={item.name} fill={palette[idx % palette.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-2 border-t border-black/[0.06] dark:border-white/[0.08] text-[11px] font-mono text-[#6E6E73] dark:text-[#A1A1A6] tabular-nums">
              {formatDist.items.slice(0, 4).map((item, idx) => (
                <span key={item.name} className="inline-flex items-center gap-1.5">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: palette[idx % palette.length] }}
                  />
                  <span className="font-sans text-[#1D1D1F] dark:text-[#F5F5F7] font-medium">{item.name}</span>
                  <span>
                    {formatDist.mode === 'bytes' ? formatSizeAxis(item.value) : `${item.value}f`}
                  </span>
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

interface CompareWeightsChartsProps {
  modelA: HfModelDetails | null;
  modelB: HfModelDetails | null;
  labelA: string;
  labelB: string;
  isDark: boolean;
}

export function CompareWeightsCharts({
  modelA,
  modelB,
  labelA,
  labelB,
  isDark,
}: CompareWeightsChartsProps) {
  const archA = useMemo(() => estimateArchitectureParamDistribution(modelA), [modelA]);
  const archB = useMemo(() => estimateArchitectureParamDistribution(modelB), [modelB]);
  const dtypeA = useMemo(() => extractDtypeDistribution(modelA), [modelA]);
  const dtypeB = useMemo(() => extractDtypeDistribution(modelB), [modelB]);
  const fmtA = useMemo(() => extractWeightFormatDistribution(modelA), [modelA]);
  const fmtB = useMemo(() => extractWeightFormatDistribution(modelB), [modelB]);

  const hasArchCompare = Boolean(archA || archB);
  const hasDtypeCompare = dtypeA.items.length > 0 || dtypeB.items.length > 0;
  const [paramMode, setParamMode] = useState<'architecture' | 'dtype'>('architecture');

  const activeParamMode: 'architecture' | 'dtype' =
    paramMode === 'architecture' && hasArchCompare ? 'architecture' : hasDtypeCompare ? 'dtype' : 'architecture';

  const archComparisonData = useMemo(() => {
    const groups = ['Embeddings', 'Self-Attention', 'MLP / FFN', 'Norms & Head'];
    const lookup = (dist: typeof archA, target: string) => {
      if (!dist) return 0;
      const match = dist.items.find(
        (i) => i.name === target || (target === 'Norms & Head' && (i.name === 'Layer Norms' || i.name === 'Norms & LM Head'))
      );
      return match?.value ?? 0;
    };
    return groups.map((group) => ({
      name: group,
      [labelA]: lookup(archA, group),
      [labelB]: lookup(archB, group),
    }));
  }, [archA, archB, labelA, labelB]);

  const dtypeComparisonData = useMemo(() => {
    const keys = new Set<string>();
    dtypeA.items.forEach((i) => keys.add(i.name));
    dtypeB.items.forEach((i) => keys.add(i.name));
    return Array.from(keys).map((key) => ({
      name: key,
      [labelA]: dtypeA.items.find((i) => i.name === key)?.value ?? 0,
      [labelB]: dtypeB.items.find((i) => i.name === key)?.value ?? 0,
    }));
  }, [dtypeA, dtypeB, labelA, labelB]);

  const useBytes = fmtA.mode === 'bytes' || fmtB.mode === 'bytes';
  const formatComparisonData = useMemo(() => {
    const keys = new Set<string>();
    fmtA.items.forEach((i) => keys.add(i.name));
    fmtB.items.forEach((i) => keys.add(i.name));

    const getVal = (dist: typeof fmtA, name: string) => {
      const found = dist.items.find((i) => i.name === name);
      if (!found) return 0;
      if (useBytes) {
        return dist.mode === 'bytes' ? found.value : 0;
      }
      return found.count ?? found.value;
    };

    return Array.from(keys)
      .map((name) => ({
        name,
        [labelA]: getVal(fmtA, name),
        [labelB]: getVal(fmtB, name),
      }))
      .sort((x, y) => {
        const sumX = Number(x[labelA]) + Number(x[labelB]);
        const sumY = Number(y[labelA]) + Number(y[labelB]);
        return sumY - sumX;
      });
  }, [fmtA, fmtB, labelA, labelB, useBytes]);

  if (!hasArchCompare && !hasDtypeCompare && formatComparisonData.length === 0) {
    return null;
  }

  const colorA = isDark ? '#F5F5F7' : '#1D1D1F';
  const colorB = isDark ? '#2997FF' : '#0071E3';
  const axisTick = isDark ? '#8E8E93' : '#6E6E73';
  const gridStroke = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)';

  return (
    <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      {/* Side-by-side Parameter & Dtype Comparison */}
      {(hasArchCompare || hasDtypeCompare) && (
        <div className="liquid-glass-card rounded-3xl p-6 lg:p-7 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-[17px] font-semibold tracking-[-0.015em] text-[#1D1D1F] dark:text-[#F5F5F7]">
                Parameter Distribution
              </h2>
              <p className="text-[12px] text-[#6E6E73] dark:text-[#A1A1A6] mt-0.5">
                {activeParamMode === 'dtype'
                  ? 'Exact safetensors parameter counts by tensor precision'
                  : 'Transformer layer-group comparison derived from config.json'}
              </p>
            </div>
            {hasArchCompare && hasDtypeCompare && (
              <div className="liquid-glass-track flex items-center gap-0.5 p-0.5 rounded-full shrink-0">
                <button
                  type="button"
                  onClick={() => setParamMode('architecture')}
                  className={`px-3 py-1 text-[11px] font-medium rounded-full whitespace-nowrap cursor-pointer ${
                    activeParamMode === 'architecture'
                      ? 'liquid-glass-thumb text-[#1D1D1F] dark:text-white'
                      : 'text-[#6E6E73] dark:text-[#A1A1A6] hover:text-[#1D1D1F] dark:hover:text-white'
                  }`}
                >
                  Layers
                </button>
                <button
                  type="button"
                  onClick={() => setParamMode('dtype')}
                  className={`px-3 py-1 text-[11px] font-medium rounded-full whitespace-nowrap cursor-pointer ${
                    activeParamMode === 'dtype'
                      ? 'liquid-glass-thumb text-[#1D1D1F] dark:text-white'
                      : 'text-[#6E6E73] dark:text-[#A1A1A6] hover:text-[#1D1D1F] dark:hover:text-white'
                  }`}
                >
                  Dtypes
                </button>
              </div>
            )}
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={activeParamMode === 'dtype' ? dtypeComparisonData : archComparisonData}
                margin={{ top: 8, right: 8, left: -6, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                <XAxis
                  dataKey="name"
                  tick={{ fontSize: 11, fill: axisTick }}
                  axisLine={{ stroke: gridStroke }}
                  tickLine={false}
                />
                <YAxis
                  tickFormatter={formatParamsAxis}
                  tick={{ fontSize: 11, fill: axisTick }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: isDark ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.03)' }}
                  content={
                    <GlassTooltip
                      isDark={isDark}
                      valueFormatter={(v) => formatParameters(v)}
                    />
                  }
                />
                <Legend wrapperStyle={{ fontSize: 12, paddingTop: 8 }} />
                <Bar dataKey={labelA} fill={colorA} radius={[6, 6, 0, 0]} maxBarSize={36} />
                <Bar dataKey={labelB} fill={colorB} radius={[6, 6, 0, 0]} maxBarSize={36} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Side-by-side Weight Format Footprint Comparison */}
      {formatComparisonData.length > 0 && (
        <div className="liquid-glass-card rounded-3xl p-6 lg:p-7 space-y-5">
          <div>
            <h2 className="text-[17px] font-semibold tracking-[-0.015em] text-[#1D1D1F] dark:text-[#F5F5F7]">
              Tensor &amp; Weight Formats
            </h2>
            <p className="text-[12px] text-[#6E6E73] dark:text-[#A1A1A6] mt-0.5">
              {useBytes
                ? `Repository weight footprint by file format · ${formatBytes(fmtA.totalBytes)} vs ${formatBytes(fmtB.totalBytes)}`
                : `File count by format · ${fmtA.totalFiles} vs ${fmtB.totalFiles} files`}
            </p>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={formatComparisonData}
                margin={{ top: 8, right: 8, left: -2, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                <XAxis
                  dataKey="name"
                  tick={{ fontSize: 11, fill: axisTick }}
                  axisLine={{ stroke: gridStroke }}
                  tickLine={false}
                />
                <YAxis
                  tickFormatter={(v) =>
                    useBytes ? formatSizeAxis(Number(v)) : String(Math.round(Number(v)))
                  }
                  tick={{ fontSize: 11, fill: axisTick }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: isDark ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.03)' }}
                  content={
                    <GlassTooltip
                      isDark={isDark}
                      valueFormatter={(v) =>
                        useBytes ? formatBytes(v) : `${v} file${v === 1 ? '' : 's'}`
                      }
                    />
                  }
                />
                <Legend wrapperStyle={{ fontSize: 12, paddingTop: 8 }} />
                <Bar dataKey={labelA} fill={colorA} radius={[6, 6, 0, 0]} maxBarSize={36} />
                <Bar dataKey={labelB} fill={colorB} radius={[6, 6, 0, 0]} maxBarSize={36} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </section>
  );
}
