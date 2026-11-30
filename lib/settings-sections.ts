/** Settings is a menu of sections, each on its own page (/settings/<slug>). */
export type SettingsSlug = "account" | "subscription" | "notifications" | "services" | "outcomes" | "programs" | "fields" | "automations" | "booking" | "payments" | "calendar" | "security" | "organization" | "data" | "about";

/** Settings groups, in menu order; "advanced" sits folded at the bottom (Nov 30, 2026: keep the menu short). */
export type SettingsGroup = "you" | "work" | "org" | "data" | "advanced";
export const SETTINGS_GROUPS: { key: SettingsGroup; title: string }[] = [
  { key: "you", title: "You" },
  { key: "work", title: "Your work" },
  { key: "org", title: "Organization & billing" },
  { key: "data", title: "Data & help" },
  { key: "advanced", title: "Advanced" },
];

export const SETTINGS_SECTIONS: { slug: SettingsSlug; title: string; hint: string; group: SettingsGroup }[] = [
  { slug: "account", title: "Account", hint: "Your name, phone, email and typing help", group: "you" },
  { slug: "subscription", title: "Subscription", hint: "Your plan and payment card", group: "org" },
  { slug: "notifications", title: "Notifications", hint: "Reminders, alerts and quiet hours", group: "you" },
  { slug: "services", title: "Services", hint: "What you offer and what it costs", group: "work" },
  { slug: "outcomes", title: "Outcomes & exits", hint: "Goals people reach and why they leave", group: "advanced" },
  { slug: "programs", title: "Programs", hint: "Group people and visits for reports", group: "advanced" },
  { slug: "fields", title: "Custom fields", hint: "Extra details to keep on each person", group: "advanced" },
  { slug: "automations", title: "Automations", hint: "Follow-up tasks made for you", group: "work" },
  { slug: "booking", title: "Booking link", hint: "A link people use to book time with you", group: "work" },
  { slug: "payments", title: "Payments", hint: "Get paid through Stripe", group: "org" },
  { slug: "calendar", title: "Calendar", hint: "Connect Google, Apple or Outlook", group: "work" },
  { slug: "security", title: "Privacy & security", hint: "Password, sign-in code and signing out", group: "you" },
  { slug: "organization", title: "Organization", hint: "Your team and time zone", group: "org" },
  { slug: "data", title: "Your data", hint: "Bring in, download or erase your data", group: "data" },
  { slug: "about", title: "Help", hint: "Get help and read our policies", group: "data" },
];

export function isSettingsSlug(s: string): s is SettingsSlug {
  return SETTINGS_SECTIONS.some((x) => x.slug === s);
}

/** Old one-page anchors (/settings#billing) → the section that now holds them. */
export const HASH_TO_SECTION: Record<string, SettingsSlug> = {
  billing: "subscription",
  subscription: "subscription",
  account: "account",
  email: "account",
  typing: "account",
  notifications: "notifications",
  security: "security",
  "two-factor": "security",
  organization: "organization",
  data: "data",
  clear: "data",
  calendar: "calendar",
  services: "services",
  outcomes: "outcomes",
  fields: "fields",
  programs: "programs",
  automations: "automations",
  booking: "booking",
  about: "about",
  contact: "about",
  support: "about",
};

/**
 * Where a redirect like /settings?saved=profile belongs, so actions that
 * still send people to /settings land on the right section with their message.
 */
export function sectionForQuery(q: { error?: string; saved?: string; email?: string; billing?: string }): SettingsSlug | null {
  if (q.billing) return "subscription";
  if (q.saved === "notifications") return "notifications";
  if (q.saved === "security") return "security";
  if (q.saved === "cleared" || q.error === "clear-confirm") return "data";
  if (q.error === "confirm" || q.error === "delete-login" || q.error === "last-admin") return "data";
  if (q.saved === "profile" || q.email || q.error) return "account";
  return null;
}
