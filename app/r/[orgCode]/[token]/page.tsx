import type { Metadata } from "next";
import { FriendReferralPage } from "@/components/referrals/FriendReferralPage";

export const metadata: Metadata = { title: "Refer a friend", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/** A client's personal referral link (Business): credits them without showing who they are. */
export default async function AdvocateReferralPage({
  params,
  searchParams,
}: {
  params: Promise<{ orgCode: string; token: string }>;
  searchParams: Promise<{ sent?: string; error?: string }>;
}) {
  const [{ orgCode, token }, sp] = await Promise.all([params, searchParams]);
  return <FriendReferralPage code={orgCode} token={token} sp={sp} />;
}
