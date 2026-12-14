import { useEffect, useRef, useState, type ReactNode } from "react";
import { Coffee } from "lucide-react";

import {
  useBreakReminderSettings,
  useCurrentTimer,
  usePauseTimer,
  useResumeTimer,
  useTicker,
} from "@/api/time-tracking";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SNOOZE_MS, decideBreak } from "@/lib/break-reminders";
import { getBreakState, setBreakState, useBreakState } from "@/lib/break-state";
import { playChime, primeChime } from "@/lib/chime";
import { appIsInBackground, showNotification } from "@/lib/notify";
import { formatDuration } from "@/lib/time-format";

const REMINDER_TITLE = "Time for a break";
const BREAK_OVER_TITLE = "Break's over";

function BreakDialogContent({ children }: { children: ReactNode }) {
  const [shaking, setShaking] = useState(false);

  useEffect(() => {
    if (!shaking) return;
    const timeout = window.setTimeout(() => setShaking(false), 300);
    return () => window.clearTimeout(timeout);
  }, [shaking]);

  return (
    <DialogContent
      className="sm:max-w-md"
      data-break-dialog-shaking={shaking || undefined}
      onPointerDownOutside={(event) => {
        event.preventDefault();
        if (!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
          setShaking(true);
        }
      }}
    >
      {children}
    </DialogContent>
  );
}

function useBreakTabTitle(promptTitle: string | null) {
  useEffect(() => {
    if (!promptTitle) return;
    const title = promptTitle;
    let stopAlternating: (() => void) | undefined;

    function syncTitle() {
      if (document.visibilityState !== "hidden") {
        stopAlternating?.();
        stopAlternating = undefined;
        return;
      }
      if (stopAlternating) return;

      const normalTitle = document.title;
      document.title = title;
      const interval = window.setInterval(() => {
        document.title = document.title === title ? normalTitle : title;
      }, 2000);

      stopAlternating = () => {
        window.clearInterval(interval);
        document.title = normalTitle;
      };
    }

    syncTitle();
    document.addEventListener("visibilitychange", syncTitle);
    return () => {
      document.removeEventListener("visibilitychange", syncTitle);
      stopAlternating?.();
    };
  }, [promptTitle]);
}

/**
 * While a task timer runs, reminds the person to take a break after the
 * time they chose in Settings. Taking a break pauses the timer and counts
 * the break down in the timer bar.
 */
export function BreakReminder() {
  const { settings, isLoaded } = useBreakReminderSettings();
  const current = useCurrentTimer();
  const pause = usePauseTimer();
  const resume = useResumeTimer();
  const state = useBreakState();
  const [error, setError] = useState<string | null>(null);

  const [takingBreak, setTakingBreak] = useState(false);
  const pauseAttemptIds = useRef(new Set<string>());
  const [resuming, setResuming] = useState(false);
  const [resumeError, setResumeError] = useState<{
    breakEnd: number;
    message: string;
  } | null>(null);

  const timers = current.data?.timers;
  const timerCount = timers?.length ?? 0;
  const onlyTimer = timerCount === 1 ? timers?.[0] : undefined;
  const itemTitle = onlyTimer?.moduleId
    ? onlyTimer.paperTitle || "Untitled paper"
    : onlyTimer?.taskTitle || "Untitled task";

  let longestRunningSeconds: number | null = null;
  let runningCount = 0;

  for (const timer of timers ?? []) {
    if (timer.isRunning) {
      runningCount += 1;
      longestRunningSeconds = Math.max(
        longestRunningSeconds ?? 0,
        timer.runningSeconds,
      );
    }
  }

  const active = isLoaded && settings.enabled && timerCount > 0;
  const now = useTicker(active);
  const stretchStart =
    longestRunningSeconds !== null && current.data
      ? current.data.receivedAt - longestRunningSeconds * 1000
      : null;

  const decision = decideBreak({
    now,
    settings,
    state,
    timerOpen: timerCount > 0,
    stretchStart,
  });
  const pausedTimerIds = state.pausedTimerIds.filter((id) =>
    timers?.some((timer) => timer.id === id && !timer.isRunning),
  );
  const breakEnd = state.breakEndsAt;
  const resumeErrorMessage =
    resumeError?.breakEnd === breakEnd ? resumeError.message : null;
  const showResumePrompt =
    active &&
    breakEnd !== null &&
    now >= breakEnd &&
    state.dismissedBreakEnd !== breakEnd &&
    (pausedTimerIds.length > 0 || resuming || resumeErrorMessage !== null);

  // Browsers only allow sound after a click or key press on the page.
  useEffect(() => {
    if (!settings.sound) return;
    const prime = () => primeChime();
    window.addEventListener("pointerdown", prime, { once: true });
    window.addEventListener("keydown", prime, { once: true });
    return () => {
      window.removeEventListener("pointerdown", prime);
      window.removeEventListener("keydown", prime);
    };
  }, [settings.sound]);

  useEffect(() => {
    if (!isLoaded || !settings.enabled || !current.data) return;
    const latest = decideBreak({
      now,
      settings,
      state,
      timerOpen: timerCount > 0,
      stretchStart,
    });
    const update = { ...(latest.update ?? {}) };

    // A successful resume can refresh the timer list before the others have
    // finished. Keep the prompt available for any timer that still failed.
    if (showResumePrompt && update.breakEndsAt === null) {
      delete update.breakEndsAt;
    }

    if (settings.sound) {
      if (latest.reminderDue && state.chimedFor !== latest.reminderAt) {
        playChime("reminder");
        update.chimedFor = latest.reminderAt;
      }
      if (latest.breakOver && state.chimedBreakEnd !== state.breakEndsAt) {
        playChime("break-over");
        update.chimedBreakEnd = state.breakEndsAt;
      }
    }

    // A notification is for when the app isn't in front: in another tab,
    // behind another app, or minimised. Otherwise the pop-up is enough.
    if (settings.notifications && appIsInBackground()) {
      if (latest.reminderDue && state.notifiedFor !== latest.reminderAt) {
        showNotification(
          REMINDER_TITLE,
          `You've been working for ${formatDuration(latest.workedMs / 1000)}. Step away for ${settings.breakMinutes} minutes.`,
          "rim-break",
          // The app plays its own chime, so keep the system one quiet.
          { silent: settings.sound, requireInteraction: true },
        );
        update.notifiedFor = latest.reminderAt;
      }
      if (latest.breakOver && state.notifiedBreakEnd !== state.breakEndsAt) {
        showNotification(
          BREAK_OVER_TITLE,
          timerCount === 1
  ? `Ready to get back to “${itemTitle}”?`
  : "Ready to get back to work?",
          "rim-break",
          { silent: settings.sound, requireInteraction: true },
        );
        update.notifiedBreakEnd = state.breakEndsAt;
      }
    }

    if (Object.keys(update).length > 0) setBreakState(update);
  }, [
    isLoaded,
    current.data,
    now,
    settings,
    state,
    stretchStart,
    timerCount,
    itemTitle,
    showResumePrompt,
  ]);

  const open =
  active && (decision.reminderDue || takingBreak || error !== null);
  useBreakTabTitle(showResumePrompt ? BREAK_OVER_TITLE : open ? REMINDER_TITLE : null);

  async function takeBreak() {
    if (takingBreak) return;

    setError(null);
    setTakingBreak(true);

    try {
      const running = (current.data?.timers ?? []).filter(
        (timer) => timer.isRunning,
      );

      const results = await Promise.allSettled(
        running.map((timer) => pause.mutateAsync(timer.id)),
      );

      for (const [index, result] of results.entries()) {
        if (result.status === "fulfilled") {
          pauseAttemptIds.current.add(running[index]!.id);
        }
      }

      const failed = results.filter(
        (result) => result.status === "rejected",
      ).length;

      if (failed > 0) {
        throw new Error(
          `Couldn't pause ${failed} ${
            failed === 1 ? "timer" : "timers"
          }. Other timers were paused. Try again to pause the remaining timers.`,
        );
      }

      const startedAt = Date.now();

      setBreakState({
        breakEndsAt: startedAt + settings.breakMinutes * 60_000,
        pausedTimerIds: [...pauseAttemptIds.current],
        dismissedBreakEnd: null,
        streakStart: null,
        snoozeUntil: null,
        notifiedBreakEnd: null,
        chimedBreakEnd: null,
      });
      pauseAttemptIds.current.clear();
    } catch (cause) {
      setError(
        cause instanceof Error && cause.message
          ? cause.message
          : "Couldn't pause the timers. Please try again.",
      );
    } finally {
      setTakingBreak(false);
    }
  }

  function snooze() {
    setError(null);
    pauseAttemptIds.current.clear();
    setBreakState({ snoozeUntil: Date.now() + SNOOZE_MS });
  }

  function dismissResumePrompt() {
    setResumeError(null);
    setBreakState({ dismissedBreakEnd: breakEnd });
  }

  async function resumeBreakTimers() {
    if (resuming || breakEnd === null) return;

    setResuming(true);
    setResumeError(null);
    try {
      const results = await Promise.allSettled(
        pausedTimerIds.map((id) => resume.mutateAsync(id)),
      );
      if (getBreakState().breakEndsAt !== breakEnd) return;

      const failedIds = pausedTimerIds.filter(
        (_, index) => results[index]?.status === "rejected",
      );
      if (failedIds.length > 0) {
        const failedTimers =
          failedIds.length === 1 ? "one timer" : `${failedIds.length} timers`;
        setBreakState({ pausedTimerIds: failedIds });
        setResumeError({
          breakEnd,
          message: `Couldn't resume ${failedTimers}. Please try again.`,
        });
      } else {
        setBreakState({ breakEndsAt: null });
      }
    } finally {
      setResuming(false);
    }
  }

  if (showResumePrompt) {
    return (
      <Dialog
        open
        onOpenChange={(next) => {
          if (!next && !resuming) dismissResumePrompt();
        }}
      >
        <BreakDialogContent>
          <DialogHeader>
            <DialogTitle>{BREAK_OVER_TITLE}</DialogTitle>
            <DialogDescription>
              {pausedTimerIds.length > 1
                ? "Your timers are still paused."
                : "Your timer is still paused."}
            </DialogDescription>
          </DialogHeader>
          {resumeErrorMessage ? (
            <p role="alert" className="text-sm text-destructive">
              {resumeErrorMessage}
            </p>
          ) : null}
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              onClick={dismissResumePrompt}
              disabled={resuming}
            >
              Not yet
            </Button>
            <Button
              type="button"
              onClick={() => void resumeBreakTimers()}
              disabled={resuming || pausedTimerIds.length === 0}
            >
              {resuming ? "Resuming…" : "Resume timer"}
            </Button>
          </DialogFooter>
        </BreakDialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !takingBreak) snooze();
      }}
    >
      <BreakDialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Coffee className="h-5 w-5 text-primary" />
            {REMINDER_TITLE}
          </DialogTitle>
          <DialogDescription>
            You&apos;ve been working for{" "}
            {formatDuration(decision.workedMs / 1000)}
            {onlyTimer ? (
              <> on “{itemTitle}”</>
            ) : (
              <> across {runningCount} running timers</>
            )}
            . Step away for {settings.breakMinutes} minutes: stand up,
            stretch, get some water or rest your eyes. {runningCount > 1
              ? "Your timers pause during the break. Select Resume when you’re back."
              : "Your timer pauses during the break. Select Resume when you’re back."}
          </DialogDescription>
        </DialogHeader>
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <DialogFooter className="gap-2 sm:gap-0">
          <Button type="button" variant="outline" onClick={snooze}>
            Snooze 10 minutes
          </Button>
          <Button
            type="button"
            onClick={() => void takeBreak()}
            disabled={takingBreak}
          >
            Take a {settings.breakMinutes}-minute break
          </Button>
        </DialogFooter>
      </BreakDialogContent>
    </Dialog>
  );
}
