import { query, queryOne } from "@/lib/db/client";
import { Avatar } from "@/components/ui/Avatar";
import { PersonReferralCard } from "@/components/people/PersonReferralCard";
import { REFERRAL_STATUSES } from "@/lib/referrals-program";
import { orgPlan } from "@/lib/org-plan";
import { appUrl } from "@/lib/email";
import { canSendPaymentLinks } from "@/lib/payments";
import Link from "next/link";
import { getMemberPolicy } from "@/lib/member-policy";
import { formatMoney } from "@/lib/money";
import { listServices, serviceScope } from "@/lib/services";
import { getTerms } from "@/lib/terms-server";
import { notFound } from "next/navigation";
import { isUuid } from "@/lib/ids";
import { NO_BIRTH_YEAR } from "@/lib/parse-person-line";
import { getPerson } from "@/lib/actions/people";
import { getPersonTimeline } from "@/lib/actions/activity";
import { listTasksForPerson } from "@/lib/actions/tasks";
import { listLists, listListsForPerson } from "@/lib/actions/lists";
import { AddToListButton } from "@/components/people/AddToListButton";
import { DemographicSelect } from "@/components/people/DemographicSelect";
import { RefreshOnShow } from "@/components/ui/RefreshOnShow";
import { ETHNICITIES, GENDERS, INCOME_LEVELS } from "@/lib/demographics";
import { listNotesForPerson } from "@/lib/actions/notes";
import { listCheckInsForPerson, listCheckInReasons } from "@/lib/actions/check-ins";
import { PersonTimeline } from "@/components/people/PersonTimeline";
import { EditableField } from "@/components/people/EditableField";
import { ClientLetter } from "@/components/people/ClientLetter";
import { defaultKind as letterKind } from "@/lib/client-letter-shared";
import { formatPhone } from "@/lib/notify/phone";
import { DeletePersonButton } from "@/components/people/DeletePersonButton";
import { PersonNotes } from "@/components/people/PersonNotes";
import { CheckInForm } from "@/components/check-ins/CheckInForm";
import { CheckInRow } from "@/components/check-ins/CheckInRow";
import { TaskRow } from "@/components/tasks/TaskRow";
import { EmptyState } from "@/components/ui/EmptyState";
import { Badge } from "@/components/ui/Badge";
import { isStale, STALE_DAYS } from "@/lib/stale";
import { isNew } from "@/lib/urgency";
import type { Activity } from "@/lib/types";
import { asUser } from "@/lib/db/as-user";
import { requireUserId } from "@/lib/current-user";
import { getTimeZone } from "@/lib/timezone";
import { shortDate } from "@/lib/team";
import { ClientComments, type ClientComment } from "@/components/org/ClientComments";
import { ShareToggle } from "@/components/people/ShareToggle";
import { getMembership } from "@/lib/org";
import { listOutcomes, listPersonOutcomes } from "@/lib/outcomes";
import { PersonOutcomes } from "@/components/people/PersonOutcomes";
import { listExitReasons, listPersonExits } from "@/lib/exits";
import { PersonExit } from "@/components/people/PersonExit";
import { ContactActions } from "@/components/people/ContactActions";
import { PersonCustomFields } from "@/components/people/PersonCustomFields";
import { PersonPrograms } from "@/components/people/PersonPrograms";
import { listPrograms, programsForPerson } from "@/lib/programs";
import { listCustomFields } from "@/lib/custom-fields";
import { dayKey } from "@/lib/tz";

/** Supervisor comments on one of my clients (read through the database's access rules). */
async function listCommentsForPerson(personId: string): Promise<ClientComment[]> {
  const userId = await requireUserId();
  return asUser(userId, (q) =>
    q<ClientComment>(
      `select c.id, c.body, c.created_at, coalesce(u.name, u.email) as author
         from client_comments c left join users u on u.id = c.author_id
        where c.person_id = $1 order by c.created_at desc`,
      [personId],
    ),
  ).catch(() => []);
}

/** node-postgres returns `date` columns as a local-midnight Date; the date input wants YYYY-MM-DD. */
function toDateString(value: string | Date | null): string | null {
  if (!value) return null;
  if (typeof value === "string") return value.slice(0, 10);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
}

function formatBirthday(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    month: "long",
    day: "numeric",
    // Saved without a year (e.g. "05/12" from a list) — don't show the placeholder one.
    year: y === NO_BIRTH_YEAR ? undefined : "numeric",
  });
}

export default async function PersonProfilePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const terms = await getTerms();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const me = await requireUserId();
  const policy = await getMemberPolicy();
  // Everything loads at once (each query is scoped to the user, so a bad id just returns nothing).
  const [person, activity, tasks, lists, notes, checkIns, reasons, allLists, comments, tz, membership, services, scope, outcomes, recordedOutcomes] = await Promise.all([
    getPerson(id),
    getPersonTimeline(id),
    listTasksForPerson(id),
    listListsForPerson(id),
    listNotesForPerson(id),
    listCheckInsForPerson(id),
    listCheckInReasons(),
    listLists(),
    listCommentsForPerson(id),
    getTimeZone(),
    getMembership(),
    listServices(),
    serviceScope(),
    listOutcomes(),
    listPersonOutcomes(id),
  ]);
  const [exitReasons, exits] = await Promise.all([listExitReasons(), listPersonExits(id)]);
  const customFields = await listCustomFields();
  if (!person) notFound();
  // Programs & grants: organization clients only (lib/programs.ts).
  const [programs, personPrograms] = person.org_id && membership?.active ? await Promise.all([listPrograms(), programsForPerson(person.id)]) : [[], []];
  // The signer for client letters (components/people/ClientLetter.tsx).
  const letterSigner = person.org_id
    ? await queryOne<{ name: string | null; email: string; phone: string | null; job_title: string | null }>(`select name, email, phone, job_title from users where id = $1`, [me])
    : null;
  const paymentLinks = await canSendPaymentLinks();
  // Surfdesk Referrals: this client's personal link, the friends they sent, and who referred them (organization clients).
  const referralCard =
    person.org_id && membership?.active
      ? await (async () => {
          const [plan, adv, sent, by, program] = await Promise.all([
            orgPlan(membership.orgId),
            queryOne<{ advocate_token: string }>(`select advocate_token from referral_advocates where person_id = $1 and org_id = $2`, [person.id, membership.orgId]),
            query<{ id: string; first_name: string; last_name: string | null; status: string; created_at: string }>(
              `select id, first_name, last_name, status, created_at from customer_referrals where advocate_person_id = $1 and org_id = $2 order by created_at desc limit 50`,
              [person.id, membership.orgId],
            ),
            queryOne<{ name: string | null; advocate_id: string | null }>(
              `select coalesce(a.display_name, c.referrer_name) as name, c.advocate_person_id as advocate_id
                 from customer_referrals c left join people a on a.id = c.advocate_person_id
                where c.referred_person_id = $1 and c.org_id = $2 order by c.created_at desc limit 1`,
              [person.id, membership.orgId],
            ),
            queryOne<{ org_code: string }>(`select org_code from referral_programs where org_id = $1`, [membership.orgId]),
          ]);
          return {
            business: plan === "business",
            url: adv && program ? `${appUrl()}/r/${program.org_code}/${adv.advocate_token}` : null,
            sent: sent.map((r) => {
              const st = REFERRAL_STATUSES.find((x) => x.value === r.status)!;
              return { id: r.id, name: [r.first_name, r.last_name].filter(Boolean).join(" "), status: r.status, statusLabel: st.label, tone: st.tone, when: shortDate(r.created_at, tz) };
            }),
            referredBy: by?.name ? { name: by.name, personId: by.advocate_id } : null,
          };
        })()
      : null;
  const canTagPrograms = Boolean(membership?.active && (membership.role !== "case_manager" || person.user_id === me));

  const openTasks = tasks.filter((t) => !t.completed);
  const birthday = toDateString(person.birthday as string | Date | null);

  return (
    <div className="space-y-8">
      <RefreshOnShow />
      <div>
        <div className="flex items-center gap-3">
          <Avatar name={person.display_name} id={person.id} size="lg" />
          <h1>
            <EditableField
              personId={person.id}
              field="display_name"
              value={person.display_name}
              placeholder="Name"
              textClassName="page-title"
              required
            />
          </h1>
          {person.exited_on ? <Badge>{terms.exitedLabel.toLowerCase()}</Badge> : isNew(person.created_at) && <Badge tone="new">new</Badge>}
          {person.needs_followup && <Badge tone="attention">follow up</Badge>}
          {isStale(person) && (
            <span title={`No activity in ${STALE_DAYS}+ days`}>
              <Badge tone="attention">stale</Badge>
            </span>
          )}
          {/* Agency clients can only be deleted by the organization's admins (keeps its history and reports intact). */}
          {(!person.org_id || (membership?.active && membership.role === "admin")) && (
            <DeletePersonButton personId={person.id} name={person.display_name} />
          )}
        </div>
        <RegularStats checkIns={checkIns} visitWord={terms.checkInLower} visitsWord={terms.checkInsLower} formatDate={(iso) => shortDate(iso, tz)} />
        {(person.phone || person.email || letterSigner) && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {(person.phone || person.email) && <ContactActions personId={person.id} phone={person.phone} email={person.email} />}
            {letterSigner && (
              <ClientLetter
                personId={person.id}
                personName={person.display_name}
                defaultKind={letterKind({ exit: person.exited_on ? { on: "", reason: "", kind: "neutral" } : null, reached: recordedOutcomes.map(() => ({ name: "", on: "" })) })}
                hasBirthday={Boolean(birthday)}
                programs={personPrograms.map((p) => p.name)}
                signer={{
                  name: letterSigner.name ?? "",
                  title: letterSigner.job_title ?? "",
                  email: letterSigner.email,
                  phone: letterSigner.phone ? formatPhone(letterSigner.phone) : "",
                }}
              />
            )}
          </div>
        )}
        {/* Members can only make a client private if their organization allows it (lib/member-policy.ts); a private one can always be shared. */}
        {membership?.active && person.user_id === me && (policy.canKeepPrivate || !person.org_id) && (
          <div className="mt-2">
            <ShareToggle personId={person.id} shared={Boolean(person.org_id)} orgName={membership.orgName} />
          </div>
        )}
      </div>

      <PersonExit
        personId={person.id}
        personName={person.first_name || person.display_name}
        exits={exits}
        reasons={exitReasons}
        me={me}
        isAdmin={Boolean(membership?.active && membership.role === "admin")}
        today={dayKey(new Date(), tz)}
        dateLabel={Object.fromEntries(exits.map((e) => [e.exitedOn, shortDate(`${e.exitedOn}T12:00:00Z`, "UTC")]))}
      />

      <Section title="Details">
        <div className="grid gap-2 sm:grid-cols-3">
          <div className="sm:col-span-3">
            <Detail label="Goal">
              <EditableField
                personId={person.id}
                field="goal"
                value={person.goal ?? null}
                placeholder="What are they working toward? e.g. Find stable housing"
                textClassName="text-sm text-text"
              />
            </Detail>
          </div>
          <Detail label="Birthday">
            <EditableField
              personId={person.id}
              field="birthday"
              value={birthday}
              placeholder="Add birthday..."
              textClassName="text-sm text-text"
              inputType="date"
              displayValue={birthday ? formatBirthday(birthday) : null}
            />
          </Detail>
          <Detail label="Phone">
            <EditableField
              personId={person.id}
              field="phone"
              value={person.phone}
              placeholder="Add phone..."
              textClassName="text-sm text-text"
              inputType="tel"
            />
          </Detail>
          <Detail label="Email">
            <EditableField
              personId={person.id}
              field="email"
              value={person.email}
              placeholder="Add email..."
              textClassName="break-all text-sm text-text"
              inputType="email"
            />
          </Detail>
          {/* Demographics are for organizations' funder reporting; individuals don't see them (their saved values stay). */}
          {membership?.active && (
            <>
          <Detail label="Gender">
            <DemographicSelect personId={person.id} key={`gender-${person.gender ?? ""}`}
              field="gender" value={person.gender} options={GENDERS} label="Gender" />
          </Detail>
          <Detail label="Ethnicity">
            <DemographicSelect
              personId={person.id}
              key={`ethnicity-${person.ethnicity ?? ""}`}
              field="ethnicity"
              value={person.ethnicity}
              options={ETHNICITIES}
              label="Ethnicity"
            />
          </Detail>
          <Detail label="Income level">
            <DemographicSelect
              personId={person.id}
              key={`income_level-${person.income_level ?? ""}`}
              field="income_level"
              value={person.income_level}
              options={INCOME_LEVELS}
              label="Income level"
            />
          </Detail>
            </>
          )}
          {programs.length > 0 && (
            <PersonPrograms personId={person.id} programs={programs} selected={personPrograms.map((p) => p.id)} canEdit={canTagPrograms} />
          )}
          {customFields.length > 0 && (
            <PersonCustomFields personId={person.id} fields={customFields} values={(person.custom_fields as Record<string, string> | null) ?? {}} />
          )}
        </div>
</Section>

      {referralCard && (
        <PersonReferralCard
          personId={person.id}
          existingUrl={referralCard.url}
          canLink={canTagPrograms}
          business={referralCard.business}
          canRedeem={membership?.role !== "case_manager"}
          sent={referralCard.sent}
          referredBy={referralCard.referredBy}
        />
      )}

      <Section title="Summary">
        <p className="card px-3 py-2.5 text-sm text-text-muted">{person.summary ?? "No summary yet."}</p>
      </Section>

      <ClientComments personId={person.id} comments={comments} canComment={false} formatDate={(iso) => shortDate(iso, tz)} />

      <Section title="Notes">
        <PersonNotes personId={person.id} personName={person.display_name} notes={notes} writeUp />
      </Section>

      <Section title={`${terms.checkIns}${checkIns.length ? ` · ${checkIns.length}` : ""}`}>
        <div className="space-y-3">
          <CheckInForm personId={person.id} personName={person.display_name} noteAfter reasons={reasons} services={services} canAddService={scope.canManage} programs={programs} />
          <ServiceUsage checkIns={checkIns} formatDate={(iso) => shortDate(iso, tz)} />
          {checkIns.length === 0 ? (
            <EmptyState message={`No ${terms.checkInsLower} yet. The first one starts their history.`} />
          ) : (
            <div className="divide-y divide-border-subtle card">
              {checkIns.map((c) => (
                <CheckInRow key={c.id} checkIn={c} showPerson={false} showDay payments={paymentLinks} />
              ))}
            </div>
          )}
        </div>
      </Section>

      {membership?.active && (
      <Section title={`Outcomes${recordedOutcomes.length ? ` · ${recordedOutcomes.length}` : ""}`}>
        <PersonOutcomes
          personId={person.id}
          recorded={recordedOutcomes.map((o) => ({ ...o, dateLabel: shortDate(`${o.achievedOn}T12:00:00Z`, "UTC") }))}
          outcomes={outcomes}
          me={me}
          isAdmin={Boolean(membership?.active && membership.role === "admin")}
          today={dayKey(new Date(), tz)}
        />
      </Section>
      )}

      <Section title="Timeline">
        <PersonTimeline activity={activity as Activity[]} />
      </Section>

      <Section title="Tasks">
        {openTasks.length === 0 ? (
          <EmptyState message="No open tasks for them. All caught up." />
        ) : (
          <div className="divide-y divide-border-subtle card">
            {openTasks.map((task) => (
              <TaskRow key={task.id} task={task} />
            ))}
          </div>
        )}
      </Section>

      <Section title="Lists">
        <div className="flex flex-wrap items-start gap-2">
          {lists.map((list) => (
            <Link
              key={list.id}
              href={`/lists/${list.id}`}
              className="rounded-full border border-border px-2.5 py-1 text-sm text-text hover:border-accent hover:text-accent"
            >
              {list.name}
            </Link>
          ))}
          <AddToListButton
            personId={person.id}
            lists={allLists.map((l) => ({ id: l.id, name: l.name, is_group: l.is_group }))}
            memberOf={lists.map((l) => l.id)}
          />
        </div>
      </Section>
    </div>
  );
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="card px-3 py-2">
      <p className="mb-0.5 tabular-nums text-[11px] uppercase text-text-faint">{label}</p>
      {children}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="section-label mb-3">{title}</h2>
      {children}
    </section>
  );
}

/** "Haircut · 4× · last Nov 3 · $180" for each service this person has had. */
function ServiceUsage({
  checkIns,
  formatDate,
}: {
  checkIns: { service_id?: string | null; reason: string | null; checked_in_at: string; amount_cents?: number | null }[];
  formatDate: (iso: string) => string;
}) {
  const byService = new Map<string, { name: string; count: number; last: string; total: number }>();
  for (const c of checkIns) {
    if (!c.service_id) continue;
    const s = byService.get(c.service_id) ?? { name: c.reason ?? "Service", count: 0, last: c.checked_in_at, total: 0 };
    s.count += 1;
    if (c.checked_in_at > s.last) s.last = c.checked_in_at;
    s.total += c.amount_cents ?? 0;
    byService.set(c.service_id, s);
  }
  const rows = [...byService.values()].sort((a, b) => b.count - a.count);
  if (!rows.length) return null;
  return (
    <div className="card space-y-1.5 px-3.5 py-3">
      <p className="eyebrow">Services</p>
      <ul className="space-y-1 text-sm">
        {rows.map((s) => (
          <li key={s.name} className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span className="text-text">{s.name}</span>
            <span className="tabular-nums text-[0.82rem] text-text-muted">
              {s.count}× · last {formatDate(s.last)}
              {s.total > 0 ? ` · ${formatMoney(s.total)}` : ""}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * A regular at a glance, from the visits already on this page:
 * "Regular since Mar 2026 · 14 visits · $820 spent · usually every 6 weeks · last visit 23 days ago".
 * Spending shows only when visits have amounts; the usual rhythm needs 3+ visits.
 */
function RegularStats({
  checkIns,
  visitWord,
  visitsWord,
  formatDate,
}: {
  checkIns: { checked_in_at: string; amount_cents?: number | null }[];
  visitWord: string;
  visitsWord: string;
  formatDate: (iso: string) => string;
}) {
  if (checkIns.length === 0) return null;
  const times = checkIns.map((c) => Date.parse(c.checked_in_at)).sort((a, b) => a - b);
  const first = times[0];
  const last = times[times.length - 1];
  const spent = checkIns.reduce((n, c) => n + (c.amount_cents ?? 0), 0);
  const DAY = 86_400_000;
  // Usual gap between visits on different days (median, so one long break doesn't skew it).
  const days = [...new Set(times.map((t) => Math.floor(t / DAY)))];
  const gaps = days.slice(1).map((d, i) => d - days[i]).sort((a, b) => a - b);
  const median = gaps.length >= 2 ? gaps[Math.floor(gaps.length / 2)] : null;
  const rhythm =
    median === null ? null : median <= 1 ? "most days" : median < 10 ? `every ${median} days` : median < 60 ? `every ${Math.round(median / 7)} weeks` : `every ${Math.round(median / 30)} months`;
  const ago = Math.floor((Date.now() - last) / DAY);
  const agoText = ago <= 0 ? "today" : ago === 1 ? "yesterday" : `${ago} days ago`;
  const since = new Date(first).toLocaleDateString("en-US", { month: "short", year: "numeric" });
  const parts = [
    checkIns.length > 1 ? `Since ${since}` : null,
    `${checkIns.length} ${checkIns.length === 1 ? visitWord : visitsWord}`,
    spent > 0 ? `${formatMoney(spent)} spent` : null,
    rhythm ? `usually ${rhythm}` : null,
    `last ${agoText}`,
  ].filter(Boolean);
  return (
    <p className="mt-1.5 text-sm tabular-nums text-text-muted" title={`First ${visitWord} ${formatDate(new Date(first).toISOString())}`}>
      {parts.join(" · ")}
    </p>
  );
}
