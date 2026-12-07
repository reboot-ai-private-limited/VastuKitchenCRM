# Office (E2E Office) — Back office / Purchase

Adds and imports leads, sees every lead (read only), handles customers, the WhatsApp inbox, all complaints, stock and the "Material ready" to-do.

## Tests

| ID | On | Do | Expect | Alert | Result |
|---|---|---|---|---|---|
| OFF-01 | W+P | Sign in | Web lands on Projects; phone "Today" with Leads, Customers, Alerts | — | |
| OFF-02 | W | Menu | Leads, Customers, WhatsApp, Projects, To-dos, Complaints, Stocks, Attendance, Leave, Payslips | — | |
| OFF-03 | W+P | Add lead "E2E Lead O1" | Created **unassigned** | Every Admin: "New lead" | |
| OFF-04 | W | Import CSV (2 rows) | Created unassigned | Admins: "New lead" ×2 | |
| OFF-05 | W | Leads list | Sees every lead | — | |
| OFF-06 | W | Open a lead | Timeline, Visits, Measurement / Design / Estimate tabs and Details visible | — | |
| OFF-07 | W | Complaints list | Sees **every** complaint | — | |
| OFF-08 | W+P | Raise a complaint on any project, 2 photos | Status Open | Every Admin: "New complaint" | |
| OFF-09 | W | Stocks: IN 5, OUT 2, ADJUST to 4 on "E2E Hinge" | Balances right; history shows who and the balance after | — | |
| OFF-10 | W | Stocks: OUT more than in stock | Refused | — | |
| OFF-11 | W | Project they are a member of → "Material ready" to-do when it opens → tick | Done; next Factory to-do may open | Factory team: "Ready to start" (once Pasting's other waits are done) | |
| OFF-12 | W | WhatsApp inbox | Own conversations open | — | |
| OFF-13 | W | Customers → open one | Opens | — | |

## Must NOT

| ID | Check | Expect |
|---|---|---|
| OFF-N1 | Change a lead's status (button, board drag) | No button; drag refused; API refuses |
| OFF-N2 | Calls tab, Brochure, Proposal buttons on a lead | Not shown |
| OFF-N3 | Log a visit | No button (Visits permission off by default) |
| OFF-N4 | Payment panel / amounts on a project | Never shown; payment to-do folder not visible in Docs |
| OFF-N5 | Assign a complaint, close a complaint | Not offered (Admin only) |
| OFF-N6 | Settings, Dashboard, HR pages by URL | Not allowed |
