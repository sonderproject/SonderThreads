import { NextResponse, type NextRequest } from "next/server";
import { safeEqual } from "@/lib/auth";
import { query } from "@/lib/db/client";
import { unsubscribeToken } from "@/lib/lifecycle";
import { recordMarketingChoice } from "@/lib/marketing";

export const dynamic = "force-dynamic";

/**
 * Unsubscribe from welcome/tip emails (lib/lifecycle.ts). The link is signed per account, so it
 * works without signing in. Billing emails (trial ending, payment failed) still send.
 * GET only shows a button: email security scanners open every link, and must not unsubscribe
 * anyone. POST unsubscribes: the button, and mail apps' one-click unsubscribe (RFC 8058).
 */
function check(request: NextRequest): string | null {
  const u = request.nextUrl.searchParams.get("u") ?? "";
  const t = request.nextUrl.searchParams.get("t") ?? "";
  const expected = /^[0-9a-f-]{36}$/i.test(u) ? unsubscribeToken(u) : null;
  return expected && t && safeEqual(t, expected) ? u : null;
}

function page(body: string, status = 200) {
  return new NextResponse(
    `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Surfdesk</title>
<body style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;max-width:480px;margin:80px auto;padding:0 16px;color:#1d1d1b;background:#f6f4ef">
${body}<p><a href="/" style="color:#1c77b5">Go to Surfdesk</a></p></body>`,
    { status, headers: { "content-type": "text/html; charset=utf-8" } },
  );
}

const BAD = `<p style="font-size:16px;line-height:1.5">That link didn't work. Reply to any Surfdesk email and we'll take you off the list.</p>`;

export async function GET(request: NextRequest) {
  if (!check(request)) return page(BAD, 400);
  return page(`<p style="font-size:16px;line-height:1.5">Stop getting Surfdesk tips and offers? You'll still get emails about your account and billing.</p>
<form method="post"><button type="submit" style="background:#1c77b5;color:#fff;border:0;border-radius:999px;padding:10px 18px;font-size:15px;font-weight:600;cursor:pointer">Unsubscribe</button></form>`);
}

export async function POST(request: NextRequest) {
  const u = check(request);
  if (!u) return page(BAD, 400);
  // Also turns off marketing emails from Sonder Project (recorded as evidence, lib/marketing.ts).
  const row = await query<{ marketing_opt_in: boolean }>(`update users set email_tips_opt_out = true where id = $1 returning marketing_opt_in`, [u]);
  if (row[0]?.marketing_opt_in) await recordMarketingChoice(u, false, "unsubscribe");
  return page(`<p style="font-size:16px;line-height:1.5">You're unsubscribed from Surfdesk tips and offers. You'll still get emails about your account and billing.</p>`);
}
