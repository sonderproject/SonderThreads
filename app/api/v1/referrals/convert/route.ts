import { NextResponse } from "next/server";
import { queryOne } from "@/lib/db/client";
import { logEvent } from "@/lib/events";
import { orgPlan } from "@/lib/org-plan";
import { convertReferral, hashKey } from "@/lib/referrals-program";

export const runtime = "nodejs";

/**
 * Surfdesk Referrals conversion API (Business). An outside CRM (directly, or through Zapier or Make)
 * marks a referral's reward earned:
 *   POST /api/v1/referrals/convert
 *   Authorization: Bearer <API key from Referrals → CRM Sync>
 *   { "referral_id": "…" }  or  { "email": "…" }  or  { "phone": "…" }
 * Only that organization's referrals change. 60 calls per key per hour. The key is stored hashed.
 * Conversions made here don't send the outbound webhook back (no loops with the same CRM).
 */
const PER_HOUR = 60;

function json(status: number, body: unknown) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const auth = request.headers.get("authorization") ?? "";
  const key = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!/^sdk_[A-Za-z0-9_-]{20,80}$/.test(key)) return json(401, { error: "Missing or malformed API key." });
  const program = await queryOne<{ org_id: string }>(`select org_id from referral_programs where api_key_hash = $1`, [hashKey(key)]);
  if (!program) {
    await logEvent("referrals.api_bad_key", "Referral conversion API called with an unknown key", { level: "warn" }).catch(() => undefined);
    return json(401, { error: "Unknown API key." });
  }
  if ((await orgPlan(program.org_id)) !== "business") return json(402, { error: "The conversion API is part of Surfdesk Business." });

  // Rate limit per organization (counted in app_events, like other public limits).
  const recent = await queryOne<{ n: number }>(
    `select count(*)::int as n from app_events where kind = 'referrals.api_call' and meta->>'org' = $1 and created_at > now() - interval '1 hour'`,
    [program.org_id],
  );
  if ((recent?.n ?? 0) >= PER_HOUR) return json(429, { error: `Up to ${PER_HOUR} calls an hour.` });
  await logEvent("referrals.api_call", "Referral conversion API call", { meta: { org: program.org_id } }).catch(() => undefined);

  let body: Record<string, unknown>;
  try {
    const text = await request.text();
    if (text.length > 4096) return json(413, { error: "Body too large." });
    body = JSON.parse(text || "{}");
  } catch {
    return json(400, { error: "Send JSON: {\"referral_id\"}, {\"email\"} or {\"phone\"}." });
  }
  const str = (v: unknown) => (typeof v === "string" ? v.slice(0, 254) : null);
  const by = { referralId: str(body.referral_id), email: str(body.email), phone: str(body.phone) };
  if (!by.referralId && !by.email && !by.phone) return json(400, { error: "Send referral_id, email or phone." });

  const converted = await convertReferral(program.org_id, by);
  return json(200, { converted: converted.length, referral_ids: converted });
}
