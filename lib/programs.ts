import { query, queryOne } from "@/lib/db/client";
import { requireUserId } from "@/lib/current-user";
import { getMembership } from "@/lib/org";

/**
 * Programs & grants (Nov 30, 2026). An organization's programs, grants or service lines
 * ("Programs / Grants" for nonprofits, "Programs / Service lines" for businesses; lib/terms.ts).
 * Admins and Managers create, rename and archive them (Settings → Programs); anyone in the
 * organization can see them. People can be in several; a visit can carry one (left empty, it
 * takes the person's program when they have exactly one: database trigger check_ins_program).
 * Business only: individuals have none. Reports filter and break down by program.
 */
export type Program = { id: string; name: string; label: string | null; archived: boolean };
export type ProgramScope = { userId: string; orgId: string; canManage: boolean };

export const MAX_PROGRAMS = 50;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isProgramId = (id: unknown): id is string => typeof id === "string" && UUID.test(id);

/** The signed-in person's organization and whether they manage programs, or null (individuals). */
export async function programScope(): Promise<ProgramScope | null> {
  const userId = await requireUserId();
  const m = await getMembership();
  if (!m?.active) return null;
  return { userId, orgId: m.orgId, canManage: m.role === "admin" || m.role === "supervisor" };
}

type Row = { id: string; name: string; label: string | null; archived_at: string | null };
const toProgram = (r: Row): Program => ({ id: r.id, name: r.name, label: r.label, archived: r.archived_at !== null });

export async function listPrograms(opts: { includeArchived?: boolean } = {}): Promise<Program[]> {
  const scope = await programScope();
  if (!scope) return [];
  const rows = await query<Row>(
    `select id, name, label, archived_at from programs
      where org_id = $1 ${opts.includeArchived ? "" : "and archived_at is null"}
      order by archived_at nulls first, position, lower(name)`,
    [scope.orgId],
  );
  return rows.map(toProgram);
}

/** One of the organization's programs (archived ones too, for reports), or null. */
export async function findProgram(id: string, orgId: string): Promise<Program | null> {
  if (!isProgramId(id)) return null;
  const r = await queryOne<Row>(`select id, name, label, archived_at from programs where id = $1 and org_id = $2`, [id, orgId]);
  return r ? toProgram(r) : null;
}

/** A person's programs (active ones), for their profile. */
export async function programsForPerson(personId: string): Promise<Program[]> {
  const scope = await programScope();
  if (!scope || !UUID.test(personId)) return [];
  const rows = await query<Row>(
    `select g.id, g.name, g.label, g.archived_at
       from person_programs pp join programs g on g.id = pp.program_id
      where pp.person_id = $1 and pp.org_id = $2 and g.archived_at is null
      order by g.position, lower(g.name)`,
    [personId, scope.orgId],
  );
  return rows.map(toProgram);
}
