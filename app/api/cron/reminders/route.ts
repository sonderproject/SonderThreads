import { pushTasksToGoogle } from "@/lib/calendar-connect";
import { heartbeat } from "@/lib/heartbeat";
import { NextResponse, type NextRequest } from "next/server";
import { safeEqual } from "@/lib/auth";
import { query, queryOne } from "@/lib/db/client";
import { deliver } from "@/lib/notify";
import { sendPush } from "@/lib/notify/push";
import { morningSummary } from "@/lib/morning-summary";
import { makeTaskToken } from "@/lib/push-task-token";
import { inQuietHoursSql } from "@/lib/notify/quiet-hours";
import { alertOwner, isLikelyBot, logEvent } from "@/lib/events";
import { runLifecycleEmails } from "@/lib/lifecycle";
import { runAutomations } from "@/lib/automations";
import { purgeExpiredSubmissions } from "@/lib/forms-intake";
import { runWorkflows } from "@/lib/workflows-run";
import { runScheduledReports } from "@/lib/reports-run";

export const dynamic = "force-dynamic";

/**
 * Sends push/text reminders for tasks that are coming due, and each user's
 * daily summary. Called on a schedule (vercel.json, or any outside cron
 * service) with "Authorization: Bearer $CRON_SECRET" — Vercel Cron adds that
 * header itself. A system job with no signed-in user, so it reads user ids
 * from the rows it acts on rather than requireUserId().
 *
 * Timed tasks are reminded the user's chosen number of minutes before
 * (Settings → Notifications, default 10; 0 = off, nothing sent); all-day tasks (midnight in the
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
             and coalesce(us2.reminder_lead_minutes, 10) <> 0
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
  // Dated tasks mirrored into each connected Google account's "Surfdesk" calendar (lib/calendar-connect.ts).
  const calendarTasks = await pushTasksToGoogle().catch((err) => {
    console.error("[cron/reminders] Google task sync failed", err);
    return 0;
  });
  return NextResponse.json({ reminded: due.length, summaries, stuck, emails, automated, workflows, reports, purged, calendarTasks });
}

/**
 * Morning summary (upgraded Dec 2, 2026): once per local day, at or after the user's chosen hour (8 AM by
 * default) and outside quiet hours, "Your day: 3 appointments, 2 tasks due. First at 9:30 AM. Top task: …"
 * with Done / Tomorrow buttons for that task (public/sw.js, app/api/push/task). On by default for anyone
 * with phone notifications until they choose in Settings; days with nothing on send nothing.
 */
async function sendDailySummaries(): Promise<number> {
  // Phone-notification users who never opened the setting get it by default: make sure they have a row.
  await query(`insert into user_settings (user_id) select distinct user_id from push_subscriptions on conflict (user_id) do nothing`);
  const users = await query<{ user_id: string; tz: string; explicit: boolean }>(
    `update user_settings us
        set daily_summary_sent_on = (now() at time zone coalesce(u.timezone, 'UTC'))::date
       from users u
      where u.id = us.user_id
        and (us.daily_summary_enabled
             or (not us.daily_summary_chosen and exists (select 1 from push_subscriptions ps where ps.user_id = us.user_id)))
        and (us.daily_summary_sent_on is null
             or us.daily_summary_sent_on < (now() at time zone coalesce(u.timezone, 'UTC'))::date)
        and extract(hour from now() at time zone coalesce(u.timezone, 'UTC')) >= us.daily_summary_hour
        and not ${inQuietHoursSql("u", "us")}
      returning us.user_id, coalesce(u.timezone, 'UTC') as tz, (us.daily_summary_chosen and us.daily_summary_enabled) as explicit`,
  );

  let sent = 0;
  for (const { user_id, tz, explicit } of users) {
    try {
      const d = await queryOne<{ appts: number; first_at: string | null; today: number; overdue: number; task_id: string | null; task_title: string | null; next_title: string | null; next_day: string | null }>(
        `with appts as (
           select starts_at from bookings
            where user_id = $1 and canceled_at is null and starts_at >= now()
              and (starts_at at time zone $2)::date = (now() at time zone $2)::date
           union all
           select starts_at from calendar_invites
            where organizer_user_id = $1 and status = 'active' and starts_at >= now()
              and (starts_at at time zone $2)::date = (now() at time zone $2)::date
         ),
         open_tasks as (
           select id, title, due_at from tasks
            where user_id = $1 and deleted_at is null and completed = false and due_at is not null
              and (due_at at time zone $2)::date <= (now() at time zone $2)::date
         ),
         top as (select id, title from open_tasks order by due_at limit 1),
         next_task as (
           select title, due_at from tasks
            where user_id = $1 and deleted_at is null and completed = false and due_at is not null
              and (due_at at time zone $2)::date > (now() at time zone $2)::date
              and (due_at at time zone $2)::date <= (now() at time zone $2)::date + 7
            order by due_at limit 1)
         select (select count(*) from appts)::int as appts,
                (select to_char(min(starts_at) at time zone $2, 'FMHH12:MI AM') from appts) as first_at,
                (select count(*) from open_tasks where due_at >= now())::int as today,
                (select count(*) from open_tasks where due_at < now())::int as overdue,
                (select id from top) as task_id, (select title from top) as task_title,
                (select title from next_task) as next_title,
                (select trim(to_char(due_at at time zone $2, 'Day')) from next_task) as next_day`,
        [user_id, tz],
      );
      const words = morningSummary({
        appointments: d?.appts ?? 0,
        first: d?.first_at ? { time: d.first_at.replace(":00 ", " ") } : null,
        dueToday: d?.today ?? 0,
        overdue: d?.overdue ?? 0,
        task: d?.task_title ? { title: d.task_title } : null,
        next: d?.next_title && d.next_day ? { title: d.next_title, day: d.next_day } : null,
      });
      const channels: ("push" | "sms")[] = explicit ? ["push", "sms"] : ["push"];
      await sendPush(user_id, { title: words.title, body: words.body, url: "/", ...(d?.task_id && process.env.CRON_SECRET ? { taskToken: makeTaskToken(user_id, d.task_id) } : {}) });
      if (channels.includes("sms")) await deliver(user_id, { title: words.title, body: words.body, href: "/", channels: ["sms"] });
      sent++;
    } catch (err) {
      console.error("[cron/reminders] daily summary failed", user_id, err);
    }
  }
  return sent;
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
