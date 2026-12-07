# Mobile: lead team, dated statuses, visits, and Measurement / Design / Estimate

For the mobile team. Server changes made on 2026-12-07 (owner decisions in the same conversation). The phone has **none of this yet**. Older app builds keep working: every new field has a default, and the old design routes are unchanged.

## 1. What changed on the server

| Area | Before | Now |
|---|---|---|
| Who sees a lead | Sales: their own. Designers: every lead from Measurement done on. Estimators: leads they estimate. | **Whoever is on the lead**: its owner, its estimators and its **team** (any role, including Technician and the new Measurement role). Department leads also see their stages: the design lead and the Estimation head from Measurement done on, the Measurement lead from Measurement scheduled on. Admin, Office and the Sales leader see all. A designer **not** on the lead now gets `404`. |
| New role | — | `MEASUREMENT` (label "Measurement"). Home "Today"; tabs Home, Leads, Projects, Alerts (already in `src/constants/roles.ts`). |
| Status change | Lost asked for a reason. | Also: **Follow-up** needs `followUpAt` (a reminder goes to the owner at **9 am** that day). **Measurement scheduled** needs `scheduledAt` (date and time) and can name `measurerId`, who joins the team. **Estimate scheduled** needs `scheduledAt`. Missing date → `400`. |
| Statuses a role may set | Designer, Estimation as before. | Plus Measurement: Measurement scheduled and Measurement done only. |
| Visits | Admin and Sales only. | Anyone who can open the lead **and** has the new **Visits** permission (default: Sales, Designer, Estimation, Technician, Measurement; Admin always). Each visit has a `purpose` and the GPS `accuracyM`. |
| Design | One "complete design" upload, always final, design lead only. | **Measurement, Design and Estimate** entries. Anyone of that department on the lead adds one (a draft); only that department's lead or Admin ticks **final**. Newest first. |
| Automatic status | First answered call → Contacted. | Also the table in §5. Never backwards from a draft, never touches Won / Lost / Invalid, shown on the timeline as automatic. |
| Logging calls by hand | `POST /leads/:id/calls`. | **Coming soon**: refused with `409` (`FEATURE_COMING_SOON`) while `features.callLogging` is not `on`. Call history still loads. |

## 2. Endpoints

All under `/api/leads/:id`. Errors as usual: `404` for a lead you cannot see, `403` for a role that may not do the action.

| Method and path | Body / query | Notes |
|---|---|---|
| `POST /team` | `{ userId, part }`, part = `MEASUREMENT` \| `DESIGN` \| `ESTIMATE` \| `OTHER` | Returns the lead. `ESTIMATE` puts them on `estimators`. The person must be of that part's department (`OTHER`: any staff). Allowed: Admin, the owner, the Sales leader, or a department lead adding their own people. |
| `DELETE /team/:userId` | | Same people. |
| `GET /team/candidates?part=` | | Active people for the part, by name: `{ id, name, role }[]`. |
| `GET /work/:kind` | kind = `MEASUREMENT` \| `DESIGN` \| `ESTIMATE` | Entries newest first. Each has `kind` and `final`. |
| `POST /work/:kind/media-upload/sign` | | Upload ticket, as for design today. Files go to `leads/:id/measurement`, `design` or `estimate`. |
| `POST /work/:kind` | `{ note?, media?, final? }` | `201`. `final: true` only for the department lead or Admin, else `403`. |
| `POST /status` | adds `followUpAt`, `nextAction`, `scheduledAt`, `measurerId` | See §1. |
| `POST /visits` | adds `purpose`, `accuracyM` | `purpose`: `MEASUREMENT` \| `SITE` \| `FOLLOW_UP` \| `OTHER`. Route now needs the **Visits** permission. |
| `GET /api/app/config` | | New `features: { callLogging: 'on' \| 'coming_soon' \| 'off' }`. A missing key means on. |

Old routes still work: `GET /design`, `POST /design/media-upload/sign`, `POST /design/complete` (a design with no `final` field counts as final, as before), `PUT /estimators`.

`LeadDto` gains `team: { id, name, role, part }[]`, `measurementAt`, `estimateAt`. `VisitDto` gains `purpose`, `accuracyM`. New timeline types: `WORK_ADDED` (`kind`, `final`, `note`), `TEAM_CHANGED` (`added` or `removed`, `part`); `STATUS_CHANGED` may carry `automatic: true`, `followUpAt`, `scheduledAt`, `measurer`. New notification types: `LEAD_FOLLOW_UP`, `LEAD_TEAM_ADDED` (both link to the lead). The timeline text for the new types is already in `src/features/leads/lead-meta.ts`.

## 3. Screens to change

| # | Screen | Change |
|---|---|---|
| 1 | Lead detail, top | A **Team** row: people and their part; "Add person" for those allowed (§2), with a part picker and the candidates list. |
| 2 | Lead detail, tabs | **Measurement**, **Design**, **Estimate**: list newest first with a Draft / Final chip; "Add" opens note + files; a **Final** switch only for that department's lead or Admin. |
| 3 | Status sheet | Follow-up: date (+ optional "what to do"); say "Reminder at 9 am that day". Measurement scheduled: date, time, who measures. Estimate scheduled: date. Hide statuses the role may not set. |
| 4 | Follow-up chips after a call (`lead-sheets.tsx`) | Keep, but they must send `followUpAt` with the status. |
| 5 | Visit log (`visit-log.tsx`) | Add the purpose picker (Measurement / Site visit / Follow-up / Other). Send `accuracyM` from the location fix. Without a location, still save; the list shows **"No location"**. Show "Saving moves the lead to Measurement done" for a Measurement visit. Show the Log visit button only when the person's permissions row has `visits` = EDIT. |
| 6 | Call logger (`call-logger.tsx`) | When `features.callLogging !== 'on'`, show the log form greyed with **"Coming soon"**. The **Call** button still dials. A `409 FEATURE_COMING_SOON` from an old queued call is dropped quietly, not retried. |
| 7 | Lead list and Today | A Technician or Measurement person sees only leads they are on. Their Leads tab may be empty: show "Leads you are added to appear here". |
| 8 | "Last contacted" | Hide it everywhere: Contacted is now set by hand. |

## 4. Who sees the lead on the phone

Being added to a lead's team gives an alert ("You were added to a lead") that opens it. People without the Leads section in their permissions (Technician by default) reach the lead from that alert or the Leads tab for their role; the server shows them only leads they are on.

## 5. Automatic status changes

| When | Becomes |
|---|---|
| A visit with purpose Measurement, or a final measurement entry | Measurement done |
| A designer added to the team, or the first design draft | Design in progress |
| A final design | Design done |
| Estimate date set (status Estimate scheduled) | Estimate scheduled |
| A final estimate | Estimate done |

Drafts and visits only move a lead forward. A final entry may move it back (for example a revised design after the estimate). Nothing moves a Won, Lost or invalid lead. After any of these the phone refetches the lead; it must not guess the new status.

## 6. Not on the phone

Editing the Visits permission and the roles matrix stays on the web (Settings).
