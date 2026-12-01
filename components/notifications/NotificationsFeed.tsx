"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { TaskRow } from "@/components/tasks/TaskRow";
import { PersonCard } from "@/components/people/PersonCard";
import { EmptyState } from "@/components/ui/EmptyState";
import {
  acceptSuggestion,
  acceptSuggestions,
  dismissAllSuggestions,
  dismissNotification,
  markNotificationsRead,
  undoTaskFromNote,
  type AppNotification,
  type UpcomingBirthday,
} from "@/lib/actions/notifications";
import type { Person, Task } from "@/lib/types";
import { useTimeZone } from "@/components/TimeZoneProvider";
import { startOfDayIn } from "@/lib/tz";
import { InviteRsvpButtons } from "@/components/calendar/InviteRsvpButtons";
import { formatDue } from "@/lib/format-due";

const DAY = 86_400_000;

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

function timeAgo(iso: string): string {
  const minutes = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

/** "MM-DD" → "Today", "Tomorrow", or "Fri, Oct 10" for the next occurrence. */
function birthdayLabel(monthDay: string, today: number, timeZone?: string): { label: string; sort: number } {
  const [m, d] = monthDay.split("-").map(Number);
  // Midnight of that month/day in the viewer's zone (noon UTC picks the right calendar date).
  const midnight = (year: number) =>
    timeZone ? startOfDayIn(new Date(Date.UTC(year, m - 1, d, 12)), timeZone) : new Date(year, m - 1, d).getTime();
  const thisYear = timeZone ? Number(new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric" }).format(today)) : new Date(today).getFullYear();
  let date = midnight(thisYear);
  if (date < today - DAY) date = midnight(thisYear + 1);
  const diff = Math.round((date - today) / DAY);
  const label =
    diff === 0
      ? "Today"
      : diff === 1
        ? "Tomorrow"
        : diff === -1
          ? "Yesterday"
          : new Date(date).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", timeZone });
  return { label, sort: date };
}

export function NotificationsFeed({
  notifications,
  tasks,
  birthdays,
  needsAttention,
  personNames,
}: {
  notifications: AppNotification[];
  tasks: Task[];
  birthdays: UpcomingBirthday[];
  needsAttention: Person[];
  personNames: Record<string, string>;
}) {
  const timeZone = useTimeZone();
  const router = useRouter();
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [, startTransition] = useTransition();

  // Opening the page counts as reading everything on it; refresh so the bell clears.
  useEffect(() => {
    if (notifications.some((n) => !n.read_at)) {
      markNotificationsRead().then(() => router.refresh());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Midnight in the viewer's zone, so the server (UTC) groups tasks the same as the browser.
  const today = timeZone ? startOfDayIn(new Date(), timeZone) : startOfDay(new Date());
  const overdue = tasks.filter((t) => new Date(t.due_at!).getTime() < today);
  const dueToday = tasks.filter((t) => {
    const at = new Date(t.due_at!).getTime();
    return at >= today && at < today + DAY;
  });
  const comingUp = tasks.filter((t) => {
    const at = new Date(t.due_at!).getTime();
    return at >= today + DAY && at < today + 3 * DAY;
  });
  const shown = notifications.filter((n) => !hidden.has(n.id));
  const suggestions = shown.filter((n) => n.type === "task_suggestion");
  const visible = shown.filter((n) => n.type !== "task_suggestion");
  const upcomingBirthdays = birthdays
    .map((b) => ({ ...b, ...birthdayLabel(b.month_day, today, timeZone) }))
    .filter((b) => b.sort >= today - DAY && b.sort <= today + 7 * DAY)
    .sort((a, b) => a.sort - b.sort);

  function act(id: string, fn: () => Promise<void>) {
    setHidden((h) => new Set(h).add(id));
    startTransition(async () => {
      await fn();
      router.refresh();
    });
  }

  function actAll(fn: () => Promise<void>) {
    setHidden((h) => new Set([...h, ...suggestions.map((n) => n.id)]));
    startTransition(async () => {
      await fn();
      router.refresh();
    });
  }

  const nothing =
    !suggestions.length &&
    !visible.length && !tasks.length && !upcomingBirthdays.length && !needsAttention.length;

  return (
    <div className="space-y-8">
      {nothing && <EmptyState message="You're all caught up. We'll let you know when something needs you." />}

      {suggestions.length > 0 && (
        <Section
          title="Suggested tasks"
          action={
            suggestions.length > 1 && (
              <div className="flex gap-3 text-xs">
                <button onClick={() => actAll(() => acceptSuggestions())} className="-my-2 py-2 text-text-muted hover:text-accent">
                  Add all
                </button>
                <button onClick={() => actAll(dismissAllSuggestions)} className="-my-2 py-2 text-text-muted hover:text-danger">
                  Dismiss all
                </button>
              </div>
            )
          }
        >
          <div className="divide-y divide-border-subtle card">
            {suggestions.map((n) => (
              <div key={n.id} className={`flex items-start gap-3 px-3 py-3 ${n.read_at ? "" : "flag-new"}`}>
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-text">{n.title}</p>
                  <p className="mt-0.5 tabular-nums text-[11px] text-text-faint">
                    {[
                      n.person_id && personNames[n.person_id],
                      n.payload?.dueAt && formatDue(n.payload.dueAt, timeZone),
                      timeAgo(n.created_at),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                    {n.note_id && (
                      <>
                        {" · "}
                        <Link href={`/notes/${n.note_id}`} className="hover:text-accent">
                          from note
                        </Link>
                      </>
                    )}
                  </p>
                </div>
                <div className="flex shrink-0 gap-1">
                  <button
                    onClick={() => act(n.id, () => acceptSuggestion(n.id))}
                    aria-label={`Add task: ${n.title}`}
                    className="flex h-9 items-center rounded-full border border-accent/50 px-3 text-xs font-medium text-accent hover:bg-accent/10"
                  >
                    ✓ Add
                  </button>
                  <button
                    onClick={() => act(n.id, () => dismissNotification(n.id))}
                    aria-label={`Dismiss suggestion: ${n.title}`}
                    className="flex h-9 w-9 items-center justify-center rounded text-text-muted hover:bg-bg-hover hover:text-danger"
                  >
                    ✕
                  </button>
                </div>
              </div>
            ))}
          </div>
        </Section>
      )}

      {overdue.length > 0 && (
        <TaskGroup title="Overdue" titleClassName="text-urgent" tasks={overdue} personNames={personNames} />
      )}
      {dueToday.length > 0 && <TaskGroup title="Due today" tasks={dueToday} personNames={personNames} />}

      {visible.length > 0 && (
        <Section title="Activity">
          <div className="divide-y divide-border-subtle card">
            {visible.map((n) => (
              <div key={n.id} className="flex items-start gap-3 px-3 py-3">
                <span
                  className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.read_at ? "bg-transparent" : "bg-new"}`}
                  aria-hidden
                />
                <div className="min-w-0 flex-1">
                  {n.href ? (
                    <Link href={n.href} className="text-sm text-text hover:text-accent">
                      {n.title}
                    </Link>
                  ) : (
                    <p className="text-sm text-text">{n.title}</p>
                  )}
                  <p className="mt-0.5 tabular-nums text-[11px] text-text-faint">
                    {[
                      n.body,
                      n.person_id && personNames[n.person_id],
                      timeAgo(n.created_at),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                    {n.note_id && (
                      <>
                        {" · "}
                        <Link href={`/notes/${n.note_id}`} className="hover:text-accent">
                          view note
                        </Link>
                      </>
                    )}
                  </p>
                  {n.calendar_invite_id && n.calendar_rsvp && <div className="mt-2">
                    <InviteRsvpButtons id={n.calendar_invite_id} value={n.calendar_rsvp} />
                  </div>}
                </div>
                <div className="flex shrink-0 gap-1">
                  {n.type === "task_from_note" && n.task_id && (
                    <button
                      onClick={() => act(n.id, () => undoTaskFromNote(n.id))}
                      className="rounded px-2 py-1 text-xs text-text-muted hover:bg-bg-hover hover:text-danger"
                    >
                      Undo
                    </button>
                  )}
                  <button
                    onClick={() => act(n.id, () => dismissNotification(n.id))}
                    className="rounded px-2 py-1 text-xs text-text-muted hover:bg-bg-hover hover:text-text"
                  >
                    {n.type === "task_from_note" ? "Keep" : "Dismiss"}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </Section>
      )}

      {comingUp.length > 0 && <TaskGroup title="Coming up" tasks={comingUp} personNames={personNames} />}

      {upcomingBirthdays.length > 0 && (
        <Section title="Birthdays">
          <div className="divide-y divide-border-subtle card">
            {upcomingBirthdays.map((b) => (
              <Link
                key={b.id}
                href={`/people/${b.id}`}
                className="flex items-center justify-between px-3 py-3 text-sm text-text hover:bg-bg-hover"
              >
                {b.display_name}
                <span className="tabular-nums text-xs text-text-faint">{b.label}</span>
              </Link>
            ))}
          </div>
        </Section>
      )}

      {needsAttention.length > 0 && (
        <Section title="Needs attention">
          <div className="grid gap-2 sm:grid-cols-2">
            {needsAttention.map((p) => (
              <PersonCard key={p.id} person={p} />
            ))}
          </div>
        </Section>
      )}
    </div>
  );
}

function TaskGroup({
  title,
  titleClassName,
  tasks,
  personNames,
}: {
  title: string;
  titleClassName?: string;
  tasks: Task[];
  personNames: Record<string, string>;
}) {
  return (
    <Section title={title} titleClassName={titleClassName}>
      <div className="divide-y divide-border-subtle card">
        {tasks.map((t) => (
          <TaskRow key={t.id} task={t} personName={t.person_id ? personNames[t.person_id] : null} />
        ))}
      </div>
    </Section>
  );
}

function Section({
  title,
  titleClassName = "text-text-faint",
  action,
  children,
}: {
  title: string;
  titleClassName?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className={`section-label ${titleClassName}`}>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}
