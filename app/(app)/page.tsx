import Link from "next/link";
import { getTerms } from "@/lib/terms-server";
import { CommandBar } from "@/components/command/CommandBar";
import { QuickActions } from "@/components/command/QuickActions";
import { PersonCard } from "@/components/people/PersonCard";
import { NoteCard } from "@/components/notes/NoteCard";
import { TaskRow } from "@/components/tasks/TaskRow";
import { MiniCalendar } from "@/components/calendar/MiniCalendar";
import { SkyCard } from "@/components/home/SkyCard";
import { ImpactTeaser } from "@/components/impact/ImpactTeaser";
import { DayCleared } from "@/components/home/DayCleared";
import { WeekRecap } from "@/components/home/WeekRecap";
import { WelcomeChecklist } from "@/components/home/WelcomeChecklist";
import { FromLanding } from "@/components/home/FromLanding";
import { SampleData } from "@/components/home/SampleData";
import { hasSampleData } from "@/lib/actions/sample";
import { getWelcome } from "@/lib/onboarding";
import { getPendingInvites } from "@/lib/org";
import { PendingInvites } from "@/components/org/PendingInvites";
import { listPeople, getPeopleNeedingAttention } from "@/lib/actions/people";
import { listTasks } from "@/lib/actions/tasks";
import { listRecentNotes } from "@/lib/actions/notes";
import { getCalendarMonth } from "@/lib/actions/calendar";
import { buildWeeks } from "@/lib/calendar-utils";
import { getTimeZone } from "@/lib/timezone";
import { dateParts, dayKey } from "@/lib/tz";
import { StartMyDay } from "@/components/home/StartMyDay";
import { appointmentsToday, recentAutoLogged } from "@/lib/actions/day";
import { AutoLogAppointments } from "@/components/home/AutoLogAppointments";
import { HomeHeader } from "@/components/home/HomeHeader";
import { requireUserId } from "@/lib/current-user";
import { queryOne } from "@/lib/db/client";

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ invite?: string }> }) {
  const terms = await getTerms();
  const { invite: inviteError } = await searchParams;
  // "Today" and this month in the viewer's zone, not the server's (UTC on Vercel).
  const timeZone = await getTimeZone();
  const todayKey = dayKey(new Date(), timeZone);
  const { year, month } = dateParts(new Date(), timeZone);

  const [people, tasks, notes, needsAttention, { tasks: monthTasks, birthdays }, welcome, invites, sampleIn, apptsToday, autoLogged, me] = await Promise.all([
    listPeople(),
    listTasks(),
    listRecentNotes(6),
    getPeopleNeedingAttention(),
    getCalendarMonth(year, month, timeZone),
    getWelcome(),
    getPendingInvites(),
    hasSampleData(),
    appointmentsToday().catch(() => 0),
    recentAutoLogged().catch(() => []),
    requireUserId().then((id) => queryOne<{ name: string | null }>(`select name from users where id = $1`, [id])),
  ]);

  const peopleById = new Map(people.map((c) => [c.id, c]));
  const openTasks = tasks.filter((t) => !t.completed);
  const todayTasks = openTasks.filter((t) => t.due_at && dayKey(t.due_at, timeZone) <= todayKey);
  const recentPeople = people.filter((p) => !p.exited_on).slice(0, 5);
  const doneToday = tasks.filter((t) => t.completed && t.completed_at && dayKey(t.completed_at, timeZone) === todayKey).length;
  const overdueCount = openTasks.filter((t) => t.due_at && dayKey(t.due_at, timeZone) < todayKey).length;
  const birthdaysToday = people
    .filter((p) => !p.exited_on && birthdayMonthDay(p.birthday) === todayKey.slice(5, 10))
    .map((p) => ({ id: p.id, name: p.display_name }));

  const eventDays = new Set<number>();
  for (const task of monthTasks) {
    if (task.due_at) eventDays.add(dateParts(task.due_at, timeZone).day);
  }
  for (const b of birthdays) eventDays.add(b.day);
  const weeks = buildWeeks(year, month, todayKey);
  // New accounts (welcome checklist still open) get a short Home: command box, Today and the checklist.
  // Calendar and the reports teaser join once they're set up; empty sections never show.
  const starting = Boolean(welcome);

  return (
    <div className="space-y-8">
      <HomeHeader name={me?.name ?? null} appointments={apptsToday} due={todayTasks.length} />
      <PendingInvites invites={invites} error={inviteError} />
      <FromLanding />
      {welcome && <WelcomeChecklist steps={welcome} />}
      {/* The sample-data offer is on People and Team, not Home; Home shows just the "remove sample data" note when it is loaded. */}
      {sampleIn && <SampleData mode="loaded" />}
      <AutoLogAppointments />
      <StartMyDay appointments={apptsToday} overdue={overdueCount} birthdays={birthdaysToday} autoLogged={autoLogged} />
      {/* On phones the voice circle in the tab bar does this; the typed box stays on bigger screens. */}
      <section className="hidden sm:block">
        <CommandBar />
        <QuickActions people={people.filter((c) => !c.exited_on).slice(0, 10).map((c) => ({ id: c.id, display_name: c.display_name }))} />
      </section>

      {!starting && <WeekRecap />}

      {!starting && (
        <Section title="Calendar" href="/calendar">
          <div className="grid gap-3 sm:grid-cols-2">
            <MiniCalendar year={year} month={month} weeks={weeks} eventDays={eventDays} />
            <SkyCard />
          </div>
        </Section>
      )}


      <Section title="Today">
        {todayTasks.length === 0 ? (
          <DayCleared doneToday={doneToday} hasAnyTasks={tasks.length > 0} />
        ) : (
          <div className="divide-y divide-border-subtle card">
            {todayTasks.map((task) => (
              <TaskRow
                key={task.id}
                task={task}
                personName={task.person_id ? peopleById.get(task.person_id)?.display_name : null}
              />
            ))}
          </div>
        )}
      </Section>

      {needsAttention.length > 0 && (
        <Section title="Needs Attention">
          <div className="grid gap-2 sm:grid-cols-2">
            {needsAttention.map((person) => (
              <PersonCard key={person.id} person={person} />
            ))}
          </div>
        </Section>
      )}

      {!starting && (
        <Section title={`${terms.impact} · last 30 days`} href="/impact">
          <ImpactTeaser />
        </Section>
      )}

      {recentPeople.length > 0 && (
        <Section title="Recent People" href="/people">
          <div className="grid gap-2 sm:grid-cols-2">
            {recentPeople.map((person) => (
              <PersonCard key={person.id} person={person} />
            ))}
          </div>
        </Section>
      )}

      {notes.length > 0 && (
        <Section title="Recent Notes" href="/notes">
          <div className="grid gap-2 sm:grid-cols-2">
            {notes.map((note) => (
              <NoteCard
                key={note.id}
                note={note}
                personName={note.person_id ? peopleById.get(note.person_id)?.display_name : null}
              />
            ))}
          </div>
        </Section>
      )}
    </div>
  );
}

/** "MM-DD" of a birthday, whether the database returned it as text or as a Date. */
function birthdayMonthDay(b: unknown): string | null {
  if (!b) return null;
  if (b instanceof Date) {
    if (Number.isNaN(b.getTime())) return null;
    return `${String(b.getMonth() + 1).padStart(2, "0")}-${String(b.getDate()).padStart(2, "0")}`;
  }
  const m = String(b).match(/^\d{4}-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}` : null;
}

function Section({
  title,
  href,
  children,
}: {
  title: string;
  href?: string;
  children: React.ReactNode;
}) {
  return (
    <section>
      <div className="mb-2 flex items-center justify-between">
        <h2 className="section-label">{title}</h2>
        {href && (
          <Link href={href} className="text-xs text-text-muted hover:text-accent">
            view all
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}
