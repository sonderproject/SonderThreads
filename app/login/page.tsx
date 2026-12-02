import Link from "next/link";
import { BrandLockup } from "@/components/BrandLockup";
import { Turnstile } from "@/components/auth/Turnstile";
import { login } from "./actions";
import { missingSupabaseConfig } from "@/lib/supabase/env";
import { OAuthButtons } from "@/components/auth/OAuthButtons";
import { PasskeySignIn } from "@/components/auth/PasskeySignIn";
import { passkeysEnabled } from "@/lib/passkeys";

export const dynamic = "force-dynamic";

const ERRORS: Record<string, string> = {
  invalid: "Wrong email or password.",
  captcha:
    "The security check didn't go through. Wait a moment for it to finish (a checkbox may appear above the button), then sign in again.",
  rate: "Too many attempts. Wait a minute and try again.",
  link: "That link has expired or was already used. Sign in, or request a new email.",
  oauth:
    "Google/Apple sign-in didn't go through. Try again, or use your email.",
  oauth_cancelled: "Sign-in was cancelled. Pick an option to continue.",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{
    error?: string;
    next?: string;
    email?: string;
    reason?: string;
    reset?: string;
  }>;
}) {
  const { error, next, email, reason, reset } = await searchParams;
  // Plain sign-in → "Create one" starts the guided set-up; from an invite or another link, keep where they were going.
  const signupHref = next
    ? `/signup?next=${encodeURIComponent(next)}`
    : "/get-started";
  const missing = missingSupabaseConfig();

  return (
    <div className="flex min-h-screen items-start justify-center bg-bg px-4 pt-32">
      <div className="w-full max-w-xs space-y-3">
        <BrandLockup className="mb-2" />
        {error?.startsWith("oauth") && (
          <p className="text-xs text-danger">{ERRORS[error]}</p>
        )}
        <OAuthButtons from="login" next={next} />
        <form action={login} className="space-y-3">
          {missing.length > 0 && (
            <p className="flag text-xs">
              Sign-in isn&apos;t configured yet. Missing: {missing.join(", ")}.
            </p>
          )}
          {reason === "idle" && !error && (
            <p className="text-xs text-text-muted">
              You were signed out after a period of inactivity.
            </p>
          )}
          {/* After the team auto-lock, a glance unlocks it (first, above the password); otherwise it's under Sign in. */}
          {passkeysEnabled() && reason === "idle" && <PasskeySignIn next={next} unlock />}
          {reason === "expired" && !error && (
            <p className="text-xs text-text-muted">It&apos;s been 30 days, so please sign in again to keep your account safe.</p>
          )}
          {reason === "everywhere" && !error && (
            <p className="text-xs text-text-muted">
              You were signed out on all your devices.
            </p>
          )}
          {reset && !error && (
            <p className="text-xs text-accent">
              Password updated. Sign in with your new password.
            </p>
          )}
          {error && !error.startsWith("oauth") && (
            <p className="text-xs text-danger">
              {ERRORS[error] ?? ERRORS.invalid}
            </p>
          )}
          <input type="hidden" name="next" value={next ?? ""} />
          <input
            type="email"
            name="email"
            required
            autoFocus={!email}
            defaultValue={email ?? ""}
            autoComplete="email"
            placeholder="Email"
            className="input tabular-nums"
          />
          <input
            type="password"
            name="password"
            required
            autoFocus={!!email}
            autoComplete="current-password"
            placeholder="Password"
            className="input tabular-nums"
          />
          <label className="flex items-center gap-2 text-xs text-text-muted">
            <input type="checkbox" name="remember" defaultChecked className="accent-[var(--accent)]" />
            Keep me signed in for 30 days
          </label>
          <Turnstile />
          <button
            type="submit"
            className="w-full rounded-full bg-accent px-3 py-1.5 text-sm font-medium text-bg hover:bg-accent-dim"
          >
            Sign in
          </button>
          {passkeysEnabled() && reason !== "idle" && <PasskeySignIn next={next} />}
          <p className="text-center text-xs">
            <Link
              href="/forgot-password"
              className="text-text-muted hover:text-accent hover:underline"
            >
              Forgot password?
            </Link>
          </p>
          <p className="text-center text-xs text-text-muted">
            New here?{" "}
            <Link href={signupHref} className="text-accent hover:underline">
              Create an account
            </Link>
          </p>
        </form>
      </div>
    </div>
  );
}
