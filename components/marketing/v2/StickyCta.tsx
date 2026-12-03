"use client";

import { useEffect, useState } from "react";
import { TrackedLink } from "@/components/marketing/landing/Track";

/**
 * Phones only: a "Start free" bar at the bottom of the screen, in thumb reach. It appears once the hero
 * has scrolled away, or from the start with `always` (the homepage, whose hero has no button on phones).
 * It hides near the end of the page, where the closing button takes over.
 */
export function StickyCta({ page, href, always = false }: { page: string; href: string; always?: boolean }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const onScroll = () => {
      const nearEnd = window.innerHeight + window.scrollY > document.documentElement.scrollHeight - 700;
      setShow((always || window.scrollY > 650) && !nearEnd);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [always]);
  return (
    <div
      className={`glass pb-safe-5 fixed inset-x-0 bottom-0 z-30 border-t px-4 pt-3 transition-transform duration-300 sm:hidden ${show ? "translate-y-0" : "translate-y-full"}`}
      aria-hidden={!show}
    >
      <div className="flex items-center gap-3">
        <TrackedLink page={page} cta="sticky_mobile" href={href} className="flex-1 rounded-full bg-accent px-5 py-3.5 text-center text-base font-semibold text-bg">
          {always ? "Start free" : "Get Started Free"}
        </TrackedLink>
        <span className="text-xs leading-tight text-text-muted">
          7 days free
          <br />
          No card
        </span>
      </div>
    </div>
  );
}
