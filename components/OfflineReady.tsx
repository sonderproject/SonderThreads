"use client";

import { useEffect } from "react";

/**
 * Offline screen (Dec 2, 2026; every signed-in user since the owner tried it): makes sure the service worker
 * is installed and has saved /offline.html, so losing the connection shows a friendly page instead of the
 * browser's error. Rendered by app/(app)/layout.tsx.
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
