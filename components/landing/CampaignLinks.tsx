"use client";

import { useEffect } from "react";

const KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_content"] as const;

/**
 * Ad attribution without cookies: when someone lands from a tagged ad link
 * (?utm_source=linkedin&utm_campaign=...), the tags are copied onto this page's
 * sign-up links, so the sign-up form can record which campaign brought them. The same goes
 * for ?ref= from a "Powered by Surfdesk" badge (utm_medium=powered_by, utm_campaign=booking|form|referral).
 * Nothing is stored in the browser.
 */
export function CampaignLinks() {
  useEffect(() => {
    document.querySelectorAll<HTMLAnchorElement>('a[href^="/signup"], a[href^="/get-started"]').forEach((a) => {
      const href = withCampaign(a.getAttribute("href")!);
      if (href !== a.getAttribute("href")) a.setAttribute("href", href);
    });
  }, []);
  return null;
}

/** "Powered by Surfdesk" on customers' public pages (components/marketing/PoweredBy.tsx) links here with ?ref=. */
const POWERED_BY = new Set(["booking", "form", "referral", "referral_widget", "referral-program"]);

/** The campaign tags this visit arrived with: an ad's own tags, or ?ref= from a "Powered by Surfdesk" badge. */
export function campaignTags(search: string): [string, string][] {
  const here = new URLSearchParams(search);
  const tags = KEYS.filter((k) => here.get(k)).map((k) => [k, here.get(k)!.slice(0, 80)] as [string, string]);
  if (tags.length) return tags;
  const ref = here.get("ref");
  if (ref && POWERED_BY.has(ref)) return [["utm_source", "surfdesk"], ["utm_medium", "powered_by"], ["utm_campaign", ref]];
  return [];
}

/** A sign-up link with this visit's campaign tags copied on (browser only). */
export function withCampaign(href: string): string {
  if (typeof window === "undefined") return href;
  const tags = campaignTags(window.location.search);
  if (!tags.length) return href;
  const url = new URL(href, window.location.origin);
  for (const [k, v] of tags) url.searchParams.set(k, v);
  return url.pathname + url.search;
}
