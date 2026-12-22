import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Download,
  ExternalLink,
  KeyRound,
  Layers,
  Loader2,
  Lock,
  RefreshCw,
  Search,
  Star,
  UserCheck,
  X,
} from 'lucide-react';
import type { HfModelSummary, HfUser } from '../types';
import { fetchHfModels } from '../utils/api';
import { formatCompactNumber, formatParameters, formatRelativeDate } from '../utils/formatters';

interface ModelsCatalogPanelProps {
  token: string | null;
  user: HfUser | null;
  onSelectModel: (repoId: string) => void;
  onOpenConnect: () => void;
}

type CatalogSection = 'all' | 'mine' | 'adapters';
type SortOption = 'downloads' | 'lastModified' | 'likes' | 'createdAt';

const SORT_OPTIONS: Array<{ value: SortOption; label: string }> = [
  { value: 'downloads', label: 'Most downloaded' },
  { value: 'lastModified', label: 'Recently updated' },
  { value: 'likes', label: 'Most liked' },
  { value: 'createdAt', label: 'Newest' },
];

function dedupeModels(lists: HfModelSummary[][]): HfModelSummary[] {
  const seen = new Set<string>();
  const out: HfModelSummary[] = [];
  for (const list of lists) {
    for (const model of list) {
      if (!seen.has(model.id)) {
        seen.add(model.id);
        out.push(model);
      }
    }
  }
  return out;
}

function sortModels(list: HfModelSummary[], sort: SortOption): HfModelSummary[] {
  const copy = [...list];
  copy.sort((a, b) => {
    if (sort === 'downloads') return b.downloads - a.downloads;
    if (sort === 'likes') return b.likes - a.likes;
    if (sort === 'createdAt') {
      return new Date(b.createdAt ?? 0).getTime() - new Date(a.createdAt ?? 0).getTime();
    }
    return new Date(b.lastModified ?? 0).getTime() - new Date(a.lastModified ?? 0).getTime();
  });
  return copy;
}

function classifyModelKind(model: HfModelSummary): string {
  if (model.adapterHint) return 'Adapter';
  if (model.isFineTunedHint) return 'Fine-tuned';
  return model.library_name || 'Pretrained';
}

export function ModelsCatalogPanel({
  token,
  user,
  onSelectModel,
  onOpenConnect,
}: ModelsCatalogPanelProps) {
  const [section, setSection] = useState<CatalogSection>(user ? 'mine' : 'all');
  const [sort, setSort] = useState<SortOption>('downloads');
  const [searchInput, setSearchInput] = useState('');
  const [hubSearch, setHubSearch] = useState('');

  const [hubModels, setHubModels] = useState<HfModelSummary[]>([]);
  const [hubLoading, setHubLoading] = useState(false);
  const [hubError, setHubError] = useState<string | null>(null);

  const [userModels, setUserModels] = useState<HfModelSummary[]>([]);
  const [userLoading, setUserLoading] = useState(false);
  const [userError, setUserError] = useState<string | null>(null);

  // When a token is attached for the first time, surface the user's models smoothly
  useEffect(() => {
    if (user && section === 'mine') return;
    if (!user && section === 'mine') {
      setUserModels([]);
      setUserError(null);
    }
  }, [user, section]);

  const loadHub = useCallback(
    async (queryOverride?: string) => {
      const effectiveSearch = (queryOverride ?? hubSearch).trim();
      setHubLoading(true);
      setHubError(null);
      try {
        const list = await fetchHfModels(token, {
          search: effectiveSearch || undefined,
          sort,
          limit: 100,
        });
        setHubModels(list);
      } catch (err) {
        setHubError(err instanceof Error ? err.message : 'Unable to load models from Hugging Face.');
      } finally {
        setHubLoading(false);
      }
    },
    [token, hubSearch, sort]
  );

  const loadUserModels = useCallback(async () => {
    if (!token || !user) {
      setUserModels([]);
      setUserError(null);
      return;
    }
    setUserLoading(true);
    setUserError(null);
    try {
      const authors = [user.name, ...user.orgs.slice(0, 5).map((o) => o.name).filter(Boolean)];
      const results = await Promise.allSettled(
        authors.map((author) =>
          fetchHfModels(token, { author, sort, limit: 100 })
        )
      );
      const fulfilled: HfModelSummary[][] = [];
      let firstErr: string | null = null;
      for (const r of results) {
        if (r.status === 'fulfilled') fulfilled.push(r.value);
        else if (!firstErr) firstErr = r.reason instanceof Error ? r.reason.message : 'Unable to load user models.';
      }
      if (fulfilled.length === 0 && firstErr) {
        setUserError(firstErr);
        setUserModels([]);
      } else {
        setUserModels(sortModels(dedupeModels(fulfilled), sort));
      }
    } catch (err) {
      setUserError(err instanceof Error ? err.message : 'Unable to load your repositories.');
    } finally {
      setUserLoading(false);
    }
  }, [token, user, sort]);

  useEffect(() => {
    void loadHub();
  }, [loadHub]);

  useEffect(() => {
    void loadUserModels();
  }, [loadUserModels]);

  // Combine user + hub repos (deduped) for the Adapters & Fine-Tuned section
  const adapterModels = useMemo(() => {
    const combined = dedupeModels([userModels, hubModels]);
    return sortModels(
      combined.filter((m) => m.adapterHint || m.isFineTunedHint),
      sort
    );
  }, [userModels, hubModels, sort]);

  const userModelIdSet = useMemo(() => new Set(userModels.map((m) => m.id)), [userModels]);

  const filteredList = useMemo(() => {
    const q = searchInput.trim().toLowerCase();
    const base =
      section === 'all'
        ? hubModels
        : section === 'mine'
        ? userModels
        : adapterModels;

    if (!q) return base;
    return base.filter(
      (m) =>
        m.id.toLowerCase().includes(q) ||
        (m.pipeline_tag ?? '').toLowerCase().includes(q) ||
        (m.library_name ?? '').toLowerCase().includes(q) ||
        m.tags.some((t) => t.toLowerCase().includes(q))
    );
  }, [section, hubModels, userModels, adapterModels, searchInput]);

  const activeLoading =
    section === 'all'
      ? hubLoading
      : section === 'mine'
      ? userLoading
      : hubLoading && userLoading;

  const activeError =
    section === 'all'
      ? hubError
      : section === 'mine'
      ? userError
      : hubError && userError
      ? userError
      : null;

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (section === 'all' || section === 'adapters') {
      setHubSearch(searchInput.trim());
    }
  };

  const handleClearSearch = () => {
    setSearchInput('');
    if (hubSearch) setHubSearch('');
  };

  const handleRefreshAll = () => {
    void loadHub();
    if (token && user) void loadUserModels();
  };

  const sectionTabs: Array<{
    id: CatalogSection;
    label: string;
    description: string;
    count: number | null;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      id: 'all',
      label: 'All Hub Models',
      description: 'Public and accessible repositories across Hugging Face Hub',
      count: hubLoading && hubModels.length === 0 ? null : hubModels.length,
      icon: Layers,
    },
    {
      id: 'mine',
      label: 'My Models & Fine-Tunes',
      description: user
        ? `Models built or owned by @${user.name}${user.orgs.length > 0 ? ' and your organizations' : ''}`
        : 'Connect your HF_TOKEN to list your personal and private repositories',
      count: user ? (userLoading && userModels.length === 0 ? null : userModels.length) : null,
      icon: UserCheck,
    },
    {
      id: 'adapters',
      label: 'Adapters & Fine-Tuned',
      description: 'LoRA, PEFT adapters, and fine-tuned models from your account and Hub',
      count:
        hubLoading && userLoading && adapterModels.length === 0 ? null : adapterModels.length,
      icon: ArrowRight,
    },
  ];

  const activeMeta = sectionTabs.find((t) => t.id === section)!;

  return (
    <div className="max-w-6xl mx-auto px-5 sm:px-8 lg:px-10 py-8 lg:py-10 space-y-6 animate-view-enter">
      {/* Page header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <h1 className="text-[28px] sm:text-[32px] font-semibold tracking-[-0.03em] leading-[1.12] text-[#1D1D1F] dark:text-[#F5F5F7]">
            Model Catalog
          </h1>
          <p className="text-[14px] text-[#6E6E73] dark:text-[#A1A1A6] leading-relaxed">
            {activeMeta.description}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleRefreshAll}
            disabled={hubLoading || userLoading}
            className="liquid-glass-pill inline-flex items-center gap-1.5 px-3.5 py-2 text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] rounded-full disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${hubLoading || userLoading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          {!user && (
            <button
              type="button"
              onClick={onOpenConnect}
              className="liquid-glass-blue inline-flex items-center gap-1.5 px-4 py-2 text-[12px] font-medium rounded-full whitespace-nowrap shrink-0 cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5" />
              Attach HF_TOKEN
            </button>
          )}
        </div>
      </div>

      {/* Three-option segmented selector */}
      <div
        className="liquid-glass-track grid grid-cols-1 sm:grid-cols-3 gap-1 p-1 rounded-2xl sm:rounded-full"
        role="tablist"
        aria-label="Model catalog sections"
      >
        {sectionTabs.map((tab) => {
          const active = section === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSection(tab.id)}
              className={`inline-flex items-center justify-center gap-2 px-4 py-2 text-[12.5px] font-medium rounded-xl sm:rounded-full whitespace-nowrap cursor-pointer ${
                active
                  ? 'liquid-glass-thumb text-[#1D1D1F] dark:text-white'
                  : 'text-[#6E6E73] dark:text-[#A1A1A6] hover:text-[#1D1D1F] dark:hover:text-white'
              }`}
            >
              <span className="truncate">{tab.label}</span>
              {tab.count !== null && (
                <span
                  className={`text-[11px] tabular-nums shrink-0 ${
                    active ? 'text-[#0071E3] dark:text-[#2997FF] font-semibold' : 'text-[#86868B]'
                  }`}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Search & sort toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <form onSubmit={handleSearchSubmit} className="relative flex-1 max-w-md">
          <Search className="w-3.5 h-3.5 text-[#86868B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={
              section === 'mine'
                ? 'Filter your models by name or task...'
                : 'Search Hugging Face (press Enter to query Hub)...'
            }
            aria-label="Search models"
            className="w-full h-9 pl-9 pr-8 text-[12.5px] bg-white/65 dark:bg-white/[0.06] border border-black/[0.08] dark:border-white/[0.1] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7] placeholder:text-[#86868B] focus:outline-none focus:border-[#0071E3]/60 dark:focus:border-[#2997FF]/60 focus:ring-2 focus:ring-[#0071E3]/15 dark:focus:ring-[#2997FF]/20 transition-all"
          />
          {searchInput && (
            <button
              type="button"
              onClick={handleClearSearch}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex items-center justify-center w-5 h-5 rounded-md text-[#86868B] hover:text-[#1D1D1F] dark:hover:text-white hover:bg-black/[0.06] dark:hover:bg-white/[0.1] cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </form>

        <div className="flex items-center gap-2.5 shrink-0">
          <label htmlFor="catalog-sort" className="text-[12px] text-[#6E6E73] dark:text-[#A1A1A6] whitespace-nowrap">
            Sort by
          </label>
          <select
            id="catalog-sort"
            value={sort}
            onChange={(e) => setSort(e.target.value as SortOption)}
            className="h-9 px-3 text-[12px] font-medium bg-white/65 dark:bg-white/[0.06] border border-black/[0.08] dark:border-white/[0.1] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:border-[#0071E3]/60 dark:focus:border-[#2997FF]/60 cursor-pointer"
          >
            {SORT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value} className="dark:bg-[#1C1C1E]">
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Inline subtle nudge on All Hub tab when disconnected */}
      {!user && section === 'all' && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-2xl border border-black/[0.07] dark:border-white/[0.09] bg-white/45 dark:bg-white/[0.03] text-[12.5px]">
          <span className="text-[#6E6E73] dark:text-[#A1A1A6]">
            Showing public Hugging Face Hub models. Attach your{' '}
            <span className="font-mono text-[#1D1D1F] dark:text-[#F5F5F7]">HF_TOKEN</span> to include your private, built, and fine-tuned models.
          </span>
          <button
            type="button"
            onClick={onOpenConnect}
            className="text-[#0071E3] dark:text-[#2997FF] font-medium hover:underline underline-offset-2 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Connect account
          </button>
        </div>
      )}

      {/* Main data container */}
      {section === 'mine' && !user ? (
        <div className="liquid-glass-card rounded-3xl px-6 py-16 text-center space-y-4">
          <div className="w-11 h-11 rounded-2xl bg-[#0071E3]/10 dark:bg-[#2997FF]/15 text-[#0071E3] dark:text-[#2997FF] flex items-center justify-center mx-auto">
            <KeyRound className="w-5 h-5" />
          </div>
          <div className="max-w-md mx-auto space-y-1.5">
            <h2 className="text-[18px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7]">
              Attach your HF_TOKEN to list your models
            </h2>
            <p className="text-[13.5px] text-[#6E6E73] dark:text-[#A1A1A6] leading-relaxed">
              Once connected, every model you built, fine-tuned, or saved privately under your Hugging Face account and organizations appears here.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenConnect}
            className="liquid-glass-blue inline-flex items-center gap-2 px-5 py-2.5 text-[13px] font-medium rounded-full cursor-pointer"
          >
            <KeyRound className="w-3.5 h-3.5" />
            Attach HF_TOKEN
          </button>
        </div>
      ) : activeLoading && filteredList.length === 0 ? (
        <div className="liquid-glass-card rounded-2xl overflow-hidden divide-y divide-black/[0.06] dark:divide-white/[0.07]">
          <div className="px-5 py-3 flex items-center gap-2 text-[12px] text-[#6E6E73] dark:text-[#A1A1A6]">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0071E3] dark:text-[#2997FF]" />
            Loading models from Hugging Face...
          </div>
          {Array.from({ length: 8 }).map((_, idx) => (
            <div key={idx} className="px-5 py-3.5 flex items-center justify-between gap-4 animate-pulse">
              <div className="space-y-2 flex-1 min-w-0">
                <div className="h-3.5 bg-black/[0.06] dark:bg-white/[0.08] rounded w-1/3" />
                <div className="h-2.5 bg-black/[0.04] dark:bg-white/[0.05] rounded w-1/4" />
              </div>
              <div className="hidden sm:flex items-center gap-6 shrink-0">
                <div className="h-3 bg-black/[0.04] dark:bg-white/[0.06] rounded w-14" />
                <div className="h-3 bg-black/[0.04] dark:bg-white/[0.06] rounded w-12" />
                <div className="h-3 bg-black/[0.04] dark:bg-white/[0.06] rounded w-10" />
              </div>
            </div>
          ))}
        </div>
      ) : activeError && filteredList.length === 0 ? (
        <div className="liquid-glass-card rounded-2xl px-6 py-10 text-center space-y-3">
          <p className="text-[13.5px] text-[#FF3B30] dark:text-[#FF6961]">{activeError}</p>
          <button
            type="button"
            onClick={handleRefreshAll}
            className="liquid-glass-outline px-4 py-1.5 text-[12px] font-medium rounded-full cursor-pointer"
          >
            Try again
          </button>
        </div>
      ) : filteredList.length === 0 ? (
        <div className="liquid-glass-card rounded-2xl px-6 py-14 text-center space-y-2.5">
          <h2 className="text-[16px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
            No models match this view
          </h2>
          <p className="text-[13px] text-[#6E6E73] dark:text-[#A1A1A6]">
            {searchInput
              ? 'Clear your search query or try searching Hugging Face Hub.'
              : section === 'mine'
              ? 'No repositories were found under your Hugging Face account or organizations.'
              : 'No matching models returned. Try refreshing.'}
          </p>
          {searchInput && (
            <div className="pt-2">
              <button
                type="button"
                onClick={handleClearSearch}
                className="text-[12.5px] font-medium text-[#0071E3] dark:text-[#2997FF] hover:underline underline-offset-2 cursor-pointer"
              >
                Clear search
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="liquid-glass-card rounded-2xl overflow-hidden">
          {/* Desktop table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-black/[0.07] dark:border-white/[0.08] text-[11.5px] font-medium text-[#6E6E73] dark:text-[#8E8E93]">
                  <th className="py-3 pl-5 pr-4">Repository</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4 text-right hidden lg:table-cell">Params</th>
                  <th className="py-3 px-4 text-right">Downloads</th>
                  <th className="py-3 px-4 text-right">Likes</th>
                  <th className="py-3 px-4 text-right hidden xl:table-cell">Updated</th>
                  <th className="py-3 pl-3 pr-5 text-right w-28">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
                {filteredList.map((model) => {
                  const isYours = userModelIdSet.has(model.id);
                  const kind = classifyModelKind(model);
                  return (
                    <tr
                      key={model.id}
                      onClick={() => onSelectModel(model.id)}
                      className="group hover:bg-black/[0.025] dark:hover:bg-white/[0.04] transition-colors cursor-pointer"
                    >
                      <td className="py-3 pl-5 pr-4 max-w-[360px]">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-[13px] font-semibold tracking-[-0.01em] text-[#1D1D1F] dark:text-[#F5F5F7] group-hover:text-[#0071E3] dark:group-hover:text-[#2997FF] transition-colors truncate">
                            {model.name}
                          </span>
                          {model.private && (
                            <Lock
                              className="w-3 h-3 text-[#86868B] shrink-0"
                              aria-label="Private repository"
                            />
                          )}
                        </div>
                        <p className="text-[11.5px] text-[#6E6E73] dark:text-[#8E8E93] truncate mt-0.5">
                          {model.author}
                          {model.pipeline_tag ? ` · ${model.pipeline_tag}` : ''}
                          {section !== 'mine' && isYours ? ' · Yours' : ''}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-[12px] text-[#6E6E73] dark:text-[#A1A1A6] whitespace-nowrap">
                        {kind}
                      </td>
                      <td className="py-3 px-4 text-[12px] font-mono tabular-nums text-right text-[#6E6E73] dark:text-[#A1A1A6] whitespace-nowrap hidden lg:table-cell">
                        {model.parameterCount ? formatParameters(model.parameterCount) : '—'}
                      </td>
                      <td className="py-3 px-4 text-[12px] font-mono tabular-nums text-right text-[#1D1D1F] dark:text-[#E5E5E7] whitespace-nowrap">
                        {formatCompactNumber(model.downloads)}
                      </td>
                      <td className="py-3 px-4 text-[12px] font-mono tabular-nums text-right text-[#6E6E73] dark:text-[#A1A1A6] whitespace-nowrap">
                        {formatCompactNumber(model.likes)}
                      </td>
                      <td className="py-3 px-4 text-[12px] tabular-nums text-right text-[#86868B] whitespace-nowrap hidden xl:table-cell">
                        {formatRelativeDate(model.lastModified)}
                      </td>
                      <td
                        className="py-3 pl-3 pr-5 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1.5">
                          <a
                            href={`https://huggingface.co/${model.id}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="Open on Hugging Face"
                            aria-label={`Open ${model.id} on Hugging Face`}
                            className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-[#86868B] hover:text-[#1D1D1F] dark:hover:text-white hover:bg-black/[0.05] dark:hover:bg-white/[0.08]"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                          <button
                            type="button"
                            onClick={() => onSelectModel(model.id)}
                            className="liquid-glass-pill px-3 py-1 text-[11.5px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] rounded-full whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            Open
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile stacked list */}
          <div className="md:hidden divide-y divide-black/[0.06] dark:divide-white/[0.07]">
            {filteredList.map((model) => {
              const isYours = userModelIdSet.has(model.id);
              const kind = classifyModelKind(model);
              return (
                <button
                  key={model.id}
                  type="button"
                  onClick={() => onSelectModel(model.id)}
                  className="w-full text-left px-4 py-3.5 hover:bg-black/[0.025] dark:hover:bg-white/[0.04] transition-colors cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                        {model.name}
                      </p>
                      <p className="text-[11.5px] text-[#6E6E73] dark:text-[#8E8E93] truncate mt-0.5">
                        {model.author}
                        {model.pipeline_tag ? ` · ${model.pipeline_tag}` : ''}
                        {section !== 'mine' && isYours ? ' · Yours' : ''}
                      </p>
                    </div>
                    {model.private && (
                      <Lock className="w-3 h-3 text-[#86868B] shrink-0 mt-1" aria-label="Private repository" />
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-2 mt-2 text-[11px] text-[#86868B]">
                    <span className="truncate">
                      {kind}
                      {model.parameterCount ? ` · ${formatParameters(model.parameterCount)}` : ''}
                    </span>
                    <div className="flex items-center gap-2.5 shrink-0 tabular-nums font-mono">
                      <span className="inline-flex items-center gap-0.5">
                        <Download className="w-2.5 h-2.5" />
                        {formatCompactNumber(model.downloads)}
                      </span>
                      <span className="inline-flex items-center gap-0.5">
                        <Star className="w-2.5 h-2.5" />
                        {formatCompactNumber(model.likes)}
                      </span>
                      <span>{formatRelativeDate(model.lastModified)}</span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
