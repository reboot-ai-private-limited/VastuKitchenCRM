# Leads (Module 1)

Replaces Privyr. One central **Lead table**.

## Lead fields
`name`, `phone` (10 digits, unique), `altPhone?`, `email?`, `city?`, `notes?`, `source`, `status`, `statusChangedAt`, `assignedTo`, `lostReason?`, `customerId?` (set when won).

## Sources
`WEBSITE`, `FACEBOOK`, `INSTAGRAM`, `JUSTDIAL`, `WALK_IN`, `REFERRAL`, `OTHER`. MVP: manual entry and CSV import are real; the channel is a tag, and website/FB/Justdial leads are seeded for the demo.

## Pipeline
Typical flow: `New → Contacted → Visit → Proposal Sent → Follow-up → Won | Lost`

- **Not a strict funnel:** a lead can move from any stage to any other (e.g. `Proposal Sent → Visit → Proposal Sent → Follow-up`). Every change is logged on the timeline and resets `statusChangedAt` (used by stuck/stagnant reminders).
- `Lost` requires a reason (free text) and can be reopened.
- **Dated statuses:** `Follow-up` needs a date (the owner is reminded at **9 am** that day, once per date; a missed one still comes, marked missed). `Measurement scheduled` needs a date and time and may name who measures (they join the team). `Estimate scheduled` needs a date.
- **Automatic moves** (forward only for drafts and visits, never on Won / Lost / Invalid, marked "Automatic" on the timeline): a Measurement visit or final measurement → `Measurement done`; a designer added or the first design draft → `Design in progress`; a final design → `Design done`; a final estimate → `Estimate done`. Sending a proposal → `Proposal sent`, as before.
- `Won` finds-or-creates the CUSTOMER account (identity), stores `customerId` on the lead, and emits a `lead.won` event; the projects module reacts to it. The event is emitted **once** per lead (moving a Won lead away and back does not create a second project).
- **Projects on Won:** the Won dialog asks which project types to open (ticked from the lead's interests) and their names; unticking all adds only the customer. A request without `projects` (phone app, assistant) opens one, as before. Each project takes its value from a quotation sent since the previous win, matched on product types.
- A lead can have **multiple proposals** over time.

## Features
- **Add:** single form, or CSV import. One lead per phone number: a duplicate is refused with the existing lead's id (import reports duplicates, it does not overwrite).
- **Assignment:** the new assignee gets an in-app **"New lead assigned to you"** notification (not for self-assignment or unassigning). A lead created by a Sales user is assigned to them. Leads from Office/import stay unassigned until the Admin assigns them (only to active SALES users).
- **List:** filter by status / source / assignee (`me`, `unassigned`, or a user) / stuck, search by name, phone or city.
- **Stuck:** not Won/Lost and `statusChangedAt` older than `LEAD_STUCK_DAYS` (default 2).
- **Who sees what:** Admin, Office and the Sales leader see all leads. Everyone else sees the leads they are **on**: owner, estimator or team member. Department leads also see their stages (design lead and Estimation head from Measurement done, Measurement lead from Measurement scheduled). Office can add and view, but cannot change status.
- **Lead team:** anyone on staff can be put on a lead for Measurement, Design, Estimate or Other, at any time, by the Admin, the owner, the Sales leader, or a department lead (their own people only). They see the lead on web and phone and get its alerts. Estimators are the Estimate part of the team.
- **Team leads assign early (Settings → Leads, one switch each for Measurement and Estimation, on by default):** on, that team lead sees every lead a sales person owns (not Lost or Invalid data), is alerted when a lead first gets an owner, and adds or removes their own people. Off, only Admin, the Sales leader and the lead owner add that department's people, and the team lead sees leads from their stage on. People already on a lead stay. Ordinary team members still see only leads they are on.
- **Measurement / Design / Estimate tabs:** entries with a note and files, newest first. Anyone of that department on the lead adds one; only the department lead or Admin ticks **Final**.
- **Measurement department:** the `MEASUREMENT` role. Sets Measurement scheduled / done only.
- **CSV import:** the web app parses the file in the browser and posts JSON rows (max 500). The result lists `created`, `duplicates` and `invalid` rows with reasons.
- **Visit log:** purpose (Measurement, Site visit, Follow-up, Other), GPS with its accuracy (or "No location"), time, note, photos and videos. Anyone who can open the lead and has the **Visits** permission (default Sales, Designer, Estimation, Field executive, Measurement).
- **Activity timeline** per lead: created, assigned, status changes, calls, visits (proposals add theirs later).

## Call tracking
**Status 2026-12-07: logging calls by hand is switched off ("Coming soon") on web, phone and assistant** (`FEATURE_CALL_LOGGING=coming_soon`, served as `features.callLogging` by `GET /api/app/config`); it returns when the phone reads its call log by itself. Call history stays visible and the Call button still dials. `Contacted` is set by hand meanwhile.

The app does not have its own dialer: the Call button opens the phone's dialer; on return the app reads the Android call log and **uploads only calls whose number matches a lead assigned to that employee** — never the person's other calls (privacy rule; the API also refuses a call for a lead the user cannot access). See [ADR-0005](../adr/0005-call-log-tracking.md).

Each call record: `startedAt`, `durationSec`, `answered`, optional `outcome` (`INTERESTED`, `CALL_BACK`, `NOT_INTERESTED`, `NO_ANSWER`, `WRONG_NUMBER`) and `note`. Uploads are **idempotent** on (lead, user, startedAt), so a retry cannot double-count. The same records give the **performance numbers** for the dashboard: calls, answered calls and talk time per employee per day (`GET /api/leads/call-stats`, Admin).

## Out of scope
Lead scoring, auto/round-robin assignment, real source APIs, budget, Excel upload.
