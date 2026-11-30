import { NextResponse } from "next/server";
import { csvCell } from "@/lib/csv";
import { query, queryOne } from "@/lib/db/client";
import { getSessionUser } from "@/lib/session";
import { orgPlan } from "@/lib/org-plan";
import { takeQuota } from "@/lib/usage";

/** Surfdesk Referrals → CSV (Admins, Business). Every friend referral with status and dates; written to the activity log. */
export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const m = await queryOne<{ org_id: string }>(`select org_id from memberships where user_id = $1 and active and role = 'admin'`, [user.id]);
  if (!m) return NextResponse.json({ error: "Only Admins can export referrals." }, { status: 403 });
  if ((await orgPlan(m.org_id)) !== "business") return NextResponse.json({ error: "Referral export is part of Surfdesk Business." }, { status: 402 });
  if (!(await takeQuota(user.id, "export"))) return NextResponse.json({ error: "Too many exports in a short time." }, { status: 429 });
  const rows = await query<Record<string, unknown>>(
    `select c.id, c.status, c.first_name, c.last_name, c.email, c.phone, c.note, c.source,
            coalesce(a.display_name, c.referrer_name) as referred_by, c.referrer_contact,
            c.created_at, c.accepted_at, c.reward_earned_at, c.reward_redeemed_at
       from customer_referrals c left join people a on a.id = c.advocate_person_id
      where c.org_id = $1 order by c.created_at desc`,
    [m.org_id],
  );
  await query(`insert into audit_log (org_id, actor_id, action, table_name, fields) values ($1, $2, 'export', 'customer_referrals', $3)`, [
    m.org_id,
    user.id,
    ["referrals"],
  ]).catch(() => undefined);
  const headers = ["id", "status", "first_name", "last_name", "email", "phone", "note", "source", "referred_by", "referrer_contact", "created_at", "accepted_at", "reward_earned_at", "reward_redeemed_at"];
  const csv = [headers.join(","), ...rows.map((r) => headers.map((h) => csvCell(r[h] instanceof Date ? (r[h] as Date).toISOString() : r[h])).join(","))].join("\n");
  return new NextResponse(csv, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="surfdesk-referrals-${new Date().toISOString().slice(0, 10)}.csv"` },
  });
}
