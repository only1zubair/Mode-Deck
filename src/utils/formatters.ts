import JSZip from 'jszip';
import type { BenchmarkRun, HfModelDetails, ModelAnalysisResult } from '../types';

export function formatCompactNumber(num: number | undefined | null): string {
  if (num === undefined || num === null || !Number.isFinite(num)) return '0';
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}k`;
  return String(num);
}

export function formatParameters(count: number | undefined | null): string {
  if (!count || !Number.isFinite(count)) return '—';
  if (count >= 1e12) return `${(count / 1e12).toFixed(2)}T`;
  if (count >= 1e9) return `${(count / 1e9).toFixed(2)}B`;
  if (count >= 1e6) return `${(count / 1e6).toFixed(1)}M`;
  if (count >= 1e3) return `${(count / 1e3).toFixed(1)}K`;
  return String(count);
}

export function formatBytes(bytes: number | undefined): string {
  if (!bytes || !Number.isFinite(bytes)) return '—';
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(2)} GB`;
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB`;
  if (bytes >= 1e3) return `${(bytes / 1e3).toFixed(1)} KB`;
  return `${bytes} B`;
}

export function formatRelativeDate(iso: string | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const diffMs = Date.now() - date.getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo ago`;
  return `${date.getFullYear()}`;
}

export interface ParsedFrontmatter {
  yaml: string | null;
  body: string;
  entries: Array<{ key: string; value: string }>;
  checks: Array<{ key: string; present: boolean; label: string }>;
}

export function parseModelCardFrontmatter(markdown: string): ParsedFrontmatter {
  const trimmed = markdown.trimStart();
  const match = trimmed.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) {
    return {
      yaml: null,
      body: markdown,
      entries: [],
      checks: [
        { key: 'license', present: false, label: 'License' },
        { key: 'language', present: false, label: 'Language' },
        { key: 'base_model', present: false, label: 'Base model' },
        { key: 'pipeline_tag', present: false, label: 'Pipeline tag' },
        { key: 'tags', present: false, label: 'Tags' },
      ],
    };
  }

  const yaml = match[1];
  const body = match[2];
  const lines = yaml.split(/\r?\n/);
  const entries: Array<{ key: string; value: string }> = [];
  let currentKey = '';
  let currentValues: string[] = [];

  const flush = () => {
    if (currentKey) {
      entries.push({ key: currentKey, value: currentValues.join(', ').trim() });
    }
  };

  for (const line of lines) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const keyMatch = line.match(/^([a-zA-Z0-9_-]+):\s*(.*)$/);
    if (keyMatch) {
      flush();
      currentKey = keyMatch[1];
      const val = keyMatch[2].trim();
      currentValues = val ? [val] : [];
    } else if (currentKey && line.trim().startsWith('-')) {
      currentValues.push(line.trim().replace(/^-\s*/, ''));
    }
  }
  flush();

  const keys = new Set(entries.map((e) => e.key.toLowerCase()));
  const checks = [
    { key: 'license', present: keys.has('license'), label: 'License' },
    { key: 'language', present: keys.has('language'), label: 'Language' },
    { key: 'base_model', present: keys.has('base_model'), label: 'Base model' },
    { key: 'pipeline_tag', present: keys.has('pipeline_tag'), label: 'Pipeline tag' },
    { key: 'tags', present: keys.has('tags'), label: 'Tags' },
  ];

  return { yaml, body, entries, checks };
}

export function triggerTextDownload(filename: string, content: string, mime = 'text/markdown;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function buildBenchmarkReportJson(
  model: HfModelDetails,
  analysis: ModelAnalysisResult | null,
  runs: BenchmarkRun[]
): string {
  const completed = runs.filter((r) => r.status === 'done');
  const avgTtft =
    completed.length > 0
      ? Math.round(completed.reduce((sum, r) => sum + (r.ttftMs ?? 0), 0) / completed.length)
      : null;
  const avgTps =
    completed.length > 0
      ? Number((completed.reduce((sum, r) => sum + (r.tokensPerSec ?? 0), 0) / completed.length).toFixed(1))
      : null;
  const scored = completed.filter((r) => r.evaluation);
  const avgOverallScore =
    scored.length > 0
      ? Math.round(scored.reduce((sum, r) => sum + (r.evaluation?.overall ?? 0), 0) / scored.length)
      : null;

  return JSON.stringify(
    {
      model_id: model.id,
      base_model_detected: model.baseModelDetected,
      fine_tuning_method: analysis?.fineTuningMethod ?? model.fineTuningMethod,
      generated_at: new Date().toISOString(),
      recommended_inference_config: analysis?.recommendedConfig ?? model.generationConfig ?? null,
      benchmark_summary: {
        total_runs: completed.length,
        avg_ttft_ms: avgTtft,
        avg_tokens_per_sec: avgTps,
        avg_rubric_score: avgOverallScore,
      },
      training_state_summary: model.trainerState
        ? {
            global_step: model.trainerState.global_step,
            epoch: model.trainerState.epoch,
            best_metric: model.trainerState.best_metric,
            log_points: model.trainerState.log_history.length,
          }
        : null,
      runs: completed.map((r) => ({
        timestamp: new Date(r.timestamp).toISOString(),
        target_model_id: r.targetModelId,
        base_model_fallback: r.isBaseModelFallback,
        system_prompt_used: r.systemPromptUsed,
        prompt: r.prompt,
        ttft_ms: r.ttftMs,
        total_latency_ms: r.totalLatencyMs,
        tokens_per_sec: r.tokensPerSec,
        prompt_tokens: r.promptTokens,
        completion_tokens: r.completionTokens,
        token_count_source: r.tokenCountSource,
        rubric_evaluation: r.evaluation ?? null,
      })),
    },
    null,
    2
  );
}

export async function downloadBundleZip(
  model: HfModelDetails,
  systemPrompt: string,
  modelCard: string,
  analysis: ModelAnalysisResult | null,
  runs: BenchmarkRun[]
): Promise<void> {
  const zip = new JSZip();
  if (modelCard.trim()) {
    zip.file('README.md', modelCard);
  }
  if (systemPrompt.trim()) {
    zip.file('system_prompt.md', systemPrompt);
  }
  if (analysis?.recommendedConfig) {
    zip.file('generation_config.recommended.json', JSON.stringify(analysis.recommendedConfig, null, 2));
  }
  zip.file('benchmark_report.json', buildBenchmarkReportJson(model, analysis, runs));

  const blob = await zip.generateAsync({ type: 'blob' });
  const safeName = model.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeName}-modeldeck-bundle.zip`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
