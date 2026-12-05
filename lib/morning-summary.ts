/**
 * The morning summary's words (Dec 2, 2026). Plain module, tested in scripts/morning-summary.test.mts.
 * Sent every morning (owner's decision, Dec 5, 2026; quiet days used to send nothing): a quiet day says so and
 * names the next task coming up this week, if any. Appointments show a time only (their titles are often client
 * names); the top task shows its title, like the existing "Due:" reminders. Never includes notes.
 */
export type DayCounts = {
  appointments: number;
  first: { time: string } | null;
  dueToday: number;
  overdue: number;
  task: { title: string } | null;
  /** The next open task due after today (within a week), for quiet days. */
  next?: { title: string; day: string } | null;
};

export function morningSummary(d: DayCounts): { title: string; body: string } {
  if (!d.appointments && !d.dueToday && !d.overdue) {
    const next = d.next ? ` Next up: ${d.next.title.slice(0, 80)} on ${d.next.day}.` : " A clear day to get ahead.";
    return { title: "Your day", body: `Nothing due today.${next}` };
  }
  const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  const parts = [
    d.appointments ? plural(d.appointments, "appointment") : null,
    d.dueToday ? `${plural(d.dueToday, "task")} due` : null,
    d.overdue ? `${d.overdue} overdue` : null,
  ].filter(Boolean);
  const first = d.first ? ` First at ${d.first.time}.` : "";
  const top = d.task ? ` Top task: ${d.task.title.slice(0, 80)}.` : "";
  return { title: "Your day", body: `${parts.join(", ")}.${first}${top}` };
}
