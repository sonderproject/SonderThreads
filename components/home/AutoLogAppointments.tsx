"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { autoLogAppointments } from "@/lib/actions/day";

/**
 * Turns finished appointments into logged visits (lib/actions/day.ts autoLogAppointments) right
 * after Home or Insights opens, then refreshes the page if it logged any. It runs from the browser
 * because logging a visit refreshes cached pages, which can't happen while a page is rendering.
 */
export function AutoLogAppointments() {
  const router = useRouter();
  const ran = useRef(false);
  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    autoLogAppointments()
      .then((r) => { if (r.logged > 0) router.refresh(); })
      .catch(() => undefined);
  }, [router]);
  return null;
}
