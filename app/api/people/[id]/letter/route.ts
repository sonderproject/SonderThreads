import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";
import { query, queryOne } from "@/lib/db/client";
import { mineOrOrg } from "@/lib/db/scope";
import { takeQuota } from "@/lib/usage";
import { getTerms } from "@/lib/terms-server";
import { getTimeZone } from "@/lib/timezone";
import { buildLetter, defaultKind, type LetterFacts, type LetterKind } from "@/lib/client-letter-shared";
import { renderClientLetter } from "@/lib/export/client-letter";

// pdfkit needs Node APIs (fs, streams).
export const runtime = "nodejs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const str = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() ? v.trim().replace(/\s+/g, " ").slice(0, max) : null);

/** "March 3, 2026" in the given time zone. */
function longDate(d: Date | string, tz: string): string {
  return new Date(d).toLocaleDateString("en-US", { timeZone: tz, month: "long", day: "numeric", year: "numeric" });
}
/** A `date` column (local-midnight Date or "YYYY-MM-DD") as "March 3, 2026". */
function dayDate(d: Date | string): string {
  const s = d instanceof Date ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` : String(d).slice(0, 10);
  return new Date(`${s}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" });
}

/**
 * A client letter as a PDF (components/people/ClientLetter.tsx). Anyone who can see the client may
 * make one (owner's decision, Nov 30, 2026); each letter for an organization's client is written to
 * the activity log. Only enrollment facts go in: never notes or case details. Details come in the
 * POST body, never the URL.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!(await takeQuota(user.id, "export"))) {
    return NextResponse.json({ error: "You've made a lot of downloads just now. Try again in a little while." }, { status: 429 });
  }
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;

  const person = await queryOne<{
    id: string; display_name: string; first_name: string; org_id: string | null; created_at: Date; birthday: Date | string | null; goal: string | null; exited_on: Date | string | null;
  }>(
    `select id, display_name, first_name, org_id, created_at, birthday, goal, exited_on from people where id = $2 and deleted_at is null and ${mineOrOrg("$1")}`,
    [user.id, id],
  );
  if (!person) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const [org, me, programs, visits, reached, exit, terms, tz] = await Promise.all([
    person.org_id
      ? queryOne<{ name: string; address: string | null; phone: string | null; email: string | null; website: string | null; logo: Buffer | null }>(
          `select name, address, phone, email, website, logo from organizations where id = $1`,
          [person.org_id],
        )
      : Promise.resolve(null),
    queryOne<{ name: string | null; email: string; phone: string | null; job_title: string | null }>(`select name, email, phone, job_title from users where id = $1`, [user.id]),
    query<{ name: string }>(
      `select g.name from person_programs pp join programs g on g.id = pp.program_id where pp.person_id = $1 and g.archived_at is null order by g.name`,
      [person.id],
    ),
    queryOne<{ n: number; first: Date | null; last: Date | null }>(
      `select count(*)::int as n, min(checked_in_at) as first, max(checked_in_at) as last from check_ins where person_id = $1 and deleted_at is null`,
      [person.id],
    ),
    query<{ name: string; achieved_on: Date | string }>(
      `select o.name, po.achieved_on from person_outcomes po join outcomes o on o.id = po.outcome_id
        where po.person_id = $1 and po.deleted_at is null order by po.achieved_on`,
      [person.id],
    ),
    person.exited_on
      ? queryOne<{ exited_on: Date | string; kind: "positive" | "neutral" | "unplanned"; reason: string }>(
          `select e.exited_on, e.kind, r.name as reason from person_exits e join exit_reasons r on r.id = e.reason_id
            where e.person_id = $1 and e.reopened_at is null order by e.exited_on desc limit 1`,
          [person.id],
        )
      : Promise.resolve(null),
    getTerms(),
    getTimeZone(),
  ]);

  const orgName = org?.name ?? me?.name ?? "Our organization";
  const enrolled = visits?.first && new Date(visits.first) < new Date(person.created_at) ? visits.first : person.created_at;
  const facts: LetterFacts = {
    fullName: person.display_name,
    firstName: person.first_name || person.display_name.split(" ")[0],
    orgName,
    enrolledOn: longDate(enrolled, tz),
    programs: programs.map((p) => p.name),
    goal: str(body.goal, 200) ?? person.goal,
    reached: reached.map((r) => ({ name: r.name, on: dayDate(r.achieved_on) })),
    visits: visits?.n ?? 0,
    lastVisit: visits?.last ? longDate(visits.last, tz) : null,
    exit: exit ? { on: dayDate(exit.exited_on), reason: exit.reason, kind: exit.kind } : null,
    visitWord: terms.checkInLower,
    visitsWord: terms.checkInsLower,
  };
  const kind: LetterKind = body.kind === "enrollment" || body.kind === "summary" ? body.kind : defaultKind(facts);
  const letter = buildLetter(kind, facts, {
    to: str(body.to, 120) ?? "To whom it may concern",
    dob: body.dob === true && person.birthday ? dayDate(person.birthday) : null,
    extra: str(body.extra, 600),
  });
  const signer = {
    name: str(body.signerName, 80) ?? me?.name ?? me?.email ?? "",
    title: str(body.signerTitle, 80),
    program: str(body.signerProgram, 120),
    email: str(body.signerEmail, 254),
    phone: str(body.signerPhone, 40),
  };

  const pdf = await renderClientLetter({
    org: { name: orgName, address: org?.address ?? null, phone: org?.phone ?? null, email: org?.email ?? null, website: org?.website ?? null, logo: org?.logo ?? null },
    dateLabel: longDate(new Date(), tz),
    title: kind === "enrollment" ? "Enrollment verification" : "Program summary",
    body: letter,
    signer,
  });

  // Remember the signer's title for next time; log the letter for the organization.
  await Promise.all([
    signer.title !== (me?.job_title ?? null) ? query(`update users set job_title = $2 where id = $1`, [user.id, signer.title]).catch(() => undefined) : null,
    person.org_id
      ? query(
          `insert into audit_log (org_id, actor_id, action, table_name, record_id, person_id, fields) values ($1, $2, 'export', 'people', $3, $3, $4)`,
          [person.org_id, user.id, person.id, [kind === "enrollment" ? "enrollment letter" : "program summary letter"]],
        ).catch(() => undefined)
      : null,
  ]);

  const safe = person.display_name.normalize("NFKD").replace(/[^A-Za-z0-9 .'-]/g, "").trim() || "client";
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${kind === "enrollment" ? "Enrollment letter" : "Program summary"} - ${safe}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
