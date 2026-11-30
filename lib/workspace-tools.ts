/**
 * Workspace tools a Business account can show or hide in its Workspace menu (Nov 30, 2026: keep
 * the menu short for new accounts). A tool appears once it's in use, or when someone turns it on
 * at /tools; turning one off only hides the menu link: its data, pages and automations stay.
 * Plain module (no server imports), shared by the nav model, the /tools page and tests.
 */
export type ToolKey = "forms" | "automations" | "messages" | "referrals";
export const TOOL_KEYS: ToolKey[] = ["forms", "automations", "messages", "referrals"];

/** Each person's own choices; a missing key means "decide by use". */
export type ToolPrefs = Partial<Record<ToolKey, boolean>>;
export type ToolUse = Record<ToolKey, boolean>;

export function parseToolPrefs(raw: unknown): ToolPrefs {
  const out: ToolPrefs = {};
  if (!raw || typeof raw !== "object") return out;
  for (const k of TOOL_KEYS) {
    const v = (raw as Record<string, unknown>)[k];
    if (typeof v === "boolean") out[k] = v;
  }
  return out;
}

/**
 * Whether a tool's link shows in the menu. Something waiting there (a badge) always shows it,
 * so nobody misses a new message or referral because they hid the tool.
 */
export function toolShown(key: ToolKey, prefs: ToolPrefs, use: ToolUse, badge = 0): boolean {
  if (badge > 0) return true;
  return prefs[key] ?? use[key];
}
