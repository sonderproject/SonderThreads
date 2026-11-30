import { query } from "@/lib/db/client";
import type { ExitKind } from "@/lib/exit-kinds";
import { asUser, type UserQuery } from "@/lib/db/as-user";
import { ETHNICITIES, GENDERS, INCOME_LEVELS, NOT_RECORDED } from "@/lib/demographics";

/**
 * Metrics for the Impact page and its exports. Plain server module (not
 * "use server"): callers pass a trusted user id (from requireUserId()). All
 * days are calendar days in the viewer's time zone; ranges are inclusive
 * "YYYY-MM-DD".
 *
 * Scope "me" counts the user's own records. Scope "org" counts the
 * organization's client records and runs as the user through asUser(), so the
 * database's access rules decide what's included: never anyone's personal
 * records (they have no org_id), never another organization's.
 */

import {
  addDays,
  HEATMAP_BLOCKS,
  WEEKDAY_NAMES,
  bucketFor,
  daysBetween,
  toUtc,
  type Bucket,
  type Kpis,
  type ExtraTotals,
  type Metrics,
  type Point,
  type FollowThrough,
  type MetricsScope,
  type ReachPoint,
} from "@/lib/metrics-shared";

export type { Bucket, Kpis, Metrics, Point };
export { normalizeRange } from "@/lib/metrics-shared";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MAX_REASONS = 8;

/** Start of the bucket containing `day` (weeks start Monday, like Postgres date_trunc). */
function bucketStart(day: string, bucket: Bucket): string {
  if (bucket === "day") return day;
  if (bucket === "month") return `${day.slice(0, 7)}-01`;
  const dow = (new Date(toUtc(day)).getUTCDay() + 6) % 7; // Mon = 0
  return addDays(day, -dow);
}

function bucketLabel(key: string, bucket: Bucket): string {
  const [y, m, d] = key.split("-").map(Number);
  if (bucket === "month") return `${MONTHS[m - 1]} ${y}`;
  return `${MONTHS[m - 1]} ${d}`;
}

/** Every bucket from `from` to `to`, so quiet days still show as zero. */
function bucketKeys(from: string, to: string, bucket: Bucket): string[] {
  const keys: string[] = [];
  let k = bucketStart(from, bucket);
  while (k <= to) {
    keys.push(k);
    if (bucket === "day") k = addDays(k, 1);
    else if (bucket === "week") k = addDays(k, 7);
    else {
      const [y, m] = k.split("-").map(Number);
      k = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
    }
  }
  return keys;
}

/**
 * When someone became a client, for "new clients" counts: their "client since"
 * date if known, else the day they were added. Clients brought in by a
 * spreadsheet import with no "client since" date have none (null): they were
 * existing clients, so they never count as new. $2 is the time zone.
 */
const INTAKE_DATE = `coalesce(client_since, case when import_batch is null then (created_at at time zone $2)::date end)`;
const INTAKE_DATE_P = `coalesce(p.client_since, case when p.import_batch is null then (p.created_at at time zone $2)::date end)`;

type Run = <T>(text: string, params?: unknown[]) => Promise<T[]>;

/**
 * Programs & grants filter (lib/programs.ts). The id is checked to be a UUID before it's written into
 * the SQL, so it's never anything but hex and dashes. Visits count when tagged with the program;
 * people, notes, tasks, outcomes and exits count when the person is in the program.
 */
type Prog = { visit: (alias: string) => string; person: (col: string) => string; on: boolean };
const PROGRAM_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function programFilter(programId: string | null | undefined): Prog {
  if (!programId || !PROGRAM_ID.test(programId)) return { visit: () => "", person: () => "", on: false };
  return {
    on: true,
    visit: (alias) => ` and ${alias ? `${alias}.` : ""}program_id = '${programId}'`,
    person: (col) => ` and exists (select 1 from person_programs pp where pp.person_id = ${col} and pp.program_id = '${programId}')`,
  };
}
/** The column that scopes a query: the owner for "me", the organization for "org". */
type Col = "user_id" | "org_id";

async function kpisFor(run: Run, counts: Run, col: Col, scopeId: string, tz: string, from: string, to: string, g: Prog): Promise<Kpis> {
  const [row] = await run<Record<keyof Kpis, number>>(
    `select
       (select count(*) from check_ins c join people p on p.id = c.person_id
         where c.${col} = $1 and c.deleted_at is null${g.visit("c")}
           and (c.checked_in_at at time zone $2)::date between $3::date and $4::date)::int as "checkIns",
       (select count(distinct c.person_id) from check_ins c join people p on p.id = c.person_id
         where c.${col} = $1 and c.deleted_at is null${g.visit("c")}
           and (c.checked_in_at at time zone $2)::date between $3::date and $4::date)::int as "peopleServed",
       (select count(*) from people where ${col} = $1${g.person("people.id")}
           and ${INTAKE_DATE} between $3::date and $4::date)::int as "newPeople",
       (select count(*) from notes where ${col} = $1 and deleted_at is null${g.person("notes.person_id")}
           and (created_at at time zone $2)::date between $3::date and $4::date)::int as "notes"`,
    [scopeId, tz, from, to],
  );
  // Tasks are private to each member: the organization's report counts them, never reads them.
  const [tasks] = await counts<{ n: number }>(
    `select count(*)::int as n from tasks where ${col} = $1 and deleted_at is null${g.person("tasks.person_id")} and completed and completed_at is not null
        and (completed_at at time zone $2)::date between $3::date and $4::date`,
    [scopeId, tz, from, to],
  );
  return { ...row, tasksDone: tasks?.n ?? 0 } as Kpis;
}

/** Services, value, referrals and bookings for a period (counts only). */
async function extraFor(run: Run, counts: Run, col: Col, scopeId: string, tz: string, from: string, to: string, g: Prog): Promise<ExtraTotals> {
  const [svc] = await run<{ n: number; value: number; paid: number; unpaid: number }>(
    `select count(*) filter (where service_id is not null)::int as n, coalesce(sum(amount_cents), 0)::int as value,
            coalesce(sum(coalesce(paid_cents, amount_cents)) filter (where payment_status = 'paid'), 0)::int as paid,
            coalesce(sum(amount_cents) filter (where payment_status in ('unpaid', 'link_sent')), 0)::int as unpaid
       from check_ins where ${col} = $1 and deleted_at is null${g.visit("")}
        and (checked_in_at at time zone $2)::date between $3::date and $4::date`,
    [scopeId, tz, from, to],
  );
  // Referrals and bookings are server-only tables: counted here, never read row by row.
  // Referrals and bookings aren't tagged with programs: left out of a single program's report.
  const [refs] =
    col === "org_id" && !g.on
      ? await counts<{ n: number }>(
          `select count(*)::int as n from referrals where org_id = $1 and (created_at at time zone $2)::date between $3::date and $4::date`,
          [scopeId, tz, from, to],
        )
      : [null];
  const [book] = g.on ? [{ n: 0 }] : await counts<{ n: number }>(
    col === "org_id"
      ? `select count(*)::int as n from bookings b join memberships m on m.user_id = b.user_id and m.org_id = $1
          where b.canceled_at is null and (b.starts_at at time zone $2)::date between $3::date and $4::date`
      : `select count(*)::int as n from bookings b where b.user_id = $1 and b.canceled_at is null
          and (b.starts_at at time zone $2)::date between $3::date and $4::date`,
    [scopeId, tz, from, to],
  );
  return {
    servicesProvided: svc?.n ?? 0,
    valueCents: svc?.value ?? 0,
    referrals: refs ? refs.n : null,
    bookings: book?.n ?? 0,
    paidCents: svc?.paid ?? 0,
    unpaidCents: svc?.unpaid ?? 0,
  };
}

export async function computeMetrics(
  userId: string,
  tz: string,
  from: string,
  to: string,
  org: { id: string; name: string } | null = null,
  opts: { programId?: string | null } = {},
): Promise<Metrics> {
  // A program filter only applies to an organization's report (programs are a Business feature).
  const g = programFilter(org ? opts.programId : null);
  // Task totals for an organization come from a plain server query: members' tasks are private, so the
  // database never shows them to admins; the report only ever gets counts. Callers check the viewer may see org reports.
  if (org) return asUser(userId, (q: UserQuery) => compute(q as Run, query as Run, "org_id", org.id, tz, from, to, "org", org.name, g));
  return compute(query as Run, query as Run, "user_id", userId, tz, from, to, "me", null, g);
}

function byKind(rows: { kind: ExitKind; n: number; prev: number }[], key: "n" | "prev"): Record<ExitKind, number> {
  const out: Record<ExitKind, number> = { positive: 0, neutral: 0, unplanned: 0 };
  for (const r of rows) out[r.kind] += r[key];
  return out;
}

async function compute(
  run: Run,
  counts: Run,
  col: Col,
  scopeId: string,
  tz: string,
  from: string,
  to: string,
  scope: MetricsScope,
  orgName: string | null,
  g: Prog,
): Promise<Metrics> {
  const length = daysBetween(from, to);
  const prevTo = addDays(from, -1);
  const prevFrom = addDays(prevTo, -(length - 1));
  const bucket = bucketFor(from, to);
  const range = [scopeId, tz, from, to];
  // Clients deleted later still count in the periods they were served, so past reports never change.
  const inRange = `${col} = $1`;

  const [extra, prevExtra, allTimeRows, monthRows] = await Promise.all([
    extraFor(run, counts, col, scopeId, tz, from, to, g),
    extraFor(run, counts, col, scopeId, tz, prevFrom, prevTo, g),
    run<{ people: number; checkins: number; outcomes: number; value: number }>(
      `select (select count(distinct c.person_id) from check_ins c where c.${col} = $1 and c.deleted_at is null${g.visit("c")})::int as people,
              (select count(*) from check_ins c where c.${col} = $1 and c.deleted_at is null${g.visit("c")})::int as checkins,
              (select count(*) from person_outcomes po where po.${col} = $1 and po.deleted_at is null${g.person("po.person_id")})::int as outcomes,
              (select coalesce(sum(c.amount_cents), 0) from check_ins c where c.${col} = $1 and c.deleted_at is null${g.visit("c")})::int as value
        where $2::text is not null`,
      [scopeId, tz],
    ),
    // Month by month (calendar months the period touches, clipped to the period).
    run<{ k: string; served: number; checkins: number; value: number; added: number; outcomes: number }>(
      `with months as (
         select to_char(m, 'YYYY-MM-DD') as k, greatest(m::date, $3::date) as f, least((m + interval '1 month - 1 day')::date, $4::date) as t
           from generate_series(date_trunc('month', $3::date), date_trunc('month', $4::date), interval '1 month') m)
       select k,
              (select count(distinct c.person_id) from check_ins c where c.${col} = $1 and c.deleted_at is null${g.visit("c")}
                 and (c.checked_in_at at time zone $2)::date between f and t)::int as served,
              (select count(*) from check_ins c where c.${col} = $1 and c.deleted_at is null${g.visit("c")}
                 and (c.checked_in_at at time zone $2)::date between f and t)::int as checkins,
              (select coalesce(sum(c.amount_cents), 0) from check_ins c where c.${col} = $1 and c.deleted_at is null${g.visit("c")}
                 and (c.checked_in_at at time zone $2)::date between f and t)::int as value,
              (select count(*) from people where ${col} = $1${g.person("people.id")} and ${INTAKE_DATE} between f and t)::int as added,
              (select count(*) from person_outcomes po where po.${col} = $1 and po.deleted_at is null${g.person("po.person_id")} and po.achieved_on between f and t)::int as outcomes
         from months order by k limit 60`,
      range,
    ),
  ]);

  const [sinceRows, kpis, prev, checkInRows, newPeopleRows, reasonRows, weekdayRows, visitorRows, demoRows, reachRows, heatRows, followRows, serviceRows, outcomeRows, outcomeTotals] = await Promise.all([
    run<{ d: string | null }>(
      `select to_char(min(c.checked_in_at at time zone $2), 'YYYY-MM-DD') as d from check_ins c where c.${col} = $1 and c.deleted_at is null${g.visit("c")}`,
      [scopeId, tz],
    ),
    kpisFor(run, counts, col, scopeId, tz, from, to, g),
    kpisFor(run, counts, col, scopeId, tz, prevFrom, prevTo, g),
    run<{ k: string; n: number }>(
      `select to_char(date_trunc($5, c.checked_in_at at time zone $2), 'YYYY-MM-DD') as k, count(*)::int as n
         from check_ins c join people p on p.id = c.person_id
        where c.${col} = $1 and c.deleted_at is null${g.visit("c")}
          and (c.checked_in_at at time zone $2)::date between $3::date and $4::date
        group by 1`,
      [...range, bucket],
    ),
    run<{ k: string; n: number }>(
      `select to_char(date_trunc($5, ${INTAKE_DATE}), 'YYYY-MM-DD') as k, count(*)::int as n
         from people where ${inRange}${g.person("people.id")} and ${INTAKE_DATE} between $3::date and $4::date
        group by 1`,
      [...range, bucket],
    ),
    run<{ label: string; n: number }>(
      `select coalesce(min(nullif(trim(c.reason), '')), 'No reason given') as label, count(*)::int as n
         from check_ins c join people p on p.id = c.person_id
        where c.${col} = $1 and c.deleted_at is null${g.visit("c")}
          and (c.checked_in_at at time zone $2)::date between $3::date and $4::date
        group by lower(coalesce(nullif(trim(c.reason), ''), ''))
        order by n desc, label`,
      range,
    ),
    run<{ d: number; n: number }>(
      `select extract(isodow from c.checked_in_at at time zone $2)::int as d, count(*)::int as n
         from check_ins c join people p on p.id = c.person_id
        where c.${col} = $1 and c.deleted_at is null${g.visit("c")}
          and (c.checked_in_at at time zone $2)::date between $3::date and $4::date
        group by 1`,
      range,
    ),
    run<{ id: string; label: string; n: number }>(
      `select p.id, p.display_name as label, count(*)::int as n
         from check_ins c join people p on p.id = c.person_id and p.deleted_at is null
        where c.${col} = $1 and c.deleted_at is null${g.visit("c")}
          and (c.checked_in_at at time zone $2)::date between $3::date and $4::date
        group by p.id, p.display_name
        order by n desc, p.display_name
        limit 10`,
      range,
    ),
    run<{ ethnicity: string | null; income_level: string | null; gender: string | null }>(
      `select p.ethnicity, p.income_level, p.gender
         from people p
        where p.${col} = $1${g.person("p.id")}
          and exists (select 1 from check_ins c
                       where c.person_id = p.id and c.${col} = $1 and c.deleted_at is null${g.visit("c")}
                         and (c.checked_in_at at time zone $2)::date between $3::date and $4::date)`,
      range,
    ),
    // Each person served per bucket, and whether it was a first visit: their first check-in ever, by someone
    // added during this range (clients added earlier, or with an earlier "client since" date, aren't new).
    run<{ k: string; first: number; returning: number }>(
      `with firsts as (
         select c.person_id, min(c.checked_in_at) as f from check_ins c
          where c.${col} = $1 and c.deleted_at is null${g.visit("c")} group by c.person_id)
       select k, count(*) filter (where is_first)::int as first, count(*) filter (where not is_first)::int as returning
         from (
           select distinct to_char(date_trunc($5, c.checked_in_at at time zone $2), 'YYYY-MM-DD') as k, c.person_id,
                  date_trunc($5, f.f at time zone $2) = date_trunc($5, c.checked_in_at at time zone $2)
                    and coalesce(${INTAKE_DATE_P} >= $3::date, false) as is_first
             from check_ins c join people p on p.id = c.person_id
             join firsts f on f.person_id = c.person_id
            where c.${col} = $1 and c.deleted_at is null${g.visit("c")}
              and (c.checked_in_at at time zone $2)::date between $3::date and $4::date
         ) x group by k`,
      [...range, bucket],
    ),
    run<{ d: number; b: number; n: number }>(
      `select extract(isodow from c.checked_in_at at time zone $2)::int as d,
              (extract(hour from c.checked_in_at at time zone $2)::int / 2) as b, count(*)::int as n
         from check_ins c join people p on p.id = c.person_id
        where c.${col} = $1 and c.deleted_at is null${g.visit("c")}
          and (c.checked_in_at at time zone $2)::date between $3::date and $4::date
        group by 1, 2`,
      range,
    ),
    counts<FollowThrough>(
      `select count(*)::int as due,
              count(*) filter (where completed and (completed_at at time zone $2)::date <= (due_at at time zone $2)::date)::int as "onTime",
              count(*) filter (where completed and (completed_at at time zone $2)::date > (due_at at time zone $2)::date)::int as late,
              count(*) filter (where not completed)::int as open
         from tasks
        where ${col} = $1 and deleted_at is null${g.person("tasks.person_id")} and due_at is not null
          and (due_at at time zone $2)::date between $3::date and $4::date`,
      range,
    ),
    // Per service: uses this period and last, people, value, and its most common weekday and 2-hour block.
    run<{ id: string; name: string; n: number; prev: number; people: number; value: number; dow: number | null; block: number | null }>(
      `select s.id, s.name,
              count(*) filter (where d between $3::date and $4::date)::int as n,
              count(*) filter (where d between $5::date and $6::date)::int as prev,
              count(distinct c.person_id) filter (where d between $3::date and $4::date)::int as people,
              coalesce(sum(c.amount_cents) filter (where d between $3::date and $4::date), 0)::int as value,
              mode() within group (order by extract(isodow from local)::int) filter (where d between $3::date and $4::date) as dow,
              mode() within group (order by extract(hour from local)::int / 2) filter (where d between $3::date and $4::date) as block
         from (select c.*, c.checked_in_at at time zone $2 as local, (c.checked_in_at at time zone $2)::date as d from check_ins c) c
         join services s on s.id = c.service_id
        where c.${col} = $1 and c.deleted_at is null${g.visit("c")} and c.d between $5::date and $4::date
        group by s.id, s.name
        order by n desc, prev desc, s.name`,
      [...range, prevFrom, prevTo],
    ),
    // Outcomes: people who reached each one, this period and last (each person once per outcome).
    // achieved_on is already a local date, so no time zone conversion.
    run<{ name: string; people: number; prev: number }>(
      `select o.name,
              count(distinct po.person_id) filter (where po.achieved_on between $3::date and $4::date)::int as people,
              count(distinct po.person_id) filter (where po.achieved_on between $5::date and $6::date)::int as prev
         from person_outcomes po join outcomes o on o.id = po.outcome_id
        where po.${col} = $1 and po.deleted_at is null${g.person("po.person_id")} and po.achieved_on between $5::date and $4::date
          and $2::text is not null -- the time zone isn't needed here, but every query gets the same parameters
        group by o.id, o.name
        order by people desc, prev desc, o.name`,
      [...range, prevFrom, prevTo],
    ),
    run<{ now: number; prev: number }>(
      `select count(distinct person_id) filter (where achieved_on between $3::date and $4::date)::int as now,
              count(distinct person_id) filter (where achieved_on between $5::date and $6::date)::int as prev
         from person_outcomes
        where ${col} = $1 and deleted_at is null${g.person("person_outcomes.person_id")} and achieved_on between $5::date and $4::date
          and $2::text is not null`,
      [...range, prevFrom, prevTo],
    ),
  ]);

  // By program (organization reports, all programs): visits, people served and value per program this period,
  // and people in each program now. Archived programs show while they still have numbers. Untagged visits last.
  const programRows =
    col === "org_id" && !g.on
      ? await run<{ id: string | null; name: string | null; label: string | null; archived: boolean; visits: number; served: number; value: number; members: number }>(
          `with v as (
             select c.program_id, count(*)::int as visits, count(distinct c.person_id)::int as served, coalesce(sum(c.amount_cents), 0)::int as value
               from check_ins c
              where c.org_id = $1 and c.deleted_at is null and (c.checked_in_at at time zone $2)::date between $3::date and $4::date
              group by c.program_id)
           select g.id, g.name, g.label, g.archived_at is not null as archived,
                  coalesce(v.visits, 0) as visits, coalesce(v.served, 0) as served, coalesce(v.value, 0) as value,
                  (select count(*) from person_programs pp join people p on p.id = pp.person_id and p.deleted_at is null and p.exited_on is null
                    where pp.program_id = g.id)::int as members
             from programs g left join v on v.program_id = g.id
            where g.org_id = $1 and (g.archived_at is null or coalesce(v.visits, 0) > 0)
           union all
           select null, null, null, false, v.visits, v.served, v.value, 0 from v where v.program_id is null
           order by 1 nulls last`,
          range,
        )
      : [];

  // Exits: each exit once, by reason and by the group it had when recorded (exited_on is a local date).
  const exitRows = await run<{ name: string; kind: ExitKind; n: number; prev: number }>(
    `select r.name, pe.kind,
            count(*) filter (where pe.exited_on between $3::date and $4::date)::int as n,
            count(*) filter (where pe.exited_on between $5::date and $6::date)::int as prev
       from person_exits pe join exit_reasons r on r.id = pe.reason_id
      where pe.${col} = $1 and pe.deleted_at is null${g.person("pe.person_id")} and pe.exited_on between $5::date and $4::date
        and $2::text is not null
      group by r.id, r.name, pe.kind
      order by n desc, prev desc, r.name`,
    [...range, prevFrom, prevTo],
  );

  // Every category in the standard order (zeros included) so exports are complete tables.
  const tally = (values: (string | null)[], categories: readonly string[]): Point[] => {
    const counts = new Map<string, number>();
    for (const v of values) {
      const k = v && categories.includes(v) ? v : NOT_RECORDED;
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    return [...categories, NOT_RECORDED].map((c) => ({ key: c, label: c, value: counts.get(c) ?? 0 }));
  };

  const series = (rows: { k: string; n: number }[]): Point[] => {
    const byKey = new Map(rows.map((r) => [r.k, r.n]));
    return bucketKeys(from, to, bucket).map((key) => ({ key, label: bucketLabel(key, bucket), value: byKey.get(key) ?? 0 }));
  };

  // Top reasons, the rest folded into "Other" so the chart stays readable.
  const reasons: Point[] = reasonRows.slice(0, MAX_REASONS).map((r) => ({ key: r.label, label: r.label, value: r.n }));
  const rest = reasonRows.slice(MAX_REASONS).reduce((s, r) => s + r.n, 0);
  if (rest > 0) reasons.push({ key: "__other", label: "Other", value: rest });

  const byDow = new Map(weekdayRows.map((r) => [r.d, r.n]));

  const reach = (rows: { k: string; first: number; returning: number }[]): ReachPoint[] => {
    const byKey = new Map(rows.map((r) => [r.k, r]));
    return bucketKeys(from, to, bucket).map((key) => ({
      key,
      label: bucketLabel(key, bucket),
      first: byKey.get(key)?.first ?? 0,
      returning: byKey.get(key)?.returning ?? 0,
    }));
  };
  const heatmap = Array.from({ length: 7 }, () => Array(12).fill(0) as number[]);
  for (const r of heatRows) heatmap[r.d - 1][r.b] = r.n;

  return {
    from,
    to,
    prevFrom,
    prevTo,
    bucket,
    kpis,
    prev,
    checkInsOverTime: series(checkInRows),
    newPeopleOverTime: series(newPeopleRows),
    byReason: reasons,
    byWeekday: WEEKDAYS.map((label, i) => ({ key: String(i + 1), label, value: byDow.get(i + 1) ?? 0 })),
    topVisitors: visitorRows.map((r) => ({ key: r.id, personId: r.id, label: r.label, value: r.n })),
    byEthnicity: tally(demoRows.map((r) => r.ethnicity), ETHNICITIES),
    byIncome: tally(demoRows.map((r) => r.income_level), INCOME_LEVELS),
    byGender: tally(demoRows.map((r) => r.gender), GENDERS),
    scope,
    orgName,
    reach: reach(reachRows),
    heatmap,
    followThrough: followRows[0] ?? { due: 0, onTime: 0, late: 0, open: 0 },
    trackingSince: sinceRows[0]?.d ?? null,
    services: serviceRows.map((r) => ({
      id: r.id,
      name: r.name,
      count: r.n,
      prevCount: r.prev,
      people: r.people,
      valueCents: r.value,
      busiestDay: r.dow ? WEEKDAY_NAMES[r.dow - 1] : null,
      busiestTime: r.block === null ? null : HEATMAP_BLOCKS[r.block],
    })),
    outcomes: outcomeRows.filter((r) => r.people > 0 || r.prev > 0).map((r) => ({ name: r.name, people: r.people, prevPeople: r.prev })),
    exits: exitRows.filter((r) => r.n > 0 || r.prev > 0).map((r) => ({ name: r.name, kind: r.kind, count: r.n, prevCount: r.prev })),
    exitKinds: byKind(exitRows, "n"),
    prevExitKinds: byKind(exitRows, "prev"),
    programs: programRows.some((r) => r.id)
      ? programRows.map((r) => ({
          id: r.id,
          name: r.name ?? "No program",
          label: r.label,
          archived: r.archived,
          checkIns: r.visits,
          people: r.served,
          valueCents: r.value,
          members: r.members,
        }))
      : [],
    programFiltered: g.on,
    outcomePeople: outcomeTotals[0]?.now ?? 0,
    prevOutcomePeople: outcomeTotals[0]?.prev ?? 0,
    extra,
    prevExtra,
    allTime: {
      since: sinceRows[0]?.d ?? null,
      people: allTimeRows[0]?.people ?? 0,
      checkIns: allTimeRows[0]?.checkins ?? 0,
      outcomes: allTimeRows[0]?.outcomes ?? 0,
      valueCents: allTimeRows[0]?.value ?? 0,
    },
    monthly: monthRows.map((r) => ({
      key: r.k,
      label: bucketLabel(r.k, "month"),
      peopleServed: r.served,
      checkIns: r.checkins,
      newPeople: r.added,
      outcomes: r.outcomes,
      valueCents: r.value,
    })),
  };
}

