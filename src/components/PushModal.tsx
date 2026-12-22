import React, { useEffect, useState } from 'react';
import { Check, ExternalLink, Loader2, Upload, X } from 'lucide-react';
import type { BenchmarkRun, HfModelDetails, HfUser, ModelAnalysisResult } from '../types';
import { pushFilesToHuggingFace } from '../utils/api';
import { buildBenchmarkReportJson } from '../utils/formatters';

interface PushModalProps {
  isOpen: boolean;
  onClose: () => void;
  token: string | null;
  user: HfUser | null;
  model: HfModelDetails;
  systemPrompt: string;
  modelCard: string;
  analysis: ModelAnalysisResult | null;
  runs: BenchmarkRun[];
  onOpenConnect: () => void;
}

export function PushModal({
  isOpen,
  onClose,
  token,
  user,
  model,
  systemPrompt,
  modelCard,
  analysis,
  runs,
  onOpenConnect,
}: PushModalProps) {
  const [targetRepo, setTargetRepo] = useState(model.id);
  const [branch, setBranch] = useState('main');
  const [commitMessage, setCommitMessage] = useState(
    `Add model card and system prompt for ${model.name}`
  );
  const [includeReadme, setIncludeReadme] = useState(Boolean(modelCard.trim()));
  const [includeSystemPrompt, setIncludeSystemPrompt] = useState(Boolean(systemPrompt.trim()));
  const [includeBenchmarkReport, setIncludeBenchmarkReport] = useState(runs.some((r) => r.status === 'done'));
  const [pushing, setPushing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ commitUrl: string; pushedFiles: string[]; commitOid?: string } | null>(null);

  useEffect(() => {
    if (isOpen) {
      setTargetRepo(model.id);
      setCommitMessage(`Update model card and system prompt for ${model.name}`);
      setIncludeReadme(Boolean(modelCard.trim()));
      setIncludeSystemPrompt(Boolean(systemPrompt.trim()));
      setIncludeBenchmarkReport(runs.some((r) => r.status === 'done'));
      setError(null);
      setResult(null);
    }
  }, [isOpen, model.id, model.name, modelCard, systemPrompt, runs]);

  if (!isOpen) return null;

  const filesToPush: Array<{ path: string; content: string; label: string }> = [];
  if (includeReadme && modelCard.trim()) {
    filesToPush.push({ path: 'README.md', content: modelCard, label: 'Hugging Face Model Card' });
  }
  if (includeSystemPrompt && systemPrompt.trim()) {
    filesToPush.push({ path: 'system_prompt.md', content: systemPrompt, label: 'System Prompt' });
  }
  if (includeBenchmarkReport) {
    filesToPush.push({
      path: 'benchmark_report.json',
      content: buildBenchmarkReportJson(model, analysis, runs),
      label: 'Benchmark & Evaluation Report',
    });
  }

  const handlePush = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) {
      onOpenConnect();
      return;
    }
    if (filesToPush.length === 0) {
      setError('Select at least one file to push.');
      return;
    }

    setPushing(true);
    setError(null);
    try {
      const res = await pushFilesToHuggingFace(token, {
        repoId: targetRepo.trim(),
        branch: branch.trim() || 'main',
        commitMessage: commitMessage.trim(),
        files: filesToPush.map((f) => ({ path: f.path, content: f.content })),
      });
      setResult({
        commitUrl: res.commitUrl,
        pushedFiles: res.pushedFiles,
        commitOid: res.commitOid,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to push files to Hugging Face.');
    } finally {
      setPushing(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 dark:bg-black/65 backdrop-blur-md p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="push-hf-title"
    >
      <div className="animate-modal-enter liquid-glass-sheet w-full max-w-lg rounded-3xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-5 border-b border-black/[0.06] dark:border-white/[0.08]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-[#0071E3]/12 dark:bg-[#0A84FF]/18 flex items-center justify-center text-[#0071E3] dark:text-[#2997FF]">
              <Upload className="w-4 h-4" />
            </div>
            <h2
              id="push-hf-title"
              className="text-[17px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7]"
            >
              Push to Hugging Face Hub
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close push modal"
            className="liquid-glass-pill w-8 h-8 rounded-full flex items-center justify-center text-[#6E6E73] dark:text-[#A1A1A6] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6">
          {!token || !user ? (
            <div className="space-y-5">
              <p className="text-[13px] text-[#6E6E73] dark:text-[#A1A1A6] leading-relaxed">
                Connect your Hugging Face account with a write-enabled{' '}
                <code className="text-[12px] font-mono bg-[#F5F5F7] dark:bg-[#0D0D0F] px-1.5 py-0.5 rounded-md text-[#1D1D1F] dark:text-[#F5F5F7]">
                  HF_TOKEN
                </code>{' '}
                before pushing files directly to a repository.
              </p>
              <div className="flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={onClose}
                  className="liquid-glass-pill px-4 py-2 text-[13px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] rounded-full cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenConnect();
                  }}
                  className="liquid-glass-blue px-5 py-2 text-[13px] font-medium rounded-full cursor-pointer"
                >
                  Connect Account
                </button>
              </div>
            </div>
          ) : result ? (
            <div className="space-y-5">
              <div className="flex items-start gap-3.5">
                <div className="w-9 h-9 rounded-full bg-[#34C759]/15 text-[#248A3D] dark:text-[#30D158] flex items-center justify-center shrink-0">
                  <Check className="w-4.5 h-4.5" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-[15px] font-semibold tracking-[-0.015em] text-[#1D1D1F] dark:text-[#F5F5F7]">
                    Commit published successfully
                  </h3>
                  <p className="text-[13px] text-[#6E6E73] dark:text-[#A1A1A6] leading-relaxed">
                    Pushed {result.pushedFiles.join(', ')} to{' '}
                    <span className="font-mono text-[12px] text-[#1D1D1F] dark:text-[#F5F5F7]">{targetRepo}</span> ({branch}).
                  </p>
                  {result.commitOid && (
                    <p className="text-[12px] font-mono text-[#86868B]">
                      Commit {result.commitOid.slice(0, 10)}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <a
                  href={result.commitUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  role="button"
                  className="liquid-glass-outline inline-flex items-center gap-1.5 px-4 py-2 text-[13px] font-medium rounded-full whitespace-nowrap shrink-0"
                >
                  View on Hugging Face
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <button
                  type="button"
                  onClick={onClose}
                  className="liquid-glass-blue px-5 py-2 text-[13px] font-medium rounded-full cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handlePush} className="space-y-4">
              {user.canWrite === false && (
                <div className="text-[12px] text-[#C93400] dark:text-[#FF9F0A] bg-[#FF9500]/[0.1] dark:bg-[#FF9F0A]/[0.12] rounded-2xl px-4 py-3 leading-relaxed">
                  Your current token appears to be read-only. You may need to reconnect with a write-scoped HF_TOKEN for this commit to succeed.
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2 space-y-1.5">
                  <label
                    htmlFor="push-repo"
                    className="block text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]"
                  >
                    Target repository
                  </label>
                  <input
                    id="push-repo"
                    type="text"
                    value={targetRepo}
                    onChange={(e) => setTargetRepo(e.target.value)}
                    placeholder="owner/model-name"
                    className="w-full px-3.5 py-2.5 text-[12px] font-mono bg-[#F5F5F7] dark:bg-[#0D0D0F] border border-transparent focus:border-[#0071E3] dark:focus:border-[#2997FF] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7] placeholder:text-[#86868B] focus:outline-none focus:ring-2 focus:ring-[#0071E3]/20 dark:focus:ring-[#2997FF]/25 transition-all"
                  />
                </div>
                <div className="space-y-1.5">
                  <label
                    htmlFor="push-branch"
                    className="block text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]"
                  >
                    Branch
                  </label>
                  <input
                    id="push-branch"
                    type="text"
                    value={branch}
                    onChange={(e) => setBranch(e.target.value)}
                    placeholder="main"
                    className="w-full px-3.5 py-2.5 text-[12px] font-mono bg-[#F5F5F7] dark:bg-[#0D0D0F] border border-transparent focus:border-[#0071E3] dark:focus:border-[#2997FF] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7] placeholder:text-[#86868B] focus:outline-none focus:ring-2 focus:ring-[#0071E3]/20 dark:focus:ring-[#2997FF]/25 transition-all"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">Files to commit</p>
                <div className="divide-y divide-black/[0.06] dark:divide-white/[0.08] border border-black/[0.08] dark:border-white/[0.08] rounded-2xl overflow-hidden bg-[#F5F5F7]/60 dark:bg-[#0D0D0F]/60">
                  <label className="flex items-center justify-between px-4 py-3 cursor-pointer hover:bg-black/[0.03] dark:hover:bg-white/[0.04] transition-colors">
                    <div className="flex items-center gap-3">
                      <input
                        type="checkbox"
                        checked={includeReadme}
                        disabled={!modelCard.trim()}
                        onChange={(e) => setIncludeReadme(e.target.checked)}
                        className="w-4 h-4 rounded accent-[#0071E3] dark:accent-[#0A84FF]"
                      />
                      <span className="text-[12px] font-mono font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                        README.md
                      </span>
                    </div>
                    <span className="text-[12px] text-[#86868B] tabular-nums">
                      {modelCard.trim() ? `${(new Blob([modelCard]).size / 1024).toFixed(1)} KB` : 'Not generated'}
                    </span>
                  </label>
                  <label className="flex items-center justify-between px-4 py-3 cursor-pointer hover:bg-black/[0.03] dark:hover:bg-white/[0.04] transition-colors">
                    <div className="flex items-center gap-3">
                      <input
                        type="checkbox"
                        checked={includeSystemPrompt}
                        disabled={!systemPrompt.trim()}
                        onChange={(e) => setIncludeSystemPrompt(e.target.checked)}
                        className="w-4 h-4 rounded accent-[#0071E3] dark:accent-[#0A84FF]"
                      />
                      <span className="text-[12px] font-mono font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                        system_prompt.md
                      </span>
                    </div>
                    <span className="text-[12px] text-[#86868B] tabular-nums">
                      {systemPrompt.trim() ? `${(new Blob([systemPrompt]).size / 1024).toFixed(1)} KB` : 'Not generated'}
                    </span>
                  </label>
                  <label className="flex items-center justify-between px-4 py-3 cursor-pointer hover:bg-black/[0.03] dark:hover:bg-white/[0.04] transition-colors">
                    <div className="flex items-center gap-3">
                      <input
                        type="checkbox"
                        checked={includeBenchmarkReport}
                        onChange={(e) => setIncludeBenchmarkReport(e.target.checked)}
                        className="w-4 h-4 rounded accent-[#0071E3] dark:accent-[#0A84FF]"
                      />
                      <span className="text-[12px] font-mono font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                        benchmark_report.json
                      </span>
                    </div>
                    <span className="text-[12px] text-[#86868B] tabular-nums">
                      {runs.filter((r) => r.status === 'done').length} run{runs.filter((r) => r.status === 'done').length === 1 ? '' : 's'}
                    </span>
                  </label>
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="commit-msg"
                  className="block text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]"
                >
                  Commit message
                </label>
                <input
                  id="commit-msg"
                  type="text"
                  value={commitMessage}
                  onChange={(e) => setCommitMessage(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-[13px] bg-[#F5F5F7] dark:bg-[#0D0D0F] border border-transparent focus:border-[#0071E3] dark:focus:border-[#2997FF] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7] placeholder:text-[#86868B] focus:outline-none focus:ring-2 focus:ring-[#0071E3]/20 dark:focus:ring-[#2997FF]/25 transition-all"
                />
              </div>

              {error && (
                <div className="text-[12px] text-[#FF3B30] dark:text-[#FF453A] bg-[#FF3B30]/[0.08] dark:bg-[#FF453A]/[0.12] rounded-2xl px-4 py-3 leading-relaxed">
                  {error}
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="liquid-glass-pill px-4 py-2 text-[13px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] rounded-full cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={pushing || filesToPush.length === 0}
                  className="liquid-glass-blue inline-flex items-center gap-2 px-5 py-2 text-[13px] font-medium disabled:opacity-50 rounded-full whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {pushing && <Loader2 className="w-4 h-4 animate-spin" />}
                  {pushing ? 'Pushing...' : `Commit ${filesToPush.length} File${filesToPush.length === 1 ? '' : 's'}`}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
