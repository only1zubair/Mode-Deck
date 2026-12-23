import React, { useState } from 'react';
import type { User } from 'firebase/auth';
import { Cloud, CloudOff, Eye, EyeOff, KeyRound, Loader2, LogOut, ShieldCheck, X } from 'lucide-react';
import type { HfUser } from '../types';
import { verifyHfToken } from '../utils/api';

interface ConnectModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConnected: (token: string, user: HfUser, persistInCloud: boolean) => void;
  onDisconnect?: () => void;
  connectedUser: HfUser | null;
  firebaseUser: User | null;
  authLoading: boolean;
  cloudSynced: boolean;
  onGoogleSignIn: () => Promise<void>;
  onGoogleSignOut: () => Promise<void>;
}

export function ConnectModal({
  isOpen,
  onClose,
  onConnected,
  onDisconnect,
  connectedUser,
  firebaseUser,
  authLoading,
  cloudSynced,
  onGoogleSignIn,
  onGoogleSignOut,
}: ConnectModalProps) {
  const [tokenInput, setTokenInput] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [persistToken, setPersistToken] = useState(true);
  const [loading, setLoading] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failedHfAvatar, setFailedHfAvatar] = useState<string | null>(null);
  const [failedFbAvatar, setFailedFbAvatar] = useState<string | null>(null);

  if (!isOpen) return null;

  const getInitials = (label: string) => {
    const parts = label.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return 'HF';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  };

  const normalizedHfAvatar = (() => {
    const raw = connectedUser?.avatarUrl?.trim();
    if (!raw) return null;
    if (raw.startsWith('/')) return `https://huggingface.co${raw}`;
    if (raw.startsWith('https://')) return raw;
    return null;
  })();
  const hfAvatarSrc = normalizedHfAvatar && normalizedHfAvatar !== failedHfAvatar ? normalizedHfAvatar : null;
  const fbAvatarSrc =
    firebaseUser?.photoURL && firebaseUser.photoURL !== failedFbAvatar ? firebaseUser.photoURL : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = tokenInput.trim();
    if (!trimmed) {
      setError('Paste your Hugging Face access token starting with hf_.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const user = await verifyHfToken(trimmed);
      setTokenInput('');
      onConnected(trimmed, user, Boolean(firebaseUser) && persistToken);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to verify Hugging Face token.');
    } finally {
      setLoading(false);
    }
  };

  const handleSignIn = async () => {
    setAuthBusy(true);
    setError(null);
    try {
      await onGoogleSignIn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in with Google.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    setAuthBusy(true);
    setError(null);
    try {
      await onGoogleSignOut();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign out.');
    } finally {
      setAuthBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 dark:bg-black/65 backdrop-blur-md p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="connect-hf-title"
    >
      <div className="animate-modal-enter liquid-glass-sheet w-full max-w-md rounded-3xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-5 border-b border-black/[0.06] dark:border-white/[0.08]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-[#0071E3]/12 dark:bg-[#0A84FF]/18 flex items-center justify-center text-[#0071E3] dark:text-[#2997FF]">
              <KeyRound className="w-4 h-4" />
            </div>
            <h2
              id="connect-hf-title"
              className="text-[17px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7]"
            >
              {connectedUser ? 'Hugging Face Account' : 'Connect Hugging Face'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close connection dialog"
            className="liquid-glass-pill w-8 h-8 rounded-full flex items-center justify-center text-[#6E6E73] dark:text-[#A1A1A6] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* Optional Firebase Google Sign-In card */}
          <div className="rounded-2xl bg-black/[0.03] dark:bg-white/[0.04] border border-black/[0.06] dark:border-white/[0.08] p-4 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                {fbAvatarSrc ? (
                  <img
                    src={fbAvatarSrc}
                    alt={firebaseUser?.displayName || firebaseUser?.email || 'Account'}
                    referrerPolicy="no-referrer"
                    onError={() => setFailedFbAvatar(fbAvatarSrc)}
                    className="w-8 h-8 rounded-full object-cover shrink-0 border border-black/[0.08] dark:border-white/[0.1]"
                  />
                ) : (
                  <div className="w-8 h-8 rounded-full bg-[#0071E3]/10 dark:bg-[#2997FF]/15 text-[#0071E3] dark:text-[#2997FF] flex items-center justify-center shrink-0">
                    {firebaseUser ? <Cloud className="w-4 h-4" /> : <CloudOff className="w-4 h-4" />}
                  </div>
                )}
                <div className="min-w-0">
                  <p className="text-[12px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                    {firebaseUser
                      ? firebaseUser.displayName || firebaseUser.email || 'Signed in with Google'
                      : 'Optional Cloud Sync (Google)'}
                  </p>
                  <p className="text-[11px] text-[#6E6E73] dark:text-[#A1A1A6] truncate">
                    {firebaseUser
                      ? cloudSynced
                        ? 'HF token saved privately across refreshes'
                        : firebaseUser.email || 'Ready to remember your HF token'
                      : 'Skip to keep token in this tab only'}
                  </p>
                </div>
              </div>

              {firebaseUser ? (
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  disabled={authBusy}
                  className="liquid-glass-pill inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] rounded-full whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  <LogOut className="w-3 h-3" />
                  Sign out
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleSignIn()}
                  disabled={authBusy || authLoading}
                  className="liquid-glass-outline inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[11px] font-medium rounded-full whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  {(authBusy || authLoading) && <Loader2 className="w-3 h-3 animate-spin" />}
                  Sign in
                </button>
              )}
            </div>
          </div>

          {connectedUser ? (
            <div className="space-y-5">
              <div className="flex items-center gap-3.5 pb-5 border-b border-black/[0.06] dark:border-white/[0.08]">
                {hfAvatarSrc ? (
                  <img
                    src={hfAvatarSrc}
                    alt=""
                    referrerPolicy="no-referrer"
                    onError={() => setFailedHfAvatar(hfAvatarSrc)}
                    className="w-12 h-12 rounded-full object-cover border border-black/[0.08] dark:border-white/[0.1] shrink-0"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-full bg-[#0071E3] dark:bg-[#0A84FF] text-white flex items-center justify-center text-[15px] font-semibold tracking-tight shrink-0">
                    {getInitials(connectedUser.fullname || connectedUser.name)}
                  </div>
                )}
                <div className="min-w-0">
                  <p className="text-[15px] font-semibold tracking-[-0.015em] text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                    {connectedUser.fullname || connectedUser.name}
                  </p>
                  <p className="text-[13px] text-[#6E6E73] dark:text-[#A1A1A6] truncate">
                    @{connectedUser.name}
                    {connectedUser.tokenRole ? ` · ${connectedUser.tokenRole} token` : ''}
                    {connectedUser.orgs.length > 0
                      ? ` · ${connectedUser.orgs.length} org${connectedUser.orgs.length > 1 ? 's' : ''}`
                      : ''}
                  </p>
                </div>
              </div>

              <div className="text-[13px] text-[#6E6E73] dark:text-[#A1A1A6] space-y-2 leading-relaxed">
                <p>
                  Push access:{' '}
                  <span className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                    {connectedUser.canWrite === true
                      ? 'Enabled'
                      : connectedUser.canWrite === false
                      ? 'Read-only (use a write token to push)'
                      : 'Verified on commit'}
                  </span>
                </p>
                <p className="text-[#86868B] text-[12px]">
                  {firebaseUser && cloudSynced
                    ? 'Your HF token is saved privately in your Google-linked Firebase account so it stays connected after refresh. Disconnecting removes it immediately.'
                    : 'Your token stays in active session memory only and clears when you refresh or close this tab.'}
                </p>
              </div>

              {error && (
                <div className="text-[12px] text-[#FF3B30] dark:text-[#FF453A] bg-[#FF3B30]/[0.08] dark:bg-[#FF453A]/[0.12] rounded-2xl px-4 py-3 leading-relaxed">
                  {error}
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2">
                {onDisconnect && (
                  <button
                    type="button"
                    onClick={() => {
                      onDisconnect();
                      onClose();
                    }}
                    className="px-4 py-2 text-[13px] font-medium text-[#FF3B30] dark:text-[#FF453A] bg-[#FF3B30]/[0.08] hover:bg-[#FF3B30]/[0.14] dark:bg-[#FF453A]/[0.12] dark:hover:bg-[#FF453A]/[0.18] rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Disconnect HF
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="liquid-glass-blue px-5 py-2 text-[13px] font-medium rounded-full whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <p className="text-[13px] text-[#6E6E73] dark:text-[#A1A1A6] leading-relaxed">
                Enter your Hugging Face access token (
                <code className="text-[12px] font-mono bg-[#F5F5F7] dark:bg-[#0D0D0F] px-1.5 py-0.5 rounded-md text-[#1D1D1F] dark:text-[#F5F5F7]">
                  HF_TOKEN
                </code>
                ) to browse private models, run live benchmarks, and push files directly to your repositories.
              </p>

              <div className="space-y-1.5">
                <label
                  htmlFor="hf-token-input"
                  className="block text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]"
                >
                  Access token
                </label>
                <div className="relative">
                  <input
                    id="hf-token-input"
                    type={showToken ? 'text' : 'password'}
                    value={tokenInput}
                    onChange={(e) => {
                      setTokenInput(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder="hf_..."
                    autoComplete="off"
                    spellCheck={false}
                    className="w-full pl-3.5 pr-10 py-2.5 text-[13px] font-mono bg-[#F5F5F7] dark:bg-[#0D0D0F] border border-transparent focus:border-[#0071E3] dark:focus:border-[#2997FF] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7] placeholder:text-[#86868B] focus:outline-none focus:ring-2 focus:ring-[#0071E3]/20 dark:focus:ring-[#2997FF]/25 transition-all"
                  />
                  <button
                    type="button"
                    onClick={() => setShowToken((prev) => !prev)}
                    aria-label={showToken ? 'Hide token' : 'Show token'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-full text-[#86868B] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7] transition-colors cursor-pointer"
                  >
                    {showToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {firebaseUser && (
                <label className="flex items-center gap-2.5 text-[12px] text-[#1D1D1F] dark:text-[#F5F5F7] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={persistToken}
                    onChange={(e) => setPersistToken(e.target.checked)}
                    className="w-4 h-4 rounded accent-[#0071E3] dark:accent-[#0A84FF]"
                  />
                  Remember token across refreshes (saved privately in your Google account)
                </label>
              )}

              {error && (
                <div className="text-[12px] text-[#FF3B30] dark:text-[#FF453A] bg-[#FF3B30]/[0.08] dark:bg-[#FF453A]/[0.12] rounded-2xl px-4 py-3 leading-relaxed">
                  {error}
                </div>
              )}

              <div className="flex items-start gap-2.5 text-[12px] text-[#86868B] pt-1">
                <ShieldCheck className="w-4 h-4 text-[#0071E3] dark:text-[#2997FF] shrink-0 mt-0.5" />
                <p className="leading-relaxed">
                  {firebaseUser
                    ? 'When checked, your token is stored only under your verified Firebase UID and never written to browser storage.'
                    : 'Held strictly in session memory unless you sign in with Google above. Use a Write token to push files.'}
                </p>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="liquid-glass-pill px-4 py-2 text-[13px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] rounded-full whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="liquid-glass-blue inline-flex items-center gap-2 px-5 py-2 text-[13px] font-medium disabled:opacity-60 rounded-full whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                  {loading ? 'Verifying...' : 'Connect Account'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
