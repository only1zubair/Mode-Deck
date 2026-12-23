import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Check,
  Code2,
  Columns2,
  Copy,
  Download,
  Eye,
  Link2,
  ScanSearch,
  Upload,
} from 'lucide-react';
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

function isSafeMarkdownHref(href?: string): boolean {
  if (!href) return false;
  const trimmed = href.trim();
  if (trimmed.startsWith('#') || trimmed.startsWith('/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:';
  } catch {
    return false;
  }
}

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
  const [syncScroll, setSyncScroll] = useState(true);
  const [splitPct, setSplitPct] = useState(50);
  const [dragging, setDragging] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<HTMLTextAreaElement | null>(null);
  const previewRef = useRef<HTMLDivElement | null>(null);
  const syncLockRef = useRef<'editor' | 'preview' | null>(null);
  const syncTimerRef = useRef<number | null>(null);

  const frontmatter = useMemo(() => {
    if (kind !== 'model-card') return null;
    return parseModelCardFrontmatter(value);
  }, [kind, value]);

  // Quick toggle shortcut: Cmd/Ctrl + \ toggles live split-screen preview
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === '\\') {
        e.preventDefault();
        setViewMode((prev) => (prev === 'split' ? 'edit' : 'split'));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Drag handler for smooth resizable split divider
  useEffect(() => {
    if (!dragging) return;
    const onPointerMove = (e: PointerEvent) => {
      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0) return;
      const rawPct = ((e.clientX - rect.left) / rect.width) * 100;
      setSplitPct(Math.min(72, Math.max(28, rawPct)));
    };
    const onPointerUp = () => setDragging(false);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [dragging]);

  useEffect(() => {
    return () => {
      if (syncTimerRef.current !== null) window.clearTimeout(syncTimerRef.current);
    };
  }, []);

  const syncScrollPosition = useCallback(
    (source: 'editor' | 'preview') => {
      if (!syncScroll || viewMode !== 'split') return;
      if (syncLockRef.current && syncLockRef.current !== source) return;
      const srcEl = source === 'editor' ? editorRef.current : previewRef.current;
      const dstEl = source === 'editor' ? previewRef.current : editorRef.current;
      if (!srcEl || !dstEl) return;

      const srcMax = srcEl.scrollHeight - srcEl.clientHeight;
      const dstMax = dstEl.scrollHeight - dstEl.clientHeight;
      if (srcMax <= 0 || dstMax <= 0) return;

      syncLockRef.current = source;
      const ratio = srcEl.scrollTop / srcMax;
      dstEl.scrollTop = ratio * dstMax;

      if (syncTimerRef.current !== null) window.clearTimeout(syncTimerRef.current);
      syncTimerRef.current = window.setTimeout(() => {
        syncLockRef.current = null;
      }, 60);
    },
    [syncScroll, viewMode]
  );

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
  const lineCount = value ? value.split('\n').length : 0;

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

  const modeButtons: Array<{
    id: ViewMode;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    title: string;
  }> = [
    { id: 'edit', label: 'Edit', icon: Code2, title: 'Markdown editor only' },
    { id: 'split', label: 'Split', icon: Columns2, title: 'Live split-screen preview (⌘\\)' },
    { id: 'preview', label: 'Preview', icon: Eye, title: 'Formatted preview only' },
  ];

  return (
    <div className={`animate-view-enter flex flex-col h-full bg-transparent ${dragging ? 'select-none cursor-col-resize' : ''}`}>
      {/* Apple Liquid Glass document toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 sm:px-6 py-3 liquid-glass border-b border-black/[0.06] dark:border-white/[0.08] shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <h2 className="text-[13px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] font-mono truncate">
            {filename}
          </h2>
          <span className="text-[12px] text-[#86868B] tabular-nums font-mono whitespace-nowrap">
            {wordCount.toLocaleString()} words · {(charCount / 1024).toFixed(1)} KB
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Live split-screen mode toggle */}
          <div
            className="liquid-glass-track flex items-center gap-0.5 p-0.5 rounded-full"
            role="group"
            aria-label="Editor view mode"
          >
            {modeButtons.map((btn) => {
              const Icon = btn.icon;
              const active = viewMode === btn.id;
              return (
                <button
                  key={btn.id}
                  type="button"
                  onClick={() => setViewMode(btn.id)}
                  aria-pressed={active}
                  title={btn.title}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 text-[12px] font-medium rounded-full whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'liquid-glass-thumb text-[#1D1D1F] dark:text-white'
                      : 'text-[#6E6E73] hover:text-[#1D1D1F] dark:text-[#A1A1A6] dark:hover:text-white'
                  }`}
                >
                  <Icon className={`w-3.5 h-3.5 ${active ? 'text-[#0071E3] dark:text-[#2997FF]' : 'opacity-75'}`} />
                  {btn.label}
                </button>
              );
            })}
          </div>

          {viewMode === 'split' && (
            <button
              type="button"
              onClick={() => setSyncScroll((prev) => !prev)}
              aria-pressed={syncScroll}
              title={syncScroll ? 'Disable synchronized scrolling' : 'Enable synchronized scrolling'}
              className={`hidden lg:inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-medium rounded-full whitespace-nowrap shrink-0 cursor-pointer ${
                syncScroll
                  ? 'liquid-glass-outline'
                  : 'liquid-glass-pill text-[#6E6E73] dark:text-[#A1A1A6]'
              }`}
            >
              <Link2 className="w-3.5 h-3.5" />
              Sync scroll
            </button>
          )}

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
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 sm:px-6 py-2 bg-white/45 dark:bg-white/[0.03] backdrop-blur-xl border-b border-black/[0.06] dark:border-white/[0.07] text-[12px] shrink-0">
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

      {/* Editor & Live Preview area with resizable split divider */}
      <div
        ref={containerRef}
        className="flex-1 min-h-0 flex flex-col lg:flex-row relative"
      >
        {(viewMode === 'edit' || viewMode === 'split') && (
          <div
            className={`flex flex-col min-h-0 min-w-0 ${
              viewMode === 'split' ? 'flex-1 lg:flex-none lg:h-full' : 'flex-1'
            }`}
            style={viewMode === 'split' ? { width: undefined, flexBasis: `${splitPct}%` } : undefined}
          >
            {viewMode === 'split' && (
              <div className="flex items-center justify-between px-5 py-1.5 bg-[#1D1D1F] dark:bg-[#0D0E12] border-b border-white/[0.08] text-[11px] text-[#A1A1A6] shrink-0">
                <span className="font-medium text-[#F5F5F7]/85">Markdown</span>
                <span className="font-mono tabular-nums">{lineCount.toLocaleString()} lines</span>
              </div>
            )}
            <textarea
              ref={editorRef}
              value={value}
              onChange={(e) => onChange(e.target.value)}
              onScroll={() => syncScrollPosition('editor')}
              spellCheck={false}
              aria-label={`${filename} markdown editor`}
              className="flex-1 w-full p-6 font-mono text-[13px] leading-relaxed bg-[#1D1D1F]/95 dark:bg-[#08090C]/85 text-[#F5F5F7] backdrop-blur-xl focus:outline-none resize-none workbench-scroll"
            />
          </div>
        )}

        {/* Draggable split divider (desktop) */}
        {viewMode === 'split' && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize editor and preview panes"
            title="Drag to resize · Double-click to reset"
            onPointerDown={() => setDragging(true)}
            onDoubleClick={() => setSplitPct(50)}
            className="hidden lg:flex items-center justify-center w-1.5 shrink-0 bg-black/[0.06] dark:bg-white/[0.08] hover:bg-[#0071E3]/45 dark:hover:bg-[#2997FF]/45 transition-colors cursor-col-resize group"
          >
            <span className="w-0.5 h-8 rounded-full bg-black/20 dark:bg-white/25 group-hover:bg-white/90 transition-colors" />
          </div>
        )}

        {(viewMode === 'preview' || viewMode === 'split') && (
          <div
            className={`flex flex-col min-h-0 min-w-0 ${
              viewMode === 'split'
                ? 'flex-1 border-t lg:border-t-0 border-black/[0.08] dark:border-white/[0.08]'
                : 'flex-1'
            }`}
          >
            {viewMode === 'split' && (
              <div className="flex items-center justify-between px-5 py-1.5 bg-white/75 dark:bg-[#14151B]/80 backdrop-blur-xl border-b border-black/[0.06] dark:border-white/[0.08] text-[11px] text-[#6E6E73] dark:text-[#A1A1A6] shrink-0">
                <span className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">Live Preview</span>
                <span>{kind === 'model-card' ? 'Hugging Face card' : 'Formatted Markdown'}</span>
              </div>
            )}
            <div
              ref={previewRef}
              onScroll={() => syncScrollPosition('preview')}
              className="flex-1 overflow-y-auto workbench-scroll bg-white/60 dark:bg-[#121318]/55 backdrop-blur-2xl p-7 lg:p-10"
            >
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
                <ReactMarkdown
                  remarkPlugins={[remarkGfm]}
                  components={{
                    a: ({ href, children }) =>
                      isSafeMarkdownHref(href) ? (
                        <a href={href} target="_blank" rel="noopener noreferrer">
                          {children}
                        </a>
                      ) : (
                        <span>{children}</span>
                      ),
                  }}
                >
                  {frontmatter ? frontmatter.body : value}
                </ReactMarkdown>
              </article>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
