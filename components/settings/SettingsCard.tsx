/**
 * One topic on a Settings page, always laid out the same way (Nov 30, 2026): a plain heading, one
 * short line saying what it does, the controls, and any longer explanation folded under
 * "More details". `danger` marks things that delete data.
 */
export function SettingsCard({
  title,
  hint,
  details,
  danger = false,
  id,
  badge,
  children,
  as: Tag = "section",
  ...rest
}: {
  title: string;
  hint?: React.ReactNode;
  details?: React.ReactNode;
  danger?: boolean;
  id?: string;
  badge?: React.ReactNode;
  children?: React.ReactNode;
  as?: "section" | "form";
} & Omit<React.FormHTMLAttributes<HTMLFormElement>, "title">) {
  return (
    <Tag
      id={id}
      className={`card scroll-mt-20 p-4 ${danger ? "border-danger/40" : ""}`}
      {...(Tag === "form" ? rest : {})}
    >
      {/* Inner wrapper: forms get hidden inputs added at the top, which would push the heading down. */}
      <div className="space-y-3">
        <div className="space-y-0.5">
          <div className="flex items-start justify-between gap-3">
            <h2
              className={`text-base font-semibold ${danger ? "text-danger" : "text-text"}`}
            >
              {title}
            </h2>
            {badge}
          </div>
          {hint && <p className="text-sm text-text-muted">{hint}</p>}
        </div>
        {children}
        {details && (
          <details className="group text-sm text-text-muted">
            <summary className="cursor-pointer list-none text-xs text-accent hover:underline">
              <span className="group-open:hidden">More details</span>
              <span className="hidden group-open:inline">Hide details</span>
            </summary>
            <div className="mt-2 space-y-2 text-xs leading-relaxed">
              {details}
            </div>
          </details>
        )}
      </div>
    </Tag>
  );
}

/** Small "Saved." / error line under a form. */
export function SavedNote({
  show,
  text = "Saved.",
}: {
  show: boolean;
  text?: string;
}) {
  return show ? (
    <p role="status" className="text-sm text-accent">
      {text}
    </p>
  ) : null;
}
