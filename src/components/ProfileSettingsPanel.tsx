import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Activity,
  ArrowLeft,
  Camera,
  Check,
  Cloud,
  FileCode2,
  FileText,
  KeyRound,
  LayoutGrid,
  Link2,
  Loader2,
  LogOut,
  MessageSquare,
  Monitor,
  Moon,
  ShieldCheck,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import type { HfUser, ThemePreference, UserProfile, WorkspaceTab } from '../types';
import {
  PROFILE_BIO_MAX,
  PROFILE_DISPLAY_NAME_MAX,
  PROFILE_HANDLE_MAX,
  PROFILE_HANDLE_PATTERN,
  PROFILE_ORG_MAX,
  PROFILE_PHOTO_URL_MAX,
  PROFILE_PHOTO_URL_PATTERN,
  PROFILE_ROLE_MAX,
} from '../firebase';
import { processAvatarFile, resolveAvatarUrl } from '../utils/avatar';
import { FREE_DAILY_LIMITS, type DailyUsageSnapshot } from '../utils/billing';

interface ProfileSettingsPanelProps {
  firebaseUser: User | null;
  profile: UserProfile | null;
  profileLoading: boolean;
  localAvatar: string | null;
  hfUser: HfUser | null;
  cloudSynced: boolean;
  usage: DailyUsageSnapshot;
  onSaveProfile: (next: UserProfile) => Promise<void>;
  onSaveLocalAvatar: (dataUrl: string) => void;
  onClearLocalAvatar: () => void;
  onDeleteProfile: () => Promise<void>;
  onOpenConnect: () => void;
  onDisconnectHf: () => void;
  onOpenPricing: () => void;
  onSignOut: () => Promise<void>;
  onBack: () => void;
}

const THEME_OPTIONS: { id: ThemePreference; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'system', label: 'System', icon: Monitor },
  { id: 'light', label: 'Light', icon: Sun },
  { id: 'dark', label: 'Dark', icon: Moon },
];

const TAB_OPTIONS: { id: WorkspaceTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutGrid },
  { id: 'system-prompt', label: 'System Prompt', icon: FileCode2 },
  { id: 'model-card', label: 'Model Card', icon: FileText },
  { id: 'benchmarks', label: 'Benchmarks', icon: Activity },
  { id: 'assistant', label: 'Assistant', icon: MessageSquare },
];

function buildDefaultDraft(firebaseUser: User, profile: UserProfile | null): UserProfile {
  return {
    displayName: profile?.displayName || firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'ModelDeck User',
    handle: profile?.handle || '',
    role: profile?.role || '',
    organization: profile?.organization || '',
    bio: profile?.bio || '',
    photoUrl: profile?.photoUrl || '',
    defaultTheme: profile?.defaultTheme || 'system',
    defaultTab: profile?.defaultTab || 'overview',
  };
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'MD';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function ProfileSettingsPanel({
  firebaseUser,
  profile,
  profileLoading,
  localAvatar,
  hfUser,
  cloudSynced,
  usage,
  onSaveProfile,
  onSaveLocalAvatar,
  onClearLocalAvatar,
  onDeleteProfile,
  onOpenConnect,
  onDisconnectHf,
  onOpenPricing,
  onSignOut,
  onBack,
}: ProfileSettingsPanelProps) {
  const baseline = useMemo(
    () => (firebaseUser ? buildDefaultDraft(firebaseUser, profile) : null),
    [firebaseUser, profile]
  );

  const [draft, setDraft] = useState<UserProfile>(() =>
    firebaseUser
      ? buildDefaultDraft(firebaseUser, profile)
      : {
          displayName: '',
          handle: '',
          role: '',
          organization: '',
          bio: '',
          photoUrl: '',
          defaultTheme: 'system',
          defaultTab: 'overview',
        }
  );
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [avatarNotice, setAvatarNotice] = useState<string | null>(null);
  const [avatarDragOver, setAvatarDragOver] = useState(false);
  const [showUrlInput, setShowUrlInput] = useState(false);
  const [failedPreviewSrc, setFailedPreviewSrc] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (baseline) {
      setDraft(baseline);
      if (baseline.photoUrl) setShowUrlInput(true);
    }
  }, [baseline]);

  if (!firebaseUser || !baseline) {
    return null;
  }

  const isDirty =
    draft.displayName !== baseline.displayName ||
    draft.handle !== baseline.handle ||
    draft.role !== baseline.role ||
    draft.organization !== baseline.organization ||
    draft.bio !== baseline.bio ||
    (draft.photoUrl ?? '') !== (baseline.photoUrl ?? '') ||
    draft.defaultTheme !== baseline.defaultTheme ||
    draft.defaultTab !== baseline.defaultTab;

  const updateField = <K extends keyof UserProfile>(key: K, value: UserProfile[K]) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
    if (saveMessage) setSaveMessage(null);
    if (error) setError(null);
  };

  const handleAvatarFile = async (file: File | null | undefined) => {
    if (!file) return;
    setAvatarBusy(true);
    setAvatarError(null);
    setAvatarNotice(null);
    setFailedPreviewSrc(null);
    try {
      const processed = await processAvatarFile(file);
      onSaveLocalAvatar(processed);
      setAvatarNotice('Profile photo updated.');
    } catch (err) {
      setAvatarError(err instanceof Error ? err.message : 'Could not update profile photo.');
    } finally {
      setAvatarBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleRemoveAvatar = () => {
    setAvatarError(null);
    setAvatarNotice(null);
    setFailedPreviewSrc(null);
    if (localAvatar) {
      onClearLocalAvatar();
    }
    if ((draft.photoUrl ?? '').trim()) {
      updateField('photoUrl', '');
    }
    setAvatarNotice('Reverted to default photo.');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = draft.displayName.trim();
    const normalizedHandle = draft.handle.trim().toLowerCase().replace(/^@+/, '');
    const trimmedPhotoUrl = (draft.photoUrl ?? '').trim();

    if (!trimmedName) {
      setError('Display name cannot be empty.');
      return;
    }
    if (trimmedName.length > PROFILE_DISPLAY_NAME_MAX) {
      setError(`Display name must be ${PROFILE_DISPLAY_NAME_MAX} characters or fewer.`);
      return;
    }
    if (normalizedHandle && !PROFILE_HANDLE_PATTERN.test(normalizedHandle)) {
      setError('Handle may only contain lowercase letters, numbers, hyphens, and underscores.');
      return;
    }
    if (normalizedHandle.length > PROFILE_HANDLE_MAX) {
      setError(`Handle must be ${PROFILE_HANDLE_MAX} characters or fewer.`);
      return;
    }
    if (
      trimmedPhotoUrl &&
      (trimmedPhotoUrl.length > PROFILE_PHOTO_URL_MAX || !PROFILE_PHOTO_URL_PATTERN.test(trimmedPhotoUrl))
    ) {
      setError('Profile image URL must start with https:// and be 512 characters or fewer.');
      return;
    }

    setSaving(true);
    setError(null);
    setSaveMessage(null);
    try {
      await onSaveProfile({
        displayName: trimmedName,
        handle: normalizedHandle,
        role: draft.role.trim().slice(0, PROFILE_ROLE_MAX),
        organization: draft.organization.trim().slice(0, PROFILE_ORG_MAX),
        bio: draft.bio.trim().slice(0, PROFILE_BIO_MAX),
        photoUrl: trimmedPhotoUrl,
        defaultTheme: draft.defaultTheme,
        defaultTab: draft.defaultTab,
      });
      setSaveMessage('Changes saved to your account.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save profile settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    setDeleting(true);
    setError(null);
    setSaveMessage(null);
    try {
      await onDeleteProfile();
      setConfirmDelete(false);
      setSaveMessage('Saved profile data deleted.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete profile data.');
    } finally {
      setDeleting(false);
    }
  };

  const handleSignOutClick = async () => {
    setSigningOut(true);
    setError(null);
    try {
      await onSignOut();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign out.');
      setSigningOut(false);
    }
  };

  const usageRows = [
    { label: 'AI Model Analyses', used: usage.analyze, limit: FREE_DAILY_LIMITS.analyze },
    { label: 'Assistant Messages', used: usage.chat, limit: FREE_DAILY_LIMITS.chat },
    { label: 'Benchmark Runs', used: usage.benchmark, limit: FREE_DAILY_LIMITS.benchmark },
  ];

  const previewName = draft.displayName.trim() || firebaseUser.displayName || 'ModelDeck User';
  const previewHandle = draft.handle.trim().toLowerCase().replace(/^@+/, '');
  const activeAvatarCandidate = resolveAvatarUrl(localAvatar, draft.photoUrl, firebaseUser.photoURL);
  const previewAvatarSrc =
    activeAvatarCandidate && activeAvatarCandidate !== failedPreviewSrc
      ? activeAvatarCandidate
      : firebaseUser.photoURL && firebaseUser.photoURL !== failedPreviewSrc
      ? firebaseUser.photoURL
      : null;
  const hasCustomAvatar = Boolean(localAvatar || (draft.photoUrl ?? '').trim());

  return (
    <div className="animate-view-enter max-w-4xl mx-auto px-6 py-8 lg:px-10 lg:py-10 space-y-8 pb-20">
      {/* Page header */}
      <div className="space-y-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#6E6E73] dark:text-[#A1A1A6] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Workspace
        </button>
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-black/[0.08] dark:border-white/[0.08] pb-6">
          <div>
            <h1 className="text-[28px] lg:text-[32px] font-semibold tracking-[-0.03em] text-[#1D1D1F] dark:text-[#F5F5F7]">
              Profile & Settings
            </h1>
            <p className="text-[14px] text-[#6E6E73] dark:text-[#A1A1A6] mt-1">
              Manage your identity, workspace defaults, and connected accounts. Saved privately to your signed-in Google account.
            </p>
          </div>
          {profileLoading && (
            <span className="inline-flex items-center gap-2 text-[12px] text-[#6E6E73] dark:text-[#A1A1A6]">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0071E3] dark:text-[#2997FF]" />
              Loading profile...
            </span>
          )}
        </div>
      </div>

      {/* Editable Profile & Workspace Preferences Form */}
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-6">
        <section className="liquid-glass-card rounded-3xl p-6 lg:p-7 space-y-6">
          <div className="space-y-4 pb-6 border-b border-black/[0.06] dark:border-white/[0.07]">
            <div className="flex flex-wrap items-center gap-5">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setAvatarDragOver(true);
                }}
                onDragLeave={() => setAvatarDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setAvatarDragOver(false);
                  void handleAvatarFile(e.dataTransfer.files?.[0]);
                }}
                className="relative group shrink-0"
              >
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={avatarBusy}
                  aria-label="Upload profile picture"
                  className={`relative w-20 h-20 rounded-full overflow-hidden flex items-center justify-center cursor-pointer transition-all ${
                    avatarDragOver
                      ? 'ring-2 ring-[#0071E3] dark:ring-[#2997FF] ring-offset-2 ring-offset-white dark:ring-offset-[#141417]'
                      : 'ring-1 ring-black/[0.1] dark:ring-white/[0.14]'
                  }`}
                >
                  {previewAvatarSrc ? (
                    <img
                      src={previewAvatarSrc}
                      alt={previewName}
                      referrerPolicy="no-referrer"
                      onError={() => setFailedPreviewSrc(previewAvatarSrc)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="w-full h-full bg-[#0071E3] dark:bg-[#0A84FF] text-white text-[22px] font-semibold flex items-center justify-center">
                      {getInitials(previewName)}
                    </span>
                  )}
                  <span
                    className={`absolute inset-0 bg-black/45 flex items-center justify-center text-white transition-opacity ${
                      avatarBusy ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100'
                    }`}
                  >
                    {avatarBusy ? (
                      <Loader2 className="w-5 h-5 animate-spin" />
                    ) : (
                      <Camera className="w-5 h-5" />
                    )}
                  </span>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={(e) => void handleAvatarFile(e.target.files?.[0])}
                  className="hidden"
                />
              </div>

              <div className="min-w-0 flex-1 space-y-2.5">
                <div className="min-w-0">
                  <h2 className="text-[18px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                    {previewName}
                  </h2>
                  <p className="text-[13px] text-[#6E6E73] dark:text-[#A1A1A6] truncate mt-0.5">
                    {previewHandle ? `@${previewHandle} · ` : ''}
                    {firebaseUser.email || 'Signed in with Google'}
                  </p>
                  {(draft.role.trim() || draft.organization.trim()) && (
                    <p className="text-[12px] text-[#86868B] dark:text-[#8E8E93] truncate mt-0.5">
                      {[draft.role.trim(), draft.organization.trim()].filter(Boolean).join(' at ')}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={avatarBusy}
                    className="liquid-glass-pill inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] rounded-full whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    {localAvatar ? 'Change photo' : 'Upload photo'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowUrlInput((prev) => !prev)}
                    className="liquid-glass-pill inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[12px] font-medium text-[#6E6E73] dark:text-[#A1A1A6] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7] rounded-full whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    {showUrlInput ? 'Hide URL' : 'Image URL'}
                  </button>
                  {hasCustomAvatar && (
                    <button
                      type="button"
                      onClick={handleRemoveAvatar}
                      disabled={avatarBusy}
                      className="px-3 py-1.5 text-[12px] font-medium text-[#FF3B30] dark:text-[#FF453A] hover:bg-[#FF3B30]/[0.08] dark:hover:bg-[#FF453A]/[0.12] rounded-full whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                    >
                      Remove
                    </button>
                  )}
                </div>

                <p className="text-[11px] text-[#86868B] dark:text-[#8E8E93]">
                  Drop an image on your avatar or upload PNG, JPG, WebP, or GIF (cropped to 256×256 on this browser). Image URLs sync across devices.
                </p>
              </div>
            </div>

            {showUrlInput && (
              <div className="space-y-1.5 pt-1">
                <label
                  htmlFor="profile-photo-url"
                  className="block text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]"
                >
                  Profile image URL (HTTPS, synced across devices)
                </label>
                <input
                  id="profile-photo-url"
                  type="url"
                  maxLength={PROFILE_PHOTO_URL_MAX}
                  value={draft.photoUrl ?? ''}
                  onChange={(e) => {
                    setFailedPreviewSrc(null);
                    setAvatarNotice(null);
                    updateField('photoUrl', e.target.value);
                  }}
                  placeholder="https://example.com/avatar.png"
                  className="w-full px-3.5 py-2 text-[13px] font-mono bg-[#F5F5F7] dark:bg-[#0D0D0F] border border-transparent focus:border-[#0071E3] dark:focus:border-[#2997FF] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7] placeholder:text-[#86868B] focus:outline-none focus:ring-2 focus:ring-[#0071E3]/20 dark:focus:ring-[#2997FF]/25 transition-all"
                />
                {localAvatar && (draft.photoUrl ?? '').trim() && (
                  <p className="text-[11px] text-[#86868B] dark:text-[#8E8E93]">
                    Your uploaded photo overrides the URL on this browser. Remove the uploaded photo to preview the URL here.
                  </p>
                )}
              </div>
            )}

            {avatarError && (
              <p className="text-[12px] text-[#FF3B30] dark:text-[#FF453A]">{avatarError}</p>
            )}
            {avatarNotice && (
              <p className="text-[12px] text-[#248A3D] dark:text-[#30D158]">{avatarNotice}</p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div className="space-y-1.5">
              <label
                htmlFor="profile-display-name"
                className="block text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]"
              >
                Display name
              </label>
              <input
                id="profile-display-name"
                type="text"
                required
                maxLength={PROFILE_DISPLAY_NAME_MAX}
                value={draft.displayName}
                onChange={(e) => updateField('displayName', e.target.value)}
                placeholder="Your name"
                className="w-full px-3.5 py-2.5 text-[14px] bg-[#F5F5F7] dark:bg-[#0D0D0F] border border-transparent focus:border-[#0071E3] dark:focus:border-[#2997FF] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7] placeholder:text-[#86868B] focus:outline-none focus:ring-2 focus:ring-[#0071E3]/20 dark:focus:ring-[#2997FF]/25 transition-all"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="profile-handle"
                className="block text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]"
              >
                Handle
              </label>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[14px] text-[#86868B]">
                  @
                </span>
                <input
                  id="profile-handle"
                  type="text"
                  maxLength={PROFILE_HANDLE_MAX}
                  value={draft.handle}
                  onChange={(e) =>
                    updateField('handle', e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, ''))
                  }
                  placeholder="ml-builder"
                  spellCheck={false}
                  autoComplete="off"
                  className="w-full pl-8 pr-3.5 py-2.5 text-[14px] font-mono bg-[#F5F5F7] dark:bg-[#0D0D0F] border border-transparent focus:border-[#0071E3] dark:focus:border-[#2997FF] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7] placeholder:text-[#86868B] focus:outline-none focus:ring-2 focus:ring-[#0071E3]/20 dark:focus:ring-[#2997FF]/25 transition-all"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="profile-role"
                className="block text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]"
              >
                Role
              </label>
              <input
                id="profile-role"
                type="text"
                maxLength={PROFILE_ROLE_MAX}
                value={draft.role}
                onChange={(e) => updateField('role', e.target.value)}
                placeholder="ML Engineer, Researcher, Founder..."
                className="w-full px-3.5 py-2.5 text-[14px] bg-[#F5F5F7] dark:bg-[#0D0D0F] border border-transparent focus:border-[#0071E3] dark:focus:border-[#2997FF] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7] placeholder:text-[#86868B] focus:outline-none focus:ring-2 focus:ring-[#0071E3]/20 dark:focus:ring-[#2997FF]/25 transition-all"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="profile-org"
                className="block text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]"
              >
                Organization
              </label>
              <input
                id="profile-org"
                type="text"
                maxLength={PROFILE_ORG_MAX}
                value={draft.organization}
                onChange={(e) => updateField('organization', e.target.value)}
                placeholder="Lab, team, or company"
                className="w-full px-3.5 py-2.5 text-[14px] bg-[#F5F5F7] dark:bg-[#0D0D0F] border border-transparent focus:border-[#0071E3] dark:focus:border-[#2997FF] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7] placeholder:text-[#86868B] focus:outline-none focus:ring-2 focus:ring-[#0071E3]/20 dark:focus:ring-[#2997FF]/25 transition-all"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="profile-bio"
                className="block text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]"
              >
                Bio
              </label>
              <span className="text-[11px] text-[#86868B] tabular-nums">
                {draft.bio.length}/{PROFILE_BIO_MAX}
              </span>
            </div>
            <textarea
              id="profile-bio"
              rows={3}
              maxLength={PROFILE_BIO_MAX}
              value={draft.bio}
              onChange={(e) => updateField('bio', e.target.value)}
              placeholder="A brief note about the models or evaluations you work on..."
              className="w-full px-3.5 py-2.5 text-[14px] bg-[#F5F5F7] dark:bg-[#0D0D0F] border border-transparent focus:border-[#0071E3] dark:focus:border-[#2997FF] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7] placeholder:text-[#86868B] focus:outline-none focus:ring-2 focus:ring-[#0071E3]/20 dark:focus:ring-[#2997FF]/25 transition-all resize-none"
            />
          </div>
        </section>

        {/* Workspace Preferences */}
        <section className="liquid-glass-card rounded-3xl p-6 lg:p-7 space-y-6">
          <div>
            <h2 className="text-[16px] font-semibold tracking-[-0.015em] text-[#1D1D1F] dark:text-[#F5F5F7]">
              Workspace Preferences
            </h2>
            <p className="text-[13px] text-[#6E6E73] dark:text-[#A1A1A6] mt-0.5">
              Choose how ModelDeck looks and which view opens first for each model.
            </p>
          </div>

          <div className="space-y-2.5">
            <span className="block text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
              Default appearance
            </span>
            <div className="liquid-glass-track inline-flex flex-wrap items-center gap-1 p-1 rounded-full">
              {THEME_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const active = draft.defaultTheme === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => updateField('defaultTheme', opt.id)}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[12px] font-medium rounded-full whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'liquid-glass-thumb text-[#1D1D1F] dark:text-white'
                        : 'text-[#6E6E73] dark:text-[#A1A1A6] hover:text-[#1D1D1F] dark:hover:text-white'
                    }`}
                  >
                    <Icon className={`w-3.5 h-3.5 ${active ? 'text-[#0071E3] dark:text-[#2997FF]' : 'opacity-70'}`} />
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2.5">
            <span className="block text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
              Default model tab
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {TAB_OPTIONS.map((tab) => {
                const Icon = tab.icon;
                const active = draft.defaultTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => updateField('defaultTab', tab.id)}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-[12px] font-medium rounded-full whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'liquid-glass-blue'
                        : 'liquid-glass-pill text-[#6E6E73] dark:text-[#A1A1A6] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          {error && (
            <div className="text-[13px] text-[#FF3B30] dark:text-[#FF453A] bg-[#FF3B30]/[0.08] dark:bg-[#FF453A]/[0.12] rounded-2xl px-4 py-3">
              {error}
            </div>
          )}

          {saveMessage && (
            <div className="inline-flex items-center gap-2 text-[13px] text-[#248A3D] dark:text-[#30D158]">
              <Check className="w-4 h-4" />
              {saveMessage}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-black/[0.06] dark:border-white/[0.07]">
            <span className="text-[12px] text-[#86868B] dark:text-[#8E8E93]">
              {isDirty
                ? 'You have unsaved changes.'
                : profile
                ? 'Profile is up to date.'
                : 'Save once to sync your profile across sessions.'}
            </span>
            <div className="flex items-center gap-2.5">
              {isDirty && (
                <button
                  type="button"
                  onClick={() => {
                    setDraft(baseline);
                    setError(null);
                    setSaveMessage(null);
                  }}
                  disabled={saving}
                  className="liquid-glass-pill px-4 py-2 text-[13px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] rounded-full whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  Discard
                </button>
              )}
              <button
                type="submit"
                disabled={saving || (!isDirty && Boolean(profile))}
                className="liquid-glass-blue inline-flex items-center gap-2 px-5 py-2 text-[13px] font-medium rounded-full whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45"
              >
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {saving ? 'Saving...' : 'Save changes'}
              </button>
            </div>
          </div>
        </section>
      </form>

      {/* Connected Accounts */}
      <section className="liquid-glass-card rounded-3xl p-6 lg:p-7 space-y-5">
        <div>
          <h2 className="text-[16px] font-semibold tracking-[-0.015em] text-[#1D1D1F] dark:text-[#F5F5F7]">
            Connected Accounts
          </h2>
          <p className="text-[13px] text-[#6E6E73] dark:text-[#A1A1A6] mt-0.5">
            Manage your sign-in session and Hugging Face repository access.
          </p>
        </div>

        <div className="divide-y divide-black/[0.06] dark:divide-white/[0.07]">
          {/* Google account row */}
          <div className="py-4 first:pt-0 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-full bg-[#0071E3]/10 dark:bg-[#2997FF]/15 text-[#0071E3] dark:text-[#2997FF] flex items-center justify-center shrink-0">
                <Cloud className="w-4.5 h-4.5" />
              </div>
              <div className="min-w-0">
                <p className="text-[14px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                  Google Account
                </p>
                <p className="text-[12px] text-[#6E6E73] dark:text-[#A1A1A6] truncate">
                  {firebaseUser.email || 'Verified session'}
                  {firebaseUser.emailVerified ? ' · Verified' : ' · Email unverified'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleSignOutClick()}
              disabled={signingOut}
              className="liquid-glass-pill inline-flex items-center gap-1.5 px-4 py-1.5 text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] rounded-full whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              {signingOut ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <LogOut className="w-3.5 h-3.5" />}
              Sign out
            </button>
          </div>

          {/* Hugging Face row */}
          <div className="py-4 last:pb-0 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-full bg-black/[0.05] dark:bg-white/[0.08] text-[#1D1D1F] dark:text-[#F5F5F7] flex items-center justify-center shrink-0">
                <KeyRound className="w-4.5 h-4.5" />
              </div>
              <div className="min-w-0">
                <p className="text-[14px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                  {hfUser ? `Hugging Face · @${hfUser.name}` : 'Hugging Face Token'}
                </p>
                <p className="text-[12px] text-[#6E6E73] dark:text-[#A1A1A6] truncate">
                  {hfUser
                    ? cloudSynced
                      ? 'Synced privately to your Google account'
                      : 'Active in this tab only'
                    : 'Not connected yet — add a token for private models and pushes'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {hfUser && (
                <button
                  type="button"
                  onClick={onDisconnectHf}
                  className="px-3.5 py-1.5 text-[12px] font-medium text-[#FF3B30] dark:text-[#FF453A] bg-[#FF3B30]/[0.08] hover:bg-[#FF3B30]/[0.14] dark:bg-[#FF453A]/[0.12] dark:hover:bg-[#FF453A]/[0.18] rounded-full whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                >
                  Disconnect
                </button>
              )}
              <button
                type="button"
                onClick={onOpenConnect}
                className="liquid-glass-pill px-4 py-1.5 text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] rounded-full whitespace-nowrap shrink-0 cursor-pointer"
              >
                {hfUser ? 'Manage token' : 'Connect'}
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Plan & Today's Usage */}
      <section className="liquid-glass-card rounded-3xl p-6 lg:p-7 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-[16px] font-semibold tracking-[-0.015em] text-[#1D1D1F] dark:text-[#F5F5F7]">
              Plan & Daily Usage
            </h2>
            <p className="text-[13px] text-[#6E6E73] dark:text-[#A1A1A6] mt-0.5">
              Free tier quotas reset daily on this browser.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenPricing}
            className="liquid-glass-pill px-4 py-1.5 text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] rounded-full whitespace-nowrap shrink-0 cursor-pointer"
          >
            View plans
          </button>
        </div>

        <div className="space-y-4">
          {usageRows.map((row) => {
            const pct = Math.min(100, Math.round((row.used / row.limit) * 100));
            const atLimit = row.used >= row.limit;
            return (
              <div key={row.label} className="space-y-1.5">
                <div className="flex items-center justify-between text-[13px]">
                  <span className="text-[#1D1D1F] dark:text-[#F5F5F7] font-medium">{row.label}</span>
                  <span
                    className={`tabular-nums ${
                      atLimit ? 'text-[#FF3B30] dark:text-[#FF453A] font-medium' : 'text-[#6E6E73] dark:text-[#A1A1A6]'
                    }`}
                  >
                    {row.used} / {row.limit}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-black/[0.06] dark:bg-white/[0.08] overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-[width] duration-300 ${
                      atLimit ? 'bg-[#FF3B30] dark:bg-[#FF453A]' : 'bg-[#0071E3] dark:bg-[#2997FF]'
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Data & Privacy */}
      <section className="liquid-glass-card rounded-3xl p-6 lg:p-7 flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3 max-w-lg">
          <ShieldCheck className="w-5 h-5 text-[#0071E3] dark:text-[#2997FF] shrink-0 mt-0.5" />
          <div>
            <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-[#1D1D1F] dark:text-[#F5F5F7]">
              Profile Data & Privacy
            </h2>
            <p className="text-[13px] text-[#6E6E73] dark:text-[#A1A1A6] mt-0.5 leading-relaxed">
              Your profile record is readable and editable only by your verified account. Deleting it clears your saved name, handle, bio, and preferences without affecting your Google account.
            </p>
          </div>
        </div>

        {!confirmDelete ? (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            disabled={!profile}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-[12px] font-medium text-[#FF3B30] dark:text-[#FF453A] bg-[#FF3B30]/[0.08] hover:bg-[#FF3B30]/[0.14] dark:bg-[#FF453A]/[0.12] dark:hover:bg-[#FF453A]/[0.18] rounded-full whitespace-nowrap shrink-0 cursor-pointer transition-colors disabled:opacity-35 disabled:cursor-not-allowed"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Delete profile data
          </button>
        ) : (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              disabled={deleting}
              className="liquid-glass-pill px-3.5 py-1.5 text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] rounded-full whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleConfirmDelete()}
              disabled={deleting}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[12px] font-medium text-white bg-[#FF3B30] hover:bg-[#E0352B] rounded-full whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              {deleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Confirm delete
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
