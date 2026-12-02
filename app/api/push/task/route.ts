import { NextResponse } from "next/server";
import { query, queryOne } from "@/lib/db/client";
import { readTaskToken } from "@/lib/push-task-token";
import { nextDueDate } from "@/lib/recurrence";
import type { Task } from "@/lib/types";

export const runtime = "nodejs";

/**
 * The morning summary's notification buttons (public/sw.js): "done" completes the task, "tomorrow" moves it
 * to tomorrow at the same time of day (9 AM if it had none). Authorized only by the signed token, which
 * names this one task and its owner (lib/push-task-token.ts). Works even while the app is locked.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { token?: string; action?: string } | null;
  const t = readTaskToken(body?.token ?? "");
  if (!t || (body?.action !== "done" && body?.action !== "tomorrow")) return NextResponse.json({ error: "invalid" }, { status: 400 });

  if (body.action === "done") {
    const task = await queryOne<Task>(
      `update tasks set completed = true, completed_at = now()
        where id = $1 and user_id = $2 and deleted_at is null and completed = false returning *`,
      [t.taskId, t.userId],
    );
    // A repeating task gets its next one, like checking it off in the app.
    if (task?.recurrence && !(await queryOne(`select 1 from tasks where user_id = $1 and recurs_from = $2 and deleted_at is null`, [t.userId, task.id]))) {
      await query(
        `insert into tasks (user_id, title, notes, person_id, list_id, due_at, recurrence, recurs_from) values ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [t.userId, task.title, task.notes, task.person_id, task.list_id, nextDueDate(task.due_at, task.recurrence).toISOString(), task.recurrence, task.id],
      );
    }
    return NextResponse.json({ ok: true });
  }

  await query(
    `update tasks t set due_at = ((((now() at time zone z.tz)::date + 1)
                                  + coalesce((t.due_at at time zone z.tz)::time, time '09:00')) at time zone z.tz)
       from (select coalesce(nullif(timezone, ''), 'UTC') as tz from users where id = $2) z
      where t.id = $1 and t.user_id = $2 and t.deleted_at is null and t.completed = false`,
    [t.taskId, t.userId],
  );
  return NextResponse.json({ ok: true });
}
