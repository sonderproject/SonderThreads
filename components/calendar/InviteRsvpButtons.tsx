"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { rsvpInternal } from "@/lib/actions/calendar-invites";
import { RSVP_CHOICES, type RsvpStatus } from "@/lib/calendar-invite-types";
import { Button } from "@/components/ui/Button";

const labels = { accepted: "Accept", tentative: "Maybe", declined: "Decline" };

export function InviteRsvpButtons({ id, value }: { id: string; value: RsvpStatus }) {
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {RSVP_CHOICES.map((choice) => (
          <Button key={choice} type="button" variant={value === choice ? "primary" : "ghost"}
            className="min-h-9" aria-pressed={value === choice} disabled={pending} onClick={() => start(async () => {
              setError("");
              try {
                const result = await rsvpInternal(id, choice);
                if ("error" in result) setError(result.error);
                else router.refresh();
              } catch {
                setError("Couldn't save your response. Try again.");
              }
            })}>{labels[choice]}</Button>
        ))}
      </div>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </div>
  );
}
