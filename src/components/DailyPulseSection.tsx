import React, { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Bell,
  CalendarPlus,
  Check,
  ChevronRight,
  Copy,
  FileText,
  Layers,
} from 'lucide-react';
import type { HfModelSummary } from '../types';
import {
  downloadDailyIcsReminder,
  formatLongTodayLabel,
  formatShortDayDate,
  formatShortDayLetter,
  getLast7DayKeys,
  getTodayKey,
  pickDailyPromptChallenge,
  pickDailySpotlight,
  type DailyGoalId,
  type DailyState,
} from '../utils/dailyAlgorithm';
import { formatCompactNumber, formatParameters } from '../utils/formatters';

interface DailyPulseSectionProps {
  models: HfModelSummary[];
  dailyState: DailyState;
  onSelectModel: (repoId: string) => void;
  onOpenCatalog: () => void;
  onOpenCompareWithPrompt: (prompt: string) => void;
  onReminderChange: (enabled: boolean, timeHHMM: string) => void;
}

const DAILY_GOALS: Array<{
  id: DailyGoalId;
  label: string;
  actionLabel: string;
}> = [
  { id: 'inspect', label: 'Inspect a model repository', actionLabel: 'Browse' },
  { id: 'compare', label: 'Run or view a model comparison', actionLabel: 'Compare' },
  { id: 'document', label: 'Analyze or refine a prompt / card', actionLabel: 'Open' },
];

export function DailyPulseSection({
  models,
  dailyState,
  onSelectModel,
  onOpenCatalog,
  onOpenCompareWithPrompt,
  onReminderChange,
}: DailyPulseSectionProps) {
  const todayKey = getTodayKey();
  const todayLabel = useMemo(() => formatLongTodayLabel(), []);
  const last7Days = useMemo(() => getLast7DayKeys(), []);
  const visitSet = useMemo(() => new Set(dailyState.visitHistory), [dailyState.visitHistory]);
  const completedToday = useMemo(
    () => new Set<DailyGoalId>(dailyState.goalsByDate[todayKey] ?? []),
    [dailyState.goalsByDate, todayKey]
  );

  const { spotlight, picks } = useMemo(
    () => pickDailySpotlight(models, todayKey),
    [models, todayKey]
  );
  const dailyPrompt = useMemo(() => pickDailyPromptChallenge(todayKey), [todayKey]);

  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [reminderPanelOpen, setReminderPanelOpen] = useState(false);
  const [reminderTime, setReminderTime] = useState(dailyState.reminderTime);
  const [reminderFeedback, setReminderFeedback] = useState<string | null>(null);

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(dailyPrompt.prompt);
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 1800);
    } catch {
      setCopiedPrompt(false);
    }
  };

  const handleGoalAction = (goalId: DailyGoalId) => {
    if (goalId === 'inspect') {
      if (spotlight) onSelectModel(spotlight.id);
      else onOpenCatalog();
    } else if (goalId === 'compare') {
      onOpenCompareWithPrompt(dailyPrompt.prompt);
    } else {
      if (spotlight) onSelectModel(spotlight.id);
      else onOpenCatalog();
    }
  };

  const handleDownloadIcs = () => {
    const appUrl = typeof window !== 'undefined' ? window.location.origin : 'https://huggingface.co';
    downloadDailyIcsReminder(reminderTime, appUrl);
    onReminderChange(true, reminderTime);
    setReminderFeedback(`Calendar reminder downloaded for ${reminderTime} daily.`);
  };

  const handleEnableBrowserNotify = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setReminderFeedback('Browser notifications are unavailable here. Use the calendar reminder instead.');
      return;
    }
    try {
      const perm = await Notification.requestPermission();
      if (perm === 'granted') {
        onReminderChange(true, reminderTime);
        setReminderFeedback(`Notifications enabled for your ${reminderTime} daily check-in.`);
      } else {
        setReminderFeedback('Notifications were declined. You can download a calendar reminder instead.');
      }
    } catch {
      setReminderFeedback('Could not request notifications in this browser view. Download the .ics reminder instead.');
    }
  };

  const completedCount = completedToday.size;

  return (
    <section aria-labelledby="daily-pulse-heading" className="space-y-4">
      {/* Section header */}
      <div className="flex flex-wrap items-end justify-between gap-3 px-0.5">
        <div className="space-y-0.5">
          <p className="text-[12px] font-medium text-[#0071E3] dark:text-[#2997FF]">
            {todayLabel}
          </p>
          <h2
            id="daily-pulse-heading"
            className="text-[22px] sm:text-[24px] font-semibold tracking-[-0.025em] text-[#1D1D1F] dark:text-[#F5F5F7]"
          >
            Daily Pulse
          </h2>
        </div>

        <button
          type="button"
          onClick={() => {
            setReminderPanelOpen((prev) => !prev);
            setReminderFeedback(null);
          }}
          className="liquid-glass-pill inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] rounded-full whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Bell className="w-3.5 h-3.5" />
          {dailyState.reminderEnabled ? `Daily reminder · ${dailyState.reminderTime}` : 'Set daily reminder'}
        </button>
      </div>

      {/* Voluntary inline reminder panel */}
      {reminderPanelOpen && (
        <div className="liquid-glass-card rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <h3 className="text-[14px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
              Schedule an optional daily check-in
            </h3>
            <p className="text-[12.5px] text-[#6E6E73] dark:text-[#A1A1A6]">
              Download a recurring calendar invite or enable browser notifications at your preferred time.
            </p>
            {reminderFeedback && (
              <p className="text-[12px] text-[#0071E3] dark:text-[#2997FF] pt-0.5">
                {reminderFeedback}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <input
              type="time"
              value={reminderTime}
              onChange={(e) => setReminderTime(e.target.value)}
              aria-label="Daily reminder time"
              className="h-9 px-3 text-[12.5px] font-mono tabular-nums bg-white/65 dark:bg-white/[0.06] border border-black/[0.08] dark:border-white/[0.1] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:border-[#0071E3]/60"
            />
            <button
              type="button"
              onClick={handleDownloadIcs}
              className="liquid-glass-blue inline-flex items-center gap-1.5 px-4 py-2 text-[12px] font-medium rounded-full whitespace-nowrap shrink-0 cursor-pointer"
            >
              <CalendarPlus className="w-3.5 h-3.5" />
              Add to Calendar (.ics)
            </button>
            <button
              type="button"
              onClick={() => void handleEnableBrowserNotify()}
              className="liquid-glass-outline inline-flex items-center gap-1.5 px-3.5 py-2 text-[12px] font-medium rounded-full whitespace-nowrap shrink-0 cursor-pointer"
            >
              Enable alerts
            </button>
          </div>
        </div>
      )}

      {/* Balanced 2-column grid */}
      <div className="grid grid-cols-1 lg:grid-cols-[1.35fr_1fr] gap-5 items-stretch">
        {/* Left: Daily Spotlight Model + Evaluation Prompt */}
        <div className="liquid-glass-card rounded-3xl p-6 sm:p-7 flex flex-col justify-between gap-6">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2 text-[12px] text-[#6E6E73] dark:text-[#A1A1A6]">
              <span>Today&apos;s model spotlight</span>
              <button
                type="button"
                onClick={onOpenCatalog}
                className="inline-flex items-center gap-0.5 text-[#0071E3] dark:text-[#2997FF] font-medium hover:underline underline-offset-2 whitespace-nowrap cursor-pointer"
              >
                Full catalog
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {spotlight ? (
              <div className="space-y-3">
                <div>
                  <h3 className="text-[20px] sm:text-[22px] font-semibold tracking-[-0.02em] leading-snug text-[#1D1D1F] dark:text-[#F5F5F7] break-words">
                    {spotlight.name}
                  </h3>
                  <p className="text-[12.5px] text-[#6E6E73] dark:text-[#A1A1A6] mt-1">
                    {spotlight.author}
                    {spotlight.pipeline_tag ? ` · ${spotlight.pipeline_tag}` : ''}
                    {spotlight.parameterCount ? ` · ${formatParameters(spotlight.parameterCount)}` : ''}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] font-mono tabular-nums text-[#6E6E73] dark:text-[#A1A1A6]">
                  <span>{formatCompactNumber(spotlight.downloads)} downloads</span>
                  <span aria-hidden="true">·</span>
                  <span>{formatCompactNumber(spotlight.likes)} likes</span>
                  <span aria-hidden="true">·</span>
                  <span>{spotlight.adapterHint ? 'Adapter' : spotlight.isFineTunedHint ? 'Fine-tuned' : 'Model'}</span>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => onSelectModel(spotlight.id)}
                    className="liquid-glass-blue inline-flex items-center gap-1.5 px-4 py-2 text-[12.5px] font-medium rounded-full whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Layers className="w-3.5 h-3.5" />
                    Inspect model
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenCompareWithPrompt(dailyPrompt.prompt)}
                    className="liquid-glass-pill inline-flex items-center gap-1.5 px-4 py-2 text-[12.5px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] rounded-full whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5" />
                    Compare
                  </button>
                </div>

                {picks.length > 0 && (
                  <div className="pt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12px]">
                    <span className="text-[#86868B]">Also today:</span>
                    {picks.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => onSelectModel(m.id)}
                        className="text-[#0071E3] dark:text-[#2997FF] hover:underline underline-offset-2 truncate max-w-[200px] cursor-pointer"
                        title={m.id}
                      >
                        {m.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <p className="text-[13.5px] text-[#6E6E73] dark:text-[#A1A1A6]">
                Fetching today&apos;s featured models from Hugging Face Hub...
              </p>
            )}
          </div>

          {/* Daily prompt challenge */}
          <div className="pt-5 border-t border-black/[0.07] dark:border-white/[0.08] space-y-2.5">
            <div className="flex items-center justify-between gap-2 text-[12px] text-[#6E6E73] dark:text-[#A1A1A6]">
              <span>Daily eval prompt · {dailyPrompt.category}</span>
              <div className="flex items-center gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleCopyPrompt()}
                  className="inline-flex items-center gap-1 hover:text-[#1D1D1F] dark:hover:text-white cursor-pointer"
                >
                  {copiedPrompt ? <Check className="w-3 h-3 text-[#0071E3] dark:text-[#2997FF]" /> : <Copy className="w-3 h-3" />}
                  {copiedPrompt ? 'Copied' : 'Copy'}
                </button>
                <button
                  type="button"
                  onClick={() => onOpenCompareWithPrompt(dailyPrompt.prompt)}
                  className="font-medium text-[#0071E3] dark:text-[#2997FF] hover:underline underline-offset-2 cursor-pointer"
                >
                  Run head-to-head
                </button>
              </div>
            </div>
            <p className="text-[13.5px] leading-relaxed text-[#1D1D1F] dark:text-[#F5F5F7]">
              &ldquo;{dailyPrompt.prompt}&rdquo;
            </p>
            <p className="text-[12px] text-[#86868B]">{dailyPrompt.whatToCheck}</p>
          </div>
        </div>

        {/* Right: Real Check-In Streak & Daily Goals */}
        <div className="liquid-glass-card rounded-3xl p-6 sm:p-7 flex flex-col justify-between gap-6">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[12px] text-[#6E6E73] dark:text-[#A1A1A6]">Check-in streak</p>
                <p className="text-[34px] font-semibold tracking-[-0.03em] leading-tight text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums mt-0.5">
                  {dailyState.streak} {dailyState.streak === 1 ? 'day' : 'days'}
                </p>
              </div>
              <div className="text-right text-[12px] text-[#86868B] tabular-nums space-y-0.5 pt-1">
                <p>Best {dailyState.longestStreak}</p>
                <p>{dailyState.visitHistory.length} total</p>
              </div>
            </div>

            {/* 7-day calendar strip */}
            <div className="grid grid-cols-7 gap-1.5" aria-label="Last 7 days activity">
              {last7Days.map((key) => {
                const visited = visitSet.has(key);
                const isToday = key === todayKey;
                return (
                  <div
                    key={key}
                    title={`${formatShortDayDate(key)}${visited ? ' — Visited' : ''}`}
                    className={`flex flex-col items-center justify-center gap-1.5 py-2.5 rounded-xl border text-[11px] transition-colors ${
                      visited
                        ? 'bg-[#0071E3]/[0.11] dark:bg-[#2997FF]/[0.16] border-[#0071E3]/25 dark:border-[#2997FF]/30 text-[#0066CC] dark:text-[#66B2FF]'
                        : 'bg-black/[0.025] dark:bg-white/[0.035] border-transparent text-[#86868B]'
                    } ${isToday ? 'ring-1 ring-[#0071E3]/40 dark:ring-[#2997FF]/45' : ''}`}
                  >
                    <span className="font-medium">{formatShortDayLetter(key)}</span>
                    <span className="h-4 flex items-center justify-center">
                      {visited ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <span className="text-[10px] opacity-50">—</span>
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 3 actionable daily goals */}
          <div className="pt-5 border-t border-black/[0.07] dark:border-white/[0.08] space-y-3">
            <div className="flex items-center justify-between text-[12px]">
              <span className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">Today&apos;s workflow</span>
              <span className="text-[#86868B] tabular-nums">
                {completedCount} of {DAILY_GOALS.length} complete
              </span>
            </div>

            <div className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
              {DAILY_GOALS.map((goal) => {
                const done = completedToday.has(goal.id);
                return (
                  <div
                    key={goal.id}
                    className="py-2.5 first:pt-1 last:pb-0 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-4.5 h-4.5 rounded-full flex items-center justify-center shrink-0 border transition-colors ${
                          done
                            ? 'bg-[#0071E3] dark:bg-[#2997FF] border-transparent text-white'
                            : 'border-black/[0.16] dark:border-white/[0.22]'
                        }`}
                        aria-hidden="true"
                      >
                        {done && <Check className="w-2.5 h-2.5" />}
                      </span>
                      <span
                        className={`text-[12.5px] truncate ${
                          done
                            ? 'text-[#86868B] line-through'
                            : 'text-[#1D1D1F] dark:text-[#F5F5F7]'
                        }`}
                      >
                        {goal.label}
                      </span>
                    </div>

                    {!done && (
                      <button
                        type="button"
                        onClick={() => handleGoalAction(goal.id)}
                        className="text-[11.5px] font-medium text-[#0071E3] dark:text-[#2997FF] hover:underline underline-offset-2 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {goal.id === 'document' && <FileText className="w-3 h-3 inline mr-1 -mt-0.5" />}
                        {goal.actionLabel}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
