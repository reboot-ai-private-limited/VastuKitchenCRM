# Mobile app status

For the mobile team. Checked on 2026-12-07 against branch `feat/project-todos`.

**How this was checked:** by reading `apps/mobile` and comparing the endpoints it calls with the server's. Nothing was run on a phone, so "Present" means *the screens and calls exist*, not *tested*.

Health today: 35 unit tests pass (`pnpm test`); `tsc --noEmit` has one error, `src/features/team/team-screen.tsx:360`.

## Do these first

| # | What | Why | Details |
|---|---|---|---|
| 1 | Remove the **Production** segment and "Send to production" | The server now refuses start, stage dates and stage completion (`409`) | [To-dos and production §2](features/todos-and-production.md#2-remove-the-old-production-screen) |
| 2 | Keep payments and requirements reachable before removing it | That segment is their only screen today | [§6](features/todos-and-production.md#6-payment-to-dos), [§7](features/todos-and-production.md#7-extra-requirements) |
| 3 | Show locked to-dos properly | Today a waiting to-do looks tickable and the server rejects it | [§3](features/todos-and-production.md#3-what-a-to-do-now-contains) |
| 4 | Add chat wording for three new activity types | They read "Someone updated the project" | [§9](features/todos-and-production.md#9-chat-and-notifications) |
| 5 | Dated statuses and "Coming soon" on call logging | Follow-up and the two "scheduled" statuses now need a date (`400` without); manual call logging returns `409` | [Lead team and work §3](features/lead-team-and-work.md#3-screens-to-change), rows 3, 4, 6 |

Old app versions stay installed. After releasing the fix, the server can force an update with `MOBILE_MIN_VERSION` (served by `GET /api/app/config`).

## Area by area

| Area | Status | Notes |
|---|---|---|
| Sign in, invite, profile | Present | |
| Home screens by role | Present | The operations home lists projects and to-dos; check it after item 1 |
| Notifications and links | Present | `TODO` links open the to-do |
| Project list and chat | **Partly** | New activity types (item 4) |
| To-dos | **Partly** | Basic to-dos work; nothing for locked to-dos, files or extras |
| Production | **Broken** | Replaced by to-dos |
| Payments | **Partly** | Inside the Production segment; says "Balance", now **Due**; extras not shown |
| Project docs | **Partly** | No Production / Extra badge on to-do folders |
| Complaints | Present | All complaint endpoints are used |
| Customers | Present | All customer endpoints are used |
| Customer's own app (project, docs, complaints) | Present | To-dos are never shown to customers |
| Leads, calls, visits | **Partly** | New: lead team, Measurement / Design / Estimate tabs, visit purpose, dated statuses, calls "coming soon": [Lead team and work](features/lead-team-and-work.md). Not used: call stats, CSV import |
| Brochures and proposals | Present | Template create/edit is web only (agreed). Not used: quotation PDF, "seen" |
| Attendance and check-in | Present | SalaryBox warnings still to add: [SalaryBox note](features/salarybox-attendance.md) |
| Leave, approvals, payslips | Present | |
| Team (employees) | Present | Has the type error above |
| Assistant | Present | Its "start production" now answers with the new refusal |
| Project team management | Not built | "Later" in the agreed scope |
| HR administration (payroll runs, letters, loans, onboarding, devices, policies) | Not needed | Web only (owner decision 2026-12-07) |
| Settings, roles matrix, Production to-do editor | Not needed | Web only (owner decision) |
| Stock | **To build** | Owner decision 2026-12-07: include. [Stock](features/stock.md) |
| WhatsApp inbox | Not needed | Web only (owner decision 2026-12-07). Sending brochures and proposals stays |

"Agreed scope" is the table in [00-principles-and-scope.md §5](00-principles-and-scope.md).

## Order of work

1. **Fix:** items 1 to 4 above.
2. **Core:** to-do cards with All / Production / Other, file upload, payment inside the to-do.
3. **Then:** extra requirements, Docs badges, SalaryBox warnings, [lead team and work](features/lead-team-and-work.md).
4. **New:** [Stock](features/stock.md).
5. **Later:** completion by scanning a code. The server does not support it yet; do not build it.
