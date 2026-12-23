import React, { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ArrowUp, Check, ChevronDown, Loader2 } from 'lucide-react';
import type { AssistantActivityStep, ChatMessage, HfModelDetails } from '../types';

interface AssistantPanelProps {
  model: HfModelDetails;
  messages: ChatMessage[];
  loading: boolean;
  activity?: AssistantActivityStep[];
  error: string | null;
  onSend: (message: string) => void;
  onApplyPatch: (patch: NonNullable<ChatMessage['patch']>) => void;
  appliedPatchIds: Set<string>;
}

const QUICK_PROMPTS = [
  'Tighten guardrails and refusal boundaries in system_prompt.md',
  'Add a vLLM & Ollama deployment section to README.md',
  'Improve the YAML frontmatter tags for Hugging Face discovery',
  'Explain what the model architecture and fine-tuning settings mean',
];

function ActivityStepsList({ steps }: { steps: AssistantActivityStep[] }) {
  return (
    <ul className="space-y-2">
      {steps.map((step) => {
        const isDone = step.status === 'done';
        return (
          <li key={step.id} className="flex items-start gap-2.5 text-[12px] leading-snug">
            <span className="mt-[1px] shrink-0 w-4 h-4 flex items-center justify-center">
              {isDone ? (
                <span className="w-3.5 h-3.5 rounded-full bg-[#34C759]/15 dark:bg-[#30D158]/18 flex items-center justify-center">
                  <Check className="w-2.5 h-2.5 text-[#248A3D] dark:text-[#30D158]" strokeWidth={2.5} />
                </span>
              ) : (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0071E3] dark:text-[#2997FF]" />
              )}
            </span>
            <div className="min-w-0 flex-1 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
              <span
                className={
                  isDone
                    ? 'text-[#6E6E73] dark:text-[#A1A1A6] font-medium'
                    : 'text-[#1D1D1F] dark:text-[#F5F5F7] font-medium'
                }
              >
                {step.label}
              </span>
              {step.detail && (
                <span className="text-[11px] text-[#86868B] dark:text-[#8E8E93] tabular-nums">
                  {step.detail}
                </span>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function AssistantPanel({
  model,
  messages,
  loading,
  activity = [],
  error,
  onSend,
  onApplyPatch,
  appliedPatchIds,
}: AssistantPanelProps) {
  const [input, setInput] = useState('');
  const [expandedActivityIds, setExpandedActivityIds] = useState<Set<string>>(() => new Set());
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, loading, activity.length]);

  const toggleActivity = (id: string) => {
    setExpandedActivityIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || loading) return;
    setInput('');
    onSend(trimmed);
  };

  return (
    <div className="animate-view-enter flex flex-col h-full max-w-4xl mx-auto">
      <div className="px-6 py-5 border-b border-black/[0.08] dark:border-white/[0.08] shrink-0">
        <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7]">
          Model Assistant
        </h2>
        <p className="text-[13px] text-[#6E6E73] dark:text-[#A1A1A6] mt-0.5">
          Grounded in <span className="font-mono text-[#1D1D1F] dark:text-[#F5F5F7]">{model.id}</span> and your live draft editors.
        </p>
      </div>

      <div className="flex-1 overflow-y-auto workbench-scroll p-6 lg:p-8 space-y-5">
        {messages.length === 0 ? (
          <div className="py-12 space-y-8">
            <div className="space-y-2 text-center max-w-lg mx-auto">
              <h3 className="text-2xl font-semibold tracking-[-0.025em] text-[#1D1D1F] dark:text-[#F5F5F7]">
                Refine your documentation
              </h3>
              <p className="text-[15px] text-[#6E6E73] dark:text-[#A1A1A6] leading-relaxed">
                Ask about your fine-tuned weights, tighten system prompt guardrails, or add deployment examples to README.md.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {QUICK_PROMPTS.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => onSend(q)}
                  disabled={loading}
                  className="liquid-glass-card text-left px-5 py-4 text-[13px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] rounded-2xl cursor-pointer"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => {
            const isUser = msg.role === 'user';
            const isApplied = appliedPatchIds.has(msg.id);
            const hasActivity = !isUser && Boolean(msg.activity && msg.activity.length > 0);
            const isActivityOpen = expandedActivityIds.has(msg.id);
            const stepCount = msg.activity?.length ?? 0;
            return (
              <div key={msg.id} className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
                {hasActivity && msg.activity && (
                  <div className="mb-1.5 max-w-[82%] w-full">
                    <button
                      type="button"
                      onClick={() => toggleActivity(msg.id)}
                      aria-expanded={isActivityOpen}
                      className="inline-flex items-center gap-1.5 px-1 py-0.5 text-[12px] font-medium text-[#6E6E73] dark:text-[#A1A1A6] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <ChevronDown
                        className={`w-3.5 h-3.5 transition-transform duration-200 ${
                          isActivityOpen ? 'rotate-180' : ''
                        }`}
                      />
                      <span>{isActivityOpen ? 'Hide work' : 'Show work'}</span>
                      <span className="text-[#86868B] dark:text-[#8E8E93] tabular-nums">
                        · {stepCount} {stepCount === 1 ? 'step' : 'steps'}
                      </span>
                    </button>
                    {isActivityOpen && (
                      <div className="mt-1.5 liquid-glass-card rounded-2xl px-4 py-3">
                        <ActivityStepsList steps={msg.activity} />
                      </div>
                    )}
                  </div>
                )}

                <div
                  className={`max-w-[82%] rounded-[22px] px-5 py-3 text-[14px] leading-relaxed ${
                    isUser
                      ? 'liquid-glass-blue text-white'
                      : 'liquid-glass-card text-[#1D1D1F] dark:text-[#F5F5F7]'
                  }`}
                >
                  {isUser ? (
                    <p className="whitespace-pre-wrap">{msg.content}</p>
                  ) : (
                    <div className="model-card-prose text-[14px]">
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
                    </div>
                  )}
                </div>

                {!isUser && msg.patch && (
                  <div className="mt-2.5 max-w-[82%] w-full bg-[#0071E3]/[0.07] dark:bg-[#2997FF]/[0.12] border border-[#0071E3]/20 dark:border-[#2997FF]/25 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[12px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                        Proposed update to{' '}
                        <span className="font-mono">
                          {msg.patch.target === 'systemPrompt' ? 'system_prompt.md' : 'README.md'}
                        </span>
                      </p>
                      <p className="text-[12px] text-[#6E6E73] dark:text-[#A1A1A6] mt-0.5 truncate">{msg.patch.summary}</p>
                    </div>
                    <button
                      type="button"
                      disabled={isApplied}
                      onClick={() => onApplyPatch(msg.patch!)}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[12px] font-medium rounded-full whitespace-nowrap shrink-0 cursor-pointer ${
                        isApplied
                          ? 'bg-[#34C759]/15 text-[#248A3D] dark:text-[#30D158] cursor-default'
                          : 'liquid-glass-blue'
                      }`}
                    >
                      {isApplied && <Check className="w-3.5 h-3.5" />}
                      {isApplied ? 'Applied' : 'Apply Edit'}
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}

        {loading && (
          <div className="flex flex-col items-start">
            <div className="max-w-[82%] w-full sm:w-auto sm:min-w-[320px] liquid-glass-card rounded-2xl px-4 py-3.5 space-y-2.5">
              {activity.length === 0 ? (
                <div className="flex items-center gap-2.5 text-[12px] font-medium text-[#6E6E73] dark:text-[#A1A1A6]">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0071E3] dark:text-[#2997FF] shrink-0" />
                  <span>Connecting to assistant...</span>
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-4 pb-2 border-b border-black/[0.06] dark:border-white/[0.06]">
                    <span className="text-[12px] font-semibold tracking-[-0.01em] text-[#1D1D1F] dark:text-[#F5F5F7]">
                      Working
                    </span>
                    <span className="text-[11px] text-[#86868B] dark:text-[#8E8E93] tabular-nums">
                      {activity.filter((s) => s.status === 'done').length}/{activity.length} done
                    </span>
                  </div>
                  <ActivityStepsList steps={activity} />
                </>
              )}
            </div>
          </div>
        )}

        {error && (
          <div className="text-[13px] text-[#FF3B30] dark:text-[#FF453A] bg-[#FF3B30]/[0.08] dark:bg-[#FF453A]/[0.12] rounded-2xl px-4 py-3">
            {error}
          </div>
        )}

        <div ref={endRef} />
      </div>

      {/* Apple Liquid Glass floating composer */}
      <form onSubmit={handleSubmit} className="p-5 shrink-0">
        <div className="liquid-glass-card flex items-end gap-2 p-2 rounded-[26px] focus-within:border-[#0071E3]/60 dark:focus-within:border-[#2997FF]/60">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSubmit(e);
              }
            }}
            rows={1}
            placeholder="Message Model Assistant..."
            className="flex-1 px-3 py-1.5 text-[14px] bg-transparent text-[#1D1D1F] dark:text-[#F5F5F7] placeholder:text-[#86868B] focus:outline-none resize-none max-h-32"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            aria-label="Send message"
            className="liquid-glass-blue inline-flex items-center justify-center w-8.5 h-8.5 rounded-full disabled:opacity-30 shrink-0 cursor-pointer"
          >
            <ArrowUp className="w-4 h-4" />
          </button>
        </div>
      </form>
    </div>
  );
}
