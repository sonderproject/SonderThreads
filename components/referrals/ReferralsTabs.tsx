import Link from "next/link";

export type ReferralsTab = "pipeline" | "program" | "crm" | "partners";

/**
 * Workspace → Referrals: Surfdesk Referrals (friends sent by clients: pipeline, program & share, CRM sync)
 * and Partner referrals (other agencies sending clients through /refer/<code>; Admins).
 */
export function ReferralsTabs({ current, orgName, isAdmin, counts }: { current: ReferralsTab; orgName: string; isAdmin: boolean; counts?: { pipeline?: number; partners?: number } }) {
  const tabs: { key: ReferralsTab; href: string; label: string; badge?: number }[] = [
    { key: "pipeline", href: "/referrals", label: "Pipeline & rewards", badge: counts?.pipeline },
    { key: "program", href: "/referrals?tab=program", label: "Program & share" },
    ...(isAdmin
      ? ([
          { key: "crm", href: "/referrals?tab=crm", label: "CRM sync" },
          { key: "partners", href: "/referrals/partners", label: "Partner referrals", badge: counts?.partners },
        ] as const)
      : []),
  ];
  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <p className="eyebrow text-text-faint">{orgName}</p>
        <h1 className="page-title">Referrals</h1>
      </div>
      <nav aria-label="Referrals" className="-mx-1 flex gap-1 overflow-x-auto pb-1">
        {tabs.map((t) => (
          <Link
            key={t.key}
            href={t.href}
            aria-current={t.key === current ? "page" : undefined}
            className={`shrink-0 rounded-full px-3 py-1.5 text-sm ${
              t.key === current ? "bg-accent font-semibold text-bg" : "text-text-muted hover:bg-bg-hover hover:text-text"
            }`}
          >
            {t.label}
            {t.badge ? <span className="ml-1.5 tabular-nums">({t.badge})</span> : null}
          </Link>
        ))}
      </nav>
    </div>
  );
}
