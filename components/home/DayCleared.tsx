import { Sun } from "lucide-react";

/**
 * Shown where today's tasks were once the list is empty. It tells apart a day
 * that's been cleared (something finished today) from an account with nothing
 * set up yet, so the empty list reads as a win, not as nothing.
 */
export function DayCleared({ doneToday, hasAnyTasks }: { doneToday: number; hasAnyTasks: boolean }) {
  if (doneToday > 0) {
    return (
      <div className="cleared-mark card flex items-center gap-4 p-4">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border text-accent">
          <Sun className="h-[18px] w-[18px]" strokeWidth={1.5} aria-hidden />
        </span>
        <div>
          <p className="font-display text-lg text-text">Today is clear.</p>
          <p className="text-sm text-text-muted">
            {doneToday === 1 ? "1 task done." : `${doneToday} tasks done.`} Everything else can wait.
          </p>
        </div>
      </div>
    );
  }
  return (
    <div className="rounded-2xl border border-dashed border-border px-4 py-6 text-center text-sm text-text-muted">
      {hasAnyTasks ? "Nothing due today. A good day to get ahead." : "Your day is wide open. Type a task in the box above to get started."}
    </div>
  );
}
