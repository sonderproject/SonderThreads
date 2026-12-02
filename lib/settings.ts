import { queryOne } from "@/lib/db/client";
import { defaultIdleMinutes, defaultStaySignedIn } from "@/lib/auth";
import { requireUserId } from "@/lib/current-user";
import { DEFAULT_SETTINGS, type UserSettings } from "@/lib/settings-options";

type Row = {
  reminder_lead_minutes: number;
  daily_summary_enabled: boolean;
  daily_summary_chosen: boolean;
  daily_summary_hour: number;
  quiet_hours_enabled: boolean;
  quiet_start_hour: number;
  quiet_end_hour: number;
  idle_timeout_minutes: number;
  stay_signed_in: boolean;
  idle_timeout_chosen: boolean;
  spellcheck: boolean;
  autocorrect: boolean;
};

/** The signed-in user's settings, with defaults for anything never saved. */
export async function getUserSettings(): Promise<UserSettings> {
  const userId = await requireUserId();
  const row = await queryOne<Row>(
    `select reminder_lead_minutes, daily_summary_enabled, daily_summary_chosen, daily_summary_hour, quiet_hours_enabled,
            quiet_start_hour, quiet_end_hour, idle_timeout_minutes, stay_signed_in, idle_timeout_chosen, spellcheck, autocorrect
       from user_settings where user_id = $1`,
    [userId],
  );
  // Until someone picks their own, auto sign-out depends on the account (lib/auth.ts defaultIdleMinutes).
  const inOrg = Boolean(await queryOne(`select 1 from memberships where user_id = $1 and active`, [userId]));
  const idleDefault = defaultIdleMinutes(inOrg) as UserSettings["idleTimeoutMinutes"];
  if (!row) return { ...DEFAULT_SETTINGS, idleTimeoutMinutes: idleDefault, staySignedIn: defaultStaySignedIn(inOrg) };
  return {
    reminderLeadMinutes: row.reminder_lead_minutes as UserSettings["reminderLeadMinutes"],
    // On by default (Dec 2, 2026) until the person chooses for themselves.
    dailySummaryEnabled: row.daily_summary_chosen ? row.daily_summary_enabled : true,
    dailySummaryHour: row.daily_summary_hour,
    quietHoursEnabled: row.quiet_hours_enabled,
    quietStartHour: row.quiet_start_hour,
    quietEndHour: row.quiet_end_hour,
    idleTimeoutMinutes: row.idle_timeout_chosen ? (row.idle_timeout_minutes as UserSettings["idleTimeoutMinutes"]) : idleDefault,
    staySignedIn: row.idle_timeout_chosen ? row.stay_signed_in : row.stay_signed_in || defaultStaySignedIn(inOrg),
    spellcheck: row.spellcheck,
    autocorrect: row.autocorrect,
  };
}
