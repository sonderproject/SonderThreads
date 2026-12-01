"use client";

import { Cake, CalendarDays } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { markAutoLoggedNoShow, moveOverdueTasks, type AutoLogged } from "@/lib/actions/day";
import { WriteUp } from "@/components/people/WriteUp";
import { useTerms } from "@/components/TermsProvider";

const chip = "rounded-full border border-border px-3 py-1 text-sm text-text hover:bg-bg-hover disabled:opacity-50";

/**
 * Home: "Start my day" (Nov 30, 2026). Today at a glance with one-tap fixes: appointments today,
 * overdue tasks (move them all at once), birthdays, and the visits it logged by itself from finished
 * appointments (Dec 1, 2026), each with a "No-show" undo and a quick note.
 * Shows only what needs attention; hidden when there's nothing.
 */
export function StartMyDay({
  appointments,
  overdue,
  birthdays,
  autoLogged,
}: {
  appointments: number;
  overdue: number;
  birthdays: { id: string; name: string }[];
  autoLogged: AutoLogged[];
}) {
  const router = useRouter();
  const terms = useTerms();
  const [busy, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const [answered, setAnswered] = useState<Set<string>>(new Set());
  const [note, setNote] = useState<{ personId: string; name: string; checkInId: string } | null>(null);
  const open = autoLogged.filter((p) => !answered.has(`${p.source}:${p.sourceId}:${p.personId}`));
  if (!appointments && !overdue && !birthdays.length && !open.length && !msg && !note) return null;

  const hour = new Date().getHours();
  const hello = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";

  function move(to: "today" | "tomorrow" | "next_week") {
    start(async () => {
      const r = await moveOverdueTasks(to);
      setMsg(r.ok ? `Moved ${r.data.moved} ${r.data.moved === 1 ? "task" : "tasks"}.` : r.error);
      router.refresh();
    });
  }

  function noShow(p: AutoLogged) {
    start(async () => {
      const r = await markAutoLoggedNoShow({ source: p.source, sourceId: p.sourceId, personId: p.personId });
      if (!r.ok) return setMsg(r.error);
      setAnswered((s) => new Set(s).add(`${p.source}:${p.sourceId}:${p.personId}`));
      setMsg(r.data.message);
      router.refresh();
    });
  }

  const money = (cents: number | null) => (cents ? ` · $${(cents / 100).toLocaleString(undefined, { maximumFractionDigits: 2 })}` : "");

  const when = (iso: string) =>
    new Date(iso).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" });

  return (
    <section className="card space-y-3 p-4" aria-label="Start my day">
      <h2 className="text-base font-semibold text-text">
        {/* Phones already greet you in the Home header. */}
        <span className="sm:hidden">On deck</span>
        <span className="hidden sm:inline">{hello}. Here&apos;s what&apos;s on deck.</span>
      </h2>
      <ul className="space-y-2.5 text-sm text-text">
        {appointments > 0 && (
          <li className="flex flex-wrap items-center justify-between gap-2">
            <span>
              <CalendarDays className="mr-1.5 inline h-4 w-4 -translate-y-px text-accent" strokeWidth={1.5} aria-hidden />{appointments} {appointments === 1 ? "appointment" : "appointments"} today
            </span>
            <Link href="/calendar" className="text-accent hover:underline">
              See calendar
            </Link>
          </li>
        )}
        {overdue > 0 && (
          <li className="flex flex-wrap items-center justify-between gap-2">
            <span>
              ⏰ {overdue} overdue {overdue === 1 ? "task" : "tasks"}. Move {overdue === 1 ? "it" : "them all"} to:
            </span>
            <span className="flex flex-wrap gap-1.5">
              <button type="button" disabled={busy} onClick={() => move("today")} className={chip}>
                Today
              </button>
              <button type="button" disabled={busy} onClick={() => move("tomorrow")} className={chip}>
                Tomorrow
              </button>
              <button type="button" disabled={busy} onClick={() => move("next_week")} className={chip}>
                Next week
              </button>
            </span>
          </li>
        )}
        {birthdays.length > 0 && (
          <li>
            <Cake className="mr-1.5 inline h-4 w-4 -translate-y-px text-accent" strokeWidth={1.5} aria-hidden />Birthday today:{" "}
            {birthdays.map((b, i) => (
              <span key={b.id}>
                {i > 0 && ", "}
                <Link href={`/people/${b.id}`} className="text-accent hover:underline">
                  {b.name}
                </Link>
              </span>
            ))}
          </li>
        )}
      </ul>

      {open.length > 0 && (
        <div className="space-y-2 border-t border-border-subtle pt-3">
          <p className="text-sm font-semibold text-text">Logged for you</p>
          <ul className="space-y-2">
            {open.map((p) => (
              <li key={`${p.source}:${p.sourceId}:${p.personId}`} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="min-w-0">
                  <Link href={`/people/${p.personId}`} className="font-medium text-text hover:text-accent">
                    {p.personName}
                  </Link>
                  <span className="text-text-muted">
                    {" "}
                    · {p.reason ?? terms.checkIn}{money(p.amountCents)} · {when(p.startsAt)}
                  </span>
                </span>
                <span className="flex flex-wrap gap-1.5">
                  <button type="button" disabled={busy} onClick={() => setNote({ personId: p.personId, name: p.personName, checkInId: p.checkInId })} className={chip}>
                    Add a note
                  </button>
                  <button type="button" disabled={busy} onClick={() => noShow(p)} className={chip} title={`Remove this ${terms.checkInLower} and add a reschedule task`}>
                    No-show
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {msg && (
        <p role="status" className="text-sm text-accent">
          {msg}
        </p>
      )}
      {note && <WriteUp open onClose={() => setNote(null)} personId={note.personId} personName={note.name} checkInId={note.checkInId} />}
    </section>
  );
}
