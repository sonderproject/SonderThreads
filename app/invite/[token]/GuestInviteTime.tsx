"use client";

import { useEffect, useState } from "react";

export function GuestInviteTime({ start, end, organizerZone }: { start: string; end: string; organizerZone: string }) {
  const [localZone, setLocalZone] = useState<string | null>(null);
  useEffect(() => setLocalZone(Intl.DateTimeFormat().resolvedOptions().timeZone), []);
  const when = (zone: string) => new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium", timeStyle: "short", timeZone: zone,
  }).formatRange(new Date(start), new Date(end));
  return (
    <dl className="space-y-2 text-sm">
      {localZone && <div><dt className="eyebrow">Your time · {localZone}</dt><dd>{when(localZone)}</dd></div>}
      <div><dt className="eyebrow">Organizer time · {organizerZone}</dt><dd>{when(organizerZone)}</dd></div>
    </dl>
  );
}
