import React, { useMemo, useState } from 'react';
import { ArrowRight, Download, Lock, PanelLeftClose, RefreshCw, Search, Star, X } from 'lucide-react';
import type { HfModelSummary, HfUser } from '../types';
import { formatCompactNumber, formatParameters, formatRelativeDate } from '../utils/formatters';

interface ModelBrowserProps {
  user: HfUser | null;
  models: HfModelSummary[];
  loading: boolean;
  error: string | null;
  selectedModelId: string | null;
  scope: string;
  onScopeChange: (scope: string) => void;
  searchQuery: string;
  onSearchQueryChange: (q: string) => void;
  onSearchSubmit: () => void;
  onRefresh: () => void;
  onSelectModel: (repoId: string) => void;
  onOpenConnect: () => void;
  onCollapse?: () => void;
}

type FilterMode = 'all' | 'finetuned' | 'adapters' | 'private';

export function ModelBrowser({
  user,
  models,
  loading,
  error,
  selectedModelId,
  scope,
  onScopeChange,
  searchQuery,
  onSearchQueryChange,
  onSearchSubmit,
  onRefresh,
  onSelectModel,
  onOpenConnect,
  onCollapse,
}: ModelBrowserProps) {
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [directRepo, setDirectRepo] = useState('');

  const filteredModels = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return models.filter((m) => {
      if (filterMode === 'finetuned' && !m.isFineTunedHint) return false;
      if (filterMode === 'adapters' && !m.adapterHint) return false;
      if (filterMode === 'private' && !m.private) return false;
      if (scope !== 'hub' && q) {
        return (
          m.id.toLowerCase().includes(q) ||
          (m.pipeline_tag ?? '').toLowerCase().includes(q) ||
          m.tags.some((t) => t.toLowerCase().includes(q))
        );
      }
      return true;
    });
  }, [models, filterMode, searchQuery, scope]);

  const scopeLabel = useMemo(() => {
    if (scope === 'hub') return 'Hugging Face Hub';
    if (scope.startsWith('org:')) return scope.slice(4);
    if (scope.startsWith('user:')) return `@${scope.slice(5)}`;
    return 'Models';
  }, [scope]);

  const handleDirectInspect = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = directRepo.trim().replace(/^https?:\/\/huggingface\.co\//i, '').replace(/\/+$/, '');
    if (cleaned.includes('/')) {
      onSelectModel(cleaned);
      setDirectRepo('');
    }
  };

  const canOpenDirect = directRepo.trim().replace(/^https?:\/\/huggingface\.co\//i, '').replace(/\/+$/, '').includes('/');

  const filters: Array<{ id: FilterMode; label: string }> = [
    { id: 'all', label: 'All' },
    { id: 'finetuned', label: 'Fine-tuned' },
    { id: 'adapters', label: 'Adapters' },
    ...(user ? [{ id: 'private' as const, label: 'Private' }] : []),
  ];

  return (
    <aside
      aria-label="Model browser"
      className="liquid-glass-sidebar flex flex-col h-full border-r border-black/[0.07] dark:border-white/[0.09] w-full lg:w-[284px] xl:w-[300px] shrink-0 transition-colors duration-300"
    >
      {/* Top sidebar control header */}
      <div className="px-3.5 pt-3.5 pb-0 space-y-3 shrink-0">
        <div className="flex items-center justify-between gap-2 px-0.5">
          <div className="flex items-baseline gap-2 min-w-0">
            <h2 className="text-[13px] font-semibold tracking-[-0.015em] text-[#1D1D1F] dark:text-[#F5F5F7] whitespace-nowrap">
              Models
            </h2>
            {!loading && models.length > 0 && (
              <span className="text-[11px] tabular-nums text-[#86868B] whitespace-nowrap">
                {filteredModels.length}
              </span>
            )}
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              aria-label="Refresh model list"
              title="Refresh model list"
              className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-[#6E6E73] dark:text-[#A1A1A6] hover:text-[#1D1D1F] dark:hover:text-white hover:bg-black/[0.05] dark:hover:bg-white/[0.08] disabled:opacity-40 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
            {onCollapse && (
              <button
                type="button"
                onClick={onCollapse}
                aria-label="Hide models sidebar"
                title="Hide sidebar (⌘B)"
                className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-[#6E6E73] dark:text-[#A1A1A6] hover:text-[#1D1D1F] dark:hover:text-white hover:bg-black/[0.05] dark:hover:bg-white/[0.08] cursor-pointer"
              >
                <PanelLeftClose className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Scope switcher only when signed in with multiple sources; otherwise quiet source label */}
        {user ? (
          <div className="liquid-glass-track flex items-center gap-0.5 p-0.5 rounded-lg overflow-x-auto">
            <button
              type="button"
              onClick={() => onScopeChange(`user:${user.name}`)}
              className={`flex-1 px-2.5 py-1 text-[11.5px] font-medium rounded-[6px] whitespace-nowrap shrink-0 cursor-pointer ${
                scope === `user:${user.name}`
                  ? 'liquid-glass-thumb text-[#1D1D1F] dark:text-white'
                  : 'text-[#6E6E73] hover:text-[#1D1D1F] dark:text-[#A1A1A6] dark:hover:text-white'
              }`}
            >
              Mine
            </button>
            <button
              type="button"
              onClick={() => onScopeChange('hub')}
              className={`flex-1 px-2.5 py-1 text-[11.5px] font-medium rounded-[6px] whitespace-nowrap shrink-0 cursor-pointer ${
                scope === 'hub'
                  ? 'liquid-glass-thumb text-[#1D1D1F] dark:text-white'
                  : 'text-[#6E6E73] hover:text-[#1D1D1F] dark:text-[#A1A1A6] dark:hover:text-white'
              }`}
            >
              Hub
            </button>
            {user.orgs.length > 0 && (
              <select
                value={scope.startsWith('org:') ? scope : ''}
                onChange={(e) => {
                  if (e.target.value) onScopeChange(e.target.value);
                }}
                aria-label="Select organization"
                className={`px-2 py-1 text-[11.5px] font-medium rounded-[6px] bg-transparent cursor-pointer focus:outline-none max-w-[96px] truncate ${
                  scope.startsWith('org:')
                    ? 'liquid-glass-thumb text-[#1D1D1F] dark:text-white'
                    : 'text-[#6E6E73] hover:text-[#1D1D1F] dark:text-[#A1A1A6] dark:hover:text-white'
                }`}
              >
                <option value="" disabled className="dark:bg-[#1C1C1E]">
                  Orgs
                </option>
                {user.orgs.map((org) => (
                  <option key={org.name} value={`org:${org.name}`} className="dark:bg-[#1C1C1E]">
                    {org.name}
                  </option>
                ))}
              </select>
            )}
          </div>
        ) : (
          <p className="text-[11px] text-[#86868B] px-0.5 -mt-1.5 truncate">
            {scopeLabel}
          </p>
        )}

        {/* Precision search input with clear affordance */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSearchSubmit();
          }}
          className="relative"
        >
          <Search className="w-3.5 h-3.5 text-[#86868B] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchQueryChange(e.target.value)}
            placeholder={scope === 'hub' ? 'Search Hub models...' : 'Filter models...'}
            aria-label={scope === 'hub' ? 'Search Hub models' : 'Filter models'}
            className="w-full h-8 pl-8 pr-7 text-[12px] bg-black/[0.035] dark:bg-white/[0.055] border border-black/[0.07] dark:border-white/[0.09] rounded-lg text-[#1D1D1F] dark:text-[#F5F5F7] placeholder:text-[#86868B] focus:outline-none focus:border-[#0071E3]/60 dark:focus:border-[#2997FF]/60 focus:ring-2 focus:ring-[#0071E3]/15 dark:focus:ring-[#2997FF]/20 transition-all"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchQueryChange('')}
              aria-label="Clear search"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex items-center justify-center w-5 h-5 rounded-md text-[#86868B] hover:text-[#1D1D1F] dark:hover:text-white hover:bg-black/[0.06] dark:hover:bg-white/[0.1] cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </form>

        {/* Underline filter tabs with hairline baseline */}
        <div
          className="flex items-center gap-4 border-b border-black/[0.07] dark:border-white/[0.08] overflow-x-auto"
          role="tablist"
          aria-label="Model category filter"
        >
          {filters.map((f) => {
            const active = filterMode === f.id;
            return (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilterMode(f.id)}
                className={`relative pb-2 text-[11.5px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'text-[#1D1D1F] dark:text-[#F5F5F7]'
                    : 'text-[#86868B] hover:text-[#1D1D1F] dark:hover:text-[#D1D1D6]'
                }`}
              >
                {f.label}
                {active && (
                  <span
                    className="absolute inset-x-0 -bottom-px h-[1.5px] bg-[#0071E3] dark:bg-[#2997FF] rounded-full"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Scrollable model list */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden workbench-scroll px-2 py-2 space-y-0.5">
        {loading && models.length === 0 ? (
          <div className="px-2.5 py-2 space-y-4">
            {Array.from({ length: 7 }).map((_, idx) => (
              <div key={idx} className="space-y-2 animate-pulse">
                <div className="h-3.5 bg-black/[0.06] dark:bg-white/[0.08] rounded w-4/5" />
                <div className="h-2.5 bg-black/[0.04] dark:bg-white/[0.05] rounded w-3/5" />
                <div className="flex items-center justify-between pt-0.5">
                  <div className="h-2.5 bg-black/[0.04] dark:bg-white/[0.05] rounded w-1/4" />
                  <div className="h-2.5 bg-black/[0.04] dark:bg-white/[0.05] rounded w-1/3" />
                </div>
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="mx-1 my-3 p-3.5 rounded-xl border border-[#FF3B30]/20 bg-[#FF3B30]/[0.06] dark:border-[#FF453A]/25 dark:bg-[#FF453A]/[0.08] space-y-2.5">
            <p className="text-[12px] text-[#FF3B30] dark:text-[#FF6961] leading-relaxed">{error}</p>
            <button
              type="button"
              onClick={onRefresh}
              className="text-[12px] font-medium text-[#0071E3] dark:text-[#2997FF] hover:underline underline-offset-2 cursor-pointer"
            >
              Try again
            </button>
          </div>
        ) : filteredModels.length === 0 ? (
          <div className="px-5 py-10 text-center space-y-2.5">
            <p className="text-[13px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">No matching models</p>
            <p className="text-[12px] text-[#6E6E73] dark:text-[#A1A1A6] leading-relaxed">
              {!user && scope !== 'hub'
                ? 'Connect your Hugging Face account to browse your private and fine-tuned models.'
                : filterMode !== 'all'
                ? 'Switch the filter back to All or clear your search query.'
                : 'Try searching by repository or author name.'}
            </p>
            <div className="pt-2 flex items-center justify-center gap-2">
              {filterMode !== 'all' && (
                <button
                  type="button"
                  onClick={() => setFilterMode('all')}
                  className="text-[12px] font-medium text-[#0071E3] dark:text-[#2997FF] hover:underline underline-offset-2 cursor-pointer"
                >
                  Reset filter
                </button>
              )}
              {!user && (
                <button
                  type="button"
                  onClick={onOpenConnect}
                  className="liquid-glass-blue px-4 py-1.5 text-[12px] font-medium rounded-full whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Connect Account
                </button>
              )}
            </div>
          </div>
        ) : (
          filteredModels.map((model) => {
            const isSelected = model.id === selectedModelId;
            const kindLabel = model.adapterHint
              ? 'Adapter'
              : model.isFineTunedHint
              ? 'Fine-tuned'
              : model.library_name || 'Model';

            return (
              <button
                key={model.id}
                type="button"
                onClick={() => onSelectModel(model.id)}
                className={`w-full text-left px-2.5 py-2.5 rounded-xl border transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-[#0071E3]/[0.10] dark:bg-[#2997FF]/[0.15] border-[#0071E3]/25 dark:border-[#2997FF]/30 shadow-[inset_0_1px_0_rgba(255,255,255,0.45)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]'
                    : 'border-transparent hover:bg-black/[0.035] dark:hover:bg-white/[0.05]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p
                      className={`text-[12.5px] font-semibold tracking-[-0.01em] truncate leading-snug ${
                        isSelected
                          ? 'text-[#0066CC] dark:text-[#66B2FF]'
                          : 'text-[#1D1D1F] dark:text-[#F5F5F7]'
                      }`}
                    >
                      {model.name}
                    </p>
                    <p className="text-[11px] text-[#6E6E73] dark:text-[#8E8E93] truncate mt-0.5 leading-snug">
                      {model.author}
                      {model.pipeline_tag ? ` · ${model.pipeline_tag}` : ''}
                    </p>
                  </div>
                  {model.private && (
                    <Lock
                      className={`w-3 h-3 shrink-0 mt-0.5 ${
                        isSelected ? 'text-[#0066CC] dark:text-[#66B2FF]' : 'text-[#86868B]'
                      }`}
                      aria-label="Private repository"
                    />
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 mt-2 text-[10.5px] text-[#86868B] dark:text-[#8E8E93]">
                  <span className="truncate">
                    {kindLabel}
                    {model.parameterCount ? ` · ${formatParameters(model.parameterCount)}` : ''}
                  </span>
                  <div className="flex items-center gap-2 shrink-0 tabular-nums">
                    <span className="inline-flex items-center gap-0.5" title="Downloads">
                      <Download className="w-2.5 h-2.5 opacity-80" />
                      {formatCompactNumber(model.downloads)}
                    </span>
                    <span className="inline-flex items-center gap-0.5" title="Likes">
                      <Star className="w-2.5 h-2.5 opacity-80" />
                      {formatCompactNumber(model.likes)}
                    </span>
                    <span className="opacity-85">{formatRelativeDate(model.lastModified)}</span>
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>

      {/* Quick-open repository footer */}
      <form
        onSubmit={handleDirectInspect}
        className="px-3.5 py-3 border-t border-black/[0.07] dark:border-white/[0.08] shrink-0 space-y-1.5"
      >
        <label
          htmlFor="direct-repo-input"
          className="block text-[11px] font-medium text-[#6E6E73] dark:text-[#8E8E93] px-0.5"
        >
          Open repository
        </label>
        <div className="flex items-center h-8 rounded-lg bg-black/[0.035] dark:bg-white/[0.055] border border-black/[0.07] dark:border-white/[0.09] focus-within:border-[#0071E3]/60 dark:focus-within:border-[#2997FF]/60 focus-within:ring-2 focus-within:ring-[#0071E3]/15 dark:focus-within:ring-[#2997FF]/20 transition-all overflow-hidden">
          <input
            id="direct-repo-input"
            type="text"
            value={directRepo}
            onChange={(e) => setDirectRepo(e.target.value)}
            placeholder="owner/model-name"
            className="flex-1 min-w-0 h-full px-2.5 text-[11.5px] font-mono bg-transparent text-[#1D1D1F] dark:text-[#F5F5F7] placeholder:text-[#86868B] focus:outline-none"
          />
          <button
            type="submit"
            disabled={!canOpenDirect}
            aria-label="Open repository"
            title="Open repository"
            className="inline-flex items-center justify-center w-8 h-full border-l border-black/[0.06] dark:border-white/[0.08] text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] disabled:opacity-30 disabled:hover:bg-transparent cursor-pointer shrink-0"
          >
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </form>
    </aside>
  );
}
