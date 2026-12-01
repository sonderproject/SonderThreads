"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, CircleDollarSign, ClipboardCheck, Users } from "lucide-react";
import { getMetricsSafe } from "@/lib/actions/metrics";
import { addDays, type Metrics } from "@/lib/metrics-shared";
import { dayKey } from "@/lib/tz";
import { useTimeZone } from "@/components/TimeZoneProvider";
import { useTerms } from "@/components/TermsProvider";

/** Monday of the week that holds `day` ("YYYY-MM-DD"). */
export function weekStart(day: string): string {
  const dow = new Date(`${day}T12:00:00Z`).getUTCDay(); // 0 = Sunday
  return addDays(day, -((dow + 6) % 7));
}

/**
 * Home: what this week added up to so far, in one line of small wins.
 * Nonprofits see people served instead of money; hidden while the week is still empty.
 */
export function WeekRecap() {
  const timeZone = useTimeZone();
  const [m, setM] = useState<Metrics | null>(null);

  useEffect(() => {
    const today = dayKey(new Date(), timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone);
    getMetricsSafe(weekStart(today), today).then((r) => r.ok && setM(r.data));
  }, [timeZone]);

  return m ? <WeekRecapView m={m} /> : null;
}

/** The recap line itself, from a week's metrics. */
export function WeekRecapView({ m }: { m: Pick<Metrics, "kpis" | "services"> }) {
  const terms = useTerms();
  const cents = m.services.reduce((n, s) => n + s.valueCents, 0);
  const stats = [
    { n: m.kpis.tasksDone, label: m.kpis.tasksDone === 1 ? "task done" : "tasks done", Icon: CheckCircle2, money: false },
    { n: m.kpis.checkIns, label: m.kpis.checkIns === 1 ? terms.checkInLower : terms.checkInsLower, Icon: ClipboardCheck, money: false },
    terms.audience === "nonprofit"
      ? { n: m.kpis.peopleServed, label: m.kpis.peopleServed === 1 ? "person served" : "people served", Icon: Users, money: false }
      : { n: cents, label: "booked", Icon: CircleDollarSign, money: true },
  ].filter((s) => s.n > 0);
  if (!stats.length) return null;

  return (
    <section className="rise-in">
      <h2 className="section-label mb-2">This week so far</h2>
      <div className="card flex flex-wrap gap-x-8 gap-y-3 px-4 py-3">
        {stats.map(({ n, label, Icon, money }) => (
          <div key={label} className="leading-tight">
            <p className="font-display text-xl tabular-nums text-text">
              {money ? `$${Math.round(n / 100).toLocaleString()}` : n.toLocaleString()}
            </p>
            <p className="mt-0.5 flex items-center gap-1.5 text-xs text-text-muted">
              <Icon className="h-3.5 w-3.5 shrink-0 text-accent" strokeWidth={1.5} aria-hidden />
              {label}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}
