/**
 * Server-side Cloudflare Turnstile check for public pages that don't go through Supabase Auth
 * (Surfdesk Referrals). Needs TURNSTILE_SECRET_KEY in Vercel (the same widget's secret key that's
 * in Supabase Auth → Attack Protection). Returns null when it isn't configured: those pages then
 * rely on the bot trap, timing and rate limits, like smart forms.
 */
export async function verifyCaptcha(token: string | null | undefined, ip?: string): Promise<boolean | null> {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) return null;
  if (!token || token.length > 2048) return false;
  try {
    const body = new URLSearchParams({ secret, response: token });
    if (ip) body.set("remoteip", ip);
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body,
      signal: AbortSignal.timeout(5000),
    });
    const data = (await res.json()) as { success?: boolean };
    return Boolean(data.success);
  } catch {
    // Cloudflare unreachable: don't lock real people out; the other checks still run.
    return null;
  }
}

export const captchaConfigured = () => Boolean(process.env.TURNSTILE_SECRET_KEY && process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY);
