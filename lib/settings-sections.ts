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
  { slug: "account", title: "Account", hint: "Your name, mobile number, email, spell check and autocorrect", group: "you" },
  { slug: "subscription", title: "Subscription", hint: "Your plan, card, invoices and canceling", group: "org" },
  { slug: "notifications", title: "Notifications", hint: "When and how Surfdesk reminds you", group: "you" },
  { slug: "services", title: "Services", hint: "What you offer, for quick logging and reports", group: "work" },
  { slug: "outcomes", title: "Outcomes & exits", hint: "Results people reach and why they leave, counted in your reports", group: "advanced" },
  { slug: "programs", title: "Programs", hint: "Programs, grants or service lines that people and visits belong to, for reports", group: "advanced" },
  { slug: "fields", title: "Custom fields", hint: "Extra details you track on each person", group: "advanced" },
  { slug: "automations", title: "Automations", hint: "Follow-up tasks Surfdesk makes for you", group: "work" },
  { slug: "booking", title: "Booking link", hint: "Let people book a time with you", group: "work" },
  { slug: "payments", title: "Payments", hint: "Connect Stripe and send payment links for visits", group: "org" },
  { slug: "calendar", title: "Calendar", hint: "Link Google, Apple or Outlook, and see Surfdesk there", group: "work" },
  { slug: "security", title: "Privacy & security", hint: "Password, two-step sign-in, auto-lock and devices", group: "you" },
  { slug: "organization", title: "Organization", hint: "Your team, or set one up", group: "org" },
  { slug: "data", title: "Your data", hint: "Import your client list, export, clear or delete your account", group: "data" },
  { slug: "about", title: "About & help", hint: "Contact support, version and legal", group: "data" },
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
