import { paymentsEnabled } from "@/lib/payments";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUserId } from "@/lib/current-user";
import { queryOne } from "@/lib/db/client";
import { isOwner } from "@/lib/owner";
import { SETTINGS_SECTIONS, sectionForQuery } from "@/lib/settings-sections";
import { getMembership } from "@/lib/org";
import { settingsSectionVisible } from "@/lib/plan";
import { UpgradeCard } from "@/components/settings/UpgradeCard";
import { SettingsHashRedirect } from "@/components/settings/SettingsHashRedirect";
import { SignOutButton } from "@/components/settings/SettingsSections";
import { SettingsMenu } from "@/components/settings/SettingsMenu";

/** Settings: a short menu; each section opens on its own page (/settings/<section>). */
export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; saved?: string; email?: string; billing?: string }>;
}) {
  const q = await searchParams;
  // Actions that still send people to /settings?saved=… land on the right section.
  const target = sectionForQuery(q);
  if (target) {
    const qs = new URLSearchParams(Object.entries(q).filter(([, v]) => typeof v === "string") as [string, string][]);
    redirect(`/settings/${target}?${qs}`);
  }
  const userId = await requireUserId();
  const [user, owner, membership] = await Promise.all([
    queryOne<{ email: string }>(`select email from users where id = $1`, [userId]),
    isOwner().catch(() => false),
    getMembership(),
  ]);
  const business = Boolean(membership?.active);

  return (
    <div className="max-w-md space-y-6">
      <SettingsHashRedirect />
      <div>
        <h1 className="page-title">Settings</h1>
        <p className="text-sm text-text-muted">{user?.email}</p>
      </div>

      {owner && (
        <Link href="/owner" className="card flex items-center justify-between gap-3 p-4 hover:bg-bg-hover">
          <span className="text-sm font-semibold text-text">Command center</span>
          <span className="text-sm text-accent">Open →</span>
        </Link>
      )}

      <SettingsMenu
        sections={SETTINGS_SECTIONS.filter((s) => settingsSectionVisible(s.slug, business) && (s.slug !== "payments" || paymentsEnabled()))}
      />

      {!business && !owner && <UpgradeCard />}

      <SignOutButton />
    </div>
  );
}
