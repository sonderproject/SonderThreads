/**
 * Client letters (Nov 30, 2026): a one-tap PDF from a client's profile. Still enrolled → an
 * enrollment letter ("To whom it may concern… enrolled with … since …"); left, or reached goals →
 * a summary of their time in the program. Only these facts go in: no notes, no case details.
 * Plain module (no server imports); tested in scripts/client-letter.test.mts.
 */
export type LetterKind = "enrollment" | "summary";

export type LetterFacts = {
  fullName: string;
  firstName: string;
  orgName: string;
  /** "Month D, YYYY" */
  enrolledOn: string;
  programs: string[];
  goal: string | null;
  /** Goals reached (outcomes) with their dates, oldest first. */
  reached: { name: string; on: string }[];
  visits: number;
  lastVisit: string | null;
  /** Set when the person has left (their current exit). */
  exit: { on: string; reason: string; kind: "positive" | "neutral" | "unplanned" } | null;
  /** "visit" / "check-in" / "meeting", from the organization's wording. */
  visitWord: string;
  visitsWord: string;
};

export type LetterOptions = {
  to: string;
  dob: string | null;
  extra: string | null;
};

export type LetterBody = { salutation: string; paragraphs: string[]; rows: [string, string][] };

/** Enrollment letter while they're active and haven't reached anything yet; a summary otherwise. */
export function defaultKind(f: Pick<LetterFacts, "exit" | "reached">): LetterKind {
  return f.exit || f.reached.length ? "summary" : "enrollment";
}

const programPhrase = (programs: string[]) =>
  programs.length === 0 ? "" : programs.length === 1 ? ` in the ${programs[0]} program` : ` in the ${programs.slice(0, -1).join(", ")} and ${programs.at(-1)} programs`;

export function goalMet(f: Pick<LetterFacts, "reached" | "exit">): boolean {
  return f.reached.length > 0 || f.exit?.kind === "positive";
}

export function buildLetter(kind: LetterKind, f: LetterFacts, o: LetterOptions): LetterBody {
  const salutation = `${(o.to || "To whom it may concern").trim().replace(/[,:]$/, "")},`;
  const born = o.dob ? ` (date of birth ${o.dob})` : "";
  const paragraphs: string[] = [];
  const rows: [string, string][] = [];

  if (kind === "enrollment") {
    const status = f.exit
      ? `${f.firstName} was enrolled until ${f.exit.on}.`
      : `${f.firstName} is currently an active participant${f.visits ? ` and has attended ${f.visits} ${f.visits === 1 ? f.visitWord : f.visitsWord} with us${f.lastVisit ? `, most recently on ${f.lastVisit}` : ""}` : ""}.`;
    paragraphs.push(`This letter confirms that ${f.fullName}${born} has been enrolled with ${f.orgName} since ${f.enrolledOn}${programPhrase(f.programs)}. ${status}`);
    if (f.goal) paragraphs.push(`${f.firstName}'s goal with us: ${tidy(f.goal)}`);
  } else {
    paragraphs.push(`This letter summarizes the time ${f.fullName}${born} has spent with ${f.orgName}.`);
    rows.push(["Enrolled", f.enrolledOn]);
    if (f.programs.length) rows.push([f.programs.length === 1 ? "Program" : "Programs", f.programs.join(", ")]);
    if (f.goal) rows.push(["Goal", tidy(f.goal)]);
    rows.push([
      "Goal reached",
      f.reached.length
        ? `Yes: ${f.reached.map((r) => `${r.name} (${r.on})`).join("; ")}`
        : f.exit?.kind === "positive"
          ? `Yes: ${f.exit.reason} (${f.exit.on})`
          : f.exit
            ? "Not before leaving the program"
            : "Not yet; still working toward it",
    ]);
    rows.push([
      f.visitsWord.charAt(0).toUpperCase() + f.visitsWord.slice(1),
      f.visits ? `${f.visits}${f.lastVisit ? ` (most recent ${f.lastVisit})` : ""}` : "None recorded",
    ]);
    rows.push([
      "Status",
      !f.exit
        ? "Currently enrolled"
        : f.exit.kind === "positive"
          ? `Completed on ${f.exit.on} (${f.exit.reason})`
          : `Left the program on ${f.exit.on} (${f.exit.reason})`,
    ]);
  }
  if (o.extra?.trim()) paragraphs.push(tidy(o.extra));
  paragraphs.push("If you have any questions, please contact me using the details below.");
  return { salutation, paragraphs, rows };
}

/** A sentence ends with a period. */
function tidy(s: string): string {
  const t = s.trim().replace(/\s+/g, " ");
  return /[.!?]$/.test(t) ? t : `${t}.`;
}

export type Signer = { name: string; title: string | null; program: string | null; email: string | null; phone: string | null };

/** The signature block's lines: name; title, program; organization; email · phone. */
export function signatureLines(s: Signer, orgName: string): string[] {
  const role = [s.title?.trim(), s.program?.trim()].filter(Boolean).join(", ");
  const contact = [s.email?.trim(), s.phone?.trim()].filter(Boolean).join("  ·  ");
  return [s.name.trim(), role, orgName, contact].filter(Boolean);
}
