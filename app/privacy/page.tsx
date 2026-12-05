import type { Metadata } from "next";
import { LegalPage, LegalSection } from "@/components/legal/LegalPage";
import { SUPPORT_EMAIL } from "@/lib/settings-options";
import { LEGAL_UPDATED } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Privacy policy · Surfdesk",
  description: "What Surfdesk collects, how it's used and protected, and your choices.",
  alternates: { canonical: "/privacy" },
};

const mail = <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>;

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy policy" updated={LEGAL_UPDATED}>
      <p>
        Surfdesk (&quot;the app&quot;, formerly called Strynd) is run by Sonder Project, a sole proprietorship based in California
        (&quot;we&quot;, &quot;us&quot;). This policy explains what we collect when you use the app at thesurfdesk.app
        and in its mobile apps, how we use it, and the choices you have. We don&apos;t sell your data, and we don&apos;t
        use it for advertising.
      </p>

      <LegalSection title="What we collect">
        <ul>
          <li>
            <strong>Your account:</strong> email address, password (stored only as a secure hash by our sign-in
            provider), name and mobile number if you add them, two-factor authentication settings, and your
            settings. If you turn on face or fingerprint sign-in (a passkey), your device checks your face, fingerprint
            or PIN itself; we never receive it. Our sign-in provider keeps only the passkey&apos;s public key, the name
            of the app or device that holds it (such as &ldquo;iCloud Keychain&rdquo;), and when it was added and last used. If you sign up from one of our ads, we note which campaign the link came from (no cookies or
            third-party trackers are used for this).
          </li>
          <li>
            <strong>What you enter:</strong> people and client profiles (such as name, date of birth, phone, email,
            gender, income level and ethnicity), notes, tasks, lists, check-ins, services and amounts, outcomes (such as
            &quot;got a job&quot;) and reminders.
          </li>
          <li>
            <strong>Billing:</strong> your plan, seat count, trial and payment status, and the Stripe customer and
            subscription IDs. Card details go straight to Stripe; we never see or store full card numbers.
          </li>
          <li>
            <strong>Agreements:</strong> which version of these terms and policy you agreed to, when, and the IP address
            and browser you used, as a record of your consent.
          </li>
          <li>
            <strong>Support messages:</strong> what you send through the contact form, with your plan, app version and
            device type so we can help.
          </li>
          <li>
            <strong>Calendar links and connections:</strong> the private links to any outside calendars you choose to show
            in Surfdesk, and, if you connect Google or Apple Calendar, the access it gives us, kept encrypted (see Calendar
            sync below).
          </li>
          <li>
            <strong>Device and usage data:</strong> time zone, push notification subscriptions, and standard server
            logs (such as IP address, browser type and the time of requests) used for security and troubleshooting. We
            also record key events in your account (such as signing up, finishing each set-up step, starting a trial or
            hitting a usage limit) to fix problems and see where people get stuck.
          </li>
          <li>
            <strong>Approximate location:</strong> the home screen shows local weather using the approximate location
            of your IP address. We don&apos;t ask for or store your precise location.
          </li>
        </ul>
        <p>
          <strong>What we never ask for:</strong> Social Security numbers, government ID numbers, or bank or card
          account details. Please don&apos;t enter them in the app.
        </p>
      </LegalSection>

      <LegalSection title="Information about other people">
        <p>
          If you use the app to keep track of clients or other people, you&apos;re responsible for having their
          permission, or another lawful basis, to record their information. We store and process that information only
          to provide the app to you. We don&apos;t contact the people in your records, and we don&apos;t use their
          information for any other purpose.
        </p>
      </LegalSection>

      <LegalSection title="Organizations">
        <p>
          When you use Surfdesk as part of an organization (such as an agency), the organization decides what client
          information is kept and why, and we process it on the organization&apos;s behalf as its service provider. The
          organization&apos;s admins can see and manage its client records, staff list and activity log. If you&apos;re a
          client of an organization and want to see, correct or delete your information, contact that organization; we
          will help it respond.
        </p>
        <ul>
          <li>
            <strong>Front-desk kiosk:</strong> clients who check themselves in on an organization&apos;s kiosk enter their
            first and last name and a reason for the visit, which go to that organization&apos;s records.
          </li>
          <li>
            <strong>Referral links:</strong> people who send a referral through an organization&apos;s public referral
            link enter the client&apos;s details (such as name, phone, date of birth and needed services) and their own
            name and contact details, which go only to that organization.
          </li>
          <li>
            <strong>Booking links:</strong> people who book a time through a Surfdesk user&apos;s public booking page enter
            their name, email and/or phone and an optional note. These go only to that user (and their organization, if
            they&apos;re in one), who becomes responsible for them, and we email the person a confirmation of the time
            they booked.
          </li>
        </ul>
      </LegalSection>

      <LegalSection title="Team messages">
        <p>
          Members of an organization can message each other in Surfdesk: in channels, in group chats and one to one. We
          store the messages, who sent them and when, any client or teammate tagged in them, and any note or task shared
          into them, on the organization&apos;s behalf.
        </p>
        <ul>
          <li>
            <strong>Channels</strong> can be read by every active member of the organization. Admins and Managers create
            them and can delete messages in them.
          </li>
          <li>
            <strong>Direct and group chats are private</strong> to the people in them. The organization&apos;s admins
            can&apos;t read a chat they&apos;re not in. They can see that a chat exists, who is in it and how many messages
            it has, and they can delete it.
          </li>
          <li>
            <strong>Tagging a client</strong> in a message adds an entry to the organization&apos;s activity log that says
            who tagged which client and when, not what the message said. Only the organization&apos;s own clients can be
            tagged. Anyone in the chat who can&apos;t see that client sees &ldquo;a client&rdquo; instead of a name.
          </li>
          <li>
            <strong>Sharing</strong> a note posts it into the chat for everyone there to read. Sharing a task posts a copy of
            its title and due date; the task itself stays private to you.
          </li>
          <li>
            <strong>Alerts</strong> about new messages and mentions appear in Surfdesk and, if you turned them on, as phone
            notifications. Phone notifications say who wrote but never include the message itself.
          </li>
        </ul>
        <p>
          Messages are part of the organization&apos;s records. If you leave the organization or delete your account, the
          messages you sent stay with the organization and show as from a former member. You can edit or delete your own
          messages at any time. When an organization is deleted, all of its messages are deleted.
        </p>
      </LegalSection>

      <LegalSection title="Calendar sync">
        <ul>
          <li>
            <strong>Showing other calendars in Surfdesk:</strong> if you paste a private calendar link, we store the link
            and use it only to fetch that calendar&apos;s events while you look at your Surfdesk calendar. Events are kept in
            memory for a few minutes and aren&apos;t saved to our database. Remove the link any time in Settings →
            Calendar.
          </li>
          <li>
            <strong>Seeing Surfdesk in other calendars:</strong> your private Surfdesk calendar link shares the titles and due
            times of your open tasks, never notes or client details. If you subscribe to it in Google, Apple or Outlook,
            that company stores a copy under its own privacy policy. Anyone with the link can see those tasks; you can
            replace it in Settings → Calendar.
          </li>
          <li>
            <strong>Connecting Google Calendar:</strong> if you tap Connect Google Calendar and allow it, Google gives us
            access to see your calendars and events, and to make and manage one calendar of our own named
            &ldquo;Surfdesk&rdquo; in your account. We keep the access (a token) encrypted, plus your Google email and the
            names of your calendars. We read events only to show them on your Surfdesk calendar while you look at it; they
            stay in memory for a few minutes and aren&apos;t saved to our database. If you leave &ldquo;Put my tasks in
            Google Calendar&rdquo; on, we write the titles and due times of your open, dated tasks to that Surfdesk calendar,
            never notes or client details. We never change or delete anything in your other calendars.
          </li>
          <li>
            <strong>Google user data:</strong> Surfdesk&apos;s use and transfer of information received from Google APIs
            follows the{" "}
            <a href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noopener noreferrer">
              Google API Services User Data Policy
            </a>
            , including the Limited Use requirements. We use Google Calendar data only to show your events and tasks to you
            in Surfdesk. We don&apos;t sell it, use it for advertising, let people read it (except with your permission,
            for security, or where the law requires), or use it to train AI models, and we don&apos;t send it to our AI
            providers.
          </li>
          <li>
            <strong>Connecting Apple Calendar:</strong> Apple asks other apps to sign in with your Apple ID email and an
            app-specific password you make at Apple. We keep that password encrypted and use it only to read your iCloud
            calendars&apos; events while you look at your Surfdesk calendar; events aren&apos;t saved to our database. We
            don&apos;t write anything to your Apple calendars.
          </li>
          <li>
            <strong>Disconnecting:</strong> in Settings → Calendar, Disconnect deletes the stored access at once; for Google
            it also removes the Surfdesk calendar we made and cancels our access. You can also remove our access in your
            Google account or delete the app-specific password at Apple.
          </li>
        </ul>
      </LegalSection>

      <LegalSection title="Calendar invitations" id="invitations">
        <ul>
          <li>
            <strong>Inviting someone:</strong> when you invite a contact, or an email address you type, who isn&apos;t on your team, we email them a
            calendar invitation from Surfdesk on your behalf. The email shows the date and time, lists your email address as
            the organizer and for replies, and includes a calendar file and a private link. The link opens a page with the
            event&apos;s title, place and description, where they can accept, decline or answer maybe. Teammates get an in-app
            notice instead of an email.
          </li>
          <li>
            <strong>Share links:</strong> you can also share an invitation by text or any app. Anyone with that link can see
            the event&apos;s title, time, place and description and add it to their own calendar; they don&apos;t see who else
            is invited and don&apos;t need an account. The page has a small, optional link to sign up. Cancelling the event
            closes the link.
          </li>
          <li>
            <strong>What we keep:</strong> the invited person&apos;s name, email address and reply, for that event only. We
            don&apos;t add them to our marketing or contact them for any other reason. If they add the event to their own
            calendar, that company stores a copy under its own privacy policy.
          </li>
          <li>
            <strong>Changes and limits:</strong> they&apos;re emailed again if the time changes or the event is cancelled. Each
            account can send a limited number of invitations an hour and a day, to prevent misuse.
          </li>
        </ul>
      </LegalSection>

      <LegalSection title="How we use it">
        <ul>
          <li>To run the app: show your records, send the reminders and summaries you turn on, and keep you signed in.</li>
          <li>To keep accounts secure: sign-in, email confirmation, password reset, two-factor authentication and abuse prevention.</li>
          <li>
            To send emails about your account: confirmations, password resets, a welcome, trial reminders (before a
            trial ends and when it has ended) and payment problems.
          </li>
          <li>
            To send occasional tips on using the app. Every tip email has a one-click unsubscribe link; emails about your
            account and billing still arrive.
          </li>
          <li>
            Only if you opt in (at sign-up or in Settings → Notifications; it&apos;s off unless you choose it): emails
            with tips and offers from Sonder Project, the maker of Surfdesk, which can include our other products and
            services. We keep a record of when you opted in or out and the wording you saw. Unsubscribe any time with the
            link in any of these emails or in Settings. Your email address is never sold or given to other companies for
            their marketing.
          </li>
          <li>To answer your support requests and fix problems.</li>
          <li>To bill your subscription, and to keep records of payments and of your agreement to these terms.</li>
        </ul>
        <p>We don&apos;t sell or rent personal information, share it for advertising, or use it to build ad profiles.</p>
      </LegalSection>

      <LegalSection title="Text messages (SMS)">
        <p>
          If you add a mobile number and opt in under Settings, we send text reminders about your tasks. Message
          frequency varies with the reminders you set. Message and data rates may apply. Reply <strong>STOP</strong> to
          opt out at any time, or <strong>HELP</strong> for help. You can also turn texts off in Settings.
        </p>
        <p>
          Your mobile number and text-messaging consent are never sold or shared with third parties or affiliates for
          marketing or promotional purposes. They are shared only with our text-messaging provider to deliver the
          messages you asked for.
        </p>
      </LegalSection>

      <LegalSection title="AI features">
        <p>Some features use AI providers to understand what you type or say:</p>
        <ul>
          <li>
            <strong>Command bar:</strong> the sentence you type or say (for example &quot;Remind me to call Ana Friday at
            3&quot;) can be sent to the AI provider to work out what to create. It may include names you mention.
          </li>
          <li>
            <strong>Voice:</strong> when you tap the mic, your recording is sent to OpenAI to turn it into text; only the
            text is kept in Surfdesk. If that isn&apos;t available, your browser&apos;s own speech recognition is used instead.
          </li>
          <li>
            <strong>Person summaries:</strong> when you add a note, the person&apos;s name, their five most recent notes
            and their open task titles can be sent to the AI provider to write a short summary on their profile.
          </li>
          <li>
            <strong>&ldquo;Write it up&rdquo; notes:</strong> when you ask Surfdesk to write up a note, the recap you typed or
            said, the person&apos;s name, and that same person&apos;s goal, last note and your open tasks for them are sent to
            the AI provider to draft a structured note. You review and edit the draft;
            nothing is saved until you choose to save it.
          </li>
          <li>
            <strong>Follow-ups from notes:</strong> when you save a note, its text, today&apos;s date and the name of the person
            it&apos;s about can be sent to the AI provider to spot follow-ups, such as a visit tomorrow. Surfdesk adds those as
            tasks you can undo, or as suggestions, and may fill in that person&apos;s goal if it&apos;s empty. It never changes
            your note or contacts anyone.
          </li>
          <li>
            <strong>Notes that learn your style:</strong> Surfdesk remembers short phrases you write in your notes and the
            follow-ups you usually set, inside your own account. A phrase is suggested back only after you&apos;ve used it for at
            least three different people and it contains no names from your contacts, so one client&apos;s details are never
            suggested for another. This learning runs on our own servers, not with an AI provider.
          </li>
        </ul>
        <p>
          We use OpenAI and Anthropic through their business APIs. Under their terms they don&apos;t use this data to
          train their models; they may keep it for a short time (up to 30 days) to detect abuse, then delete it. We
          send only what the feature needs, never your whole account. If an AI provider isn&apos;t available, the app
          falls back to its own built-in rules, which don&apos;t send anything. Please don&apos;t say or type sensitive
          details (such as medical information) into these features. AI can make mistakes, so check what it creates.
        </p>
      </LegalSection>

      <LegalSection title="Who processes data for us">
        <p>We use these service providers, which process data only on our instructions and only to run the app:</p>
        <ul>
          <li>Supabase: database and sign-in (data stored in the United States).</li>
          <li>Stripe: payments and subscriptions.</li>
          <li>Vercel: hosting.</li>
          <li>Resend: account emails.</li>
          <li>Twilio: text messages, if you opt in.</li>
          <li>Apple, Google and Mozilla push services: delivering push notifications you turn on.</li>
          <li>Cloudflare: bot protection on sign-in forms and referral pages.</li>
          <li>Open-Meteo: local weather (receives only a rounded, approximate location).</li>
          <li>OpenAI and Anthropic: AI features (see AI features above).</li>
        </ul>
        <p>
          Where voice uses your browser&apos;s built-in speech recognition, the browser maker (such as Google) may
          process that audio under its own privacy policy.
        </p>
        <p>
          We may also disclose information if the law requires it, to protect the safety of any person, or as part of a
          sale or reorganization of the business, in which case this policy continues to apply.
        </p>
      </LegalSection>

      <LegalSection title="Cookies">
        <p>
          We use only the cookies the app needs to work, such as keeping you signed in and signing you out after
          inactivity, and one that recognizes a browser you&apos;ve signed in on before, so we can email you when your
          account is used on a new device (we keep only a scrambled version of it). We don&apos;t use advertising or
          third-party tracking cookies.
        </p>
      </LegalSection>

      <LegalSection title="How we protect it">
        <p>
          Data is encrypted in transit and at rest. Access is restricted by account at the database level, and you can
          turn on two-factor authentication and automatic sign-out after inactivity. No system is perfectly secure; if a
          breach affects your information, we&apos;ll notify you as the law requires.
        </p>
      </LegalSection>

      <LegalSection title="Health information">
        <p>
          Surfdesk isn&apos;t designed to hold medical records. Don&apos;t enter protected health information
          (such as diagnoses or treatment details) unless your organization has a written agreement with us that covers
          it.
        </p>
      </LegalSection>

      <LegalSection title="Keeping and deleting your data">
        <p>
          We keep your data while your account is open. You can export it any time (Settings → Data) and delete your
          account and all its data in the app (Settings → Your data → Delete account). See{" "}
          <a href="/account-deletion">how to delete your account</a>. Deleted data is removed right away from the live
          database and may remain in encrypted backups for up to 30 days before it&apos;s overwritten. Payment records
          held by Stripe are kept as long as tax and accounting laws require. Client records that belong to an
          organization stay with the organization when a staff member leaves or deletes their own account.
        </p>
      </LegalSection>

      <LegalSection title="Your rights">
        <p>
          You can access, correct, export or delete your information at any time, in the app or by emailing {mail}. If
          you live in California, you also have the right to know what we collect and how it&apos;s used, to request
          deletion or correction, and not to be discriminated against for exercising these rights. We don&apos;t sell
          or share personal information as those terms are defined under California law. We&apos;ll respond to
          requests within 45 days.
        </p>
      </LegalSection>

      <LegalSection title="Children">
        <p>
          Accounts are for adults 18 and older. The app isn&apos;t meant for children, and we don&apos;t knowingly collect
          information from children under 13. If you believe a child has given us information, email {mail} and we&apos;ll
          delete it. An organization using Surfdesk may keep records about clients who are minors (for example a youth
          program or a salon&apos;s younger customers); it collects that information under its own responsibility,
          including any parent or guardian consent, and we handle it only on its behalf.
        </p>
      </LegalSection>

      <LegalSection title="Changes to this policy">
        <p>
          If we make significant changes, we&apos;ll update the date above and ask you to agree to the new version in the
          app before you keep using it.
        </p>
      </LegalSection>

      <LegalSection title="Contact">
        <p>
          Sonder Project, California, USA. Email {mail}, or use Settings → About &amp; help → Contact support in the app.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
