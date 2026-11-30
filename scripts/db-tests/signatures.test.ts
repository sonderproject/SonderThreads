/**
 * Database test for smart forms' signature field (lib/forms-shared.ts, lib/forms-intake.ts).
 * Who can read a signed response, that retention wipes it, and where it shows up.
 * Runs against a THROWAWAY local Postgres only, never production:
 *   1. Start Postgres, create an empty database, run scripts/db-tests/supabase-stub.sql in it.
 *   2. POSTGRES_URL=postgresql://postgres@localhost:54329/st CRON_SECRET=test npx tsx --tsconfig tsconfig.json scripts/db-tests/signatures.test.ts
 */
import { query, queryOne } from "@/lib/db/client";
import { asUser } from "@/lib/db/as-user";
import { acceptSubmission, ipHashFor, purgeExpiredSubmissions, startStamp } from "@/lib/forms-intake";
import { buildOrgExport } from "@/lib/export/org-export";
import { cleanDefinition, signatureImageKey } from "@/lib/forms-shared";

let failures = 0;
const check = (name: string, ok: boolean, detail?: unknown) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : " " + JSON.stringify(detail)}`);
  if (!ok) failures++;
};
const u = (n: number) => `00000000-0000-0000-0000-0000000005${String(n).padStart(2, "0")}`;
const [ADMIN, MEMBER, OTHER] = [1, 2, 3].map(u);
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

const notified: string[] = [];
let ip = 0;
async function sign(code: string, formId: string, raw: Record<string, unknown>) {
  return acceptSubmission({
    code,
    raw,
    ipHash: ipHashFor(`10.1.0.${++ip}`),
    stamp: startStamp(formId, Date.now() - 20_000),
    honeypot: "",
    notifyFn: async (_userId, n) => {
      notified.push(`${n.title} ${n.body} ${n.href}`);
    },
  });
}

async function main() {
  await query(`select 1`); // builds the schema
  for (const [i, id] of [ADMIN, MEMBER, OTHER].entries()) await query(`insert into users (id, email, name) values ($1, $2, $3)`, [id, `s${i}@t.dev`, `Staff ${i}`]);
  const [org] = await query<{ id: string }>(`insert into organizations (name) values ('Harbor House') returning id`);
  const [other] = await query<{ id: string }>(`insert into organizations (name) values ('Elsewhere') returning id`);
  await query(`insert into memberships (org_id, user_id, role) values ($1, $2, 'admin'), ($1, $3, 'case_manager'), ($4, $5, 'admin')`, [org.id, ADMIN, MEMBER, other.id, OTHER]);
  // A card on file, so the no-card trial limits don't get in the way.
  await query(`insert into billing_accounts (org_id, plan, status, stripe_customer_id, stripe_subscription_id) values ($1, 'org', 'active', 'cus_s', 'sub_s')`, [org.id]);

  const fields = cleanDefinition([
    { id: "fname01", type: "short_text", label: "Full name", required: true, mapTo: "full_name" },
    { id: "sign001", type: "signature", label: "Signature", required: true },
  ]);
  const code = "signcode0001";
  const [form] = await query<{ id: string }>(
    `insert into forms (user_id, org_id, name, code, status, fields, settings) values ($1, $2, 'Waiver', $3, 'published', $4, $5) returning id`,
    [ADMIN, org.id, code, JSON.stringify(fields), JSON.stringify({ intake: "auto", retentionDays: 30 })],
  );

  const missing = await sign(code, form.id, { fname01: "Jane Doe" });
  check("a required signature can't be skipped", !missing.ok && missing.reason === "invalid" && Boolean(missing.errors?.sign001), missing);

  const res = await sign(code, form.id, { fname01: "Jane Doe", sign001: "Jane Doe", [signatureImageKey("sign001")]: PNG });
  check("a signed form is accepted", res.ok, res);
  const sub = await queryOne<{ id: string; answers: Record<string, { name: string; image: string; signedAt: string }>; person_id: string }>(
    `select id, answers, person_id from form_submissions where form_id = $1 and deleted_at is null`,
    [form.id],
  );
  const s = sub?.answers.sign001;
  check("the signature is stored with the response: name, drawing and server time", s?.name === "Jane Doe" && s?.image === PNG && Math.abs(Date.parse(s?.signedAt ?? "") - Date.now()) < 60_000, s);

  // Who can read it: the database only gives a response to its form's owner; nobody else, in or out of the organization.
  const asOther = await asUser(OTHER, (q) => q<{ answers: unknown }>(`select answers from form_submissions where id = $1`, [sub!.id]));
  check("another organization's admin can't read the signed response", asOther.length === 0, asOther);
  const asMember = await asUser(MEMBER, (q) => q<{ answers: unknown }>(`select answers from form_submissions where id = $1`, [sub!.id]));
  check("an unassigned Member can't read it through the API", asMember.length === 0, asMember);
  const asAdmin = await asUser(ADMIN, (q) => q<{ answers: unknown }>(`select answers from form_submissions where id = $1`, [sub!.id]));
  check("the form's owner can", asAdmin.length === 1);

  // Never in notifications; the profile's intake note names the signer and the time, never the drawing.
  check("notifications never include the signature", notified.length > 0 && notified.every((n) => !n.includes("Jane Doe") && !n.includes("base64")), notified);
  const note = await queryOne<{ content: string }>(`select content from notes where person_id = $1 and category = 'form'`, [sub!.person_id]);
  check("the intake note records who signed and when", Boolean(note?.content.includes("Signature: Signed by Jane Doe (drawn and typed) on")), note);
  check("…without the drawing", !note?.content.includes("base64"));

  // Admin "Export everything" carries it.
  const exported = await buildOrgExport(org.id);
  const row = exported.form_responses.find((r) => r.id === sub!.id) as { answers?: Record<string, { name: string; image: string }> } | undefined;
  check("Admin export includes the signature", row?.answers?.sign001?.name === "Jane Doe" && row?.answers?.sign001?.image === PNG, row);
  const otherExport = await buildOrgExport(other.id);
  check("another organization's export doesn't", !JSON.stringify(otherExport).includes("Jane Doe"));

  // Retention: once the form's retention period passes, the response (and its signature) is wiped.
  await query(`update form_submissions set created_at = now() - interval '31 days' where id = $1`, [sub!.id]);
  await purgeExpiredSubmissions();
  const after = await queryOne<{ answers: Record<string, unknown>; deleted_at: string | null }>(`select answers, deleted_at from form_submissions where id = $1`, [sub!.id]);
  check("retention purge wipes the signature", after?.deleted_at !== null && JSON.stringify(after?.answers) === "{}", after);
  check("…and it leaves the export", !JSON.stringify(await buildOrgExport(org.id)).includes(PNG));

  console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
  process.exit(failures ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
