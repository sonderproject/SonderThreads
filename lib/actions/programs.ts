"use server";

import { revalidatePath } from "next/cache";
import { query, queryOne } from "@/lib/db/client";
import { actorQuery } from "@/lib/db/scope";
import { assertCanWrite } from "@/lib/billing";
import { MAX_PROGRAMS, isProgramId, programScope, type Program, type ProgramScope } from "@/lib/programs";
import { toActionResult, type ActionResult } from "@/lib/validation";

/*
 * Programs & grants (lib/programs.ts). Writes go through actorQuery so the activity log names
 * who made each change (audit_client_change). The database also refuses any link across
 * organizations (person_programs_same_org, check_ins_program).
 */

async function member(): Promise<ProgramScope> {
  const scope = await programScope();
  if (!scope) throw new Error("Programs are part of Surfdesk for organizations.");
  await assertCanWrite();
  return scope;
}

async function manager(): Promise<ProgramScope> {
  const scope = await member();
  if (!scope.canManage) throw new Error("Only Admins and Managers can change the list of programs.");
  return scope;
}

function clean(text: string | null | undefined, what: string, required: boolean): string | null {
  const t = (text ?? "").trim().replace(/\s+/g, " ").slice(0, 80);
  if (!t && required) throw new Error(`Give the ${what} a name.`);
  return t || null;
}

function refresh() {
  revalidatePath("/settings/programs");
  revalidatePath("/impact");
  revalidatePath("/reports");
  revalidatePath("/people", "layout");
}

// ---- The list (Settings → Programs) ----

export async function addProgram(params: { name: string; label?: string | null }): Promise<ActionResult<Program>> {
  return toActionResult(async () => {
    const s = await manager();
    const name = clean(params.name, "program", true)!;
    const label = clean(params.label, "label", false);
    const info = await queryOne<{ n: number; dupe: boolean | null; pos: number }>(
      `select count(*) filter (where archived_at is null)::int as n,
              bool_or(archived_at is null and lower(name) = lower($2)) as dupe,
              coalesce(max(position), 0) + 1 as pos
         from programs where org_id = $1`,
      [s.orgId, name],
    );
    if (info?.dupe) throw new Error(`“${name}” is already on the list.`);
    if ((info?.n ?? 0) >= MAX_PROGRAMS) throw new Error(`You can have up to ${MAX_PROGRAMS} active programs. Archive one you no longer use.`);
    const [row] = await actorQuery<{ id: string }>(
      s.userId,
      `insert into programs (org_id, user_id, name, label, position) values ($1, $2, $3, $4, $5) returning id`,
      [s.orgId, s.userId, name, label, info?.pos ?? 1],
    );
    refresh();
    return { id: row.id, name, label, archived: false };
  });
}

export async function updateProgram(id: string, params: { name: string; label?: string | null }): Promise<ActionResult<null>> {
  return toActionResult(async () => {
    const s = await manager();
    if (!isProgramId(id)) throw new Error("That program isn't here anymore.");
    const name = clean(params.name, "program", true)!;
    const dupe = await queryOne(`select 1 from programs where org_id = $1 and id <> $2 and archived_at is null and lower(name) = lower($3)`, [s.orgId, id, name]);
    if (dupe) throw new Error(`“${name}” is already on the list.`);
    const rows = await actorQuery(s.userId, `update programs set name = $3, label = $4 where id = $1 and org_id = $2 returning id`, [
      id,
      s.orgId,
      name,
      clean(params.label, "label", false),
    ]);
    if (!rows.length) throw new Error("That program isn't here anymore.");
    refresh();
    return null;
  });
}

/** Archived programs stay in past reports and on past visits; they just can't be picked anymore. */
export async function setProgramArchived(id: string, archived: boolean): Promise<ActionResult<null>> {
  return toActionResult(async () => {
    const s = await manager();
    if (!isProgramId(id)) throw new Error("That program isn't here anymore.");
    if (!archived) {
      const p = await queryOne<{ name: string }>(`select name from programs where id = $1 and org_id = $2`, [id, s.orgId]);
      const clash = p && (await queryOne(`select 1 from programs where org_id = $1 and archived_at is null and lower(name) = lower($2)`, [s.orgId, p.name]));
      if (clash) throw new Error(`An active program is already called “${p!.name}”. Rename one first.`);
    }
    await actorQuery(s.userId, `update programs set archived_at = ${archived ? "now()" : "null"} where id = $1 and org_id = $2`, [id, s.orgId]);
    refresh();
    return null;
  });
}

// ---- Tags on people and visits ----

/**
 * Sets which programs a person is in. Admins and Managers can tag anyone in the organization;
 * Members tag the clients they own (the same rule as the database's "tag" policy).
 */
export async function setPersonPrograms(personId: string, programIds: string[]): Promise<ActionResult<null>> {
  return toActionResult(async () => {
    const s = await member();
    const person = await queryOne<{ user_id: string; org_id: string | null }>(
      `select user_id, org_id from people where id = $1 and deleted_at is null`,
      [isProgramId(personId) ? personId : null],
    );
    if (!person || person.org_id !== s.orgId) throw new Error("Programs are only for your organization's clients.");
    if (!s.canManage && person.user_id !== s.userId) throw new Error("Only Admins, Managers and the person's owner can change their programs.");
    const wanted = [...new Set(programIds.filter(isProgramId))].slice(0, MAX_PROGRAMS);
    const valid = wanted.length
      ? (await query<{ id: string }>(`select id from programs where org_id = $1 and archived_at is null and id = any($2::uuid[])`, [s.orgId, wanted])).map((r) => r.id)
      : [];
    if (valid.length !== wanted.length) throw new Error("One of those programs isn't available anymore.");
    // Archived programs a person was in stay (they're history); only active ones are changed here.
    await actorQuery(
      s.userId,
      `delete from person_programs pp using programs g
        where g.id = pp.program_id and g.archived_at is null and pp.person_id = $1 and not (pp.program_id = any($2::uuid[]))`,
      [personId, valid],
    );
    for (const programId of valid) {
      await actorQuery(
        s.userId,
        `insert into person_programs (person_id, program_id, org_id, user_id) values ($1, $2, $3, $4) on conflict (person_id, program_id) do nothing`,
        [personId, programId, s.orgId, s.userId],
      );
    }
    refresh();
    return null;
  });
}

/** Sets (or clears) the program on one visit / check-in the person can edit. */
export async function setCheckInProgram(checkInId: string, programId: string | null): Promise<ActionResult<null>> {
  return toActionResult(async () => {
    const s = await member();
    if (!isProgramId(checkInId)) throw new Error("That visit isn't here anymore.");
    if (programId !== null && !isProgramId(programId)) throw new Error("Pick a program from the list.");
    const c = await queryOne<{ user_id: string; org_id: string | null }>(`select user_id, org_id from check_ins where id = $1 and deleted_at is null`, [checkInId]);
    if (!c || c.org_id !== s.orgId) throw new Error("That visit isn't here anymore.");
    if (!s.canManage && c.user_id !== s.userId) throw new Error("Only the person who logged it (or an Admin or Manager) can change it.");
    await actorQuery(s.userId, `update check_ins set program_id = $2 where id = $1`, [checkInId, programId]);
    refresh();
    return null;
  });
}
