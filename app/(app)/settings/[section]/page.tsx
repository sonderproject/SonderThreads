import { paymentsEnabled } from "@/lib/payments";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { SETTINGS_SECTIONS, isSettingsSlug } from "@/lib/settings-sections";
import { getMembership } from "@/lib/org";
import { settingsSectionVisible } from "@/lib/plan";
import { SettingsSection, type SettingsQuery } from "@/components/settings/SettingsSections";

/** One Settings section on its own page, with a way back to the menu. */
export default async function SettingsSectionPage({
  params,
  searchParams,
}: {
  params: Promise<{ section: string }>;
  searchParams: Promise<SettingsQuery>;
}) {
  const { section } = await params;
  if (!isSettingsSlug(section)) notFound();
  const membership = await getMembership();
  // Business accounts manage follow-ups on the Automations page; individuals don't get outcomes or custom fields.
  if (section === "automations" && membership?.active) redirect("/automations");
  if (!settingsSectionVisible(section, Boolean(membership?.active))) notFound();
  if (section === "payments" && !paymentsEnabled()) notFound();
  const q = await searchParams;
  const meta = SETTINGS_SECTIONS.find((s) => s.slug === section)!;

  return (
    <div className="max-w-xl space-y-6">
      <div className="space-y-1">
        <Link href="/settings" className="-my-2 inline-block py-2 pr-3 text-sm text-accent hover:underline">
          ‹ Settings
        </Link>
        <h1 className="page-title">{meta.title}</h1>
        <p className="text-base text-text-muted">{meta.hint}</p>
      </div>
      <div className="space-y-3">
        <SettingsSection slug={section} q={q} />
      </div>
    </div>
  );
}
