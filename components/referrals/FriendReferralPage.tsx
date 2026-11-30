import { PoweredBy } from "@/components/marketing/PoweredBy";
import { Turnstile } from "@/components/auth/Turnstile";
import { FormMemory } from "@/components/referrals/FormMemory";
import { captchaConfigured } from "@/lib/captcha-verify";
import { getAppSettings, inMaintenance } from "@/lib/app-settings";
import { publicProgram, referralStamp } from "@/lib/referrals-program";
import { sendFriendReferral } from "@/app/r/actions";

const ERRORS: Record<string, string> = {
  first_name: "Add your friend's first name.",
  email: "Add your friend's email or phone so the team can reach them.",
  phone: "That phone number doesn't look right.",
  captcha: "We couldn't confirm you're a person. Please try again.",
  busy: "Too many referrals from this network just now. Please try again in a little while.",
};

const input = "input";

/**
 * The public "refer a friend" page (/r/<code>, and /r/<code>/<token> for a client's personal link).
 * Shows the organization's name, logo and offer. A personal link never shows who it belongs to:
 * at most "one of our clients sent you", and the referral is credited to them behind the scenes.
 */
export async function FriendReferralPage({ code, token, sp }: { code: string; token?: string; sp: { sent?: string; error?: string } }) {
  const [program, settings] = await Promise.all([publicProgram(code, token ?? null), getAppSettings()]);
  const paused = inMaintenance(settings);

  if (!program) {
    return (
      <Shell>
        <div className="card space-y-2 p-6 text-center">
          <h1 className="page-title">Link not active</h1>
          <p className="text-sm text-text-muted">This referral link isn&apos;t active. Ask the business that shared it for a new one.</p>
        </div>
        <PoweredBy source="referral_widget" />
      </Shell>
    );
  }

  const offer = program.referredOffer;
  const reward = program.referrerReward;
  const full = sp.error === "full";
  return (
    <Shell>
      <div className="space-y-2 text-center">
        {program.hasLogo && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`/r/${encodeURIComponent(code)}/logo`} alt="" className="mx-auto max-h-14 max-w-48 object-contain" />
        )}
        <p className="eyebrow text-text-faint">{program.orgName}</p>
        <h1 className="page-title">{program.headline}</h1>
        {program.description && <p className="whitespace-pre-line text-sm text-text-muted">{program.description}</p>}
        {program.advocate && <p className="text-xs text-text-muted">One of our clients sent you this link. Thanks for coming by.</p>}
      </div>

      {(offer || reward) && (
        <div className="grid gap-2 sm:grid-cols-2">
          {offer && (
            <div className="card space-y-1 p-4 text-center">
              <p className="eyebrow text-text-faint">Your friend gets</p>
              <p className="font-display text-lg text-text">{offer}</p>
            </div>
          )}
          {reward && (
            <div className="card space-y-1 p-4 text-center">
              <p className="eyebrow text-text-faint">You get</p>
              <p className="font-display text-lg text-text">{reward}</p>
            </div>
          )}
        </div>
      )}

      {sp.sent ? (
        <div className="space-y-3">
          <div className="card space-y-2 p-6 text-center" role="status">
            <p className="font-display text-xl">Thank you! {program.orgName} has it.</p>
            <p className="text-sm text-text-muted">They&apos;ll reach out to your friend{reward ? `, and your reward is noted for when they come in` : ""}.</p>
            <FormMemory storageKey={`friend-referral:${code}`} restore={false} clear />
            <a href={`/r/${encodeURIComponent(code)}${token ? `/${encodeURIComponent(token)}` : ""}`} className="inline-block text-sm text-accent hover:underline">
              Refer someone else
            </a>
          </div>
          <a href="/referral-program?ref=referral_widget" target="_blank" rel="noopener" className="card block space-y-1 p-4 text-left transition-colors hover:bg-bg-hover">
            <span className="block text-sm font-semibold text-text">Run a service business?</span>
            <span className="block text-xs text-text-muted">Create your own free referral link with Surfdesk →</span>
          </a>
        </div>
      ) : paused || full ? (
        <div className="card space-y-2 p-6 text-center">
          <p className="font-display text-xl">{paused ? "Back in a few minutes" : "Thanks for thinking of a friend"}</p>
          <p className="text-sm text-text-muted">
            {paused
              ? "Referrals are paused for a quick update. Please try this link again shortly."
              : `${program.orgName} isn't taking new referrals online this month. Please tell your friend to contact them directly; they'd love to hear from them.`}
          </p>
        </div>
      ) : (
        <form action={sendFriendReferral} data-memory={`friend-referral:${code}`} className="card space-y-4 p-5">
          <FormMemory storageKey={`friend-referral:${code}`} restore={Boolean(sp.error)} clear={false} />
          <input type="hidden" name="__code" value={code} />
          {token && <input type="hidden" name="__token" value={token} />}
          <input type="hidden" name="__started" value={referralStamp(program.id)} />
          {/* Spam trap: people never see or fill this. */}
          <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
            <label>
              Website
              <input name="__website" tabIndex={-1} autoComplete="off" />
            </label>
          </div>
          {sp.error && ERRORS[sp.error] && (
            <p role="alert" className="flag text-sm">
              {ERRORS[sp.error]}
            </p>
          )}
          <fieldset className="space-y-3">
            <legend className="section-label mb-2">Your friend</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="text-sm font-medium text-text">
                  First name <span className="text-urgent" aria-hidden>*</span>
                </span>
                <input name="first_name" required maxLength={80} autoComplete="off" className={input} />
              </label>
              <label className="block space-y-1">
                <span className="text-sm font-medium text-text">Last name</span>
                <input name="last_name" maxLength={80} autoComplete="off" className={input} />
              </label>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="text-sm font-medium text-text">Email</span>
                <input name="email" type="email" maxLength={254} autoComplete="off" className={input} />
              </label>
              <label className="block space-y-1">
                <span className="text-sm font-medium text-text">Phone</span>
                <input name="phone" type="tel" maxLength={40} autoComplete="off" className={`${input} tabular-nums`} />
              </label>
            </div>
            <p className="text-xs text-text-muted">Email or phone, so {program.orgName} can reach them. Ask your friend first.</p>
            <label className="block space-y-1">
              <span className="text-sm font-medium text-text">Anything the team should know? (optional)</span>
              <textarea name="note" rows={2} maxLength={1000} className={input} />
            </label>
          </fieldset>
          {!program.advocate && (
            <fieldset className="space-y-3">
              <legend className="section-label mb-2">You (so your reward finds you)</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block space-y-1">
                  <span className="text-sm font-medium text-text">Your name</span>
                  <input name="referrer_name" maxLength={120} autoComplete="name" className={input} />
                </label>
                <label className="block space-y-1">
                  <span className="text-sm font-medium text-text">Your email or phone</span>
                  <input name="referrer_contact" maxLength={200} autoComplete="email" className={input} />
                </label>
              </div>
            </fieldset>
          )}
          {captchaConfigured() && <Turnstile />}
          <button type="submit" className="w-full rounded-full bg-accent px-6 py-3 text-sm font-semibold text-bg hover:bg-accent-dim">
            Send referral
          </button>
          <p className="text-center text-xs text-text-faint">
            Your answers go only to {program.orgName}.{" "}
            <a href="/privacy" className="hover:underline">
              Privacy
            </a>
          </p>
        </form>
      )}

      {/* Always on for the free tier (publicProgram forces it); Business can turn it off. */}
      {program.showBranding && <PoweredBy source="referral_widget" />}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-bg px-4 py-10 text-text">
      <main className="mx-auto max-w-md space-y-6">{children}</main>
    </div>
  );
}
