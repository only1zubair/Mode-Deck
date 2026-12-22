import React, { useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Check, Copy, Download, ScanSearch, Upload } from 'lucide-react';
import { parseModelCardFrontmatter, triggerTextDownload } from '../utils/formatters';

interface DocumentEditorProps {
  kind: 'system-prompt' | 'model-card';
  filename: string;
  title: string;
  subtitle: string;
  value: string;
  onChange: (next: string) => void;
  onRequestGenerate: () => void;
  generating: boolean;
  onOpenPush: () => void;
  canPush: boolean;
}

type ViewMode = 'split' | 'edit' | 'preview';

export function DocumentEditor({
  kind,
  filename,
  title,
  subtitle,
  value,
  onChange,
  onRequestGenerate,
  generating,
  onOpenPush,
}: DocumentEditorProps) {
  const [viewMode, setViewMode] = useState<ViewMode>(kind === 'model-card' ? 'split' : 'edit');
  const [copied, setCopied] = useState(false);

  const frontmatter = useMemo(() => {
    if (kind !== 'model-card') return null;
    return parseModelCardFrontmatter(value);
  }, [kind, value]);

  const handleCopy = async () => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleDownload = () => {
    if (!value) return;
    triggerTextDownload(filename, value, 'text/markdown;charset=utf-8');
  };

  const charCount = value.length;
  const wordCount = value.trim() ? value.trim().split(/\s+/).length : 0;

  if (!value.trim()) {
    return (
      <div className="animate-view-enter max-w-2xl mx-auto py-24 px-6 text-center space-y-6">
        <div className="space-y-3">
          <h2 className="text-3xl font-semibold tracking-[-0.025em] text-[#1D1D1F] dark:text-[#F5F5F7]">
            {title} not generated yet
          </h2>
          <p className="text-[15px] text-[#6E6E73] dark:text-[#A1A1A6] leading-relaxed max-w-lg mx-auto">
            {subtitle}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
          <button
            type="button"
            onClick={onRequestGenerate}
            disabled={generating}
            className="liquid-glass-blue inline-flex items-center gap-2 px-6 py-2.5 text-[14px] font-medium disabled:opacity-55 rounded-full whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ScanSearch className="w-4 h-4" />
            {generating ? 'Analyzing Model...' : `Generate ${filename}`}
          </button>
          <button
            type="button"
            onClick={() =>
              onChange(
                kind === 'model-card'
                  ? '---\nlanguage:\n  - en\nlicense: apache-2.0\nbase_model: \npipeline_tag: text-generation\ntags:\n  - fine-tuned\n---\n\n# Model Card\n\nDescribe your model here.\n'
                  : '# System Prompt\n\nYou are a specialized AI assistant.\n'
              )
            }
            className="liquid-glass-outline px-5 py-2.5 text-[14px] font-medium rounded-full whitespace-nowrap shrink-0 cursor-pointer"
          >
            Start Blank
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="animate-view-enter flex flex-col h-full bg-transparent">
      {/* Apple Liquid Glass document toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-3 liquid-glass border-b border-black/[0.06] dark:border-white/[0.08] shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <h2 className="text-[13px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] font-mono">{filename}</h2>
          <span className="text-[12px] text-[#86868B] tabular-nums font-mono">
            {wordCount.toLocaleString()} words · {(charCount / 1024).toFixed(1)} KB
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="liquid-glass-track flex items-center gap-0.5 p-0.5 rounded-full">
            {(['edit', 'split', 'preview'] as ViewMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setViewMode(mode)}
                className={`px-3 py-1 text-[12px] font-medium rounded-full capitalize whitespace-nowrap shrink-0 cursor-pointer ${
                  viewMode === mode
                    ? 'liquid-glass-thumb text-[#1D1D1F] dark:text-white'
                    : 'text-[#6E6E73] hover:text-[#1D1D1F] dark:text-[#A1A1A6] dark:hover:text-white'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleCopy}
            className="liquid-glass-pill inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] rounded-full whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-[#34C759] dark:text-[#30D158]" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied' : 'Copy'}
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className="liquid-glass-pill inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] rounded-full whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Download
          </button>
          <button
            type="button"
            onClick={onOpenPush}
            className="liquid-glass-blue inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[12px] font-medium rounded-full whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="w-3 h-3" />
            Push
          </button>
        </div>
      </div>

      {/* HF YAML Frontmatter Validation Strip */}
      {frontmatter && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-6 py-2 bg-white/45 dark:bg-white/[0.03] backdrop-blur-xl border-b border-black/[0.06] dark:border-white/[0.07] text-[12px] shrink-0">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="font-medium text-[#6E6E73] dark:text-[#A1A1A6]">YAML metadata:</span>
            {frontmatter.checks.map((c) => (
              <span
                key={c.key}
                className={
                  c.present
                    ? 'text-[#248A3D] dark:text-[#30D158]'
                    : 'text-[#6E6E73] dark:text-[#86868B]'
                }
              >
                {c.present ? '✓' : '○'} {c.label}
              </span>
            ))}
          </div>
          {!frontmatter.yaml && (
            <span className="text-[#FF3B30] dark:text-[#FF453A] font-medium">
              Add --- YAML frontmatter --- at top for Hugging Face Hub parsing
            </span>
          )}
        </div>
      )}

      {/* Editor & Preview area */}
      <div className={`flex-1 min-h-0 grid ${viewMode === 'split' ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'}`}>
        {(viewMode === 'edit' || viewMode === 'split') && (
          <div className={`flex flex-col min-h-0 ${viewMode === 'split' ? 'lg:border-r border-black/[0.08] dark:border-white/[0.08]' : ''}`}>
            <textarea
              value={value}
              onChange={(e) => onChange(e.target.value)}
              spellCheck={false}
              aria-label={`${filename} markdown editor`}
              className="flex-1 w-full p-6 font-mono text-[13px] leading-relaxed bg-[#1D1D1F]/95 dark:bg-[#08090C]/85 text-[#F5F5F7] backdrop-blur-xl focus:outline-none resize-none workbench-scroll"
            />
          </div>
        )}

        {(viewMode === 'preview' || viewMode === 'split') && (
          <div className="overflow-y-auto workbench-scroll bg-white/60 dark:bg-[#121318]/55 backdrop-blur-2xl p-7 lg:p-10">
            {frontmatter?.entries && frontmatter.entries.length > 0 && (
              <div className="mb-7 pb-6 border-b border-black/[0.08] dark:border-white/[0.08]">
                <p className="text-[12px] font-semibold text-[#6E6E73] dark:text-[#A1A1A6] mb-3">
                  Hugging Face Card Metadata
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-[12px]">
                  {frontmatter.entries.map((entry) => (
                    <div key={entry.key} className="flex items-baseline gap-2 min-w-0">
                      <span className="font-mono text-[#86868B] shrink-0">{entry.key}:</span>
                      <span className="text-[#1D1D1F] dark:text-[#F5F5F7] font-medium truncate" title={entry.value}>
                        {entry.value}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <article className="model-card-prose max-w-none">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>
                {frontmatter ? frontmatter.body : value}
              </ReactMarkdown>
            </article>
          </div>
        )}
      </div>
    </div>
  );
}
