import webpush from "web-push";
import { query } from "@/lib/db/client";
import { inQuietHoursSql } from "./quiet-hours";

/**
 * Web Push (no third-party service): the browser vendor's push server
 * delivers it, signed with our VAPID keys. Generate a key pair once with
 * `npx web-push generate-vapid-keys` and set NEXT_PUBLIC_VAPID_PUBLIC_KEY,
 * VAPID_PRIVATE_KEY and VAPID_SUBJECT (a mailto: or https: URL).
 */
export function pushConfigured(): boolean {
  return !!(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
}

let configured = false;

export type PushPayload = {
  title: string;
  body?: string | null;
  url?: string | null;
  /** Morning summary: a signed token for one task, so the notification's Done / Tomorrow buttons work (public/sw.js). */
  taskToken?: string;
};

/** Sends to every device the user turned push on in. */
export function sendPush(userId: string, payload: PushPayload): Promise<number> {
  return sendPushBatch([{ userId, payload }]);
}

/** Read subscriptions and, when requested, apply quiet hours in one query. */
export async function sendPushBatch(
  notices: { userId: string; payload: PushPayload }[],
  respectQuietHours = false,
): Promise<number> {
  if (!notices.length || !pushConfigured()) return 0;
  if (!configured) {
    webpush.setVapidDetails(
      process.env.VAPID_SUBJECT || "mailto:no-reply@thesurfdesk.app",
      process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!,
      process.env.VAPID_PRIVATE_KEY!,
    );
    configured = true;
  }

  const payloads = new Map(notices.map((notice) => [notice.userId, JSON.stringify(notice.payload)]));
  const subscriptions = await query<{ user_id: string; endpoint: string; p256dh: string; auth: string }>(
    `select s.user_id, s.endpoint, s.p256dh, s.auth from push_subscriptions s
       ${respectQuietHours ? "join users u on u.id = s.user_id left join user_settings us on us.user_id = u.id" : ""}
      where s.user_id = any($1::uuid[]) ${respectQuietHours ? `and not ${inQuietHoursSql("u", "us")}` : ""}`,
    [[...payloads.keys()]],
  );
  const expired: string[] = [];
  const outcomes = await Promise.all(subscriptions.map(async (subscription) => {
    try {
      await webpush.sendNotification({
        endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth },
      }, payloads.get(subscription.user_id));
      return true;
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) expired.push(subscription.endpoint);
      else console.error("[push] send failed", status);
      return false;
    }
  }));
  if (expired.length) await query("delete from push_subscriptions where endpoint = any($1::text[])", [expired]);
  return outcomes.filter(Boolean).length;
}
