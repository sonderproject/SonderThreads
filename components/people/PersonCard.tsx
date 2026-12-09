import Link from "next/link";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Avatar } from "@/components/ui/Avatar";
import { isStale } from "@/lib/stale";
import { isNew } from "@/lib/urgency";
import type { Person } from "@/lib/types";
import { SwipeRowLink } from "@/components/people/SwipeRowLink";

function relativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours === 1 ? "1h ago" : `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "yesterday";
  if (days < 7) return `${days}d ago`;
  const weeks = Math.floor(days / 7);
  return weeks === 1 ? "1w ago" : `${weeks}w ago`;
}

/** `exitedWord`: the badge on an exited person ("exited" for nonprofits, "former" otherwise). */
export function PersonCard({ person, exitedWord = "exited" }: { person: Person; exitedWord?: string }) {
  const fresh = isNew(person.created_at);
  const stale = isStale(person);
  const flag = person.exited_on ? "" : person.needs_followup || stale ? "flag-attention" : fresh ? "flag-new" : "";
  const card = (
    <Link href={`/people/${person.id}`}>
      <Card className={`px-4 py-3 transition-colors hover:border-accent/50 ${flag}`}>
        <div className="flex items-center justify-between gap-2">
          <Avatar name={person.display_name} id={person.id} />
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
            <p className="truncate font-medium text-text">{person.display_name}</p>
            {person.exited_on ? <Badge>{exitedWord}</Badge> : fresh && <Badge tone="new">new</Badge>}
            {!person.exited_on && person.needs_followup && <Badge tone="attention">follow up</Badge>}
            {!person.exited_on && stale && <Badge tone="attention">stale</Badge>}
          </div>
          <span className="shrink-0 tabular-nums text-[11px] text-text-faint">
            {relativeTime(person.last_activity_at)}
          </span>
        </div>
      </Card>
    </Link>
  );
  // Phones: swipe right to call, left to text, when there's a number.
  if (!person.phone?.trim()) return card;
  return <SwipeRowLink phone={person.phone}>{card}</SwipeRowLink>;
}
