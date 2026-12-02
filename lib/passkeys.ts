/**
 * Passkeys (Dec 2, 2026): sign in with Face ID, Touch ID, Windows Hello or a fingerprint. Off until the owner
 * turns passkeys on in Supabase (Authentication → Passkeys: RP ID thesurfdesk.app, display name Surfdesk,
 * origin https://thesurfdesk.app) and sets PASSKEYS=on in Vercel. While off, every passkey button is hidden.
 */
export function passkeysEnabled(): boolean {
  return process.env.PASSKEYS === "on";
}

/** The session id inside a Supabase access token (we only read our own, just-issued token). */
export function sessionIdOf(accessToken: string): string | null {
  try {
    const payload = JSON.parse(Buffer.from(accessToken.split(".")[1] ?? "", "base64url").toString("utf8")) as { session_id?: string };
    return typeof payload.session_id === "string" && /^[0-9a-f-]{36}$/i.test(payload.session_id) ? payload.session_id : null;
  } catch {
    return null;
  }
}
