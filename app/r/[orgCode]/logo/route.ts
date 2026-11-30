import { NextResponse } from "next/server";
import { queryOne } from "@/lib/db/client";
import { ORG_CODE_RE } from "@/lib/referrals-program";

/** The organization's logo on its public friend-referral page (only while the program is on). */
export async function GET(_req: Request, { params }: { params: Promise<{ orgCode: string }> }) {
  const { orgCode } = await params;
  if (!ORG_CODE_RE.test(orgCode)) return new NextResponse(null, { status: 404 });
  const row = await queryOne<{ logo: Buffer | null; logo_type: string | null }>(
    `select o.logo, o.logo_type from referral_programs g join organizations o on o.id = g.org_id
      where g.org_code = $1 and g.enabled and o.suspended_at is null`,
    [orgCode],
  );
  if (!row?.logo || !row.logo_type) return new NextResponse(null, { status: 404 });
  return new NextResponse(new Uint8Array(row.logo), {
    headers: { "Content-Type": row.logo_type, "Cache-Control": "public, max-age=300", "X-Content-Type-Options": "nosniff" },
  });
}
