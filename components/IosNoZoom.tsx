"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

/**
 * iPhone Safari zooms the page in whenever a text box with text under 16px is
 * tapped, and leaves it zoomed. On iOS only, `maximum-scale=1` stops that
 * auto-zoom while pinch zoom keeps working (iOS ignores it for pinches).
 * Android is left alone: it doesn't auto-zoom, and there it would block pinch.
 */
export function IosNoZoom() {
  const path = usePathname();
  useEffect(() => {
    const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    if (!ios) return;
    const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    if (meta && !/maximum-scale/.test(meta.content)) meta.content += ", maximum-scale=1";
  }, [path]);
  return null;
}
