# Surfdesk — Product Reference

*What Surfdesk is, everything it does, how it's protected, and what's next. Written from the code as of Dec 9, 2026, not from marketing copy. Keep it current: when a feature ships or changes, update the section it belongs to.*

---

## 1. What Surfdesk is

Surfdesk is an **everyday organizer for people with a lot to keep track of**, with client management built in rather than bolted on. One place holds your tasks, notes, lists, reminders and calendar, plus the people you work with, every visit with them, follow-ups, bookings and the reports that come out of all of it.

The core idea: **you type or say it the way you'd say it out loud, and Surfdesk files it.** "Remind me to call Maria Thursday", "Ana – haircut $45", "Marcus got the job at Amazon", "milk, eggs and bread" each land in the right place (a task, a visit with revenue, a note with an outcome suggestion, a shopping list) without picking a screen first.

It grows with the user:

- **One person** uses it as a personal organizer, plus light client work if they freelance or run a one-person business.
- **A business or nonprofit** adds a team, shared client records, forms, automations, reports, team chat and admin controls.

The same app serves two organization versions that differ only in words and reports:

| | Business version | Nonprofit version |
|---|---|---|
| Visits are called | Visits | Check-ins |
| Report is called | Insights | Impact |
| Report shows | Revenue from service prices | Demographics for funders and boards |
| Leaving client | "Mark as former customer" | "Exit from program" / "Re-enroll" |

Individuals see "Meetings" and "Insights".

**Who it's for:** busy professionals, freelancers and solo business owners, any business with repeat customers (salons, spas, gyms, coaches, trainers, clinics, contractors and trades, consultants, agencies), and nonprofits running programs.

**The problem it solves:** people juggle a notes app, a reminders app, a calendar, a spreadsheet of clients and a group text. Things fall through the cracks (missed follow-ups, lost notes, hand-counted reports). Surfdesk replaces that stack with one place that understands plain sentences.

---

## 2. Plans, pricing and trials

| Plan | Price | Who | Trial |
|---|---|---|---|
| **Individual** | $9/month | One person | 7 days, **no card needed** |
| **Business** | $19 per person/month, 1–18 people | Any organization, including a business of one | 14 days, **no card needed** |
| **Organization** | $349/month with 20 seats included, $15 per extra seat | 19 people or more | 14 days, **no card needed** |
| **Enterprise** | Custom | Large organizations | Talk to us |

- **Skip the trial**: 30% off the first month.
- **Cancel flow**: a one-time optional "$5 for 2 months" offer before cancelling.
- **One trial per card, ever**, and one account per mobile number (stored as a hash), so trials can't be farmed.
- **Imports and restores need a paid plan** (Dec 5, 2026): importing people from a file (Settings → Your data, the People/Lists "Import" button, turning a list into people) and restoring a backup open only after Stripe confirms the first payment, so a trial (card or not) can't be reset by export → new account → import. Trials see "Unlock data imports and backup restoration with a paid Surfdesk subscription." with a See plans button; adding people one at a time and exports are never limited. After the first payment, admins see a one-time "Welcome to Surfdesk! You can now import your existing data and restore previous backups."
- **When a trial or plan ends** the account is view-only: everything stays visible and downloadable, nothing is deleted, a "Turn on your plan" banner shows, and nothing can be added or changed, including the command box, voice, Write a note drafts, team messages and Start my day (no AI runs; voice falls back to the device's own recognition).
- **Business trial without a card** (since Nov 30, 2026): no limits during the trial (Dec 7, 2026): any number of people and form responses, and Admin "Export everything" works. Only importing from a file and restoring a backup wait for the first payment. Admins get "trial ends in 2 days" and "trial ended" emails. Adding a card keeps the days left and counts as that card's one trial.
- **30% off the first month** (conversion offer, Dec 7, 2026): in the last 48 hours of a trial, and once a trial has ended without a subscription, the top banner says "Keep everything you've built. Continue with 30% off your first month." and Billing leads with that button (Individual $6.30, then $9; Business 70% of the seat price, then the full price; monthly only; no countdown). Only for accounts that never had a subscription, people who can pay (individuals, organization Admins), and never stacked with another code. Reuses the existing skip-the-trial coupon. Each discounted first payment's card is recorded; if the same card gets it on another account the owner is told (nothing is charged or changed). The owner's Growth tab shows saw it / opened it / went to pay / paid for the last 30 days.
- **Canceling** (Dec 7, 2026): one optional question, "What's making you leave Surfdesk?" (Too expensive, Not using it enough, Missing a feature, Technical issues, Switching to another platform, No longer need it, Other, with an optional note, or Skip), then the one-time "$5 for 2 months" offer where it applies ("No thanks, cancel" cancels right there), otherwise a confirm that names the exact day access ends. The owner's Growth tab shows the reasons, recent notes, the offer taken and people who came back.
- **Friends & family link**: a private sign-up link makes accounts free for life (capped at 25, guess-protected, every use emailed to the owner).
- **Monthly or yearly** (Dec 3, 2026): yearly is 2 months free ($90 Individual; $190 a seat, $3,490 for 19–20, $150 per extra seat) and picked by default. No refunds on yearly: cancelling stops the renewal and access lasts to the end of the year. Added seats are charged now; removed seats aren't refunded. Monthly plans can switch to yearly in Billing (unused month credited). A reminder email goes out about 30 days before each yearly renewal.
- Billing runs on Stripe (live). Payment failures send an email; the webhook is monitored on the owner Health page.

**What Business adds over Individual:** smart forms, custom automations, the reports dashboard and scheduled report emails, branded PDF reports, outcomes, custom fields, referrals, team, roles and team chat. Individuals never see locked tabs for these. The pages simply don't exist for them, and anything they saved comes back if they upgrade.

---

## 3. The core organizer (every account)

### Home
- A day view: today's tasks, a mini calendar, people who need attention, recent people and notes.
- A sky card with current weather and sunrise/sunset (approximate location, no permission prompt).
- **Notifications page**: everything due, overdue and coming up, plus upcoming client birthdays ("Today", "Tomorrow", "Fri, Oct 10").
- A three-step "Getting started" checklist for new accounts (add a person, log a visit, then invite a teammate or write a note). It ticks itself off from real data and can be hidden.

### The command box (type or say it)
- One box on every page (⌘K / Ctrl+K on computers; on phones, "Type instead" on the voice screen) that understands plain sentences:
  - **Tasks and reminders** with dates and times ("call Jasmine Friday at 3"), including recurring ones.
  - **Notes**, attached to a person when one is named.
  - **People**: "add Marcus Johnson 555-0100".
  - **Visits with a service and price**: "Ana – haircut", "Marcus bought catering $200", "Jo had a consultation yesterday". These are deliberately strict so they never guess wrong.
  - **Lists**: "add milk and eggs to groceries".
  - **Updates** to a person's status, and **search** across everything.
  - Several commands in one sentence (a batch). A comma before "remind me" starts a new one: "Marcus bought catering $200, remind me to follow up Friday" logs the visit and sets the reminder.
  - "Jordan check-in – housing intake" and "Ana visit: haircut" log a visit or check-in too.
  - Type `@` to pick a person or `#` to pick a list as you write. `@` shows your 10 most recent people at once and searches everyone after two letters.
  - **Check-ins by voice or typing** (Dec 1, 2026): "check in Maria", "check Maria in", "log a visit with Maria" or "Maria is here" logs a visit now. "Check in with Maria" is a follow-up, not a visit; a future time makes a calendar event instead.
- **Quick-add buttons** for a person, note, list or task, and `/` jumps to search from anywhere. Picking a person in the quick note/task forms shows your recent people and searches everyone as you type.
- **Outcome suggestions**: "Marcus got the job at Amazon" suggests the "Got a job" outcome; the person confirms with one tap, and nothing is recorded automatically.
- **AI is optional.** With OpenAI or Anthropic configured it reads messier sentences. If the AI is down or not set up, a built-in parser takes over silently, so the product works with zero AI.
- **Voice**: tap the mic and talk; the command runs by itself when you stop (no Enter needed) and shows what it did with a link. Every device records and transcribes through OpenAI (browsers' built-in recognition was silent on iPhone and in Chrome on many computers); the browser's own recognition is only a fallback. While recording, fields show "Listening… talk, then tap the mic to stop", then "Writing it down…". Per-user caps.
- **Client letters** (Nov 30, 2026): "📄 Letter" on a client's profile makes a PDF on your organization's letterhead in one tap. **Enrollment letter**: "To whom it may concern, this letter confirms that Dana Lee has been enrolled with Harbor Community Services since March 3, 2026 in the Rapid Rehousing program. Dana is currently an active participant…" **Program summary**: when they joined, their program, their goal, whether they reached it (and when), visits, and how it ended. Choose the To line, add a sentence, optionally include date of birth; signed with your name, title, program, email and phone (your title is remembered). Each profile has a one-line Goal. Notes and case details are never included; every letter is in the activity log.
- **Invite by voice** (Dec 1, 2026): "send a calendar invite to sjohnson tomorrow at 9", "send Sam an invite for Friday at 3 about the budget" or "invite Sam and Maria to Planning Monday at 10" sends it: teammates get it in the app, contacts by email. It matches names, emails and "S Johnson"-style names, and when a name could be more than one person it asks "Which Johnson did you mean?" with a button for each. It never guesses. With no time said, it opens the invitation with the people filled in.
- **Talk to it (phones Dec 1, desktop Dec 2, 2026)**: the middle of the phone tab bar is a voice circle; on a computer, a tiny live orb in the top bar (hover: "Speak, and I'll handle it") opens the same screen. Tap it and a glowing orb listens; say "log a visit with Maria, haircut, she's back in two weeks" and it's filed (visit, reminder), with a card for each thing it did and one Undo that takes all of it back (misheard name, wrong person). The orb is small and translucent, its edge dissolving into fine dust; it breathes, swells as you speak and spins while working. It stops when you pause or tap it. The phone tab bar is Home · Tasks · voice circle · People · Menu; Menu (Dec 8, 2026) opens big tiles for everything else, Calendar first. On phones (Dec 9, 2026): swipe a note right to pin, left to delete (with Undo); swipe a person right to call, left to text; drag any sheet down to close it; pull down to refresh in the Home Screen app; iPhone no longer zooms in when you tap a text box. Phone Home opens with a personal greeting and today's count of appointments and tasks.
- **Notes that learn** (Dec 1, 2026): writing a note for a client opens with "Since last time" (their goal, the last note, your open follow-ups for them, each one tap to add). Phrases you write often for different clients come back as tap-to-add chips, and follow-ups you usually set ("Check in with … in 14 days") are one tap. It learns your patterns, never one client's details: a phrase is offered only after you've used it for three different people and never if it holds a name. AI drafts also know the client's own story.
- **Notes that think** (Dec 1, 2026): with AI on, every note you save is read for what should happen next. "Coming back tomorrow, getting a phone" becomes "Cristian coming in" and "Get Cristian's new phone number" for tomorrow, with Undo; softer ideas arrive as one-tap suggestions; a stated goal fills the person's empty Goal. The note saves instantly; the reading happens right after, in the background. Admins can turn all of this off for their team (Settings → Organization → Smart features, on by default): then nothing goes to an AI provider, everything uses the built-in rules, and voice uses the device's own speech recognition. Without AI, the simpler word rules still catch "remind me to…".
- **Appointments log themselves** (Dec 1, 2026): once a booking or calendar invitation with a client is over, it becomes a logged visit at that time, with the client's usual service and price, without anyone tapping anything. Home shows them under "Logged for you" for a day, with "Add a note" and "No-show" (which removes the visit and adds a reschedule task). This replaced the "Did these happen?" questions.
- **Start my day** (Nov 30, 2026): a card at the top of Home with only what needs you today: appointments today, overdue tasks (move them all to today, tomorrow or next week in one tap, keeping their times), birthdays, and the visits logged for you from finished appointments (see above).
- **This week so far** (Dec 1, 2026): a line on Home with tasks done, visits and money booked (people served for nonprofits) since Monday; hidden while the week is empty. When today's tasks are all done, Home and Tasks say "Today is clear." with the count, and checking off a task gets a small pop and a light buzz on phones.
- **First-day pages** (Dec 1, 2026): a brand-new account sees People, Tasks, Notes and Lists as a faded example of what they will look like with one clear button ("Add your first person", "Add your first task"…), instead of an empty box.
- **Faces and icons** (Dec 1, 2026): every person and teammate has an initials avatar in a color of their own (people cards, list, profile, Team, Messages); the top bar, Workspace menu and phone menu have line icons, and organization members get a mail icon with the unread count next to the bell. No emoji anywhere in the app.
- **Notes that write themselves** (Nov 30, 2026): right after a visit/check-in is logged, Surfdesk offers a ready-made note: the date, service and program are filled in, plus "Followed up on the last plan: …" from the person's previous note. Tap phrases under each section to add them ("Engaged and cooperative.", "Provided resource referrals."); phrases with ⏰ also add a dated follow-up task ("Follow up in 1 week" → "Follow up with Dana", next week). "Same as last time" copies this person's last note; "Describe it instead" lets you talk it through; "Polish the wording" tidies it with AI. One tap on Save note, or Skip. Admins add their own phrases in Settings → Organization; the phrases your team taps most move to the front (counts only; other clients' notes are never used).
- **Write it up** (Nov 30, 2026): on a person's Notes, "✎ Write it up" turns a rough recap (typed or spoken) into a clear, structured note: DAP (Data, Assessment, Plan), BIRP or GIRP for organizations, or a Visit summary (what happened, next steps). The AI uses only what you said (no invented facts, no diagnoses); you edit every section and choose which suggested follow-up tasks to keep before anything is saved. Admins pick the team's default format in Settings → Organization; anyone can switch formats per note. No SOAP/clinical format. With AI off, your words go in the first section to finish by hand.
- **Say anything** (Nov 30, 2026): with AI on, one AI call turns whatever you say or type into up to 6 actions, each put where it belongs: a note (on a person or general), a task/reminder (due date, repeat), a calendar event, a logged visit/meeting (with a known service and amount), a new contact (name, email, phone), a status or next-step update, adding to or creating a list, or a search. Example: "Had lunch with Ava, she's starting the new job Monday, remind me to send her the contract Friday, put her on the VIP list and set up coffee with her next Monday at 8:30" → meeting logged, note, status, Friday reminder, VIP list, calendar event. Every action is checked before it runs (`lib/ai/planner-shared.ts`, test `scripts/planner.test.mts`): only the user's own People (never guessing between two with the same first name), times in the user's zone, no future "visits", unknown action types dropped; it can't email or invite anyone, and deletes only what the user asks to delete (see Spoken deletes). The result lists each step with a link. Uses the same AI usage cap; AI off, failed or over the cap → the built-in rules below.
- **Spoken deletes and corrections** (Dec 6, 2026): "erase Adam", "No, delete Adam. Thank you.", "delete the task call the landlord", "get rid of the VIP list", "scratch that" delete (to the trash) with one Undo that brings it back. Word rules first, no AI (`lib/ai/remove-request.ts`, lookups in `lib/remove-core.ts`, `runRemove` in `lib/actions/command.ts`); the planner has a "remove" step for deletes inside longer sentences. People match only by exact name or first name. It deletes at once only when the match is clear and low-stakes (Dec 7, 2026): something made in the last hour (a mistake being corrected) or an open task named exactly. Anything older asks first, saying what goes with it ("Delete Maria Lopez? That includes 14 visits and 6 notes.") with one Delete button; a note found only by its text always asks; several matches always show one button each. Nothing is deleted until the tap. "Scratch that" takes the newest thing made in the last 15 minutes. Shared clients can still only be deleted by an Admin. New contacts keep who they are: "add Andrew as a potential business partner, he owns a print shop in Chula Vista" adds Andrew with that as a note, and one spoken name is one person. Voice transcription gets the user's recent contacts' names as spelling hints. Two people with the same name are never guessed between: "note on Andrew" with two Andrews asks which (a button each, showing their email, phone or date added), and "add Andrew" when an Andrew exists asks "same person or someone new?"; nothing is saved until the tap. Tests: `scripts/remove-request.test.mts`, `scripts/planner.test.mts`, `scripts/db-tests/remove-command.test.ts`.
- **Calendar events by voice or typing** (Nov 30, 2026): "Schedule a meeting at 5 tomorrow", "Set up a call with Thomas Friday at 3", "Book an appointment with the landlord tomorrow at 10" → a 1-hour event on your Calendar ("Call with Thomas Reed"). Nobody is invited or emailed. Without a day or time it stays a task.
- **Meeting recaps** (Nov 30, 2026): "I met with Thomas today and he wants to go through with the proposal" (also "talked to…", "spoke with…", "had a call with…") → the recap as a note on Thomas, the meeting logged as a visit/check-in (counts in Insights; "yesterday" logs it yesterday), and a task "Follow up with Thomas: wants to go through with the proposal" due tomorrow 9 AM (or the day you say: "follow up Friday"). A new name is added to People. (`lib/ai/meeting-intents.ts`, test `scripts/meeting-intents.test.mts`)
- **Android share sheet**: share text from any app into Surfdesk and it lands in the command box.
- Forgiving search everywhere: partial words, typos and word starts all match.

### Tasks
- Due dates and times, recurring tasks (the next one is always in the future, even if you complete a task weeks late), linked to a person or list.
- Select several to complete or delete at once. Completing, deleting or moving anything shows an **Undo** bar for a few seconds.
- **Quick-add boxes read like the command box** (Dec 3, 2026): the calendar's add box, New task and the + menu's task pull the day, time and repeat out of the title ("Poinsettia Bowl at 2pm" → 2 PM on the picked day, titled "Poinsettia Bowl"; "Call Sam Friday at 3"; "Standup every Monday at 9am"). The day picked in the form stays unless the text names another; the calendar box defaults to 9 AM, a task with a date and no time is all-day. Free word rules first, instantly; only when they find nothing but the words still sound dated ("lunch with Sam the day after the bowl game") the AI is asked for title, date, time, repeat and person (a person is linked only when the name fits exactly one contact). The AI step counts against the command cap and is skipped when an organization turned Smart features off; off, over the cap, slow (4 s) or failing, the rules' answer is used quietly. Code: `lib/quick-add.ts`, `lib/actions/quick-add.ts` (`readQuickAdd`), `readWhen` in `lib/ai/date.ts`; test `scripts/quick-add.test.mts`.
- **Always private to their owner**, even inside an organization. Managers and Admins never read another person's tasks; organization reports can only count them.

### Notes
- Free-text notes, either standalone or about a person, with categories. Grouped by Today, Yesterday, This week and earlier.
- **Pin** important notes to the top; open any note full screen for longer writing.
- **Note page** (`/notes/new`, "+ New note" on Notes): edits like iPhone Notes, formatted as you type (Dec 8, 2026; Tiptap editor, `components/notes/rich-editor.ts`). No `**` or `- [ ]` marks on screen: typing `- `, `1. `, `[ ] ` or `## ` makes a list, checklist or heading; round tick boxes; pasted lists come in formatted. Toolbar (sits above the keyboard on phones): bold, italic, heading, lists, checklist, a mic that dictates at the cursor, and **Make task** (the line the cursor is on becomes a task for the note's person, dated if it says when, "call Sam Friday"; shown as a small "→ task" pill, with Undo). Smart touches, no AI and nothing sent anywhere (`lib/note-smart.ts`): "About Dana Lopez? Link" when the note names exactly one person in People (never guesses); typing @ lists people and tags one (links the note if it has no person); ticked checklist items move below the open ones; a "Task?" hint on the line you're on when it reads like a to-do; list items drag to reorder. Bold title that wraps, centred date, "+ Add a person" chip, "Done" on phones. **Aa** picks the typeface (Sans, Serif: Newsreader, Mono: JetBrains Mono; free OFL fonts, self-hosted) and text size (15–26px, default 17), saved per device. Still stored as plain text (`lib/note-rich.ts` converts both ways), so exports, backups, search and note reading are unchanged. Tests: `scripts/note-rich.test.mts`, `scripts/note-smart.test.mts`.
- **On phones** (Dec 9, 2026): swipe a note card right to pin or unpin, left to delete (with Undo).
- Notes about a person feed an **AI summary** on their profile (short summary plus current status and next step), regenerated in the background.
- Text boxes grow as you type.
- **Spell check and autocorrect** (Settings → Account → Typing). Spell check (on by default) underlines misspellings in every text box. Autocorrect (off by default) fixes about 200 common typos as you type ("teh" → "the", "dont" → "don't"); Backspace right after a fix undoes it. Names, emails, links and numbers are never changed.

### Lists
- Simple checklists (groceries, packing) and **group lists** of people (a cohort, a class, a team).
- Export a list as PDF or Excel, share it from a phone, or email everyone on a group list through your own email app.
- "Add to People" turns list items into person profiles (name, birthday and phone split out).

### Calendar
- Month view of tasks, birthdays and appointments.
- **Connect Google or Apple Calendar with one button** (Dec 5, 2026; Settings → Calendar, also linked from the Calendar page): Google signs in through Google's own screen; Apple takes the Apple ID email and an app-specific password (with a link to Apple's page). Live since Dec 8, 2026. Ticked calendars' events show alongside Surfdesk items, read live and never saved (Apple now; Google once Google approves event reading: until then Connect Google only asks to put tasks in Google, so there's no "unverified app" warning, and `GOOGLE_CALENDAR_READ=on` turns reading on). With Google, dated open tasks also go on a separate "Surfdesk" calendar in Google, updated every 5 minutes (titles and times only; completed or deleted tasks are taken off). Disconnect removes our access and that calendar. Tokens and passwords are stored encrypted and never sent to the browser. Code: `lib/calendar-connect.ts`, `lib/calendar-connect-core.ts`, `lib/actions/calendar-connect.ts`, `components/settings/CalendarConnect.tsx`; tests `scripts/calendar-connect.test.mts`, `scripts/db-tests/calendar-connect.test.ts`.
- **Link outside calendars** (Outlook, Calendly, Cal.com, or anything else) by private .ics link; folded under "Paste its link" once the buttons are on.
- **Subscribe to Surfdesk from your phone's calendar**: one tap on "Add to Google Calendar" or "Add to Apple Calendar" (logo buttons) puts your tasks there through a private feed link; the copyable link is folded under "Outlook or another app?".
- **Calendar invitations**: choose teammates and people with email in Calendar, or type “Invite @Ana, Jordan to Project planning tomorrow at 3 pm” in the Command Box to open a draft. Organizers can edit or cancel an invitation and see RSVP status. Teammates can Accept, Maybe or Decline in Calendar or Notifications. Accepted and organized invitations block booking and display as Busy in Team Calendar.
- **Guest invitations**: each emailed invitation has its own private RSVP link, a calendar attachment, and a “Sign up with Surfdesk” link. The RSVP page shows both the guest’s local time and the organizer’s time zone. A signed-in guest can save a private copy to their calendar. Email attachments, email text and push notifications use generic event labels and never show other guests. Responses appear in the organizer’s Notifications and on the linked person’s timeline.
- **Simple, shareable invitations** (Dec 1, 2026): the form is What, When and Who; the end time is optional and follows the start when added; place, notes and time zone are under "More options". Invite anyone by typing an email address (not saved as a contact). "Share invite" opens the phone's share sheet (Messages, WhatsApp…) or copies a link to a page where anyone can see the event, add it to iPhone, Mac, Outlook or Google calendars, and optionally sign up. The page never shows other guests, and cancelling the event closes it. Emailed guests also get the Apple/Outlook button.
- Calendar invitations use separate PostgreSQL tables with participant-only access. The sender can deliver up to 40 invitations per hour and 100 per day, including updates and cancellations. External delivery uses the existing Resend configuration. Apply `db/migrations/20261130_calendar_invites.sql` to the primary Neon database with a migration role that can create and grant the calendar read role.

### People
- **Swipe on phones** (Dec 9, 2026): in the People list, swipe someone right to call or left to text (when they have a phone number).
- **Call, Text and Email buttons** beside a person's phone and email open your phone or email app. After a call, text or email, one tap logs it as a visit ("Phone call", "Text message", "Email"), so outreach shows in their history and reports.
- A profile per person: contact details, birthday, status, next step, summary, history (every visit, note, task and outcome), services they've had, custom fields (Business), outcomes and exits.
- **Optional demographics** (gender, ethnicity, income level, each with "Prefer not to say") for nonprofit Impact reports.
- "Needs attention" flags people with no activity in 14 days; people added in the last 2 days are tagged "New".
- Filter the people list by active or exited and by service received ("everyone who had a haircut"); select several to delete at once.
- In an organization, each profile shows whether it's shared with the organization or private (when the Admin allows private contacts).
- **Import a client list** from Excel or CSV. A value is only saved if it's certain to be right (a 7-digit phone or a date like 13/45 is left blank rather than guessed). Imports can be undone.
- **Exits**: mark someone as a former customer or exited from a program, with a reason grouped as positive, neutral or unplanned. History stays, they can come back, and reports count exits by reason.
- **Sample data**: an empty account can load 12 sample people with a month of visits to explore, then remove them in one click.

### Visits / Meetings / Check-ins
- Log who came, when, and which service. The service's price becomes the amount (revenue).
- The first time someone logs a service with no price, the form asks "What do you usually charge?" and saves it as the price, so nobody types prices during sign-up.
- The last-used service is remembered on each device, for front desks logging the same thing all day.

### Services and revenue
- A list of what you offer, with optional prices. Feeds visit logging and revenue on reports. Organizations get a starter list from their line of work at sign-up.
- Each service has its own page: everyone who received it in a date range (default the last 12 months), with dates.

### Payment links on visits (built Nov 30, 2026; off until Stripe Connect is set up)
- Settings → Payments: connect your own Stripe account (Stripe's own sign-up; your full Stripe dashboard; you pay Stripe's standard card fees; Surfdesk takes nothing). In an organization, Admins connect one account for everyone.
- On any visit with a price: "Get payment link" makes a one-time Stripe payment link for that amount and opens your phone's share sheet (or copies it) to text or email. Only the service name goes to Stripe, never the client's name or notes. The money goes straight to your Stripe account.
- Status on each visit: Link sent → Paid (automatically when the customer pays, through a signed Stripe webhook), or "Mark paid" for cash. Insights shows paid and unpaid revenue.
- Safeguards: a separate webhook with its own secret; a payment event can only mark a visit whose link was made on that same Stripe account; rate-limited (30 links an hour); connections are server-only; every connect, link and payment is logged, and the owner Health page shows connected accounts and webhook failures.

### Booking link
- A public page (`/book/<code>`) where anyone can pick a time. Only free times are offered: not already booked and not overlapping your timed tasks. Each booking finds or adds the person and puts the appointment on your task list.
- You set the open days and hours, appointment length, time zone and where it happens (an address, "Phone call" or a video link). Bookings count as "Online bookings" in your report.

### Reminders and notifications
- In-app notifications, email, and (once switched on) phone push alerts and text reminders.
- Task reminders go out 5, 10 (default) or 30 minutes, or 1 hour, before a timed task is due, and at 8 AM for tasks without a time; Settings → Notifications can also turn task reminders off ("Don't remind me about tasks") without turning off phone alerts or the morning summary.
- **Morning summary** (Dec 2, 2026): every morning at 8 AM (your choice of hour), a phone notification with the day at a glance: "3 appointments, 2 tasks due. First at 9:30 AM. Top task: Call the landlord." Done and Tomorrow buttons handle the top task without opening the app (Android and computers; on iPhone, tapping opens Home). On by default once phone notifications are on; sent every day, even quiet ones ("Nothing due today. Next up: Send the proposal on Monday.", Dec 5, 2026); respects quiet hours; one switch in Settings → Notifications. After signing in, a small card offers to turn phone notifications on (on iPhone it first explains Add to Home Screen, which Apple requires).
- **Quiet hours** in your own time zone (e.g. 9 PM–7 AM): nothing pings you then.
- Phone alerts never include message text or client details.

### Insights (individuals' report)
- People served (each counted once), new people, visits, notes written, tasks completed, month-by-month and day-of-week charts, a **busiest-times heatmap**, reasons for visits, most frequent visitors, services, revenue, online bookings, **follow-through** (follow-ups done on time vs late), outcomes and exits.
- Date ranges from this month to all time, or custom. Download the numbers as a spreadsheet.

### Simple follow-ups (Settings → Automations)
- On/off switches that create follow-up tasks for you (e.g. "no contact in 30 days"). Each makes at most a few tasks a day and never repeats itself.

### App, settings and billing
- **Installs like an app** on phones and computers (home-screen icon, long-press shortcuts, phone push alerts). After an update, an open page reloads itself instead of breaking.
- **Offline screen** (Dec 2, 2026): with no connection, opening the app shows "You're offline · Nothing you saved is lost · Try again" instead of the browser's error, and it reloads by itself when the connection is back.
- **Fast with big client lists** (Dec 2, 2026): pages carry only your 10 most recent people; everyone else is found by search as you type. Pages that only show names load names only, and organization logos stay saved on the device.
- Light and dark mode follow the device. Everything shows in your own time zone.
- Settings is one menu with a page per topic: Account, Subscription, Notifications, Services, Outcomes & exits, Custom fields, Automations, Booking link, Calendar, Privacy & security, Organization, Your data, About & help (contact support from inside the app).
- **Billing**: update card and see invoices; Business accounts add or remove seats with a price preview before confirming; a welcome screen with first steps after subscribing; a cancel screen with a one-time thank-you offer.
- Site-wide announcements from the owner appear as a banner; existing users are asked once whether they want marketing emails (opt-in).

### Your data
- Export everything as a backup file or one spreadsheet per kind of record. Restore a backup (restoring the same file twice adds nothing). Clear your data or delete your account (also from a public `/account-deletion` page).

---

## 4. Business tools (organizations)

### Keeping it simple (Nov 30, 2026)
- The **Workspace menu** shows Visits/Check-ins, Lists and Team, plus Forms, Automations, Messages and Referrals only once they're in use (or something is waiting there). **All tools** (`/tools`, last item in the menu) lists every tool with a one-line description, an "Add to menu" / "Hide from menu" button and links to set-up-once items in Settings. Hiding a tool never deletes anything; each person picks their own menu.
- **Home** for a new account is just the getting-started checklist, the command box and Today; the calendar and the 30-day reports teaser join once the checklist is done or hidden, and empty sections (Needs attention, Recent people, Recent notes) never show.
- **Organization page** (Admins) starts with info, staff, invites and the team join link; the partner referral link, Export everything, Member data rules and organization type are folded under "Advanced settings" (it opens by itself when a link points into it, e.g. `/organization#export`).
- **Settings** is grouped: You, Your work, Organization & billing, Data & help, with Outcomes & exits, Programs and Custom fields folded under Advanced, and a search box that finds any section ("password", "card", "import").

### Team, roles and invites
- Three roles, shown as **Admin**, **Manager** and **Member**:
  - **Admin** runs the organization: staff, roles, billing, settings, exports.
  - **Manager** sees every client and every member's work (read-only on others' clients) and builds forms, automations and reports. Never sees anyone's tasks or private contacts.
  - **Member** works their assigned clients.
- Invite by email, in bulk (with live progress), or with a **team join link** limited to your email domain. Change several people's roles at once.
- Upload the organization's **logo**: it appears on PDF reports and the referral page.
- Reassign one client or all of a person's clients; deactivate staff when they leave (their clients are handed over first).
- Managers and Admins open any organization client's full record (read-only for clients that aren't theirs).
- **Team view**: each member's month (their tasks show only as "Busy" with a time, never titles), their clients and recent work.
- **Activity log**: who added, changed, deleted, reassigned, viewed or exported client records, newest first.
- A "Finish setting up" checklist for new organizations.

### Member data rules (on by owner's decision, Nov 24, 2026)
- A Member's login belongs to the organization. Two Admin switches, **both off by default**:
  - **"Members can download data."** When off, every download and export is blocked for Members, on the server and in the interface.
  - **"Members can keep private contacts."** When off, every client a Member adds belongs to the organization, and a Member can't pull a client out to private. The database itself enforces this.
- Members who want their own data are pointed to a separate Individual account.

### Admin "Export everything"
- Admins download every client, visit, note, outcome, exit, service, custom field and form response the organization owns, as one file or one spreadsheet per table, with the staff member each record belongs to.
- Never includes Members' private contacts, tasks or team chats. Every download is written to the activity log.

### Team messages
- Channels (#general always exists; Admins and Managers create, rename, archive and set who can post), private group chats and direct chats.
- Tag a client (`#`) or a teammate (`@`); share a task (as a copy) or a note into a chat.
- **Admins can never read chats they're not in**; they can only delete them.
- Client tags are written to the activity log. Phone alerts never show message text.
- Load-tested with 300 members and 60,000 messages.

### Smart forms
- A builder with 16 field types and ready-made templates per audience (never asks for SSN, medical or ID numbers; a test enforces it).
- **Signatures** (Nov 30, 2026): a signature field where people draw with a finger, pen or mouse (optional) and type their full name (required to sign); the server records the date and time. Staff see the drawing on the response page; the profile's intake note says "Signed by Jane Doe on …" without the drawing; Admin "Export everything" includes it. It's never in URLs, logs, analytics, notifications or emails, follows the same who-can-see rules and is wiped by the form's retention period. The builder notes which documents an electronic signature doesn't cover (wills, some medical and court documents).
- Share by **link or QR code** (no embedding on other sites).
- **Intake**: responses can wait for staff review, auto-create a new profile when no match exists, or do nothing. An existing profile is never overwritten; a match gets a note instead.
- Admins and Managers see every response; Members see only responses assigned to them. Answers never appear in URLs, analytics, logs or notifications.
- Spam protection: hidden bot trap, minimum fill time, per-network and per-form daily caps. Old responses are purged on a retention schedule.

### Custom automations (When → If → Then)
- **Triggers**: a form response, a person added, a person exited, a visit logged, no contact for N days, a birthday, a custom date field.
- **Actions** stay inside the app: create a task, send an in-app alert, add a note, set a custom field, flag for follow-up, add to a list, assign a person or response, change a response's status.
- Deliberately **no** actions that email or text outsiders, delete anything, change roles or billing, or call outside services.
- Every rule runs once per event, never triggers other rules, skips exited people and is capped (100 runs per rule a day, 300 actions per account a day). "Test this rule" previews what it would do. Organization runs go in the activity log.

### Reports
- **Impact / Insights**: the full report and branded PDF (with your logo). Nonprofits get demographics; businesses get revenue.
- **Dashboard**: each Admin or Manager picks their own tiles, filtered by member, service or program and date range.
- **Scheduled report emails**: weekly or monthly at a chosen hour, only to the schedule's owner or the organization's Admins and Managers (there's no field for an outside address). Emails contain counts only, never names or notes. A failed send retries once, then alerts the owner.

### Programs & grants (Nov 30, 2026)
- Called "Programs / Grants" for nonprofits and "Programs / Service lines" for businesses. Admins and Managers set them up in Settings → Programs: a name, an optional funder/grant (nonprofits) or location/team (businesses) label, archive and bring back.
- **People** can be in several programs (tap to tag on their profile; Members tag their own clients, Admins and Managers anyone). **Visits** carry one: picked when logging, or automatically the person's program when they're in exactly one.
- **Reports**: Impact/Insights has a program picker (the whole report for one program) and a "Programs" chapter with people served, visits, enrollment and value per program (tap one to drill in). The PDF follows the picker (program name on the cover) or shows a "Results by program" table. The reports dashboard filters by program, and a scheduled report email can cover one program.
- **Safeguards**: the database refuses any link across organizations (a person, visit or program from another organization, or a private contact), a client who leaves the organization leaves its programs, every change is in the activity log, and the program filter is checked before it reaches a query. Included in Admin "Export everything" (programs, who is in each, and each visit's program). Individuals don't have programs.

### Outcomes and custom fields
- Outcomes: results people reach (e.g. "Found housing", "Got a job"), recorded per person and counted in reports.
- Custom fields: extra details tracked on every profile, set up by Admins.

### Referrals (from partners)
- A public referral link (`/refer/<code>`) for partner agencies, with open hours and time slots. Admins are notified when a referral arrives, then accept, match to an existing client or decline. Exportable for Admins. In the app at Workspace → Referrals (`/referrals`, Admins). The customer rewards program ("Surfdesk Referrals") was removed Dec 2, 2026: nobody had used it and it was easy to confuse with these; its data is kept.

### Front-desk kiosk
- A tablet at the front desk where clients check themselves in. The kiosk stays signed in as staff but can only run kiosk actions. Even with browser developer tools, it can't search, export or edit anything else.

### Bring in clients
- A member who used Surfdesk on their own picks which existing clients move into the organization (right after creating or joining it); the rest stay private.

---

## 5. Getting people in: sign-up and friction work

Every step a new person takes was designed to remove effort without losing commitment.

- **Homepage** (thesurfdesk.app):
  - A **live "Try it right now" box** runs the real command parser on sample data before sign-up. Whatever they type carries into their account afterwards.
  - The app's real report charts with sample data, team chat, a "Why Surfdesk" section and real customer quotes.
  - Pricing within ~5 desktop screens, and a "Talk to us" path for organizations.
- **The live box on every audience page**: the homepage and `/business` suggest repeat-client and solo-pro examples ("Ana – haircut $45", "Marcus bought catering $200, remind me to follow up Friday"), `/nonprofits` suggests check-ins, outcomes and follow-ups ("Jordan check-in – housing intake", "Marcus got the job at Amazon"), and `/individuals` everyday and freelance ones ("Remind me to call Maria Thursday"). Every example is checked against the real reader, and whatever they type carries into their account.
- **Audience pages**: `/individuals`, `/business`, `/nonprofits`, a `/features` page, plus comparison and template pages for search traffic.
- **Free downloadable templates** (client follow-up tracker, funder impact report, service price list) that bring in search traffic, and an `llms.txt` so AI search tools describe Surfdesk correctly.
- **"Who is Surfdesk for?"**: Just me or My team.
  - **Individuals: 3 steps.** Account → verify email → first person. No questions before the account.
  - **Organizations: 5 steps.**
    - Step 1 (name, type, line of work, team size) is one page. The line of work loads matching services automatically, with no prices needed.
    - Then account → verify email → invite team (skippable) → bring in clients (skippable). The 14-day trial starts at once with no card; the skip-the-trial offer waits in Billing.
- **Google sign-in** (live, brand-verified so Google's screen shows "Surfdesk" and the logo): one tap, no email confirmation because Google already verified the address. New Google accounts then see a "Before you start" screen and must tick the Terms, Privacy and arbitration box (and confirm 18+) before using the app (Dec 9, 2026). Apple sign-in is built and waiting on setup.
- **Consent in one line**: the Terms (including individual arbitration) and, for organizations, the authority-to-agree statement sit under the sign-in buttons or in the single checkbox. No extra agreement page.
- **No phone number asked** until text reminders are actually live.
- **Price on first visit** instead of during sign-up; the getting-started checklist and sample data turn effort into small wins.
- **Lifecycle emails** (through Resend): welcome, a day-3 tip that fits how they use it (paused until a mailing address is set), trial ending, trial ended (data still there), payment failed.
- **Attribution**: every sign-up and paid conversion is tracked per landing page and ad campaign, so the owner sees which page brings paying customers.
- **"Powered by Surfdesk"**: a quiet badge under every public booking page, smart form and referral page our customers share. It opens the homepage in a new tab (so a half-filled form is never lost) with `?ref=booking|form|referral`, which becomes the sign-up's campaign tags (medium "powered_by"), so Growth shows sign-ups that came from customers' shared pages.

---

## 6. Security and privacy

### Sign-in and sessions
- Supabase Auth with **Cloudflare Turnstile** bot protection on sign-up, sign-in and password reset. A rate-limited server fallback keeps people able to sign in if the check fails.
- Email confirmation for password sign-ups (prevents someone claiming an email they don't own). Google sign-in is provider-verified.
- **Sign-in code** (authenticator app) for anyone who wants it. **Admins can require it for the whole team** (Dec 2, 2026; off by default): anyone without one is taken to set it up and can't use the app or save anything until they do.
- **Face or fingerprint sign-in** (passkeys, live Dec 2, 2026): after signing in, a small card offers "Sign in with Face ID next time?" (Turn on / Not now), or turn it on in Settings → Privacy & security; then sign in with Face ID, Touch ID, Windows Hello or a fingerprint instead of a password. The sign-in button only appears on devices that have one set up. It counts as the sign-in code (including for teams that require one), and after the team auto-lock the sign-in page offers "Unlock with face or fingerprint" first. The device checks the person; Surfdesk never sees a face or fingerprint.
- **New sign-in alerts** (Dec 2, 2026): signing in on a browser the account hasn't used before emails the account owner the device ("Chrome on Windows") and time, with a link to sign out everywhere. An account's first device never alerts; at most 5 a day.
- **Staying signed in**: individual accounts stay signed in until they sign out, for up to 30 days, then sign in again. Organization members auto-lock after 30 minutes idle by default (shared computers, client data). The sign-in form has "Keep me signed in for 30 days" (ticked by default) for that device, so someone on a shared computer can untick it. Anyone can change their own setting; "sign out everywhere" is one tap.
- Rate limits on every sensitive path: sign-in tries per email and per network, sign-ups per network, invite and friends-code guessing.

### Data walls
- **Every account is walled off in the database** (46 row-level security policies): a person can only reach their own records, plus their organization's shared client records if they're an active member.
- **Tasks are private to their owner**, always. Reports only count them.
- **Members' private contacts** (when allowed) never join the organization.
- **Managers** see client work read-only and never personal records.
- **Admins** can't read chats they're not in.
- Every query gets the user id from one function, so no code path can act as someone else.
- The **owner command center** requires the owner's email AND permanent account id AND a command center passcode on each device (open for 12 hours; change it any time or reset it by an emailed link; 5 wrong tries locks it for 15 minutes and emails the owner); everyone else gets a "not found" page. The owner's own account can never be suspended or locked out by owner controls.
- The owner passcode hash is stored in a server-only table. Two-factor authentication is enforced for enrolled accounts in both the app and direct Supabase Data API access.

### What never leaves the app
- Phone alerts, scheduled report emails and in-app automation alerts never include client names, notes or message text.
- Form answers never go in URLs, analytics, logs or notifications.
- Automations can't email or text outsiders.
- Marketing analytics run only on public marketing pages, never inside the app.
- **Smart features switch** (Dec 2, 2026): an organization's Admin can turn off everything that sends notes, commands or voice to an AI provider; the app then uses its built-in rules and the device's own speech recognition.

### Web protections
- No embedding in other sites (X-Frame-Options DENY, frame-ancestors none), strict HTTPS (HSTS), a strict referrer policy, and a permissions policy that allows only the microphone (for voice).
- **Content-Security-Policy** (Dec 2, 2026): browsers only run scripts, frames and connections from Surfdesk itself, Cloudflare's bot check and Vercel's visitor stats; plugins and outside scripts are blocked.
- Database helper functions can't be called through the public database API (closed after Supabase's security scan, Dec 2, 2026).
- **Outside calendar links** are fetched safely: only public HTTPS servers, every address re-checked at connect time, redirects re-checked, size and time capped.
- The **kiosk** can only run kiosk actions.

### Audit and monitoring
- **Activity log** per organization (adds, changes, deletes, reassignments, profile views, client tags in chat, exports, automation runs, and who changed a security setting: smart features, the team sign-in code, Member download and private-contact rules).
- **Owner event log** and email alerts for anything unusual: sign-in check failures, usage caps hit, friends link used, server errors (captured automatically).
- **Per-user usage caps** on paid services, set at heavy-user level (Dec 1, 2026): voice 60 a day, commands 80, note reading 40, summaries 40, write-ups 30, plus texts and exports. Worst case about $3 per user a month; over a cap, commands and notes fall back to the free built-in rules. The owner is alerted when a cap is hit.
- **AI billing alert** (Dec 2, 2026): if OpenAI or Anthropic runs out of credit or refuses the key, the owner is emailed at once (at most every 6 hours) with the billing link; users just get the built-in fallback.

### Privacy and legal
- Data is never sold, and AI providers don't train on it (stated in the privacy policy).
- Terms and privacy policy are versioned. Every agreement is recorded with version, time, network and browser, and a material change asks everyone to agree again.
- Marketing emails are opt-in only, with the exact wording recorded for each choice, and paused until a mailing address is set (US law).
- A public account-deletion page exists (required by app stores).

### Security as a selling point (Dec 2, 2026)
- Public **`/security` page** ("Security" in the landing navbar and every footer): how data is protected, sign-in protection, what Admins control, and an FAQ that says plainly Surfdesk isn't HIPAA compliant. Only true claims; no certifications or badges we don't hold.
- A **security section before pricing** on the homepage, `/business`, `/nonprofits` and `/individuals`, worded for each audience ("Your clients trust you with their stories. We keep them safe."), with "Need our security details for your board, funder or IT team?" for organizations.
- A **trust row** at the bottom of every landing page (Encrypted · Payments by Stripe · Never sold or used for ads · Protected sign-in · Your data, always exportable), "Encrypted, never sold" in each hero's fine print, and "Encrypted, private by default, never sold." under the sign-up button.

---

## 7. The owner command center

Private to the owner (see Security). Counts only, never client records.

- **Overview**: sign-ups, money and problems across all of Surfdesk, including the sign-up funnel step by step.
- **Accounts**: suspend, extend a trial, grant free-for-life.
- **Controls**: maintenance mode and a site-wide announcement.
- **Growth**: money in, conversion, churn, customers at risk of leaving, what referral links and each landing page bring in, and the marketing list.
- **Audience**: who signs up, who sticks around, and which features they use.
- **Inbox**: support messages from inside the app and "Talk to us" requests from organizations, with a check-off when handled.
- **Health**: last email sent, last Stripe webhook, last background job run, push and text status, and other setup checks.
- **AI costs** (Health tab, Dec 5, 2026): estimated AI spend today and this month, average per paid user vs trial user vs free-for-life, the 10 heaviest accounts and spend by feature. Every AI request (command box, voice transcription, note reading, summaries, note drafts) is logged with account, organization, provider, model, token counts, estimated cost, status and time, never the words. Prices are list prices in `lib/ai/costs.ts`; the provider bills are the real numbers.
- Every owner action is logged and emailed to the owner.

---

## 8. What people can use it for

- **Busy professional:** "Remind me to send the proposal Friday at 10", a running grocery list, notes from calls, the dentist appointment next to their Google Calendar. One place instead of five apps.
- **Freelancer or consultant (Individual):** clients with history, a booking link instead of email back-and-forth, follow-up reminders, revenue from logged sessions, and a monthly Insights view.
- **Salon, spa, barber:** front desk logs "Ana – haircut" in a second. Prices become revenue, regulars vs new customers are tracked, staff share the client list, and the owner sees busiest times.
- **Gym, trainer, coach:** sessions and classes per client, "no contact in 30 days" follow-ups, intake forms by QR code, team chat about clients.
- **Clinic or wellness practice:** visit history per client, intake forms that create profiles after review, roles so staff only see what they should, an activity log of who viewed what.
- **Contractor or trades:** estimates, service calls and repairs as services, follow-up tasks after a job, booking link for estimates.
- **Agency or creative studio:** clients and projects, team chat linked to clients, forms for new client briefs, reports by service.
- **Nonprofit program:** check-ins per participant, referrals from partner agencies, outcomes ("found housing") and exits, demographics, a funder-ready Impact PDF and scheduled monthly report emails to leadership. A front-desk kiosk for self check-in. Members' logins stay under the organization's control.

---

## 9. Status: live, waiting on setup, planned

**Live:**
- Everything in sections 3–7.
- Google sign-in (brand-verified).
- Connect Google Calendar (tasks into Google) and Apple Calendar (events read in).
- Billing (Stripe live).
- Lifecycle emails (except the day-3 tip).
- support@thesurfdesk.app forwarding.

**Built, waiting on setup:**
- **Showing Google Calendar events in Surfdesk**: waits for Google to verify the `calendar.readonly` scope (demo video + privacy policy link), then `GOOGLE_CALENDAR_READ=on`.
- **Payment links on visits**: Stripe Connect profile, `PAYMENT_LINKS=on`, and Terms/Privacy updates first.
- **Firewall rate limit** (Vercel): owner adds the rule (30 sign-in/form submissions per minute per network); the app's own limits already apply.
- **Leaked-password protection**: a Supabase Auth setting for the owner to turn on.
- **Text reminders**: needs a Twilio account and carrier (10DLC) registration.
- **Apple sign-in**: needs the Apple Developer Program ($99/yr); its secret expires every 6 months.
- **Day-3 tip email**: needs a mailing address set.

**Planned / recommended next:**
- Other Business ideas: goals and service plans, HMIS-ready export, text appointment reminders (smart forms already take signatures).
- Trial emails based on what each user did.
- A real 15-second homepage demo recording.
- Finance features (later, both plans).
- Google Play app after the LLC forms (January); App Store rules to check for in-app billing. Desktop: the installable app already works from Chrome/Edge; Microsoft Store via PWABuilder when wanted.

---

## 10. Open owner to-dos

- Delete the disabled old Stripe webhook.
- Set **`POSTAL_ADDRESS`** in Vercel (turns the day-3 tip email back on).
- **One real test purchase** each of Individual and Business, then refund.
- **Lawyer review** of `/terms` and `/privacy`, including the one-line consent under sign-in, the organization consent wording, the "Talk to us" form, the cancel offer and California auto-renewal rules.
- **Trademark** "Surfdesk" (USPTO classes 9 and 42), ideally in the LLC's name; file a California DBA for "Sonder Project" if trading under it before January.
- Vercel spend management and a firewall rate-limit rule; OpenAI/Anthropic monthly spend limits.
- Update the legal name when the LLC forms.

---

## 11. Where things live (for builders)

| Area | Code |
|---|---|
| Plans and gating | `lib/plan.ts`, `lib/pricing.ts`, `lib/billing.ts` |
| Words per account type | `lib/terms.ts` |
| Command box | `lib/actions/command.ts`, `lib/ai/*`, `lib/service-command.ts`, `lib/outcome-match.ts`, `lib/try-it.ts` |
| Sign-up flow | `lib/setup.ts`, `lib/actions/setup.ts`, `app/get-started/*`, `app/setup/*`, `app/signup`, `app/auth/*`, `lib/oauth.ts` |
| Member data rules | `lib/member-policy*.ts`, `app/(app)/organization` |
| Exports | `lib/export/backup.ts`, `lib/export/org-export.ts`, `app/api/*/export` |
| Forms / automations / reports | `lib/forms*.ts`, `lib/workflows*.ts`, `lib/dashboard*.ts`, `lib/reports*.ts` |
| Messages | `lib/messages.ts`, `lib/actions/messages.ts` |
| Security | `lib/session.ts`, `lib/current-user.ts`, `lib/owner.ts`, `lib/kiosk-guard.ts`, `lib/calendar-fetch.ts`, `lib/db/schema.ts` (row-level security), `next.config.mjs` (headers) |
| Usage caps, smart features switch | `lib/usage.ts` |
| Voice (phone) | `components/voice/VoiceCapture.tsx`, `VoiceOrb.tsx`, `useVoiceInput.ts`, `app/api/transcribe` |
| Invites by voice, check-ins by voice | `lib/ai/invite-request.ts`, `lib/ai/meeting-intents.ts`, `lib/actions/command.ts` (`undoCommand`) |
| Notes that think / learn | `lib/ai/note-insights.ts`, `lib/note-learning*.ts`, `lib/actions/notes.ts`, `components/people/WriteUp.tsx` |
| Appointments that log themselves | `lib/auto-log.ts`, `lib/actions/day.ts` |
| Sign-in alerts, team sign-in code | `lib/sign-in-alerts.ts`, `lib/device-name.ts`, `lib/session.ts`, `lib/current-user.ts` |
| Security page and selling points | `app/security/page.tsx`, `components/marketing/v2/SecurityPromise.tsx`, `components/marketing/landing/Shell.tsx` |
| Speed (recent people, name search) | `lib/actions/people.ts` (`recentPeopleNames`, `findPeopleNames`, `listPeopleNames`), `components/people/PersonPicker.tsx` |
| Offline screen, AI billing alert | `components/OfflineReady.tsx`, `public/sw.js`, `public/offline.html`, `lib/ai/credit-alert.ts` |
| Owner command center | `app/(app)/owner/*`, `lib/events.ts`, `lib/funnel-stats.ts` |
| Design system | `docs/DESIGN.md`, `app/globals.css` |
| Rules for building | `CLAUDE.md` |
| Database tests | `scripts/db-tests/*` (exits, forms, workflows, reports, backups, member rules, organization export, auto-log, calendar invites, note learning, smart features, sign-in security, people names, and more) |
