import type { Metadata } from "next";
import { FriendReferralPage } from "@/components/referrals/FriendReferralPage";

export const metadata: Metadata = { title: "Refer a friend", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/** Surfdesk Referrals: an organization's public "refer a friend" link (lib/referrals-program.ts). */
export default async function OrgReferralPage({ params, searchParams }: { params: Promise<{ orgCode: string }>; searchParams: Promise<{ sent?: string; error?: string }> }) {
  const [{ orgCode }, sp] = await Promise.all([params, searchParams]);
  return <FriendReferralPage code={orgCode} sp={sp} />;
}
