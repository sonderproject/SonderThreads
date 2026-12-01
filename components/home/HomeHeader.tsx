"use client";

import { useEffect, useState } from "react";

/**
 * Phone Home's opening (Dec 1, 2026): "Good morning, Dana", today's date, and one line on what's ahead.
 * Time of day and date come from the phone's own clock, so they're filled in after it loads.
 */
export function HomeHeader({ name, appointments, due }: { name: string | null; appointments: number; due: number }) {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => setNow(new Date()), []);
  const hour = now?.getHours() ?? 9;
  const hello = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const first = name?.trim().split(/\s+/)[0];
  const parts = [
    appointments ? `${appointments} ${appointments === 1 ? "appointment" : "appointments"}` : null,
    due ? `${due} ${due === 1 ? "task" : "tasks"} due` : null,
  ].filter(Boolean);
  return (
    <header className="space-y-1 sm:hidden">
      <p className="eyebrow">{now ? now.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" }) : " "}</p>
      <h1 className="page-title">
        {hello}
        {first ? `, ${first}` : ""}.
      </h1>
      <p className="text-sm text-text-muted">
        {parts.length ? `Today: ${parts.join(" · ")}.` : "Nothing scheduled today. Tap the circle to add something."}
      </p>
    </header>
  );
}
