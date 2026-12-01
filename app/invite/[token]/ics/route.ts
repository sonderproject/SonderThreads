import { guestInviteDownload } from "@/lib/calendar-invites";
import { eventDownload } from "@/lib/event-download";

export const dynamic = "force-dynamic";

/** Guest invitation → calendar file (Apple Calendar, Outlook). */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return eventDownload(() => guestInviteDownload(token));
}
