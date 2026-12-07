# Weekend update (Dec 5–6, 2026): trial conversion, cancellation, cost visibility

Status: **Phases 1–4 done and pushed (Phase 4 on Dec 7, 2026). Phase 5 waits for the owner's go.** Dec 7: Business trials have no people/form caps and Export everything is open (owner's decision).

## Phase 1 — How access works today

One function decides everything: `computeAccess()` → `decide()` in `lib/billing.ts`, cached per request as `getAccess()`. It returns `state`:
`ok` (full) · `trial` (full, trial running) · `grace` (payment failed, full for 14 days) · `readonly` (view + export) · `setup` (legacy, unused by new accounts).
Nothing is enforced while `STRIPE_SECRET_KEY` is unset (`readonly`/`setup` become `ok`).

| Account state | How it's decided (`lib/billing.ts`) | What the user gets |
|---|---|---|
| Owner master account | `isOwnerAccount` → `ok`, plan `comp` | Everything, never billed |
| Comp / friends & family | `billing_accounts.plan/status = 'comp'` | Everything |
| Individual trial, no card | 7 days from sign-up (`INDIVIDUAL_TRIAL_DAYS`, + owner's `trial_extra_days`) | Full use; imports capped at 25 people, restore locked (`importAllowance`, `noCardYet`) |
| Individual trial, card added | Stripe `trialing` + subscription id → `ok` | **Full use, imports and restore unlocked** (card on file, not yet paid) |
| Business trial, no card | 14 days from org creation (`ORG_TRIAL_DAYS`); legacy orgs 30 days | Full use, no caps (Dec 7, 2026); imports and restore wait for the first payment. Was: DB caps 25 people / 10 form responses, no Admin "Export everything" (`org_trial_limited()` + triggers) |
| Business trial, card added | Stripe `trialing` → `ok`; `org_trial_limited()` false | Everything unlocked |
| Paid | Stripe `active` → `ok` | Everything |
| Cancel scheduled | Still `active`, `cancel_at_period_end = true` | Full until period end (Stripe ends it; webhook `customer.subscription.deleted`) |
| Payment failed | `past_due`/`unpaid` → `grace` for 14 days from `past_due_since`, then `readonly` | Banner "Update payment" |
| Trial expired / subscription ended | No active sub and trial end passed → `readonly` | View + export; every write throws `ReadOnlyError` via `assertCanWrite()`; banner "Subscribe"; nothing is deleted |
| Reactivated | New checkout or `resumeSubscription` → webhook saves `active` → `ok` | Full again, all data still there |
| Invited, not yet joined | Pending invitation → `ok` (no personal trial) | Full until they join the org |

Where the pieces live:
- **Stripe → database**: `app/api/stripe/webhook/route.ts` (signature-checked) → `saveSubscription()` mirrors status, period end, cancel flag, interval into `billing_accounts`. `confirmCheckout()` also saves right after Checkout (it re-reads the subscription from Stripe by session id, so it's still Stripe's word, not the browser's).
- **Checkout / cancel / offers**: `lib/actions/billing.ts` (`startCheckout`, `cancelSubscription`, `resumeSubscription`, `acceptSaveOffer`, `finishWelcome`, `switchToYearly`), UI `components/billing/CancelSubscriptionButton.tsx`, `app/(app)/billing/page.tsx` (welcome screen after checkout), banner `components/billing/BillingBanner.tsx`.
- **Trial emails**: `lib/lifecycle.ts` (`trial_ending` 2 days before, `trial_ended`).
- **Import paths** (all server actions):
  - `lib/actions/client-import.ts` `importClients` (CSV/XLSX/TSV clients) → `importAllowance` cap
  - `lib/actions/import.ts` `importPeopleToList`, `addListItemsToPeople` (list CSV → people) → cap
  - `lib/actions/restore.ts` `restoreBackup` (JSON backup) → blocked without a card
  - `components/org/BulkInviteCard.tsx` (CSV of teammate emails → invites): seat-capped, not a data import; I'll leave it open.
  - Manual entry (people, notes, tasks, quick-add, command box) is never capped.

## Findings (what's different from what you asked for)

1. **Read-only on expiry already exists** and deletes nothing. Gaps: these server actions skip `assertCanWrite()`, so an expired account can still do them: the command box/voice (`lib/actions/command.ts`, `quick-add.ts`), Write a note drafts (`write-up.ts`), person summaries (`summary.ts`), Start my day moves and auto-logging (`day.ts`), team messages (`messages.ts`), and `/api/transcribe`. Several of these call AI, so expired accounts can still cost money. Phase 2 closes them.
2. **Imports unlock on "card on file", not on "paid".** A trial with a card (Stripe `trialing`) can import and restore everything today. You asked for "paid subscription" and "verified Stripe webhook state", which means `active` only. That's a change from the Nov 12 decision. **Decision needed (below).**
3. **Business no-card cap is "25 people however added"** (database trigger), separate from imports. It stays as is; Phase 2 adds the import/restore block on top.
4. **No AI cost logging exists.** `usage_counters` counts calls per user per hour, no tokens, model or cost. Providers: `lib/ai/providers/openai.ts`, `anthropic.ts`, `/api/transcribe` (OpenAI audio, billed per minute, not tokens).
5. **Skip-the-trial coupon** (`strynd_skip_trial_30_once`, 30% once, monthly only) is only offered while `trial`/`setup`, and "first-time only" means "this account never had a Stripe subscription". Expired accounts can't get it today. Nothing stops the same card from getting it again on a new account (the one-trial-per-card check is for trials only).
6. **Cancel flow** has no reason step and no tracking beyond `billing.canceled` / `billing.ended` events. The $5 offer only shows to monthly Individual subscribers who haven't used it. Organizations: only Admins can cancel (`manageable()` uses `canManage`), as you want.
7. `/terms` (lines ~235–244, 276) says imports are limited "until a card is on file" and describes view-only. If #2 changes to "until your first payment", Terms change → bump `LEGAL_VERSION` and add to the lawyer to-do.

## Plan

**Phase 2 — imports, read-only, welcome**
- One server check `importsUnlocked(access)` in `lib/billing.ts`: true for comp, owner, and Stripe `active` (or `past_due` within grace) only. Used by `importClients`, `importPeopleToList`, `addListItemsToPeople`, `restoreBackup`; Business no-card DB caps stay.
- One message everywhere: "Unlock data imports and backup restoration with a paid Surfdesk subscription." with a button to Billing; the import/restore cards show it before a file is picked.
- Close the read-only gaps in finding 1 (`assertCanWrite` in each, `/api/transcribe` returns 402 for read-only). Exports stay open.
- One-time welcome after the first verified `active`: "Welcome to Surfdesk! You can now import your existing data and restore previous backups." (new column `billing_accounts.paid_welcomed_at`, set once; shown on Home).
- Terms wording + `LEGAL_VERSION` bump if you choose "paid" in the decision below. DB test + unit tests.

**Phase 3 — AI cost log (owner only)**
- Table `ai_requests` (server-only): user, org, provider, model, kind, input/output tokens (or audio seconds), estimated cost in cents (price table in `lib/ai/costs.ts`), status, time. Never content.
- Written from both providers and `/api/transcribe`.
- Health tab panel: today / this month, average per trial vs paid user, top 10 heaviest accounts (email + cost), behind `requireOwner()`.

**Phase 4 — conversion offer**
- Reuse `strynd_skip_trial_30_once` (no Stripe changes). Show "Keep everything you've built. Continue with 30% off your first month." in the last 48 hours of a trial and on the expired (read-only) screen, monthly only, with first payment ($6.30 Individual / 70% of the seat price), the normal price after, "billed monthly", and "cancel any time in Billing". No countdown.
- Eligibility server-side in `startCheckout`: never had a Stripe subscription, card fingerprint never used the coupon (new `offer_cards` check), no other discount. Expired accounts become eligible.
- Track `offer.shown`, `offer.clicked`, `offer.checkout`, `offer.converted` in `app_events`; counts on the owner Growth tab.

**Phase 5 — cancel flow**
- Step 1 (optional, Skip): "What's making you leave Surfdesk?" with the 7 reasons + note. Step 2: existing $5 offer where it already applies. Step 3: confirm with the exact date access ends ("You keep full access until Fri, Jan 3, 2027").
- Table `cancel_feedback` (account, reason, note, offer shown/accepted, time). Admins only for organizations (already). Events `cancel.started`, `cancel.offer_shown`, `cancel.offer_accepted`, `billing.canceled`, `billing.reactivated` (resume or new subscription after an end). Reasons and counts on the Growth tab.

## Decisions
- Dec 5, 2026: imports and restores lock until the first payment (not "card on file"). Terms updated, `LEGAL_VERSION` 2026-12-05.1.

## Phase 2 — done (Dec 5, 2026)
- **Server rule**: `importsUnlockedFor()` / `assertImportsUnlocked()` (`lib/billing.ts`, pure rule in `lib/billing-messages.ts`). Unlocked = free for life, or `billing_accounts.paid_at` set and full use (paid or grace). `paid_at` is stamped only in `saveSubscription` when Stripe says `active` (webhook, or the Checkout re-read from Stripe), kept afterwards. Accounts already paying were backfilled as paid and welcomed.
- **Every import path** checks it: `readClientFile` + `importClients` (CSV/Excel), `importPeopleToList` (People/Lists Import), `addListItemsToPeople` (list → people), `previewBackup` + `restoreBackup` (JSON backup). The old 25-person trial allowance is gone. The org no-card DB caps (25 people, 10 responses) are unchanged.
- **UI**: Settings → Your data and the Import box show "Unlock data imports and backup restoration with a paid Surfdesk subscription." with See plans (Admins) or "Ask your organization admin" (others), before any file is picked.
- **Read-only**: the expired banner now says "Turn on your plan" and that everything can still be downloaded. Closed the gaps: command box (+ undo), quick-add AI, Write a note draft/save, person summaries, Start my day (auto-log, move overdue, no-show), team messages (send, edit, delete, new chats), and `/api/transcribe` (501 → device voice). Nothing is ever deleted.
- **Welcome**: one-time banner for Admins/individuals after the first verified payment ("Import now", "Got it").
- **Terms**: Individual and Business trial paragraphs say imports and restores open after the first payment; `LEGAL_VERSION` 2026-12-05.1 (everyone re-agrees); lawyer to-do updated.
- **Checks**: typecheck, lint, `npm test` (212 pass), production build; DB tests `paid-imports` (new), `yearly-billing`, `org-trial`, `restore`, `backup-business` all pass on a throwaway Postgres. Screenshots: `docs/screenshots/weekend/phase2-*.png`.
- **Not tested end to end**: a real Stripe payment flipping `paid_at` in production (needs a live checkout); the webhook path is the same `saveSubscription` the DB test runs.

## Phase 3 — done (Dec 5, 2026)
- **Log**: table `ai_requests` (server-only, RLS with no policies): user, organization, provider, model, kind, input/output tokens, audio seconds, estimated `cost_usd`, `priced`, status, HTTP status, duration, time. No column for prompt or reply text (the DB test checks this).
- **Where it's written**: `chatJson` (OpenAI) and `completeJson` (Anthropic), which every AI text feature uses, with `kind` and `userId` passed by each caller (command box/planner, quick-add, note reading, write-ups, summaries); and `/api/transcribe`. Failed requests are logged too (cost 0). Logging never breaks a feature.
- **Prices** (`lib/ai/costs.ts`, list prices as I know them; confirm against the provider pages): gpt-4o-mini $0.15 / $0.60 per million input/output tokens; Claude Haiku 4.5 $1 / $5; gpt-4o-mini-transcribe $3 audio in / $5 text out; whisper-1 $0.006 a minute. A model missing from the table is counted as "no price", never silently $0.
- **Panel**: Health tab → "AI costs (estimated)": today and this month (requests, failures), average per paid / trial / free user, 10 heaviest accounts, spend by feature. Behind `requireOwner()` like the rest of the page. Pacific time days and months.
- **Checks**: typecheck, lint, `npm test` (215 pass), production build; DB test `ai-costs` passes on a throwaway Postgres. Screenshot `docs/screenshots/weekend/phase3-desktop.png` (sample numbers).
- **Not tested live**: a real OpenAI/Anthropic call writing a row in production. After deploy, use the command box once and check the Health tab.

## Extra — calendar connections (Dec 5, 2026, owner asked: "no pasting links, just a button")
- Settings → Calendar: "Connect Google Calendar" (Google's sign-in screen, then back) and "Connect Apple Calendar" (Apple ID email + app-specific password, with a link to Apple's page). Tick which calendars show; Google also gets a "Surfdesk" calendar with your dated tasks. Paste-a-link is folded away for Outlook and others.
- Checks: typecheck, lint, `npm test` (222 pass), production build; DB test `calendar-connect` (Google and iCloud stubbed: sealed secrets, events read, tasks pushed/edited/completed/deleted, password only sent to iCloud) passes on a throwaway Postgres. Screenshots `docs/screenshots/weekend/calendar-connect-*.png`.
- Not tested live: a real Google or iCloud account (needs the owner's Google Cloud setup and Vercel keys). Privacy policy updated, `LEGAL_VERSION` 2026-12-05.2.
- Skipped: a post-sign-up "connect your calendar" prompt (adds a step for every new account; the buttons sit in Settings and the Calendar page).
