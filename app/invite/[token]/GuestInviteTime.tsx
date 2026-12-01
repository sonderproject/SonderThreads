"use client";

import { useEffect, useState } from "react";

export function GuestInviteTime({ start, end, organizerZone, openEnded = false }: { start: string; end: string; organizerZone: string; openEnded?: boolean }) {
  const [localZone, setLocalZone] = useState<string | null>(null);
  useEffect(() => setLocalZone(Intl.DateTimeFormat().resolvedOptions().timeZone), []);
  const when = (zone: string) => {
    const format = new Intl.DateTimeFormat("en-US", { dateStyle: "full", timeStyle: "short", timeZone: zone });
    return openEnded ? format.format(new Date(start)) : format.formatRange(new Date(start), new Date(end));
  };
  return (
    <dl className="space-y-2 text-sm">
      {localZone && localZone !== organizerZone && <div><dt className="eyebrow">Your time · {localZone}</dt><dd>{when(localZone)}</dd></div>}
      <div><dt className="eyebrow">{localZone && localZone !== organizerZone ? `Organizer time · ${organizerZone}` : "When"}</dt><dd>{when(organizerZone)}</dd></div>
    </dl>
  );
}
