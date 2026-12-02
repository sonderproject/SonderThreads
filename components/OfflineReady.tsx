"use client";

import { useEffect } from "react";

/**
 * Offline screen (Dec 2, 2026), on the owner account only while it's tried out: makes sure the service worker
 * is installed and has saved /offline.html, so losing the connection shows a friendly page. Rendered by
 * app/(app)/layout.tsx when the viewer is the owner; everyone else is unchanged.
 */
export function OfflineReady() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .then(() => navigator.serviceWorker.ready)
      .then((reg) => reg.active?.postMessage({ type: "offline-on" }))
      .catch(() => undefined);
  }, []);
  return null;
}
