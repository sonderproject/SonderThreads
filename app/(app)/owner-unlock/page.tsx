import type { Metadata } from "next";
import Link from "next/link";
import { requireOwnerIdentity } from "@/lib/owner";
import { PASSCODE_MIN, UNLOCK_HOURS, isOwnerUnlocked, ownerPasscodeHash, validResetToken } from "@/lib/owner-passcode";
import {
  changeOwnerPasscode,
  createOwnerPasscode,
  lockOwner,
  resetOwnerPasscode,
  sendOwnerPasscodeReset,
  unlockOwner,
} from "@/lib/actions/owner-passcode";

export const metadata: Metadata = { title: "Command center passcode", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const ERRORS: Record<string, string> = {
  short: `Use at least ${PASSCODE_MIN} characters.`,
  long: "That's too long. Use 100 characters or fewer.",
  match: "The two passcodes don't match.",
  wrong: "That passcode isn't right.",
  locked: "Too many wrong tries. Wait 15 minutes, or reset it by email below.",
  "reset-limit": "A reset link was already sent a few times this hour. Check your inbox.",
  "reset-expired": "That reset link has expired or was already used. Send a new one.",
};

const btn = "rounded-full bg-accent px-4 py-1.5 text-sm font-semibold text-bg hover:bg-accent-dim";

function NewPasscodeFields() {
  return (
    <>
      <label className="block space-y-1">
        <span className="text-xs text-text-muted">New passcode (at least {PASSCODE_MIN} characters)</span>
        <input name="code" type="password" required minLength={PASSCODE_MIN} maxLength={100} autoComplete="new-password" className="input" />
      </label>
      <label className="block space-y-1">
        <span className="text-xs text-text-muted">Type it again</span>
        <input name="confirm" type="password" required minLength={PASSCODE_MIN} maxLength={100} autoComplete="new-password" className="input" />
      </label>
    </>
  );
}

/** Owner only: create, enter, change or reset the command center passcode (lib/owner-passcode.ts). */
export default async function OwnerUnlockPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; sent?: string; reset?: string; change?: string }>;
}) {
  const { userId } = await requireOwnerIdentity();
  const q = await searchParams;
  const hash = await ownerPasscodeHash(userId);
  const unlocked = await isOwnerUnlocked(userId, hash);
  const resetting = q.reset && validResetToken(userId, q.reset, hash);
  const error = q.error ? ERRORS[q.error] : null;

  let title = "Enter your passcode";
  if (!hash) title = "Create your passcode";
  else if (resetting) title = "Set a new passcode";
  else if (q.change && unlocked) title = "Change your passcode";

  return (
    <div className="mx-auto max-w-sm space-y-4 py-6">
      <div className="space-y-1">
        <p className="eyebrow text-text-faint">Command center</p>
        <h1 className="page-title">{title}</h1>
        <p className="text-sm text-text-muted">
          The command center asks for this passcode on each device. It stays open there for {UNLOCK_HOURS} hours.
        </p>
      </div>

      {error && (
        <p role="alert" className="flag text-sm">
          {error}
        </p>
      )}
      {q.sent && (
        <p role="status" className="card p-3 text-sm">
          Reset link sent to your owner email. It works for 30 minutes.
        </p>
      )}

      {!hash ? (
        <form action={createOwnerPasscode} className="card space-y-3 p-4">
          <NewPasscodeFields />
          <button type="submit" className={btn}>
            Save and open
          </button>
        </form>
      ) : resetting ? (
        <form action={resetOwnerPasscode} className="card space-y-3 p-4">
          <input type="hidden" name="token" value={q.reset} />
          <NewPasscodeFields />
          <button type="submit" className={btn}>
            Save and open
          </button>
        </form>
      ) : q.change && unlocked ? (
        <form action={changeOwnerPasscode} className="card space-y-3 p-4">
          <label className="block space-y-1">
            <span className="text-xs text-text-muted">Current passcode</span>
            <input name="current" type="password" required autoComplete="current-password" className="input" />
          </label>
          <NewPasscodeFields />
          <button type="submit" className={btn}>
            Change passcode
          </button>
        </form>
      ) : (
        <form action={unlockOwner} className="card space-y-3 p-4">
          <label className="block space-y-1">
            <span className="text-xs text-text-muted">Passcode</span>
            <input name="code" type="password" required autoFocus autoComplete="current-password" className="input" />
          </label>
          <button type="submit" className={btn}>
            Open command center
          </button>
        </form>
      )}

      {hash && !resetting && (
        <form action={sendOwnerPasscodeReset} className="text-sm text-text-muted">
          Forgot it?{" "}
          <button type="submit" className="underline hover:text-text">
            Email me a reset link
          </button>
        </form>
      )}

      {unlocked && (
        <div className="flex gap-4 text-sm text-text-muted">
          <Link href="/owner" className="underline hover:text-text">
            Back to command center
          </Link>
          {!q.change && (
            <Link href="/owner-unlock?change=1" className="underline hover:text-text">
              Change passcode
            </Link>
          )}
          <form action={lockOwner}>
            <button type="submit" className="underline hover:text-text">
              Lock on this device
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
