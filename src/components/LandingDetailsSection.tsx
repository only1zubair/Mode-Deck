import React, { useState } from 'react';
import {
  ArrowLeftRight,
  ChevronDown,
  ChevronRight,
  FileCode2,
  KeyRound,
  Library,
  ShieldCheck,
} from 'lucide-react';

interface LandingDetailsSectionProps {
  isConnected: boolean;
  onOpenConnect: () => void;
  onOpenCatalog: () => void;
  onOpenCompare: () => void;
  onOpenPricing: () => void;
}

const WORKFLOW_STEPS = [
  {
    num: '01.',
    title: 'Connect or browse directly',
    body: 'Browse public repositories immediately, paste any owner/model-name, or attach your HF_TOKEN to unlock private, organization, and fine-tuned models.',
  },
  {
    num: '02.',
    title: 'Inspect configs & tensor weights',
    body: 'ModelDeck reads config.json, adapter_config.json, tokenizer chat templates, trainer_state.json logs, and safetensors metadata automatically.',
  },
  {
    num: '03.',
    title: 'Generate docs & refine with chat',
    body: 'Produce a structured system_prompt.md and YAML-ready README.md, edit them in split Markdown preview, and apply targeted patches from the Assistant.',
  },
  {
    num: '04.',
    title: 'Benchmark, compare & publish',
    body: 'Measure live time-to-first-token and throughput, compare two repositories head-to-head, download a ZIP bundle, or commit directly to Hugging Face Hub.',
  },
];

const FAQ_ITEMS = [
  {
    q: 'Do I need a Hugging Face token to try ModelDeck?',
    a: 'No. You can inspect public repositories, explore the Catalog, check weight charts, and browse Daily Pulse right away. Attach your HF_TOKEN when you want to view private repos, run live authenticated benchmarks, or push files back to Hub.',
  },
  {
    q: 'Where is my HF_TOKEN stored?',
    a: 'By default, your token lives strictly in active browser tab memory and clears on refresh. If you optionally sign in with Google, you can choose to save it privately under your verified account so it persists across refreshes.',
  },
  {
    q: 'Does ModelDeck support LoRA and PEFT adapters?',
    a: 'Yes. It detects adapter_config.json automatically, identifies the base model and rank configuration, separates adapters inside the Catalog, and lets you target the base model during live comparison runs when needed.',
  },
  {
    q: 'How do the free daily limits and Pro plan work?',
    a: 'Every visitor gets 3 AI model analyses, 10 assistant messages, and 5 live benchmark runs per day on the Free plan, plus unlimited browsing and manual editing. Pro ($19/mo or $190/yr) removes daily caps and is ideal for active fine-tuners.',
  },
  {
    q: 'How are payments handled?',
    a: 'Paid subscriptions are processed securely through Polar.sh. Access tokens and billing credentials remain strictly on the server and are never exposed to the browser.',
  },
];

export function LandingDetailsSection({
  isConnected,
  onOpenConnect,
  onOpenCatalog,
  onOpenCompare,
  onOpenPricing,
}: LandingDetailsSectionProps) {
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  return (
    <div className="space-y-16 pt-4">
      {/* 1. End-to-end 4-step workflow */}
      <section aria-labelledby="how-it-works-heading" className="space-y-6">
        <div className="max-w-2xl space-y-2">
          <p className="text-[12px] font-medium text-[#0071E3] dark:text-[#2997FF]">
            How it works
          </p>
          <h2
            id="how-it-works-heading"
            className="text-[26px] sm:text-[32px] font-semibold tracking-[-0.025em] leading-[1.15] text-[#1D1D1F] dark:text-[#F5F5F7] text-balance"
          >
            From raw checkpoint to release-ready repository.
          </h2>
          <p className="text-[14.5px] leading-[1.6] text-[#6E6E73] dark:text-[#A1A1A6]">
            Every step runs directly against live Hugging Face repository files, removing manual README boilerplate and scattered benchmark scripts.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-px rounded-3xl overflow-hidden border border-black/[0.07] dark:border-white/[0.09] bg-black/[0.06] dark:bg-white/[0.07]">
          {WORKFLOW_STEPS.map((step) => (
            <div
              key={step.num}
              className="bg-white/75 dark:bg-[#111318]/85 backdrop-blur-xl p-6 space-y-2.5 flex flex-col"
            >
              <span className="text-[12px] font-mono tabular-nums font-medium text-[#0071E3] dark:text-[#2997FF]">
                {step.num}
              </span>
              <h3 className="text-[15.5px] font-semibold tracking-[-0.015em] text-[#1D1D1F] dark:text-[#F5F5F7]">
                {step.title}
              </h3>
              <p className="text-[13px] leading-[1.55] text-[#6E6E73] dark:text-[#A1A1A6]">
                {step.body}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* 2. Asymmetric bento capability breakdown */}
      <section aria-labelledby="capabilities-heading" className="space-y-6">
        <div className="max-w-2xl space-y-2">
          <p className="text-[12px] font-medium text-[#0071E3] dark:text-[#2997FF]">
            Capabilities
          </p>
          <h2
            id="capabilities-heading"
            className="text-[26px] sm:text-[32px] font-semibold tracking-[-0.025em] leading-[1.15] text-[#1D1D1F] dark:text-[#F5F5F7] text-balance"
          >
            Built specifically for Hugging Face model workflows.
          </h2>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-stretch">
          {/* Wide card 1 */}
          <div className="lg:col-span-2 liquid-glass-card rounded-3xl p-7 flex flex-col justify-between gap-6">
            <div className="space-y-3">
              <div className="inline-flex items-center gap-2 text-[12px] font-medium text-[#6E6E73] dark:text-[#A1A1A6]">
                <FileCode2 className="w-4 h-4 text-[#0071E3] dark:text-[#2997FF]" />
                Documentation Studio
              </div>
              <h3 className="text-[22px] font-semibold tracking-[-0.02em] leading-[1.2] text-[#1D1D1F] dark:text-[#F5F5F7]">
                System prompts &amp; YAML model cards grounded in real repo configs.
              </h3>
              <p className="text-[14px] leading-[1.6] text-[#6E6E73] dark:text-[#A1A1A6] max-w-2xl">
                Stop writing generic READMEs from scratch. ModelDeck inspects your architecture, chat template, tokenizer limits, and fine-tuning method to draft accurate YAML frontmatter, usage snippets, limitations, and guardrail-aware system prompts—ready to refine side-by-side and commit directly to Hub.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-5 border-t border-black/[0.06] dark:border-white/[0.08] text-[12.5px]">
              <div>
                <p className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">Split Markdown editor</p>
                <p className="text-[#6E6E73] dark:text-[#A1A1A6] mt-0.5">Edit, split, or preview formatted README tables live.</p>
              </div>
              <div>
                <p className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">Patch-based assistant</p>
                <p className="text-[#6E6E73] dark:text-[#A1A1A6] mt-0.5">Apply targeted revisions without overwriting manual edits.</p>
              </div>
              <div>
                <p className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">ZIP &amp; Hub export</p>
                <p className="text-[#6E6E73] dark:text-[#A1A1A6] mt-0.5">Download a complete bundle or commit straight to main.</p>
              </div>
            </div>
          </div>

          {/* Narrow card 1 */}
          <div className="liquid-glass-card rounded-3xl p-7 flex flex-col justify-between gap-5">
            <div className="space-y-3">
              <div className="inline-flex items-center gap-2 text-[12px] font-medium text-[#6E6E73] dark:text-[#A1A1A6]">
                <Library className="w-4 h-4 text-[#0071E3] dark:text-[#2997FF]" />
                Three-Section Catalog
              </div>
              <h3 className="text-[20px] font-semibold tracking-[-0.02em] leading-[1.22] text-[#1D1D1F] dark:text-[#F5F5F7]">
                All Hub models, your builds, and adapters—neatly separated.
              </h3>
              <p className="text-[13.5px] leading-[1.6] text-[#6E6E73] dark:text-[#A1A1A6]">
                Filter and sort across public Hub repositories, your own fine-tuned models (including organizations), and LoRA/PEFT adapters in one clean table.
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenCatalog}
              className="inline-flex items-center gap-1 text-[13px] font-medium text-[#0071E3] dark:text-[#2997FF] hover:underline underline-offset-2 self-start cursor-pointer"
            >
              Open Catalog
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Narrow card 2 */}
          <div className="liquid-glass-card rounded-3xl p-7 flex flex-col justify-between gap-5">
            <div className="space-y-3">
              <p className="text-[12px] font-medium text-[#6E6E73] dark:text-[#A1A1A6]">
                Weight &amp; Architecture Charts
              </p>
              <h3 className="text-[20px] font-semibold tracking-[-0.02em] leading-[1.22] text-[#1D1D1F] dark:text-[#F5F5F7]">
                Visualize parameter splits &amp; tensor footprints.
              </h3>
              <p className="text-[13.5px] leading-[1.6] text-[#6E6E73] dark:text-[#A1A1A6]">
                Switch between estimated transformer layer group distributions and exact safetensors precision breakdowns (BF16, FP16, INT4), plus file format sizes.
              </p>
            </div>
            <p className="text-[12px] font-mono tabular-nums text-[#86868B]">
              safetensors · GGUF · config.json
            </p>
          </div>

          {/* Wide card 2 */}
          <div className="lg:col-span-2 liquid-glass-card rounded-3xl p-7 flex flex-col justify-between gap-6">
            <div className="space-y-3">
              <div className="inline-flex items-center gap-2 text-[12px] font-medium text-[#6E6E73] dark:text-[#A1A1A6]">
                <ArrowLeftRight className="w-4 h-4 text-[#0071E3] dark:text-[#2997FF]" />
                Head-to-Head Evaluation
              </div>
              <h3 className="text-[22px] font-semibold tracking-[-0.02em] leading-[1.2] text-[#1D1D1F] dark:text-[#F5F5F7]">
                Compare two models side-by-side on real prompts and training curves.
              </h3>
              <p className="text-[14px] leading-[1.6] text-[#6E6E73] dark:text-[#A1A1A6] max-w-2xl">
                Send one shared prompt to two models simultaneously—optionally injecting each model&apos;s generated system prompt—and compare streaming responses, time-to-first-token, output speed, overlaid trainer loss curves, and 5-dimension rubric evaluations.
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 pt-5 border-t border-black/[0.06] dark:border-white/[0.08]">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] font-mono tabular-nums text-[#6E6E73] dark:text-[#A1A1A6]">
                <span>TTFT (ms)</span>
                <span aria-hidden="true">·</span>
                <span>Tokens/sec</span>
                <span aria-hidden="true">·</span>
                <span>Loss curves</span>
                <span aria-hidden="true">·</span>
                <span>Rubric score</span>
              </div>
              <button
                type="button"
                onClick={onOpenCompare}
                className="inline-flex items-center gap-1 text-[13px] font-medium text-[#0071E3] dark:text-[#2997FF] hover:underline underline-offset-2 whitespace-nowrap cursor-pointer"
              >
                Open Compare
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 3. Audience & Privacy split */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-8 pt-8 border-t border-black/[0.08] dark:border-white/[0.08]">
        <div className="space-y-4">
          <p className="text-[12px] font-medium text-[#0071E3] dark:text-[#2997FF]">Who it is for</p>
          <h2 className="text-[22px] sm:text-[24px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7]">
            Designed for teams shipping open-weight models.
          </h2>
          <dl className="divide-y divide-black/[0.06] dark:divide-white/[0.07] pt-1">
            <div className="py-3.5 first:pt-0">
              <dt className="text-[14px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">Independent fine-tuners</dt>
              <dd className="text-[13px] text-[#6E6E73] dark:text-[#A1A1A6] mt-0.5 leading-relaxed">
                Turn raw SFT, DPO, or LoRA runs into well-documented, benchmarked Hub releases in minutes.
              </dd>
            </div>
            <div className="py-3.5">
              <dt className="text-[14px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">AI startups &amp; applied ML teams</dt>
              <dd className="text-[13px] text-[#6E6E73] dark:text-[#A1A1A6] mt-0.5 leading-relaxed">
                Compare candidate checkpoints before promoting a model, standardize prompt docs, and audit weight footprints.
              </dd>
            </div>
            <div className="py-3.5 last:pb-0">
              <dt className="text-[14px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">Research labs &amp; evaluators</dt>
              <dd className="text-[13px] text-[#6E6E73] dark:text-[#A1A1A6] mt-0.5 leading-relaxed">
                Inspect loss histories, check parameter precision splits, and run consistent daily evaluation prompts.
              </dd>
            </div>
          </dl>
        </div>

        <div className="space-y-4">
          <div className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#0071E3] dark:text-[#2997FF]">
            <ShieldCheck className="w-3.5 h-3.5" />
            Security &amp; privacy
          </div>
          <h2 className="text-[22px] sm:text-[24px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7]">
            Clear boundaries for your tokens and data.
          </h2>
          <dl className="divide-y divide-black/[0.06] dark:divide-white/[0.07] pt-1">
            <div className="py-3.5 first:pt-0">
              <dt className="text-[14px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">Session-only by default</dt>
              <dd className="text-[13px] text-[#6E6E73] dark:text-[#A1A1A6] mt-0.5 leading-relaxed">
                Your HF_TOKEN stays in memory for the current tab and is never written to browser localStorage.
              </dd>
            </div>
            <div className="py-3.5">
              <dt className="text-[14px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">Optional owner-isolated sync</dt>
              <dd className="text-[13px] text-[#6E6E73] dark:text-[#A1A1A6] mt-0.5 leading-relaxed">
                Sign in with Google only if you want your token saved privately under your verified account across refreshes.
              </dd>
            </div>
            <div className="py-3.5 last:pb-0">
              <dt className="text-[14px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">Server-side billing via Polar.sh</dt>
              <dd className="text-[13px] text-[#6E6E73] dark:text-[#A1A1A6] mt-0.5 leading-relaxed">
                All checkout sessions are created securely on the server with HTTPS verification—no payment keys touch the client.
              </dd>
            </div>
          </dl>
        </div>
      </section>

      {/* 4. FAQ accordion */}
      <section aria-labelledby="faq-heading" className="space-y-5 pt-8 border-t border-black/[0.08] dark:border-white/[0.08]">
        <div className="space-y-1">
          <p className="text-[12px] font-medium text-[#0071E3] dark:text-[#2997FF]">Questions</p>
          <h2
            id="faq-heading"
            className="text-[24px] sm:text-[26px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7]"
          >
            Frequently asked
          </h2>
        </div>

        <div className="liquid-glass-card rounded-2xl overflow-hidden divide-y divide-black/[0.06] dark:divide-white/[0.07]">
          {FAQ_ITEMS.map((item, idx) => {
            const expanded = openFaq === idx;
            return (
              <div key={item.q}>
                <button
                  type="button"
                  onClick={() => setOpenFaq(expanded ? null : idx)}
                  aria-expanded={expanded}
                  className="w-full px-5 sm:px-6 py-4 flex items-center justify-between gap-4 text-left hover:bg-black/[0.02] dark:hover:bg-white/[0.03] transition-colors cursor-pointer"
                >
                  <span className="text-[14px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                    {item.q}
                  </span>
                  <ChevronDown
                    className={`w-4 h-4 text-[#86868B] shrink-0 transition-transform duration-200 ${
                      expanded ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {expanded && (
                  <p className="px-5 sm:px-6 pb-4 text-[13.5px] leading-[1.6] text-[#6E6E73] dark:text-[#A1A1A6] max-w-3xl">
                    {item.a}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* 5. Closing CTA */}
      <section className="liquid-glass-card rounded-3xl px-6 sm:px-10 py-10 text-center space-y-4">
        <h2 className="text-[24px] sm:text-[28px] font-semibold tracking-[-0.025em] text-[#1D1D1F] dark:text-[#F5F5F7] text-balance">
          Ready to inspect your next fine-tuned model?
        </h2>
        <p className="text-[14px] text-[#6E6E73] dark:text-[#A1A1A6] max-w-xl mx-auto">
          Start free with daily AI analyses, benchmarks, and model comparisons—or upgrade to Pro anytime via Polar.sh.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={onOpenConnect}
            className="liquid-glass-blue inline-flex items-center gap-2 px-6 py-2.5 text-[13.5px] font-medium rounded-full whitespace-nowrap shrink-0 cursor-pointer"
          >
            <KeyRound className="w-4 h-4" />
            {isConnected ? 'Manage HF Account' : 'Connect Hugging Face'}
          </button>
          <button
            type="button"
            onClick={onOpenPricing}
            className="liquid-glass-outline px-6 py-2.5 text-[13.5px] font-medium rounded-full whitespace-nowrap shrink-0 cursor-pointer"
          >
            View Plans &amp; Pricing
          </button>
        </div>
      </section>
    </div>
  );
}
