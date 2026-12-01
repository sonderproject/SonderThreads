/**
 * A person's face in the app: initials on a soft color picked from their name,
 * so the same person always gets the same color (docs/DESIGN.md "Avatars").
 */
const SIZES = { xs: "h-5 w-5 text-[9px]", sm: "h-7 w-7 text-[11px]", md: "h-8 w-8 text-xs", lg: "h-11 w-11 text-base !rounded-[10px]" } as const;

export function initials(name: string | null | undefined): string {
  const words = (name ?? "").replace(/[^\p{L}\p{N}\s'-]/gu, " ").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "?";
  const first = Array.from(words[0])[0] ?? "";
  const last = words.length > 1 ? Array.from(words[words.length - 1])[0] ?? "" : "";
  return (first + last).toUpperCase();
}

export function avatarTone(key: string | null | undefined): number {
  let h = 0;
  for (const ch of key ?? "") h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return (h % 6) + 1;
}

export function Avatar({
  name,
  id,
  size = "sm",
  className = "",
}: {
  name: string | null | undefined;
  /** Stable key for the color (a person or user id); falls back to the name. */
  id?: string | null;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  return (
    <span className={`avatar av-${avatarTone(id ?? name)} ${SIZES[size]} ${className}`} aria-hidden>
      {initials(name)}
    </span>
  );
}
