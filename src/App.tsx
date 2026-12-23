import React, { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Activity,
  Archive,
  ArrowLeftRight,
  Award,
  ChevronRight,
  FileCode2,
  FileText,
  KeyRound,
  Layers,
  LayoutGrid,
  Library,
  Loader2,
  Menu,
  MessageSquare,
  Moon,
  PanelLeft,
  Search,
  Share2,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import type {
  ActiveWorkspaceTab,
  AssistantActivityStep,
  BenchmarkRun,
  ChatMessage,
  HfModelDetails,
  HfModelSummary,
  HfUser,
  ModelAnalysisResult,
  ProofReport,
  UserProfile,
} from './types';
import {
  auth,
  deleteSavedHfToken,
  deleteUserProfile,
  loadSavedHfToken,
  loadUserProfile,
  saveHfTokenToFirestore,
  saveUserProfile,
  signInWithGoogle,
  signOutFirebase,
} from './firebase';
import {
  analyzeModelWithAi,
  fetchHfModelDetails,
  fetchHfModels,
  sendAssistantMessage,
  verifyHfToken,
} from './utils/api';
import { downloadBundleZip } from './utils/formatters';
import {
  deleteLocalAvatar,
  loadLocalAvatar,
  resolveAvatarUrl,
  saveLocalAvatar,
} from './utils/avatar';
import { AssistantPanel } from './components/AssistantPanel';
import { BenchmarksPanel } from './components/BenchmarksPanel';
import { CompareModelsPanel } from './components/CompareModelsPanel';
import { ConnectModal } from './components/ConnectModal';
import { DailyPulseSection } from './components/DailyPulseSection';
import { DocumentEditor } from './components/DocumentEditor';
import { LandingDetailsSection } from './components/LandingDetailsSection';
import { ModelBrowser } from './components/ModelBrowser';
import { ModelsCatalogPanel } from './components/ModelsCatalogPanel';
import { OverviewPanel } from './components/OverviewPanel';
import { PricingModal } from './components/PricingModal';
import { ProfileSettingsPanel } from './components/ProfileSettingsPanel';
import { ProofPanel } from './components/ProofPanel';
import { PushModal } from './components/PushModal';
import { ShareModal } from './components/ShareModal';
import {
  FREE_DAILY_LIMITS,
  incrementDailyUsage,
  isQuotaReached,
  loadDailyUsage,
  type DailyUsageSnapshot,
} from './utils/billing';
import {
  captureReferralCode,
  loadGrowthState,
  parseInitialDeepLink,
  recordShareAction,
  type GrowthState,
} from './utils/growthAlgorithm';
import {
  loadAndRecordDailyVisit,
  markDailyGoalComplete,
  updateDailyReminderPrefs,
  type DailyState,
} from './utils/dailyAlgorithm';

const WORKSPACE_TABS: Array<{ id: ActiveWorkspaceTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'overview', label: 'Overview', icon: LayoutGrid },
  { id: 'system-prompt', label: 'System Prompt', icon: FileCode2 },
  { id: 'model-card', label: 'Model Card', icon: FileText },
  { id: 'benchmarks', label: 'Benchmarks', icon: Activity },
  { id: 'proof', label: 'Proof', icon: Award },
  { id: 'assistant', label: 'Assistant', icon: MessageSquare },
];

const FEATURED_PUBLIC_MODELS = [
  'Qwen/Qwen2.5-0.5B-Instruct',
  'meta-llama/Llama-3.2-1B-Instruct',
  'mistralai/Mistral-7B-Instruct-v0.3',
];

export default function App() {
  // Token lives in React memory; optionally synced to owner-isolated Firestore when signed in via Google
  const [hfToken, setHfToken] = useState<string | null>(null);
  const [hfUser, setHfUser] = useState<HfUser | null>(null);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [localAvatar, setLocalAvatar] = useState<string | null>(null);
  const [headerAvatarFailed, setHeaderAvatarFailed] = useState<string | null>(null);
  const [hfHeaderAvatarFailed, setHfHeaderAvatarFailed] = useState<string | null>(null);
  const [cloudSynced, setCloudSynced] = useState(false);
  const hfTokenRef = useRef<string | null>(null);
  const hfUserRef = useRef<HfUser | null>(null);
  const [connectOpen, setConnectOpen] = useState(false);
  const [pushOpen, setPushOpen] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem('modeldeck_sidebar_open') !== 'false';
    } catch {
      return true;
    }
  });
  const [isDark, setIsDark] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.documentElement.classList.contains('dark') : true
  );

  useEffect(() => {
    try {
      localStorage.setItem('modeldeck_sidebar_open', String(sidebarOpen));
    } catch {
      // ignore storage errors
    }
  }, [sidebarOpen]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || (e.target as HTMLElement | null)?.isContentEditable) {
          return;
        }
        e.preventDefault();
        setSidebarOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    hfTokenRef.current = hfToken;
    hfUserRef.current = hfUser;
  }, [hfToken, hfUser]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    try {
      localStorage.setItem('modeldeck_theme', isDark ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [isDark]);

  // Model browser state
  const [scope, setScope] = useState<string>('hub');
  const [searchQuery, setSearchQuery] = useState('');
  const [models, setModels] = useState<HfModelSummary[]>([]);
  const [modelsLoading, setModelsLoading] = useState(false);
  const [modelsError, setModelsError] = useState<string | null>(null);

  // Selected model & per-model workspace state
  const [viewMode, setViewMode] = useState<'workspace' | 'catalog' | 'compare' | 'settings'>('workspace');
  const [selectedModelId, setSelectedModelId] = useState<string | null>(null);
  const [modelDetails, setModelDetails] = useState<HfModelDetails | null>(null);
  const [detailsCache, setDetailsCache] = useState<Record<string, HfModelDetails>>({});
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState<string | null>(null);

  // Generated artifacts & analysis keyed in memory per repo
  const [activeTab, setActiveTab] = useState<ActiveWorkspaceTab>('overview');
  const [analysisMap, setAnalysisMap] = useState<Record<string, ModelAnalysisResult>>({});
  const [systemPromptMap, setSystemPromptMap] = useState<Record<string, string>>({});
  const [modelCardMap, setModelCardMap] = useState<Record<string, string>>({});
  const [chatMap, setChatMap] = useState<Record<string, ChatMessage[]>>({});
  const [appliedPatches, setAppliedPatches] = useState<Set<string>>(new Set());
  const [runsMap, setRunsMap] = useState<Record<string, BenchmarkRun[]>>({});
  const [proofMap, setProofMap] = useState<Record<string, ProofReport>>({});

  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeProgressBytes, setAnalyzeProgressBytes] = useState(0);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const [chatLoading, setChatLoading] = useState(false);
  const [chatActivity, setChatActivity] = useState<AssistantActivityStep[]>([]);
  const [chatError, setChatError] = useState<string | null>(null);
  const [exportingZip, setExportingZip] = useState(false);
  const [quickRepoInput, setQuickRepoInput] = useState('');
  const [dailyState, setDailyState] = useState<DailyState>(() => loadAndRecordDailyVisit());
  const [comparePromptSeed, setComparePromptSeed] = useState<string | undefined>(undefined);
  const [usage, setUsage] = useState<DailyUsageSnapshot>(() => loadDailyUsage());
  const [growthState, setGrowthState] = useState<GrowthState>(() => loadGrowthState());
  const growthStateRef = useRef<GrowthState>(growthState);
  const [shareOpen, setShareOpen] = useState(false);
  const [pricingOpen, setPricingOpen] = useState(false);
  const [pricingReason, setPricingReason] = useState<string | null>(null);
  const deepLinkHandledRef = useRef(false);

  useEffect(() => {
    growthStateRef.current = growthState;
  }, [growthState]);

  const openPricingModal = useCallback((reason?: string) => {
    setPricingReason(reason ?? null);
    setPricingOpen(true);
  }, []);

  const handleRecordShare = useCallback((actionKey: string) => {
    const result = recordShareAction(growthStateRef.current, actionKey);
    growthStateRef.current = result.state;
    setGrowthState(result.state);
    return result.bonusGranted;
  }, []);

  const handleBentoPointerMove = useCallback((e: React.PointerEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty('--spot-x', `${e.clientX - rect.left}px`);
    e.currentTarget.style.setProperty('--spot-y', `${e.clientY - rect.top}px`);
  }, []);

  const loadModels = useCallback(
    async (overrideScope?: string, overrideSearch?: string) => {
      const effectiveScope = overrideScope ?? scope;
      const effectiveSearch = overrideSearch ?? searchQuery;
      setModelsLoading(true);
      setModelsError(null);
      try {
        if (effectiveScope.startsWith('user:')) {
          const author = effectiveScope.slice(5);
          const list = await fetchHfModels(hfToken, { author, sort: 'lastModified', limit: 100 });
          setModels(list);
        } else if (effectiveScope.startsWith('org:')) {
          const author = effectiveScope.slice(4);
          const list = await fetchHfModels(hfToken, { author, sort: 'lastModified', limit: 100 });
          setModels(list);
        } else {
          const list = await fetchHfModels(hfToken, {
            search: effectiveSearch.trim() || 'instruct',
            sort: 'downloads',
            limit: 40,
          });
          setModels(list);
        }
      } catch (err) {
        setModelsError(err instanceof Error ? err.message : 'Unable to load models.');
      } finally {
        setModelsLoading(false);
      }
    },
    [hfToken, scope, searchQuery]
  );

  // Initial Hub fetch so the browser is immediately live with real HF models
  useEffect(() => {
    void loadModels('hub', 'instruct');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const applyConnectedHf = useCallback((token: string, user: HfUser) => {
    setHfToken(token);
    setHfUser(user);
    const userScope = `user:${user.name}`;
    setScope(userScope);
    setSearchQuery('');
    setModelsLoading(true);
    setModelsError(null);
    fetchHfModels(token, { author: user.name, sort: 'lastModified', limit: 100 })
      .then((list) => setModels(list))
      .catch((err) => setModelsError(err instanceof Error ? err.message : 'Unable to load your models.'))
      .finally(() => setModelsLoading(false));
  }, []);

  // Strict auth gate: redirect away from profile settings if signed out
  useEffect(() => {
    if (!authLoading && !firebaseUser && viewMode === 'settings') {
      setViewMode('workspace');
    }
  }, [authLoading, firebaseUser, viewMode]);

  // Optional Firebase Auth listener — restores saved HF token & profile across refreshes when signed in
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      setFirebaseUser(fbUser);
      setAuthLoading(false);
      if (!fbUser) {
        setCloudSynced(false);
        setUserProfile(null);
        setLocalAvatar(null);
        setHeaderAvatarFailed(null);
        setProfileLoading(false);
        return;
      }

      setLocalAvatar(loadLocalAvatar(fbUser.uid));
      setHeaderAvatarFailed(null);
      setProfileLoading(true);
      loadUserProfile(fbUser.uid)
        .then((loaded) => {
          setUserProfile(loaded);
          if (loaded?.defaultTheme === 'light') setIsDark(false);
          else if (loaded?.defaultTheme === 'dark') setIsDark(true);
        })
        .catch(() => {
          setUserProfile(null);
        })
        .finally(() => {
          setProfileLoading(false);
        });

      try {
        if (hfTokenRef.current && hfUserRef.current) {
          // User already entered a token in this session before signing in; sync it
          await saveHfTokenToFirestore(fbUser.uid, hfTokenRef.current, hfUserRef.current.name);
          setCloudSynced(true);
          return;
        }
        const saved = await loadSavedHfToken(fbUser.uid);
        if (saved?.hfToken) {
          const verified = await verifyHfToken(saved.hfToken);
          setCloudSynced(true);
          applyConnectedHf(saved.hfToken, verified);
        }
      } catch {
        // Keep app usable even if saved token was revoked or unreadable
        setCloudSynced(false);
      }
    });
    return unsubscribe;
  }, [applyConnectedHf]);

  const handleConnected = (token: string, user: HfUser, persistInCloud: boolean) => {
    applyConnectedHf(token, user);
    if (firebaseUser && persistInCloud) {
      saveHfTokenToFirestore(firebaseUser.uid, token, user.name)
        .then(() => setCloudSynced(true))
        .catch(() => setCloudSynced(false));
    } else {
      setCloudSynced(false);
    }
  };

  const handleDisconnect = () => {
    setHfToken(null);
    setHfUser(null);
    setCloudSynced(false);
    setScope('hub');
    setSearchQuery('');
    if (firebaseUser) {
      void deleteSavedHfToken(firebaseUser.uid).catch(() => {});
    }
    void loadModels('hub', 'instruct');
  };

  const handleGoogleSignIn = async () => {
    await signInWithGoogle();
  };

  const handleGoogleSignOut = async () => {
    await signOutFirebase();
    setCloudSynced(false);
    setUserProfile(null);
    setLocalAvatar(null);
    setHeaderAvatarFailed(null);
    setViewMode((prev) => (prev === 'settings' ? 'workspace' : prev));
  };

  const handleSaveProfile = async (next: UserProfile) => {
    if (!firebaseUser) {
      throw new Error('Sign in with Google to save profile settings.');
    }
    const saved = await saveUserProfile(firebaseUser.uid, next);
    setUserProfile(saved);
    setHeaderAvatarFailed(null);
    if (saved.defaultTheme === 'light') {
      setIsDark(false);
    } else if (saved.defaultTheme === 'dark') {
      setIsDark(true);
    } else if (typeof window !== 'undefined' && window.matchMedia) {
      setIsDark(window.matchMedia('(prefers-color-scheme: dark)').matches);
    }
  };

  const handleSaveLocalAvatar = (dataUrl: string) => {
    if (!firebaseUser) return;
    saveLocalAvatar(firebaseUser.uid, dataUrl);
    setLocalAvatar(dataUrl);
    setHeaderAvatarFailed(null);
  };

  const handleClearLocalAvatar = () => {
    if (!firebaseUser) return;
    deleteLocalAvatar(firebaseUser.uid);
    setLocalAvatar(null);
    setHeaderAvatarFailed(null);
  };

  const handleDeleteProfile = async () => {
    if (!firebaseUser) return;
    await deleteUserProfile(firebaseUser.uid);
    deleteLocalAvatar(firebaseUser.uid);
    setUserProfile(null);
    setLocalAvatar(null);
    setHeaderAvatarFailed(null);
  };

  const handleScopeChange = (nextScope: string) => {
    setScope(nextScope);
    void loadModels(nextScope, nextScope === 'hub' ? searchQuery || 'instruct' : '');
  };

  const handleSelectModel = useCallback(
    async (repoId: string) => {
      setViewMode('workspace');
      setSelectedModelId(repoId);
      setDetailsLoading(true);
      setDetailsError(null);
      setAnalyzeError(null);
      setChatError(null);
      setActiveTab(userProfile?.defaultTab ?? 'overview');
      setMobileSidebarOpen(false);
      try {
        const cached = detailsCache[repoId];
        const details = cached ?? (await fetchHfModelDetails(hfToken, repoId));
        setModelDetails(details);
        setDailyState((prev) => markDailyGoalComplete(prev, 'inspect'));
        if (!cached) {
          setDetailsCache((prev) => ({ ...prev, [repoId]: details }));
        }
        // Pre-fill editor with existing README if user hasn't drafted one yet
        if (details.readme) {
          setModelCardMap((prev) => (prev[repoId] !== undefined ? prev : { ...prev, [repoId]: details.readme! }));
        }
      } catch (err) {
        setModelDetails(null);
        setDetailsError(err instanceof Error ? err.message : 'Failed to load repository details.');
      } finally {
        setDetailsLoading(false);
      }
    },
    [hfToken, detailsCache, userProfile?.defaultTab]
  );

  // Hydrate shared deep links (?model=, ?tab=, ?view=compare) and capture ?ref= attribution once
  useEffect(() => {
    if (deepLinkHandledRef.current) return;
    deepLinkHandledRef.current = true;
    const link = parseInitialDeepLink();
    if (link.refCode) {
      const next = captureReferralCode(link.refCode);
      growthStateRef.current = next;
      setGrowthState(next);
      try {
        const cleanUrl = new URL(window.location.href);
        cleanUrl.searchParams.delete('ref');
        window.history.replaceState({}, '', cleanUrl.toString());
      } catch {
        // ignore history errors
      }
    }
    if (link.modelId) {
      void handleSelectModel(link.modelId).then(() => {
        if (link.tab) setActiveTab(link.tab);
      });
    } else if (link.compare) {
      setViewMode('compare');
    }
  }, [handleSelectModel]);

  const handleCacheDetails = useCallback((details: HfModelDetails) => {
    setDetailsCache((prev) => ({ ...prev, [details.id]: details }));
  }, []);

  const handleAppendRun = useCallback((modelId: string, run: BenchmarkRun) => {
    setUsage(incrementDailyUsage('benchmark'));
    setRunsMap((prev) => ({
      ...prev,
      [modelId]: [run, ...(prev[modelId] ?? [])],
    }));
  }, []);

  const handleUpdateRun = useCallback(
    (modelId: string, runId: string, updater: (r: BenchmarkRun) => BenchmarkRun) => {
      setRunsMap((prev) => {
        const list = prev[modelId] ?? [];
        return {
          ...prev,
          [modelId]: list.map((r) => (r.id === runId ? updater(r) : r)),
        };
      });
    },
    []
  );

  const currentAnalysis = selectedModelId ? analysisMap[selectedModelId] ?? null : null;
  const currentSystemPrompt = selectedModelId ? systemPromptMap[selectedModelId] ?? '' : '';
  const currentModelCard = selectedModelId ? modelCardMap[selectedModelId] ?? '' : '';
  const currentChat = selectedModelId ? chatMap[selectedModelId] ?? [] : [];
  const currentRuns = selectedModelId ? runsMap[selectedModelId] ?? [] : [];
  const currentProof = selectedModelId ? proofMap[selectedModelId] ?? null : null;

  const handleInsertProofIntoReadme = useCallback(
    (proofMarkdown: string) => {
      if (!selectedModelId) return;
      setModelCardMap((prev) => {
        const existing = (prev[selectedModelId] ?? '').trim();
        const heading = '## Base vs. Fine-Tune Evaluation Proof';
        let updated: string;
        if (!existing) {
          updated = `# ${selectedModelId}\n\n${proofMarkdown}\n`;
        } else if (existing.includes(heading)) {
          const idx = existing.indexOf(heading);
          const rest = existing.slice(idx + heading.length);
          const nextSectionRel = rest.search(/\n## /);
          const suffix = nextSectionRel >= 0 ? rest.slice(nextSectionRel) : '';
          updated = `${existing.slice(0, idx).trimEnd()}\n\n${proofMarkdown}${suffix}\n`;
        } else {
          updated = `${existing}\n\n${proofMarkdown}\n`;
        }
        return { ...prev, [selectedModelId]: updated };
      });
      setActiveTab('model-card');
    },
    [selectedModelId]
  );

  const handleAnalyze = async (notes?: { userNotes: string; targetAudience: string; domainFocus: string }) => {
    if (!modelDetails || analyzing) return;
    if (isQuotaReached(usage, 'analyze', growthState.bonusEarnedToday)) {
      const totalAllowed = FREE_DAILY_LIMITS.analyze + growthState.bonusEarnedToday;
      openPricingModal(
        `You've used today's ${totalAllowed} AI model analyses. Share ModelDeck to unlock bonus daily runs, or upgrade to Pro for unlimited analyses.`
      );
      return;
    }
    setAnalyzing(true);
    setAnalyzeProgressBytes(0);
    setAnalyzeError(null);
    try {
      const result = await analyzeModelWithAi(modelDetails, notes ?? {}, (bytes) => {
        setAnalyzeProgressBytes(bytes);
      });
      setUsage(incrementDailyUsage('analyze'));
      setAnalysisMap((prev) => ({ ...prev, [modelDetails.id]: result }));
      setSystemPromptMap((prev) => ({ ...prev, [modelDetails.id]: result.systemPrompt }));
      setModelCardMap((prev) => ({ ...prev, [modelDetails.id]: result.modelCard }));
      setDailyState((prev) => markDailyGoalComplete(prev, 'document'));
    } catch (err) {
      setAnalyzeError(err instanceof Error ? err.message : 'Analysis failed.');
    } finally {
      setAnalyzing(false);
      setAnalyzeProgressBytes(0);
    }
  };

  const handleSendChat = async (message: string) => {
    if (!modelDetails || chatLoading) return;
    if (isQuotaReached(usage, 'chat', growthState.bonusEarnedToday)) {
      const totalAllowed = FREE_DAILY_LIMITS.chat + growthState.bonusEarnedToday;
      openPricingModal(
        `You've used today's ${totalAllowed} assistant messages. Share ModelDeck to unlock bonus daily runs, or upgrade to Pro for unlimited refinements.`
      );
      return;
    }
    const userMsg: ChatMessage = {
      id: `msg_u_${Date.now()}`,
      role: 'user',
      content: message,
      timestamp: Date.now(),
    };
    const nextHistory = [...currentChat, userMsg];
    setChatMap((prev) => ({ ...prev, [modelDetails.id]: nextHistory }));
    setChatLoading(true);
    setChatActivity([]);
    setChatError(null);
    const collectedSteps: AssistantActivityStep[] = [];
    const upsertStep = (list: AssistantActivityStep[], step: AssistantActivityStep) => {
      const idx = list.findIndex((item) => item.id === step.id);
      if (idx === -1) return [...list, step];
      const next = [...list];
      next[idx] = step;
      return next;
    };
    try {
      const res = await sendAssistantMessage(
        {
          model: modelDetails,
          systemPrompt: currentSystemPrompt,
          modelCard: currentModelCard,
          history: currentChat,
          message,
        },
        (step) => {
          const idx = collectedSteps.findIndex((item) => item.id === step.id);
          if (idx === -1) collectedSteps.push(step);
          else collectedSteps[idx] = step;
          setChatActivity((prev) => upsertStep(prev, step));
        }
      );
      const finalActivity =
        res.activity && res.activity.length > 0
          ? res.activity
          : collectedSteps.map((s) => ({ ...s, status: 'done' as const }));
      const assistantMsg: ChatMessage = {
        id: `msg_a_${Date.now()}`,
        role: 'assistant',
        content: res.reply,
        timestamp: Date.now(),
        activity: finalActivity.length > 0 ? finalActivity : undefined,
        patch: res.patch,
      };
      setUsage(incrementDailyUsage('chat'));
      setChatMap((prev) => ({ ...prev, [modelDetails.id]: [...nextHistory, assistantMsg] }));
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Assistant request failed.');
    } finally {
      setChatLoading(false);
      setChatActivity([]);
    }
  };

  const handleApplyPatch = (msgId: string, patch: NonNullable<ChatMessage['patch']>) => {
    if (!modelDetails) return;
    if (patch.target === 'systemPrompt') {
      setSystemPromptMap((prev) => ({ ...prev, [modelDetails.id]: patch.content }));
    } else {
      setModelCardMap((prev) => ({ ...prev, [modelDetails.id]: patch.content }));
    }
    setAppliedPatches((prev) => new Set(prev).add(msgId));
  };

  const handleRunsChange: React.Dispatch<React.SetStateAction<BenchmarkRun[]>> = (updater) => {
    if (!selectedModelId) return;
    setRunsMap((prev) => {
      const current = prev[selectedModelId] ?? [];
      const next = typeof updater === 'function' ? updater(current) : updater;
      return { ...prev, [selectedModelId]: next };
    });
  };

  const handleExportZip = async () => {
    if (!modelDetails || exportingZip) return;
    setExportingZip(true);
    try {
      await downloadBundleZip(modelDetails, currentSystemPrompt, currentModelCard, currentAnalysis, currentRuns);
    } finally {
      setExportingZip(false);
    }
  };

  const handleQuickRepoSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = quickRepoInput.trim().replace(/^https?:\/\/huggingface\.co\//i, '').replace(/\/+$/, '');
    if (cleaned.includes('/')) {
      void handleSelectModel(cleaned);
      setQuickRepoInput('');
    }
  };

  return (
    <div className="h-screen flex flex-col liquid-ambient-bg text-[#1D1D1F] dark:text-[#F5F5F7] overflow-hidden transition-colors duration-300">
      {/* Professional Apple Liquid Glass navigation bar */}
      <header className="h-14 shrink-0 liquid-glass border-b border-black/[0.07] dark:border-white/[0.1] px-4 lg:px-6 grid grid-cols-[1fr_auto_1fr] items-center gap-4 z-30 transition-colors">
        {/* Zone 1: Sidebar toggle, Brand mark & active model breadcrumb */}
        <div className="flex items-center gap-2.5 min-w-0 justify-self-start">
          <button
            type="button"
            onClick={() => setMobileSidebarOpen((prev) => !prev)}
            aria-label="Toggle model browser"
            className="lg:hidden inline-flex items-center justify-center w-8 h-8 rounded-lg text-[#6E6E73] dark:text-[#A1A1A6] hover:text-[#1D1D1F] dark:hover:text-white hover:bg-black/[0.05] dark:hover:bg-white/[0.08] cursor-pointer"
          >
            {mobileSidebarOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => setSidebarOpen((prev) => !prev)}
            aria-label={sidebarOpen ? 'Hide models sidebar' : 'Show models sidebar'}
            title={sidebarOpen ? 'Hide sidebar (⌘B)' : 'Show sidebar (⌘B)'}
            className="hidden lg:inline-flex items-center justify-center w-8 h-8 rounded-lg text-[#6E6E73] dark:text-[#A1A1A6] hover:text-[#1D1D1F] dark:hover:text-white hover:bg-black/[0.05] dark:hover:bg-white/[0.08] cursor-pointer"
          >
            <PanelLeft className={`w-4 h-4 transition-opacity ${sidebarOpen ? 'opacity-100' : 'opacity-60'}`} />
          </button>

          <span className="hidden lg:block h-4 w-px bg-black/[0.1] dark:bg-white/[0.12] shrink-0" aria-hidden="true" />

          <button
            type="button"
            onClick={() => {
              setViewMode('workspace');
              setSelectedModelId(null);
              setModelDetails(null);
            }}
            className="inline-flex items-center gap-2.5 group whitespace-nowrap shrink-0 cursor-pointer rounded-lg px-1.5 py-1 hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
          >
            <span className="w-6.5 h-6.5 rounded-[8px] bg-gradient-to-br from-[#2997FF] via-[#0071E3] to-[#0055B3] flex items-center justify-center text-white shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.45),0_2px_6px_rgba(0,113,227,0.35)] shrink-0">
              <Layers className="w-3.5 h-3.5" />
            </span>
            <span className="font-display text-[15px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7]">
              ModelDeck
            </span>
          </button>

          {modelDetails && viewMode === 'workspace' && (
            <div className="hidden xl:flex items-center gap-2 min-w-0">
              <ChevronRight className="w-3.5 h-3.5 text-[#86868B] shrink-0" />
              <span
                className="text-[12px] font-mono text-[#6E6E73] dark:text-[#A1A1A6] truncate max-w-[210px]"
                title={modelDetails.id}
              >
                <span className="opacity-70">{modelDetails.author}/</span>
                <span className="text-[#1D1D1F] dark:text-[#F5F5F7] font-medium">{modelDetails.name}</span>
              </span>
            </div>
          )}
        </div>

        {/* Zone 2: Optically centered segmented navigation */}
        <nav
          className="hidden sm:flex items-center gap-0.5 p-1 rounded-full liquid-glass-track justify-self-center"
          aria-label="Primary"
        >
          <button
            type="button"
            onClick={() => setViewMode('workspace')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[12px] font-medium rounded-full whitespace-nowrap shrink-0 cursor-pointer ${
              viewMode === 'workspace'
                ? 'liquid-glass-thumb text-[#1D1D1F] dark:text-white'
                : 'text-[#6E6E73] dark:text-[#A1A1A6] hover:text-[#1D1D1F] dark:hover:text-white'
            }`}
          >
            <LayoutGrid className={`w-3.5 h-3.5 ${viewMode === 'workspace' ? 'text-[#0071E3] dark:text-[#2997FF]' : 'opacity-70'}`} />
            Workspace
          </button>
          <button
            type="button"
            onClick={() => setViewMode('catalog')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[12px] font-medium rounded-full whitespace-nowrap shrink-0 cursor-pointer ${
              viewMode === 'catalog'
                ? 'liquid-glass-thumb text-[#1D1D1F] dark:text-white'
                : 'text-[#6E6E73] dark:text-[#A1A1A6] hover:text-[#1D1D1F] dark:hover:text-white'
            }`}
          >
            <Library className={`w-3.5 h-3.5 ${viewMode === 'catalog' ? 'text-[#0071E3] dark:text-[#2997FF]' : 'opacity-70'}`} />
            Catalog
          </button>
          <button
            type="button"
            onClick={() => {
              setViewMode('compare');
              setDailyState((prev) => markDailyGoalComplete(prev, 'compare'));
            }}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[12px] font-medium rounded-full whitespace-nowrap shrink-0 cursor-pointer ${
              viewMode === 'compare'
                ? 'liquid-glass-thumb text-[#1D1D1F] dark:text-white'
                : 'text-[#6E6E73] dark:text-[#A1A1A6] hover:text-[#1D1D1F] dark:hover:text-white'
            }`}
          >
            <ArrowLeftRight className={`w-3.5 h-3.5 ${viewMode === 'compare' ? 'text-[#0071E3] dark:text-[#2997FF]' : 'opacity-70'}`} />
            Compare
          </button>
        </nav>

        {/* Zone 3: Utility icons + primary account action */}
        <div className="flex items-center gap-2 shrink-0 justify-self-end">
          <button
            type="button"
            onClick={() => setIsDark((prev) => !prev)}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-[#6E6E73] dark:text-[#A1A1A6] hover:text-[#1D1D1F] dark:hover:text-white hover:bg-black/[0.05] dark:hover:bg-white/[0.08] shrink-0 cursor-pointer"
          >
            {isDark ? <Sun className="w-4 h-4 theme-icon-spring" /> : <Moon className="w-4 h-4 theme-icon-spring" />}
          </button>

          {modelDetails && (
            <button
              type="button"
              onClick={handleExportZip}
              disabled={exportingZip || (!currentSystemPrompt.trim() && !currentModelCard.trim())}
              title="Download ZIP bundle"
              className="liquid-glass-pill hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] disabled:opacity-35 rounded-full whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Archive className="w-3.5 h-3.5" />
              Export
            </button>
          )}

          <button
            type="button"
            onClick={() => setShareOpen(true)}
            title="Share ModelDeck & unlock bonus runs"
            aria-label="Share"
            className="liquid-glass-pill inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] rounded-full whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Share2 className="w-3.5 h-3.5 text-[#0071E3] dark:text-[#2997FF]" />
            <span className="hidden md:inline">Share</span>
          </button>

          <button
            type="button"
            onClick={() => openPricingModal()}
            className="hidden sm:inline-flex items-center px-3 py-1.5 text-[12px] font-medium text-[#6E6E73] dark:text-[#A1A1A6] hover:text-[#1D1D1F] dark:hover:text-white rounded-lg hover:bg-black/[0.05] dark:hover:bg-white/[0.08] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Pricing
          </button>

          <span className="hidden sm:block h-4 w-px bg-black/[0.1] dark:bg-white/[0.12] mx-0.5 shrink-0" aria-hidden="true" />

          {firebaseUser && (() => {
            const candidate = resolveAvatarUrl(localAvatar, userProfile?.photoUrl, firebaseUser.photoURL);
            const activeSrc =
              candidate && candidate !== headerAvatarFailed
                ? candidate
                : firebaseUser.photoURL && firebaseUser.photoURL !== headerAvatarFailed
                ? firebaseUser.photoURL
                : null;
            return (
              <button
                type="button"
                onClick={() => setViewMode('settings')}
                title="Profile & Settings"
                aria-label="Profile & Settings"
                className={`inline-flex items-center justify-center w-8 h-8 rounded-full overflow-hidden shrink-0 cursor-pointer transition-all ${
                  viewMode === 'settings'
                    ? 'ring-2 ring-[#0071E3] dark:ring-[#2997FF] ring-offset-2 ring-offset-white dark:ring-offset-[#0A0A0C]'
                    : 'ring-1 ring-black/[0.1] dark:ring-white/[0.14] hover:ring-[#0071E3]/60 dark:hover:ring-[#2997FF]/60'
                }`}
              >
                {activeSrc ? (
                  <img
                    src={activeSrc}
                    alt={userProfile?.displayName || firebaseUser.displayName || 'Profile'}
                    referrerPolicy="no-referrer"
                    onError={() => setHeaderAvatarFailed(activeSrc)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="w-full h-full bg-[#0071E3] text-white text-[11px] font-semibold flex items-center justify-center">
                    {(userProfile?.displayName || firebaseUser.displayName || firebaseUser.email || 'U')
                      .slice(0, 2)
                      .toUpperCase()}
                  </span>
                )}
              </button>
            );
          })()}

          <button
            type="button"
            onClick={() => setConnectOpen(true)}
            className={`inline-flex items-center gap-2 rounded-full text-[12px] font-medium whitespace-nowrap shrink-0 cursor-pointer ${
              hfUser
                ? 'liquid-glass-pill pl-1.5 pr-3 py-1 text-[#1D1D1F] dark:text-[#F5F5F7]'
                : 'liquid-glass-blue px-4 py-1.5'
            }`}
          >
            {hfUser ? (
              <>
                {(() => {
                  const raw = hfUser.avatarUrl?.trim();
                  const normalized = raw
                    ? raw.startsWith('/')
                      ? `https://huggingface.co${raw}`
                      : raw.startsWith('https://')
                      ? raw
                      : null
                    : null;
                  const hfSrc = normalized && normalized !== hfHeaderAvatarFailed ? normalized : null;
                  return hfSrc ? (
                    <img
                      src={hfSrc}
                      alt=""
                      referrerPolicy="no-referrer"
                      onError={() => setHfHeaderAvatarFailed(hfSrc)}
                      className="w-5.5 h-5.5 rounded-full object-cover border border-black/[0.08] dark:border-white/[0.12] shrink-0"
                    />
                  ) : (
                    <span className="w-5.5 h-5.5 rounded-full bg-[#0071E3] text-white text-[10px] font-semibold flex items-center justify-center shrink-0">
                      {(hfUser.fullname || hfUser.name).slice(0, 2).toUpperCase()}
                    </span>
                  );
                })()}
                <span className="max-w-[110px] truncate">{hfUser.name}</span>
              </>
            ) : (
              <>
                <KeyRound className="w-3.5 h-3.5" />
                Connect
              </>
            )}
          </button>
        </div>
      </header>

      {/* Mobile primary navigation strip */}
      <nav
        className="sm:hidden shrink-0 liquid-glass border-b border-black/[0.06] dark:border-white/[0.08] px-3 py-1.5 flex items-center justify-center"
        aria-label="Mobile navigation"
      >
        <div className="liquid-glass-track flex items-center gap-0.5 p-0.5 rounded-full w-full max-w-sm">
          {(
            [
              { id: 'workspace', label: 'Workspace' },
              { id: 'catalog', label: 'Catalog' },
              { id: 'compare', label: 'Compare' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setViewMode(item.id)}
              className={`flex-1 py-1 text-[12px] font-medium rounded-full whitespace-nowrap cursor-pointer ${
                viewMode === item.id
                  ? 'liquid-glass-thumb text-[#1D1D1F] dark:text-white'
                  : 'text-[#6E6E73] dark:text-[#A1A1A6]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </nav>

      {/* Main Split Workspace */}
      <div className="flex-1 flex min-h-0 relative">
        {/* Desktop collapsible sidebar */}
        <div
          className={`hidden lg:flex h-full shrink-0 overflow-hidden transition-[width,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            sidebarOpen ? 'w-[284px] xl:w-[300px] opacity-100' : 'w-0 opacity-0 pointer-events-none'
          }`}
          aria-hidden={!sidebarOpen}
        >
          <ModelBrowser
            user={hfUser}
            models={models}
            loading={modelsLoading}
            error={modelsError}
            selectedModelId={selectedModelId}
            scope={scope}
            onScopeChange={handleScopeChange}
            searchQuery={searchQuery}
            onSearchQueryChange={setSearchQuery}
            onSearchSubmit={() => void loadModels(scope, searchQuery)}
            onRefresh={() => void loadModels()}
            onSelectModel={(repoId) => void handleSelectModel(repoId)}
            onOpenConnect={() => setConnectOpen(true)}
            onCollapse={() => setSidebarOpen(false)}
          />
        </div>

        {/* Mobile slide-over sidebar */}
        {mobileSidebarOpen && (
          <div className="lg:hidden fixed inset-0 top-14 z-40 flex">
            <div className="w-[296px] max-w-[85vw] h-full shadow-2xl">
              <ModelBrowser
                user={hfUser}
                models={models}
                loading={modelsLoading}
                error={modelsError}
                selectedModelId={selectedModelId}
                scope={scope}
                onScopeChange={handleScopeChange}
                searchQuery={searchQuery}
                onSearchQueryChange={setSearchQuery}
                onSearchSubmit={() => void loadModels(scope, searchQuery)}
                onRefresh={() => void loadModels()}
                onSelectModel={(repoId) => void handleSelectModel(repoId)}
                onOpenConnect={() => setConnectOpen(true)}
                onCollapse={() => setMobileSidebarOpen(false)}
              />
            </div>
            <div
              className="flex-1 bg-black/35 dark:bg-black/65 backdrop-blur-sm"
              onClick={() => setMobileSidebarOpen(false)}
              aria-hidden="true"
            />
          </div>
        )}

        {/* Right Workspace Viewport */}
        <main className="flex-1 flex flex-col min-w-0 min-h-0 bg-transparent">
          {viewMode === 'catalog' ? (
            <div className="flex-1 min-h-0 overflow-y-auto workbench-scroll">
              <ModelsCatalogPanel
                token={hfToken}
                user={hfUser}
                onSelectModel={(repoId) => void handleSelectModel(repoId)}
                onOpenConnect={() => setConnectOpen(true)}
              />
            </div>
          ) : viewMode === 'compare' ? (
            <div className="flex-1 min-h-0 overflow-y-auto workbench-scroll">
              <CompareModelsPanel
                token={hfToken}
                models={models}
                currentModel={modelDetails}
                detailsCache={detailsCache}
                onCacheDetails={handleCacheDetails}
                systemPromptMap={systemPromptMap}
                runsMap={runsMap}
                onAppendRun={handleAppendRun}
                onUpdateRun={handleUpdateRun}
                onOpenConnect={() => setConnectOpen(true)}
                onInspectModel={(repoId) => void handleSelectModel(repoId)}
                initialPrompt={comparePromptSeed}
                isDark={isDark}
              />
            </div>
          ) : viewMode === 'settings' && firebaseUser ? (
            <div className="flex-1 min-h-0 overflow-y-auto workbench-scroll">
              <ProfileSettingsPanel
                firebaseUser={firebaseUser}
                profile={userProfile}
                profileLoading={profileLoading}
                localAvatar={localAvatar}
                hfUser={hfUser}
                cloudSynced={cloudSynced}
                usage={usage}
                onSaveProfile={handleSaveProfile}
                onSaveLocalAvatar={handleSaveLocalAvatar}
                onClearLocalAvatar={handleClearLocalAvatar}
                onDeleteProfile={handleDeleteProfile}
                onOpenConnect={() => setConnectOpen(true)}
                onDisconnectHf={handleDisconnect}
                onOpenPricing={() => openPricingModal()}
                onSignOut={handleGoogleSignOut}
                onBack={() => setViewMode('workspace')}
              />
            </div>
          ) : detailsLoading ? (
            <div className="flex-1 flex items-center justify-center p-8">
              <div className="flex items-center gap-3 text-[15px] text-[#6E6E73] dark:text-[#A1A1A6]">
                <Loader2 className="w-4.5 h-4.5 animate-spin text-[#0071E3] dark:text-[#2997FF]" />
                Inspecting repository files from Hugging Face...
              </div>
            </div>
          ) : detailsError ? (
            <div className="flex-1 flex items-center justify-center p-8">
              <div className="max-w-md text-center space-y-5 animate-view-enter">
                <h2 className="text-2xl font-semibold tracking-tight text-[#1D1D1F] dark:text-[#F5F5F7]">
                  Unable to load repository
                </h2>
                <p className="text-[14px] text-[#FF3B30] dark:text-[#FF453A] bg-[#FF3B30]/[0.08] dark:bg-[#FF453A]/[0.12] rounded-2xl px-5 py-3.5">
                  {detailsError}
                </p>
                <div className="flex items-center justify-center gap-3">
                  {selectedModelId && (
                    <button
                      type="button"
                      onClick={() => void handleSelectModel(selectedModelId)}
                      className="liquid-glass-blue px-5 py-2 text-[13px] font-medium rounded-full cursor-pointer"
                    >
                      Try Again
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setConnectOpen(true)}
                    className="liquid-glass-outline px-5 py-2 text-[13px] font-medium rounded-full cursor-pointer"
                  >
                    Update Token
                  </button>
                </div>
              </div>
            </div>
          ) : !modelDetails ? (
            /* Apple-inspired Flagship Hero Stage */
            <div className="flex-1 overflow-y-auto workbench-scroll hero-mesh">
              <div className="max-w-5xl mx-auto px-6 lg:px-12 pt-16 lg:pt-24 pb-16 space-y-16 animate-view-enter">
                {/* Centered editorial hero */}
                <div className="text-center max-w-3xl mx-auto space-y-6">
                  <p className="text-[13px] font-medium tracking-[0.01em] text-[#0071E3] dark:text-[#2997FF]">
                    ModelDeck for Hugging Face
                  </p>
                  <h1 className="text-4xl sm:text-5xl lg:text-[58px] font-semibold tracking-[-0.035em] leading-[1.06] text-[#1D1D1F] dark:text-[#F5F5F7] text-balance">
                    Fine-tuned models. Effortlessly documented.
                  </h1>
                  <p className="text-[17px] sm:text-[19px] leading-[1.47] text-[#6E6E73] dark:text-[#A1A1A6] max-w-2xl mx-auto text-balance">
                    Connect with your <span className="font-mono text-[0.9em] text-[#1D1D1F] dark:text-[#F5F5F7]">HF_TOKEN</span> to analyze configs and adapters, craft YAML-ready model cards and system prompts, benchmark latency live, and publish straight to Hub.
                  </p>

                  {/* Iconic Apple Liquid Glass CTA row */}
                  <div className="flex flex-wrap items-center justify-center gap-4 pt-3">
                    <button
                      type="button"
                      onClick={() => setConnectOpen(true)}
                      className="liquid-glass-blue inline-flex items-center gap-2 px-7 py-3 text-[15px] font-medium rounded-full whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {hfUser ? `Connected as @${hfUser.name}` : 'Connect Account'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode('compare')}
                      className="liquid-glass-outline inline-flex items-center gap-1 px-6 py-3 text-[15px] font-medium rounded-full whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Compare models
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Clean Liquid Glass quick-open public repository bar */}
                  <form
                    onSubmit={handleQuickRepoSubmit}
                    className="liquid-glass-card max-w-md mx-auto mt-4 flex items-center gap-2 p-1.5 rounded-full focus-within:border-[#0071E3]/60 dark:focus-within:border-[#2997FF]/60 transition-colors"
                  >
                    <Search className="w-4 h-4 text-[#86868B] ml-3 shrink-0 pointer-events-none" />
                    <input
                      type="text"
                      value={quickRepoInput}
                      onChange={(e) => setQuickRepoInput(e.target.value)}
                      placeholder="Inspect repo (owner/model-name)"
                      className="flex-1 min-w-0 py-1.5 text-[13px] font-mono bg-transparent text-[#1D1D1F] dark:text-[#F5F5F7] placeholder:text-[#86868B] focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={!quickRepoInput.includes('/')}
                      className="liquid-glass-pill px-4 py-1.5 text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] disabled:opacity-35 rounded-full whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Inspect
                    </button>
                  </form>
                </div>

                {/* Apple Liquid Glass 3-column bento feature showcase */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                  <button
                    type="button"
                    onClick={() => void handleSelectModel(FEATURED_PUBLIC_MODELS[0])}
                    onPointerMove={handleBentoPointerMove}
                    className="liquid-glass-card liquid-glass-spotlight animate-bento-enter bento-delay-1 group text-left rounded-3xl p-7 cursor-pointer"
                  >
                    <div className="relative z-10 space-y-3">
                      <p className="text-[12px] font-medium text-[#6E6E73] dark:text-[#A1A1A6]">AI Documentation</p>
                      <h2 className="text-[22px] font-semibold tracking-[-0.02em] leading-[1.2] text-[#1D1D1F] dark:text-[#F5F5F7]">
                        System prompts &amp; model cards.
                      </h2>
                      <p className="text-[14px] leading-[1.5] text-[#6E6E73] dark:text-[#A1A1A6]">
                        Analyzes configs, adapters, and chat templates to draft production READMEs ready for Hub.
                      </p>
                      <p className="pt-2 inline-flex items-center gap-0.5 text-[13px] font-medium text-[#0071E3] dark:text-[#2997FF]">
                        Try with Qwen 2.5
                        <ChevronRight className="w-3.5 h-3.5 transition-transform duration-300 group-hover:translate-x-1" />
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleSelectModel(FEATURED_PUBLIC_MODELS[1])}
                    onPointerMove={handleBentoPointerMove}
                    className="liquid-glass-card liquid-glass-spotlight animate-bento-enter bento-delay-2 group text-left rounded-3xl p-7 cursor-pointer"
                  >
                    <div className="relative z-10 space-y-3">
                      <p className="text-[12px] font-medium text-[#6E6E73] dark:text-[#A1A1A6]">Live Telemetry</p>
                      <h2 className="text-[22px] font-semibold tracking-[-0.02em] leading-[1.2] text-[#1D1D1F] dark:text-[#F5F5F7]">
                        Real-time streaming benchmarks.
                      </h2>
                      <p className="text-[14px] leading-[1.5] text-[#6E6E73] dark:text-[#A1A1A6]">
                        Measure exact time to first token, throughput, loss curves, and rubric scores in one view.
                      </p>
                      <p className="pt-2 inline-flex items-center gap-0.5 text-[13px] font-medium text-[#0071E3] dark:text-[#2997FF]">
                        Try with Llama 3.2
                        <ChevronRight className="w-3.5 h-3.5 transition-transform duration-300 group-hover:translate-x-1" />
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setViewMode('compare')}
                    onPointerMove={handleBentoPointerMove}
                    className="liquid-glass-card liquid-glass-spotlight animate-bento-enter bento-delay-3 group text-left rounded-3xl p-7 cursor-pointer"
                  >
                    <div className="relative z-10 space-y-3">
                      <p className="text-[12px] font-medium text-[#6E6E73] dark:text-[#A1A1A6]">Side-by-Side</p>
                      <h2 className="text-[22px] font-semibold tracking-[-0.02em] leading-[1.2] text-[#1D1D1F] dark:text-[#F5F5F7]">
                        Head-to-head model comparison.
                      </h2>
                      <p className="text-[14px] leading-[1.5] text-[#6E6E73] dark:text-[#A1A1A6]">
                        Compare parameters, training loss, benchmark tables, and parallel live responses together.
                      </p>
                      <p className="pt-2 inline-flex items-center gap-0.5 text-[13px] font-medium text-[#0071E3] dark:text-[#2997FF]">
                        Open comparison
                        <ChevronRight className="w-3.5 h-3.5 transition-transform duration-300 group-hover:translate-x-1" />
                      </p>
                    </div>
                  </button>
                </div>

                {/* Daily Pulse: rotating real HF spotlight, daily eval prompt, check-in streak & optional reminder */}
                <DailyPulseSection
                  models={models}
                  dailyState={dailyState}
                  onSelectModel={(repoId) => void handleSelectModel(repoId)}
                  onOpenCatalog={() => setViewMode('catalog')}
                  onOpenCompareWithPrompt={(prompt) => {
                    setComparePromptSeed(prompt);
                    setViewMode('compare');
                    setDailyState((prev) => markDailyGoalComplete(prev, 'compare'));
                  }}
                  onReminderChange={(enabled, timeHHMM) => {
                    setDailyState((prev) => updateDailyReminderPrefs(prev, enabled, timeHHMM));
                  }}
                />

                {/* Full product overview, workflow, capabilities, privacy, FAQ & closing CTA */}
                <LandingDetailsSection
                  isConnected={Boolean(hfUser)}
                  onOpenConnect={() => setConnectOpen(true)}
                  onOpenCatalog={() => setViewMode('catalog')}
                  onOpenCompare={() => {
                    setViewMode('compare');
                    setDailyState((prev) => markDailyGoalComplete(prev, 'compare'));
                  }}
                  onOpenPricing={() => openPricingModal()}
                />

                {/* Quiet Apple-style quick-explore links */}
                <div className="pt-8 border-t border-black/[0.08] dark:border-white/[0.08] flex flex-wrap items-center justify-between gap-4 text-[12px]">
                  <button
                    type="button"
                    onClick={() => openPricingModal()}
                    className="text-[#6E6E73] dark:text-[#A1A1A6] hover:text-[#1D1D1F] dark:hover:text-white hover:underline underline-offset-2 whitespace-nowrap cursor-pointer"
                  >
                    Plans &amp; daily usage
                  </button>
                  <div className="flex flex-wrap items-center gap-6">
                    {FEATURED_PUBLIC_MODELS.map((repoId) => (
                      <button
                        key={repoId}
                        type="button"
                        onClick={() => void handleSelectModel(repoId)}
                        className="inline-flex items-center gap-0.5 font-medium text-[#0071E3] dark:text-[#2997FF] hover:underline underline-offset-2 whitespace-nowrap cursor-pointer"
                      >
                        {repoId.split('/')[1]}
                        <ChevronRight className="w-3 h-3" />
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <>
              {/* Workspace sub-navigation toolbar */}
              <div className="liquid-glass border-b border-black/[0.06] dark:border-white/[0.08] px-4 lg:px-6 h-12 flex items-center justify-between gap-4 shrink-0 overflow-x-auto transition-colors">
                <nav className="liquid-glass-track flex items-center gap-0.5 p-0.5 rounded-full" aria-label="Workspace views">
                  {WORKSPACE_TABS.map((tab) => {
                    const Icon = tab.icon;
                    const active = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveTab(tab.id)}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-1 text-[12px] font-medium rounded-full whitespace-nowrap shrink-0 cursor-pointer ${
                          active
                            ? 'liquid-glass-thumb text-[#1D1D1F] dark:text-white'
                            : 'text-[#6E6E73] dark:text-[#A1A1A6] hover:text-[#1D1D1F] dark:hover:text-white'
                        }`}
                      >
                        <Icon className={`w-3.5 h-3.5 ${active ? 'text-[#0071E3] dark:text-[#2997FF]' : 'opacity-70'}`} />
                        {tab.label}
                      </button>
                    );
                  })}
                </nav>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShareOpen(true)}
                    className="liquid-glass-pill inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] rounded-full whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Share2 className="w-3 h-3 text-[#0071E3] dark:text-[#2997FF]" />
                    Share
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('compare')}
                    className="liquid-glass-pill inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] rounded-full whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <ArrowLeftRight className="w-3 h-3" />
                    Compare
                  </button>
                  <button
                    type="button"
                    onClick={() => setPushOpen(true)}
                    className="liquid-glass-blue inline-flex items-center gap-1.5 px-4 py-1.5 text-[12px] font-medium rounded-full whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Upload className="w-3 h-3" />
                    Push to Hub
                  </button>
                </div>
              </div>

              {/* Active panel content */}
              <div className="flex-1 min-h-0 overflow-y-auto workbench-scroll bg-transparent">
                {activeTab === 'overview' && (
                  <OverviewPanel
                    key={modelDetails.id}
                    model={modelDetails}
                    analysis={currentAnalysis}
                    analyzing={analyzing}
                    analyzeProgressBytes={analyzeProgressBytes}
                    analyzeError={analyzeError}
                    onAnalyze={(notes) => void handleAnalyze(notes)}
                    onNavigateTab={setActiveTab}
                    isDark={isDark}
                  />
                )}

                {activeTab === 'system-prompt' && (
                  <div className="h-full">
                    <DocumentEditor
                      key={`sp-${modelDetails.id}`}
                      kind="system-prompt"
                      filename="system_prompt.md"
                      title="System prompt"
                      subtitle="Generate a tailored, guardrail-aware system prompt grounded in your model architecture, chat template, and fine-tuning objective."
                      value={currentSystemPrompt}
                      onChange={(next) => {
                        setSystemPromptMap((prev) => ({ ...prev, [modelDetails.id]: next }));
                        if (next.trim().length > 0) {
                          setDailyState((prev) => markDailyGoalComplete(prev, 'document'));
                        }
                      }}
                      onRequestGenerate={() => void handleAnalyze()}
                      generating={analyzing}
                      onOpenPush={() => setPushOpen(true)}
                      canPush={Boolean(hfToken)}
                    />
                  </div>
                )}

                {activeTab === 'model-card' && (
                  <div className="h-full">
                    <DocumentEditor
                      key={`mc-${modelDetails.id}`}
                      kind="model-card"
                      filename="README.md"
                      title="Model card"
                      subtitle="Generate a comprehensive Hugging Face README.md with valid YAML frontmatter, usage snippets, training details, and evaluation templates."
                      value={currentModelCard}
                      onChange={(next) => {
                        setModelCardMap((prev) => ({ ...prev, [modelDetails.id]: next }));
                        if (next.trim().length > 0) {
                          setDailyState((prev) => markDailyGoalComplete(prev, 'document'));
                        }
                      }}
                      onRequestGenerate={() => void handleAnalyze()}
                      generating={analyzing}
                      onOpenPush={() => setPushOpen(true)}
                      canPush={Boolean(hfToken)}
                    />
                  </div>
                )}

                {activeTab === 'benchmarks' && (
                  <BenchmarksPanel
                    key={`bm-${modelDetails.id}`}
                    token={hfToken}
                    model={modelDetails}
                    analysis={currentAnalysis}
                    systemPrompt={currentSystemPrompt}
                    runs={currentRuns}
                    onRunsChange={handleRunsChange}
                    onOpenConnect={() => setConnectOpen(true)}
                    isDark={isDark}
                  />
                )}

                {activeTab === 'proof' && (
                  <ProofPanel
                    key={`pf-${modelDetails.id}`}
                    token={hfToken}
                    model={modelDetails}
                    systemPrompt={currentSystemPrompt}
                    report={currentProof}
                    shareCode={growthState.shareCode}
                    onReportChange={(next) =>
                      setProofMap((prev) => ({ ...prev, [modelDetails.id]: next }))
                    }
                    onInsertIntoReadme={handleInsertProofIntoReadme}
                    onOpenConnect={() => setConnectOpen(true)}
                    onRecordShare={handleRecordShare}
                  />
                )}

                {activeTab === 'assistant' && (
                  <div className="h-full">
                    <AssistantPanel
                      key={`as-${modelDetails.id}`}
                      model={modelDetails}
                      messages={currentChat}
                      loading={chatLoading}
                      activity={chatActivity}
                      error={chatError}
                      onSend={(msg) => void handleSendChat(msg)}
                      onApplyPatch={(patch) => {
                        const msg = [...currentChat]
                          .reverse()
                          .find((m) => m.patch && m.patch.content === patch.content);
                        if (msg) handleApplyPatch(msg.id, patch);
                      }}
                      appliedPatchIds={appliedPatches}
                    />
                  </div>
                )}
              </div>
            </>
          )}
        </main>
      </div>

      {/* Modals */}
      <ConnectModal
        isOpen={connectOpen}
        onClose={() => setConnectOpen(false)}
        onConnected={handleConnected}
        onDisconnect={handleDisconnect}
        connectedUser={hfUser}
        firebaseUser={firebaseUser}
        authLoading={authLoading}
        cloudSynced={cloudSynced}
        onGoogleSignIn={handleGoogleSignIn}
        onGoogleSignOut={handleGoogleSignOut}
      />

      {modelDetails && (
        <PushModal
          isOpen={pushOpen}
          onClose={() => setPushOpen(false)}
          token={hfToken}
          user={hfUser}
          model={modelDetails}
          systemPrompt={currentSystemPrompt}
          modelCard={currentModelCard}
          analysis={currentAnalysis}
          runs={currentRuns}
          onOpenConnect={() => setConnectOpen(true)}
        />
      )}

      <PricingModal
        isOpen={pricingOpen}
        onClose={() => setPricingOpen(false)}
        usage={usage}
        reason={pricingReason}
        userEmail={firebaseUser?.email}
      />

      <ShareModal
        isOpen={shareOpen}
        onClose={() => setShareOpen(false)}
        growthState={growthState}
        model={modelDetails}
        activeTab={activeTab}
        runs={currentRuns}
        proofReport={currentProof}
        viewMode={viewMode}
        onRecordShare={handleRecordShare}
      />
    </div>
  );
}
