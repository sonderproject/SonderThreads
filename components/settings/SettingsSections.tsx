import { connectionScope, getConnection } from "@/lib/payments";
import { connectStripe, disconnectStripe, refreshStripeStatus } from "@/lib/actions/payments";
import { listPrograms, programScope } from "@/lib/programs";
import { ProgramsSettings } from "@/components/settings/ProgramsSettings";
import Link from "next/link";
import { SettingsCard, SavedNote } from "@/components/settings/SettingsCard";
import { MANAGED_DATA_MESSAGE, getMemberPolicy } from "@/lib/member-policy";
import { TwoFactorCard } from "@/components/settings/TwoFactorCard";
import { PasskeysCard } from "@/components/settings/PasskeysCard";
import { passkeysEnabled } from "@/lib/passkeys";
import { DeleteAccountCard } from "@/components/settings/DeleteAccountCard";
import { ChangePasswordCard } from "@/components/settings/ChangePasswordCard";
import { ImportBackupCard } from "@/components/settings/ImportBackupCard";
import { ImportClientsCard } from "@/components/settings/ImportClientsCard";
import { ImportLocked } from "@/components/billing/ImportLocked";
import { getAccess, importsUnlockedFor } from "@/lib/billing";
import { PushToggle } from "@/components/notifications/PushToggle";
import { TimeZoneInput } from "@/components/notifications/TimeZoneInput";
import { PendingInvites } from "@/components/org/PendingInvites";
import { ManageSubscriptionCard } from "@/components/billing/ManageSubscriptionCard";
import { CalendarSyncSettings } from "@/components/settings/CalendarSyncSettings";
import { calendarConnectState } from "@/lib/actions/calendar-connect";
import { saveNoteFormat, saveNotePhrases, saveOrgTimeZone, saveRequireSignInCode, saveSmartFeatures } from "@/lib/actions/org";
import type { CustomPhrases } from "@/lib/note-draft";
import { FORMAT_DEFS, NOTE_FORMATS, defaultFormat } from "@/lib/write-up-shared";
import { getOrgTimeZone } from "@/lib/referral-settings";
import { US_ZONES, zoneLabel } from "@/lib/time-zones";
import { ContactSupportCard } from "@/components/settings/ContactSupportCard";
import { ServicesSettings } from "@/components/settings/ServicesSettings";
import { OutcomesSettings } from "@/components/settings/OutcomesSettings";
import { listOutcomes } from "@/lib/outcomes";
import { ExitReasonsSettings } from "@/components/settings/ExitReasonsSettings";
import { listExitReasons } from "@/lib/exits";
import { listCustomFields } from "@/lib/custom-fields";
import { CustomFieldsSettings } from "@/components/settings/CustomFieldsSettings";
import { AutomationsSection } from "@/components/settings/AutomationsSection";
import { BookingSection } from "@/components/settings/BookingSection";
import { getTerms } from "@/lib/terms-server";
import { listServices, serviceScope } from "@/lib/services";
import { getMyCalendarLink, listLinkedCalendars } from "@/lib/actions/calendar";
import { requireUserId } from "@/lib/current-user";
import { queryOne } from "@/lib/db/client";
import { logout, requestEmailChange, signOutEverywhere } from "@/app/login/actions";
import { saveProfile } from "@/lib/actions/profile";
import { setMarketingEmails } from "@/lib/actions/announce";
import { clearMyData } from "@/lib/actions/clear-data";
import { getMembership, getPendingInvites, ROLE_LABELS } from "@/lib/org";
import { getNotificationSettings, sendTestNotification } from "@/lib/actions/notifications";
import { saveNotificationPrefs, saveSecurityPrefs, saveTypingPrefs } from "@/lib/actions/settings";
import { getUserSettings } from "@/lib/settings";
import { IDLE_TIMEOUT_OPTIONS, REMINDER_LEAD_OPTIONS, SUPPORT_EMAIL, durationLabel, hourLabel } from "@/lib/settings-options";
import { formatPhone } from "@/lib/notify/phone";
import packageJson from "@/package.json";
import type { SettingsSlug } from "@/lib/settings-sections";

export type SettingsQuery = { error?: string; saved?: string; required?: string; email?: string; billing?: string; owner?: string; returned?: string; refresh?: string; calendar?: string };

const EMAIL_ERRORS: Record<string, string> = {
  "email-invalid": "Enter a valid email address.",
  "email-same": "That's already your email.",
  "email-taken": "Another account already uses that email.",
  "email-rate": "Too many emails sent. Try again in a little while.",
  "email-failed": "Couldn't start the change. Try again.",
};

const HOURS = Array.from({ length: 24 }, (_, h) => h);
const buttonClass = "rounded-full border border-border px-4 py-1.5 text-sm font-medium text-text hover:bg-bg-hover";
const primaryClass = "rounded-full bg-accent px-4 py-1.5 text-sm font-semibold text-bg hover:bg-accent-dim";

function HourSelect({ name, value, label }: { name: string; value: number; label: string }) {
  return (
    <select name={name} defaultValue={value} aria-label={label} className="input w-auto">
      {HOURS.map((h) => (
        <option key={h} value={h}>
          {hourLabel(h)}
        </option>
      ))}
    </select>
  );
}

async function me() {
  const userId = await requireUserId();
  return queryOne<{ email: string; name: string | null; phone: string | null; mfa_enabled: boolean }>(
    `select email, name, phone, mfa_enabled from users where id = $1`,
    [userId],
  );
}

/** One settings section's content. */
export async function SettingsSection({ slug, q }: { slug: SettingsSlug; q: SettingsQuery }) {
  switch (slug) {
    case "account":
      return <AccountSection q={q} />;
    case "subscription":
      return <ManageSubscriptionCard message={q.billing} />;
    case "notifications":
      return <NotificationsSection q={q} />;
    case "services":
      return <ServicesSection />;
    case "outcomes":
      return <OutcomesSection />;
    case "programs":
      return <ProgramsSection />;
    case "fields":
      return <FieldsSection />;
    case "automations":
      return <AutomationsSection q={q} />;
    case "booking":
      return <BookingSection q={q} />;
    case "payments":
      return <PaymentsSection q={q} />;
    case "calendar":
      return <CalendarSection q={q} />;
    case "security":
      return <SecuritySection q={q} />;
    case "organization":
      return <OrganizationSection q={q} />;
    case "data":
      return <DataSection q={q} />;
    case "about":
      return <AboutSection />;
  }
}

async function ServicesSection() {
  const [services, scope, membership] = await Promise.all([listServices({ includeArchived: true }), serviceScope(), getMembership()]);
  return <ServicesSettings services={services} canManage={scope.canManage} orgName={membership?.active ? membership.orgName : null} />;
}

async function OutcomesSection() {
  const [outcomes, reasons, scope, membership] = await Promise.all([
    listOutcomes({ includeArchived: true }),
    listExitReasons({ includeArchived: true }),
    serviceScope(),
    getMembership(),
  ]);
  const orgName = membership?.active ? membership.orgName : null;
  return (
    <>
      <OutcomesSettings outcomes={outcomes} canManage={scope.canManage} orgName={orgName} />
      <ExitReasonsSettings reasons={reasons} canManage={scope.canManage} orgName={orgName} />
    </>
  );
}

/** Settings → Payments: connect a Stripe account for payment links on visits (lib/payments.ts). */
async function PaymentsSection({ q }: { q: SettingsQuery }) {
  const scope = await connectionScope();
  if (q.returned || q.refresh) await refreshStripeStatus().catch(() => undefined);
  const conn = await getConnection(scope);
  const terms = await getTerms();
  const errors: Record<string, string> = {
    off: "Payment links aren't switched on yet.",
    admin: `Only ${scope.ownerName || "your organization"}'s Admins can connect or disconnect Stripe.`,
  };
  const status = conn?.chargesEnabled ? (
    <span className="tag tag-v shrink-0">Connected</span>
  ) : conn ? (
    <span className="tag tag-e shrink-0">Almost done</span>
  ) : (
    <span className="tag shrink-0 bg-bg-hover text-text-muted">Not connected</span>
  );
  return (
    <SettingsCard
      title={`Get paid for ${terms.checkInsLower}`}
      hint={`Send a payment link from any ${terms.checkInLower} that has a price.`}
      badge={status}
      details={
        <>
          <p>Money goes straight to your own Stripe account. Stripe&apos;s normal card fees apply; Surfdesk takes nothing.</p>
          <p>Only the service name goes to Stripe, never your client&apos;s name or notes. Paid {terms.checkInsLower} are marked paid automatically.</p>
        </>
      }
    >
      {q.error && errors[q.error] && (
        <p role="alert" className="flag text-sm">
          {errors[q.error]}
        </p>
      )}
      <SavedNote show={q.saved === "disconnected"} text="Stripe disconnected. Your Stripe account itself is unchanged." />
      {conn && !conn.chargesEnabled && <p className="text-sm text-text">Stripe needs a few more details before you can take payments.</p>}
      {scope.canManage ? (
        <div className="flex flex-wrap items-center gap-3">
          {!conn?.chargesEnabled && (
            <form action={connectStripe}>
              <button className={primaryClass}>{conn ? "Finish setting up Stripe" : "Connect Stripe"}</button>
            </form>
          )}
          {conn && (
            <form action={disconnectStripe}>
              <button className="text-sm text-text-muted hover:text-text">Disconnect</button>
            </form>
          )}
        </div>
      ) : (
        !conn?.chargesEnabled && <p className="text-sm text-text-muted">Ask an Admin to connect Stripe.</p>
      )}
    </SettingsCard>
  );
}

async function ProgramsSection() {
  const [programs, scope] = await Promise.all([listPrograms({ includeArchived: true }), programScope()]);
  return <ProgramsSettings programs={programs} canManage={Boolean(scope?.canManage)} />;
}

async function FieldsSection() {
  const [fields, scope, membership] = await Promise.all([listCustomFields({ includeArchived: true }), serviceScope(), getMembership()]);
  return <CustomFieldsSettings fields={fields} canManage={scope.canManage} orgName={membership?.active ? membership.orgName : null} />;
}

/** Settings → Account → Typing: spell check (on by default) and autocorrect (off by default). */
async function TypingCard({ saved }: { saved: boolean }) {
  const prefs = await getUserSettings();
  return (
    <SettingsCard as="form" id="typing" action={saveTypingPrefs} title="Typing help" hint="Catch spelling mistakes as you write.">
      <label className="flex items-start gap-3 text-sm text-text">
        <input type="checkbox" name="spellcheck" defaultChecked={prefs.spellcheck} className="mt-1" />
        <span>
          Spell check
          <span className="block text-xs text-text-muted">Underlines words that look misspelled.</span>
        </span>
      </label>
      <label className="flex items-start gap-3 text-sm text-text">
        <input type="checkbox" name="autocorrect" defaultChecked={prefs.autocorrect} className="mt-1" />
        <span>
          Autocorrect
          <span className="block text-xs text-text-muted">Fixes common typos for you, like &ldquo;teh&rdquo; → &ldquo;the&rdquo;.</span>
        </span>
      </label>
      <SavedNote show={saved} />
      <button type="submit" className={buttonClass}>
        Save
      </button>
    </SettingsCard>
  );
}

async function CalendarSection({ q }: { q: SettingsQuery }) {
  const [linked, myLink, connect] = await Promise.all([listLinkedCalendars(), getMyCalendarLink(), calendarConnectState()]);
  return <CalendarSyncSettings linked={linked} myLink={myLink} connect={connect} result={q.calendar ?? null} />;
}

async function AccountSection({ q }: { q: SettingsQuery }) {
  const user = await me();
  const { error, saved, email } = q;
  return (
    <>
      <SettingsCard
        as="form"
        key={`${user?.name}|${user?.phone}`}
        action={saveProfile}
        title="Your details"
        hint="How you show up in Surfdesk. Your mobile number is used for text reminders."
      >
        <label className="block space-y-1">
          <span className="text-sm text-text">Name</span>
          <input name="name" defaultValue={user?.name ?? ""} maxLength={80} autoComplete="name" className="input" />
        </label>
        <label className="block space-y-1">
          <span className="text-sm text-text">
            Mobile number <span className="text-text-faint">(optional)</span>
          </span>
          <input
            type="tel"
            name="phone"
            defaultValue={user?.phone ? formatPhone(user.phone) : ""}
            autoComplete="tel"
            inputMode="tel"
            placeholder="(555) 123-4567"
            className="input tabular-nums"
          />
        </label>
        {error === "phone" && <p className="text-sm text-danger">Enter a valid mobile number.</p>}
        {error === "phone-used" && <p className="text-sm text-danger">That mobile number is already on another account.</p>}
        <SavedNote show={saved === "profile"} />
        <button type="submit" className={buttonClass}>
          Save
        </button>
      </SettingsCard>

      <SettingsCard
        as="form"
        id="email"
        action={requestEmailChange}
        title="Sign-in email"
        hint={
          <>
            You sign in with <span className="text-text">{user?.email}</span>.
          </>
        }
        details={<p>We email a confirmation link to your old and new address. The change happens once you open both links.</p>}
      >
        <input type="email" name="email" required autoComplete="email" placeholder="New email address" className="input" />
        {error && EMAIL_ERRORS[error] && <p className="text-sm text-danger">{EMAIL_ERRORS[error]}</p>}
        <SavedNote show={email === "sent"} text="Check both inboxes and open the links we sent." />
        <SavedNote show={email === "confirmed"} text="Confirmed. If you haven't yet, open the link sent to your other address too." />
        <button type="submit" className={buttonClass}>
          Change email
        </button>
      </SettingsCard>

      <TypingCard saved={saved === "typing"} />
    </>
  );
}

async function NotificationsSection({ q }: { q: SettingsQuery }) {
  const userId = await requireUserId();
  const [notify, prefs, mkt] = await Promise.all([
    getNotificationSettings(),
    getUserSettings(),
    queryOne<{ marketing_opt_in: boolean }>(`select marketing_opt_in from users where id = $1`, [userId]),
  ]);
  return (
    <>
      <SettingsCard title="Alerts on this device" hint="Get a pop-up alert on this phone or computer when something is due.">
        {notify.pushAvailable && notify.pushPublicKey ? (
          <PushToggle publicKey={notify.pushPublicKey} />
        ) : (
          <p className="text-sm text-text-faint">Not available yet.</p>
        )}
      </SettingsCard>

      <SettingsCard as="form" key={JSON.stringify(prefs)} action={saveNotificationPrefs} title="Reminders" hint="When Surfdesk reminds you about tasks.">
        <TimeZoneInput />
        <label className="block space-y-1">
          <span className="text-sm text-text">Remind me</span>
          <select name="reminder_lead_minutes" defaultValue={prefs.reminderLeadMinutes} className="input">
            {REMINDER_LEAD_OPTIONS.map((m) => (
              <option key={m} value={m}>
                {m === 0 ? "Don't remind me about tasks" : `${m === 60 ? "1 hour" : `${m} minutes`} before a task is due`}
              </option>
            ))}
          </select>
          <span className="block text-xs text-text-faint">Tasks without a time are reminded at 8 AM. The morning summary is set below.</span>
        </label>

        <div className="space-y-3 border-t border-border-subtle pt-3">
          <label className="flex flex-wrap items-center gap-2 text-sm text-text">
            <input type="checkbox" name="daily_summary_enabled" defaultChecked={prefs.dailySummaryEnabled} />
            <span>A morning summary of your day (appointments and what&apos;s due), at</span>
            <HourSelect name="daily_summary_hour" value={prefs.dailySummaryHour} label="Daily summary time" />
          </label>
          <label className="flex flex-wrap items-center gap-2 text-sm text-text">
            <input type="checkbox" name="quiet_hours_enabled" defaultChecked={prefs.quietHoursEnabled} />
            <span>Don&apos;t alert me from</span>
            <HourSelect name="quiet_start_hour" value={prefs.quietStartHour} label="Quiet hours start" />
            <span>to</span>
            <HourSelect name="quiet_end_hour" value={prefs.quietEndHour} label="Quiet hours end" />
          </label>
          <label className="flex items-start gap-2 text-sm text-text">
            <input type="checkbox" name="sms_opt_in" defaultChecked={notify.smsOptIn} disabled={!notify.phone || !notify.smsAvailable} className="mt-1" />
            <span>
              Text me reminders
              <span className="block text-xs text-text-muted">
                {!notify.smsAvailable ? (
                  "Not available yet."
                ) : !notify.phone ? (
                  <>
                    First add your mobile number in{" "}
                    <Link href="/settings/account" className="text-accent hover:underline">
                      Account
                    </Link>
                    .
                  </>
                ) : (
                  "Message and data rates may apply. Reply STOP to stop, HELP for help."
                )}
              </span>
            </span>
          </label>
        </div>

        <SavedNote show={q.saved === "notifications"} />
        <div className="flex flex-wrap items-center gap-4">
          <button type="submit" className={buttonClass}>
            Save
          </button>
        </div>
      </SettingsCard>
      {(notify.pushAvailable || notify.smsAvailable) && (
        <form action={sendTestNotification}>
          <button type="submit" className="text-sm text-text-muted hover:text-accent">
            Send me a test alert
          </button>
        </form>
      )}

      <SettingsCard as="form" action={setMarketingEmails} title="Emails from us" hint="Account and billing emails always come. Tips and offers are your choice.">
        <p className="text-sm text-text">{mkt?.marketing_opt_in ? "You get tips and offers." : "You don't get tips or offers."}</p>
        <input type="hidden" name="on" value={mkt?.marketing_opt_in ? "0" : "1"} />
        <button type="submit" className={buttonClass}>
          {mkt?.marketing_opt_in ? "Stop tips and offers" : "Send me tips and offers"}
        </button>
      </SettingsCard>
    </>
  );
}

async function SecuritySection({ q }: { q: SettingsQuery }) {
  const [user, prefs] = await Promise.all([me(), getUserSettings()]);
  return (
    <>
      {q.required === "code" && !user?.mfa_enabled && (
        <p role="alert" className="card border-accent/40 bg-accent-soft p-4 text-sm text-text">
          Your organization asks everyone to use a sign-in code. Set yours up below to keep going: {passkeysEnabled() ? "turn on face or fingerprint sign-in, or " : ""}use any
          authenticator app. It takes about a minute.
        </p>
      )}
      <ChangePasswordCard />
      {passkeysEnabled() && (
        <SettingsCard
          id="passkeys"
          title="Face or fingerprint sign-in"
          hint="Sign in with Face ID, Touch ID, Windows Hello or your fingerprint."
          details={
            <p>
              This adds a passkey: your device checks your face, fingerprint or PIN, and Surfdesk never sees them. It works
              instead of a password, counts as your sign-in code, and unlocks the app after it locks itself. Add one on each
              device you use; remove any you no longer have.
            </p>
          }
        >
          <PasskeysCard />
        </SettingsCard>
      )}
      <TwoFactorCard enabled={Boolean(user?.mfa_enabled)} />

      {/* key: React resets a form after its action runs; a new key shows the values just saved. */}
      <SettingsCard
        as="form"
        key={JSON.stringify(prefs)}
        action={saveSecurityPrefs}
        title="Staying signed in"
        hint="Choose how long Surfdesk stays open when you're not using it."
      >
        <label className="flex items-start gap-3 text-sm text-text">
          <input type="checkbox" name="stay_signed_in" defaultChecked={prefs.staySignedIn} className="mt-1" />
          <span>
            Keep me signed in for 30 days
            <span className="block text-xs text-text-muted">Only on a phone or computer that nobody else uses.</span>
          </span>
        </label>
        <label className="block space-y-1">
          <span className="text-sm text-text">Otherwise, sign me out after</span>
          <select name="idle_timeout_minutes" defaultValue={prefs.idleTimeoutMinutes} className="input">
            {IDLE_TIMEOUT_OPTIONS.map((m) => (
              <option key={m} value={m}>
                {durationLabel(m)} of no activity
              </option>
            ))}
          </select>
        </label>
        <SavedNote show={q.saved === "security"} />
        <button type="submit" className={buttonClass}>
          Save
        </button>
      </SettingsCard>

      <SettingsCard id="sign-out-everywhere" title="Sign out everywhere" hint="Lost a phone or used a shared computer? This signs you out on every device.">
        <form action={signOutEverywhere}>
          <button type="submit" className={buttonClass}>
            Sign out of all devices
          </button>
        </form>
      </SettingsCard>
    </>
  );
}

async function OrganizationSection({ q }: { q: SettingsQuery }) {
  const [membership, invites] = await Promise.all([getMembership(), getPendingInvites()]);
  const orgTz = membership?.active ? await getOrgTimeZone(membership.orgId) : null;
  const noteRow =
    membership?.active && membership.role === "admin"
      ? await queryOne<{ note_format: string | null; note_phrases: CustomPhrases | null; smart_features: boolean; require_sign_in_code: boolean }>(`select note_format, note_phrases, smart_features, require_sign_in_code from organizations where id = $1`, [membership.orgId])
      : null;
  const noteFormat = membership?.active && noteRow ? defaultFormat(membership.orgKind === "business" ? "business" : "nonprofit", noteRow.note_format) : null;
  return (
    <>
      {invites.length > 0 && <PendingInvites invites={invites} />}
      {membership ? (
        <SettingsCard
          title={membership.orgName}
          hint={membership.active ? "Your organization." : "An Admin turned off your access to this organization."}
          badge={
            <span className={`tag shrink-0 ${membership.active ? "tag-v" : "bg-bg-hover text-text-muted"}`}>
              {membership.active ? ROLE_LABELS[membership.role] : "Turned off"}
            </span>
          }
          details={<p>Your own tasks, and notes and lists that aren&apos;t about a client, are always private to you.</p>}
        >
          {membership.active && (
            <div className="flex flex-wrap gap-2">
              {membership.role === "admin" && (
                <Link href="/organization" className={buttonClass}>
                  Manage your team
                </Link>
              )}
              <Link href="/organization/clients" className={buttonClass}>
                Bring in clients
              </Link>
            </div>
          )}
        </SettingsCard>
      ) : null}
      {membership?.active && orgTz ? (
        membership.role === "admin" ? (
          <SettingsCard
            as="form"
            action={saveOrgTimeZone}
            title="Time zone"
            hint="Reports count days in this time zone, so everyone sees the same numbers."
          >
            <SavedNote show={q.saved === "timezone"} />
            {q.error === "timezone" && <p className="text-sm text-danger">Choose a time zone.</p>}
            <div className="flex gap-2">
              <select name="timezone" defaultValue={orgTz} className="input" aria-label="Organization time zone">
                {(US_ZONES.some(([z]) => z === orgTz) ? US_ZONES : [[orgTz, orgTz] as const, ...US_ZONES]).map(([z, label]) => (
                  <option key={z} value={z}>
                    {label}
                  </option>
                ))}
              </select>
              <button type="submit" className={`shrink-0 ${buttonClass}`}>
                Save
              </button>
            </div>
          </SettingsCard>
        ) : (
          <p className="text-sm text-text-muted">
            {membership.orgName}&apos;s reports use {zoneLabel(orgTz)} time.
          </p>
        )
      ) : null}
      {noteRow && (
        <SettingsCard
          as="form"
          id="smart-features"
          action={saveSmartFeatures}
          title="Smart features"
          hint="Notes turn into reminders, voice is understood, drafts write themselves."
          details={
            <p>
              To do this, your team&apos;s notes, typed commands and voice recordings are sent to our AI providers (OpenAI and
              Anthropic), who don&apos;t train on them and delete them within 30 days. Turn this off if your clients&apos;
              information can&apos;t leave Surfdesk, for example under VAWA, HIPAA or a grant agreement. Everything keeps
              working with simpler built-in rules, and voice uses each device&apos;s own speech recognition.
            </p>
          }
        >
          <SavedNote show={q.saved === "smart-features"} />
          <label className="flex items-center gap-2 text-sm text-text">
            <input type="checkbox" name="smart_features" defaultChecked={noteRow.smart_features} />
            Use smart features for everyone on the team
          </label>
          <button type="submit" className={buttonClass}>
            Save
          </button>
        </SettingsCard>
      )}
      {noteRow && (
        <SettingsCard
          as="form"
          id="team-sign-in-code"
          action={saveRequireSignInCode}
          title="Sign-in code for everyone"
          hint="Ask every teammate to use a sign-in code, not just a password."
          details={
            <p>
              A sign-in code comes from an authenticator app on their phone, so a stolen password alone can&apos;t open your
              clients&apos; records. Once this is on, anyone without a code (you included) is taken to set one up the next
              time they open Surfdesk. Turning it off later doesn&apos;t remove anyone&apos;s code.
            </p>
          }
        >
          <SavedNote show={q.saved === "team-sign-in-code"} />
          <label className="flex items-center gap-2 text-sm text-text">
            <input type="checkbox" name="require_sign_in_code" defaultChecked={noteRow.require_sign_in_code} />
            Require a sign-in code for everyone on the team
          </label>
          <button type="submit" className={buttonClass}>
            Save
          </button>
        </SettingsCard>
      )}
      {noteFormat && (
        <SettingsCard
          as="form"
          id="note-format"
          action={saveNoteFormat}
          title="Note format"
          hint="The format “Write it up” starts with for everyone on your team."
          details={<p>Anyone can still pick another format for a single note. DAP, BIRP and GIRP are common in social services; a visit summary suits most businesses.</p>}
        >
          <SavedNote show={q.saved === "note-format"} />
          {q.error === "note-format" && <p className="text-sm text-danger">Choose a format.</p>}
          <div className="flex gap-2">
            <select name="note_format" defaultValue={noteFormat} className="input" aria-label="Note format">
              {NOTE_FORMATS.map((f) => (
                <option key={f} value={f}>
                  {FORMAT_DEFS[f].label}
                </option>
              ))}
            </select>
            <button type="submit" className={`shrink-0 ${buttonClass}`}>
              Save
            </button>
          </div>
        </SettingsCard>
      )}
      {noteFormat && (
        <SettingsCard
          as="form"
          id="note-phrases"
          action={saveNotePhrases}
          title="Your note phrases"
          hint="Add phrases your team uses a lot. They appear as tap-to-add buttons in notes."
          details={<p>Surfdesk already includes common phrases; yours show first. Keep them general (no client names or details). The phrases tapped most move to the front for everyone.</p>}
        >
          <SavedNote show={q.saved === "note-phrases"} />
          {(
            [
              ["what", "What happened"],
              ["did", "What you did"],
              ["how", "How it went"],
              ["plan", "Next steps"],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="block space-y-1">
              <span className="text-sm text-text">
                {label} <span className="text-text-faint">(one per line)</span>
              </span>
              <textarea name={key} rows={2} defaultValue={(noteRow?.note_phrases?.[key] ?? []).join("\n")} className="input" />
            </label>
          ))}
          <button type="submit" className={buttonClass}>
            Save phrases
          </button>
        </SettingsCard>
      )}
      {membership ? null : (
        <SettingsCard
          title="Set up your business"
          hint="Add forms, automations and reports, from $19 a month. Add your team whenever you're ready."
          details={<p>Your personal tasks and notes stay private when you add a team.</p>}
        >
          <Link href="/organization/new?kind=business" className={`inline-block ${primaryClass}`}>
            Set up my business
          </Link>
        </SettingsCard>
      )}
    </>
  );
}

async function DataSection({ q }: { q: SettingsQuery }) {
  const [membership, terms, policy, access] = await Promise.all([getMembership(), getTerms(), getMemberPolicy(), getAccess()]);
  // Bulk imports and backup restores need a paid subscription (lib/billing.ts); the server refuses them either way.
  const importsOpen = importsUnlockedFor(access);
  const { error, saved } = q;
  const exports = [
    { table: "people", label: "People" },
    { table: "notes", label: "Notes" },
    { table: "tasks", label: "Tasks" },
    { table: "check_ins", label: terms.checkIns },
    // Outcomes are a Business feature (lib/plan.ts).
    ...(membership?.active ? [{ table: "outcomes", label: "Outcomes" }] : []),
    { table: "exits", label: "Exits" },
    { table: "lists", label: "Lists" },
    { table: "list_items", label: "List entries" },
    { table: "activity", label: "Activity history" },
  ];
  const dangerOpen = error === "clear-confirm" || error === "confirm" || error === "delete-login" || error === "last-admin" || saved === "cleared";
  return (
    <>
      {importsOpen ? (
        <ImportClientsCard />
      ) : (
        <SettingsCard title="Bring in your contacts" hint="Import a spreadsheet of people (CSV or Excel).">
          <ImportLocked canManage={access.canManage} />
        </SettingsCard>
      )}
      {!policy.canExport ? (
        <SettingsCard title="Download your data" hint={MANAGED_DATA_MESSAGE}>
          <p className="text-sm text-text-muted">
            Want Surfdesk for your own tasks, notes and contacts? Start a separate{" "}
            <a href="/individuals" className="text-accent hover:underline">
              Individual account
            </a>{" "}
            with a different email.
          </p>
        </SettingsCard>
      ) : (
        <SettingsCard
          title="Download your data"
          hint="Keep a copy of everything, or open it in Excel or Google Sheets."
          details={<p>The backup file can be brought back into Surfdesk later with &ldquo;Restore a backup&rdquo; below. Spreadsheets are one file for each kind of record.</p>}
        >
          <div className="flex flex-wrap gap-2">
            <a href="/api/export" className={`inline-block ${primaryClass}`}>
              Download a backup of everything
            </a>
          </div>
          <div className="space-y-2">
            <p className="text-sm text-text">Or download one spreadsheet:</p>
            <ul className="flex flex-wrap gap-2">
              {exports.map((e) => (
                <li key={e.table}>
                  <a href={`/api/export?format=csv&table=${e.table}`} className={`inline-block ${buttonClass}`}>
                    {e.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </SettingsCard>
      )}
      {importsOpen ? (
        <ImportBackupCard />
      ) : (
        <SettingsCard title="Restore a backup" hint="Bring back a Surfdesk backup file.">
          <ImportLocked canManage={access.canManage} />
        </SettingsCard>
      )}

      <details open={dangerOpen} className="group space-y-3 rounded-2xl border border-danger/30 p-4">
        <summary className="cursor-pointer list-none text-base font-semibold text-danger">
          Danger zone <span className="text-sm font-normal text-text-muted">— erase data or delete your account</span>{" "}
          <span aria-hidden className="inline-block transition-transform group-open:rotate-90">
            ›
          </span>
        </summary>
        <div className="space-y-3 pt-3">
          <SettingsCard
            as="form"
            id="clear"
            action={clearMyData}
            danger
            title="Erase my data"
            hint="Removes all your people, notes, tasks, lists and history. Your account stays."
            details={
              <p>
                Useful for a fresh start, for example after an import went wrong.
                {membership?.active ? ` ${membership.orgName}'s clients are not affected.` : ""} This can&apos;t be undone, so download a
                backup first.
              </p>
            }
          >
            <label className="block space-y-1">
              <span className="text-sm text-text">
                Type <strong>CLEAR</strong> to confirm
              </span>
              <input name="confirm" autoComplete="off" className="input w-40" />
            </label>
            {error === "clear-confirm" && <p className="text-sm text-danger">Type CLEAR exactly to confirm.</p>}
            <SavedNote show={saved === "cleared"} text="Your data was erased." />
            <button type="submit" className="rounded-full border border-danger px-4 py-1.5 text-sm font-medium text-danger hover:bg-bg-hover">
              Erase my data
            </button>
          </SettingsCard>
          <DeleteAccountCard error={error === "confirm" || error === "delete-login" || error === "last-admin" ? error : undefined} />
        </div>
      </details>
    </>
  );
}

function AboutSection() {
  return (
    <>
      <ContactSupportCard supportEmail={SUPPORT_EMAIL} />
      <div className="card divide-y divide-border-subtle text-sm">
        <a href="/privacy" className="flex items-center justify-between p-4 hover:bg-bg-hover">
          <span className="text-text">Privacy policy</span>
          <span className="text-text-muted" aria-hidden>
            →
          </span>
        </a>
        <a href="/terms" className="flex items-center justify-between p-4 hover:bg-bg-hover">
          <span className="text-text">Terms of service</span>
          <span className="text-text-muted" aria-hidden>
            →
          </span>
        </a>
        <div className="flex items-center justify-between p-4">
          <span className="text-text-muted">App version</span>
          <span className="tabular-nums text-text-muted">{packageJson.version}</span>
        </div>
      </div>
    </>
  );
}

/** Sign out, shown at the bottom of the Settings menu. */
export function SignOutButton() {
  return (
    <form action={logout}>
      <button type="submit" className="w-full rounded-full border border-border px-4 py-2.5 text-sm font-medium text-text hover:bg-bg-hover">
        Sign out
      </button>
    </form>
  );
}
