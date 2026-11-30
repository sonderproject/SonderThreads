import { heartbeat } from "@/lib/heartbeat";
import { NextResponse, type NextRequest } from "next/server";
import { safeEqual } from "@/lib/auth";
import { query, queryOne } from "@/lib/db/client";
import { deliver } from "@/lib/notify";
import { inQuietHoursSql } from "@/lib/notify/quiet-hours";
import { alertOwner, isLikelyBot, logEvent } from "@/lib/events";
import { runLifecycleEmails } from "@/lib/lifecycle";
import { runAutomations } from "@/lib/automations";
import { purgeExpiredSubmissions } from "@/lib/forms-intake";
import { runWorkflows } from "@/lib/workflows-run";
import { runScheduledReports } from "@/lib/reports-run";
import { sendReferralWebhooks } from "@/lib/referral-webhook";

export const dynamic = "force-dynamic";

/**
 * Sends push/text reminders for tasks that are coming due, and each user's
 * daily summary. Called on a schedule (vercel.json, or any outside cron
 * service) with "Authorization: Bearer $CRON_SECRET" — Vercel Cron adds that
 * header itself. A system job with no signed-in user, so it reads user ids
 * from the rows it acts on rather than requireUserId().
 *
 * Timed tasks are reminded the user's chosen number of minutes before
 * (Settings → Notifications, default 10); all-day tasks (midnight in the
 * user's time zone) at 8am. Each task is reminded once (reminded_at), and
 * anything more than a day overdue is skipped so a first run doesn't flood
 * anyone. During a user's quiet hours nothing is sent; their reminders wait
 * for the first run after quiet hours end.
 *
 * Runs every 5 minutes (vercel.json, Vercel Pro); every send is marked, so repeat runs never double-send.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || !safeEqual(request.headers.get("authorization") ?? "", `Bearer ${secret}`)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const due = await query<{ id: string; user_id: string; title: string }>(
    `update tasks t set reminded_at = now()
      where t.id in (
          select t2.id from tasks t2
            join users u2 on u2.id = t2.user_id
            left join user_settings us2 on us2.user_id = u2.id
           where t2.completed = false and t2.deleted_at is null and t2.reminded_at is null
             and t2.due_at is not null and t2.due_at > now() - interval '1 day'
             and not ${inQuietHoursSql("u2", "us2")}
             and case
                   when (t2.due_at at time zone coalesce(u2.timezone, 'UTC'))::time = '00:00'
                     then t2.due_at + interval '8 hours'
                   else t2.due_at - make_interval(mins => coalesce(us2.reminder_lead_minutes, 10))
                 end <= now()
           order by t2.due_at
           limit 200
           for update of t2 skip locked
        )
      returning t.id, t.user_id, t.title`,
  );

  for (const task of due) {
    // Due tasks already show on the Notifications page, so this only sends.
    await deliver(task.user_id, {
      title: `Due: ${task.title}`,
      href: `/tasks#${task.id}`,
      channels: ["push", "sms"],
    }).catch((err) => console.error("[cron/reminders] send failed", task.id, err));
  }

  const summaries = await sendDailySummaries();
  const stuck = await alertStuckSignups().catch((err) => {
    console.error("[cron/reminders] stuck sign-up check failed", err);
    return 0;
  });
  // Trial emails: welcome, day-3 tip, trial ending/ended (lib/lifecycle.ts).
  const emails = await runLifecycleEmails().catch((err) => {
    console.error("[cron/reminders] trial emails failed", err);
    return 0;
  });
  // Follow-up tasks from Settings → Automations (lib/automations.ts).
  const automated = await runAutomations();
  // Custom automations (When → If → Then, lib/workflows-run.ts).
  const workflows = await runWorkflows().catch((err) => {
    console.error("[cron/reminders] automations failed", err);
    return 0;
  });
  // Scheduled reports (lib/reports-run.ts): counts only, to people inside the account.
  const reports = await runScheduledReports().catch((err) => {
    console.error("[cron/reminders] scheduled reports failed", err);
    return 0;
  });
  // Form responses past their form's "Keep responses" setting are erased.
  const purged = await purgeExpiredSubmissions().catch((err) => {
    console.error("[cron/reminders] form retention failed", err);
    return 0;
  });
  // Surfdesk Referrals: signed webhooks to organizations' own CRMs (lib/referral-webhook.ts).
  const referralHooks = await sendReferralWebhooks().catch((err) => {
    console.error("[cron/reminders] referral webhooks failed", err);
    return 0;
  });
  await heartbeat("cron_reminders_at");
  return NextResponse.json({ reminded: due.length, summaries, stuck, emails, automated, workflows, reports, purged, referralHooks });
}

/**
 * Daily summary: once per local day, at or after the user's chosen hour
 * (outside quiet hours), a short "what's on today" by push/text.
 */
async function sendDailySummaries(): Promise<number> {
  const users = await query<{ user_id: string; tz: string }>(
    `update user_settings us
        set daily_summary_sent_on = (now() at time zone coalesce(u.timezone, 'UTC'))::date
       from users u
      where u.id = us.user_id
        and us.daily_summary_enabled
        and (us.daily_summary_sent_on is null
             or us.daily_summary_sent_on < (now() at time zone coalesce(u.timezone, 'UTC'))::date)
        and extract(hour from now() at time zone coalesce(u.timezone, 'UTC')) >= us.daily_summary_hour
        and not ${inQuietHoursSql("u", "us")}
      returning us.user_id, coalesce(u.timezone, 'UTC') as tz`,
  );

  for (const { user_id, tz } of users) {
    try {
      const counts = await queryOne<{ today: number; overdue: number }>(
        `select
           count(*) filter (where (due_at at time zone $2)::date = (now() at time zone $2)::date and due_at >= now())::int as today,
           count(*) filter (where due_at < now())::int as overdue
           from tasks
          where user_id = $1 and deleted_at is null and completed = false and due_at is not null`,
        [user_id, tz],
      );
      const today = counts?.today ?? 0;
      const overdue = counts?.overdue ?? 0;
      const parts = [
        today === 0 ? "Nothing else due today" : `${today} task${today === 1 ? "" : "s"} due today`,
        overdue > 0 ? `${overdue} overdue` : null,
      ].filter(Boolean);
      await deliver(user_id, {
        title: "Your day",
        body: `${parts.join(", ")}.`,
        href: "/",
        channels: ["push", "sms"],
      });
    } catch (err) {
      console.error("[cron/reminders] daily summary failed", user_id, err);
    }
  }
  return users.length;
}

/** Owner alert: real-looking sign-ups still unconfirmed after an hour (once per person). */
async function alertStuckSignups(): Promise<number> {
  const rows = await query<{ email: string; created_at: string }>(
    `select email, created_at from auth.users
      where email_confirmed_at is null and created_at < now() - interval '1 hour' and created_at > now() - interval '7 days'`,
  );
  const real = rows.filter((r) => !isLikelyBot(r.email));
  // One digest email per run (one email per person hit Resend's rate limit).
  const fresh: typeof real = [];
  for (const r of real) {
    const seen = await queryOne(`select 1 from app_events where kind = 'alert' and meta->>'key' = $1`, [`stuck:${r.email}`]);
    if (!seen) fresh.push(r);
  }
  if (fresh.length > 0) {
    await alertOwner(fresh.length === 1 ? "Someone is stuck at sign-up" : `${fresh.length} people are stuck at sign-up`, [
      ...fresh.map((r) => `${r.email} signed up ${new Date(r.created_at).toUTCString()} but hasn't confirmed their email.`),
      "You can resend their confirmation from the command center.",
    ]);
    for (const r of fresh) await logEvent("alert", "Stuck sign-up alerted", { meta: { key: `stuck:${r.email}` } });
  }
  return real.length;
}
