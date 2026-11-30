export const MAX_CALENDAR_ATTENDEES = 20;
export const RSVP_CHOICES = ["accepted", "tentative", "declined"] as const;
export type RsvpChoice = typeof RSVP_CHOICES[number];
export type RsvpStatus = "pending" | RsvpChoice;

export const RSVP_LABEL: Record<RsvpStatus, string> = {
  pending: "Pending",
  accepted: "Accepted",
  tentative: "Maybe",
  declined: "Declined",
};

export function isRsvpChoice(value: unknown): value is RsvpChoice {
  return RSVP_CHOICES.some((choice) => choice === value);
}

export type InviteCandidate = { id: string; name: string; type: "internal_user" | "external_person" };
export type InviteFields = {
  title: string;
  description: string | null;
  location: string | null;
  startsAt: string;
  endsAt: string;
  timezone: string;
};
export type InviteEvent = InviteFields & {
  id: string;
  organizerId: string;
  sequence: number;
  status: "active" | "cancelled";
};
export type OrganizerAttendee = {
  id: string;
  type: InviteCandidate["type"];
  candidateId: string | null;
  name: string;
  rsvp: RsvpStatus;
};

export const CALENDAR_INVITE_SIGNUP = "/signup?ref=calendar_invite";
