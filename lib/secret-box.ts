import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * Seals small secrets we must keep but never show (calendar refresh tokens,
 * Apple app-specific passwords) with AES-256-GCM. The key is
 * CALENDAR_TOKEN_KEY in Vercel: 32 random bytes, base64. Losing or changing
 * it only means people connect their calendars again.
 */

const VERSION = "v1";

function key(): Buffer | null {
  const raw = process.env.CALENDAR_TOKEN_KEY?.trim();
  if (!raw) return null;
  const buf = Buffer.from(raw, "base64");
  return buf.length === 32 ? buf : null;
}

export function secretBoxReady(): boolean {
  return key() !== null;
}

export function seal(plain: string): string {
  const k = key();
  if (!k) throw new Error("CALENDAR_TOKEN_KEY is missing or not 32 bytes of base64");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", k, iv);
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [VERSION, iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), body.toString("base64url")].join(".");
}

/** The secret, or null if it was sealed with another key or tampered with. */
export function open(sealed: string | null | undefined): string | null {
  const k = key();
  if (!k || !sealed) return null;
  const [v, iv, tag, body] = sealed.split(".");
  if (v !== VERSION || !iv || !tag || body === undefined) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", k, Buffer.from(iv, "base64url"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}
