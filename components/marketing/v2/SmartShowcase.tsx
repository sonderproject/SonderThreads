/**
 * "It does the busywork for you": three live features drawn with sample data, for the homepage and the
 * audience pages. Selling points are what happens for the user, never the technology behind it (owner's
 * rule, Dec 1, 2026: no "AI" as a selling point). Every card is a live feature (CLAUDE.md: never show what
 * isn't live): notes that turn into reminders (lib/ai/note-insights.ts), what it learns from how you
 * write (lib/note-learning.ts), and appointments that log themselves (lib/auto-log.ts).
 */
import { CalendarCheck, Check, NotebookPen, Repeat2 } from "lucide-react";

export type ShowcaseAudience = "home" | "business" | "individual" | "nonprofit";

type Copy = { visit: string; cards: { title: string; body: string }[] };

const COPY: Record<ShowcaseAudience, Copy> = {
  home: {
    visit: "Meeting",
    cards: [
      { title: "Write a note. The reminders write themselves.", body: "Mention a time in a note and it's on your list for that day. Nothing to set up." },
      { title: "It learns how you work", body: "The phrases you use and the follow-ups you always set come back as one tap." },
      { title: "Appointments log themselves", body: "When a meeting with a client ends, it's on their record. Nothing to type." },
    ],
  },
  business: {
    visit: "Visit",
    cards: [
      { title: "Notes turn into next steps", body: "\"Coming back Thursday\" becomes a reminder for Thursday. No retyping, nothing forgotten." },
      { title: "Your usual, one tap away", body: "The follow-ups you always set and the phrases you always write, ready for each customer." },
      { title: "Visits and revenue fill themselves in", body: "Finished bookings become visits with the customer's usual service and price. Your numbers stay current." },
    ],
  },
  individual: {
    visit: "Meeting",
    cards: [
      { title: "Write it once. It remembers for you.", body: "Jot \"call the landlord Friday\" in a note and Friday's reminder is already there." },
      { title: "Gets quicker the more you use it", body: "The things you write often and the follow-ups you always set become one tap." },
      { title: "Meetings that log themselves", body: "When a meeting with a client ends, it's recorded for you. Just mark the ones that didn't happen." },
    ],
  },
  nonprofit: {
    visit: "Check-in",
    cards: [
      { title: "Case notes that catch the next step", body: "\"Coming back tomorrow\" becomes tomorrow's reminder, linked to the client. Nothing slips." },
      { title: "Every note remembers the story", body: "Their goal, the last note and open follow-ups, right where you write. Your own phrases, one tap." },
      { title: "Appointments become check-ins", body: "Finished appointments are recorded for you, so your impact numbers stay complete." },
    ],
  },
};

const card = "card flex flex-col gap-4 p-5";
const demo = "rounded-xl border border-border-subtle bg-bg p-3 text-xs";

export function SmartShowcase({ audience }: { audience: ShowcaseAudience }) {
  const c = COPY[audience];
  const icons = [NotebookPen, Repeat2, CalendarCheck];
  return (
    <div className="grid gap-3 md:grid-cols-3">
      {c.cards.map((item, i) => {
        const Icon = icons[i];
        return (
          <div key={item.title} className={card}>
            <div aria-hidden className={demo}>
              {i === 0 && <NoteDemo />}
              {i === 1 && <LearnDemo />}
              {i === 2 && <LogDemo visit={c.visit} prices={audience === "business" || audience === "individual"} />}
            </div>
            <div className="space-y-1.5">
              <p className="flex items-center gap-2 font-medium text-text">
                <Icon className="h-4 w-4 shrink-0 text-accent" strokeWidth={1.5} aria-hidden /> {item.title}
              </p>
              <p className="text-sm leading-relaxed text-text-muted">{item.body}</p>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** A quick note, then the two reminders it created. */
function NoteDemo() {
  return (
    <div className="space-y-2">
      <p className="rounded-lg bg-bg-raised p-2 text-text">Coming back tomorrow. Getting a new phone.</p>
      {["Jordan coming in · Tomorrow 9 AM", "Get Jordan's new number · Tomorrow"].map((t) => (
        <p key={t} className="flex items-center gap-2 text-text">
          <span className="flex h-4 w-4 items-center justify-center rounded-full bg-accent-soft text-accent">
            <Check className="h-3 w-3" strokeWidth={2} />
          </span>
          {t}
        </p>
      ))}
    </div>
  );
}

/** The user's own phrases and their usual follow-up, as one-tap chips. */
function LearnDemo() {
  return (
    <div className="space-y-2">
      <p className="text-text-muted">You often write</p>
      <div className="flex flex-wrap gap-1.5">
        {["Discussed next steps", "Reviewed the plan together"].map((t) => (
          <span key={t} className="rounded-full border border-accent/40 bg-accent-soft px-2 py-0.5 text-accent">+ {t}</span>
        ))}
      </div>
      <p className="text-text-muted">Your usual follow-up</p>
      <span className="inline-block rounded-full border border-accent/40 bg-accent-soft px-2 py-0.5 text-accent">+ Check in with Jordan · in 14 days</span>
    </div>
  );
}

/** "Logged for you": a finished appointment, recorded with service and price. */
function LogDemo({ visit, prices }: { visit: string; prices: boolean }) {
  return (
    <div className="space-y-2">
      <p className="text-text-muted">Logged for you</p>
      {[
        { who: "Sam Rivera", what: prices ? `${visit} · $60` : visit, when: "10:00 AM" },
        { who: "Priya Shah", what: prices ? `${visit} · $45` : visit, when: "1:30 PM" },
      ].map((r) => (
        <div key={r.who} className="flex items-center justify-between gap-2 rounded-lg bg-bg-raised p-2">
          <span className="min-w-0 leading-tight">
            <span className="block text-text">{r.who}</span>
            <span className="block text-text-muted">{r.what} · {r.when}</span>
          </span>
          <span className="shrink-0 rounded-full border border-border px-2 py-0.5 text-text-muted">No-show</span>
        </div>
      ))}
    </div>
  );
}
