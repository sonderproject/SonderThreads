"use client";

import { ReactNode } from "react";
import { MessageSquare, Phone } from "lucide-react";
import { SwipeRow } from "@/components/ui/SwipeRow";

/** A person's row on phones: swipe right to call, left to text. */
export function SwipeRowLink({ phone, children }: { phone: string; children: ReactNode }) {
  const tel = phone.replace(/[^\d+]/g, "");
  return (
    <SwipeRow
      className="rounded-2xl"
      right={{ label: "Call", icon: <Phone className="h-4 w-4" aria-hidden />, onTrigger: () => (window.location.href = `tel:${tel}`) }}
      left={{ label: "Text", icon: <MessageSquare className="h-4 w-4" aria-hidden />, tone: "new", onTrigger: () => (window.location.href = `sms:${tel}`) }}
    >
      {children}
    </SwipeRow>
  );
}
