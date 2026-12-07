# Sales (E2E Sales) and Sales lead (E2E Sales Lead)

Owns leads from enquiry to Won, sends brochures and proposals, and does the Handover to-do. A plain Sales person sees only leads they own or are on; the Sales lead sees all.

## Tests: Sales

| ID | On | Do | Expect | Alert | Result |
|---|---|---|---|---|---|
| SAL-01 | W+P | Sign in | Web lands on Leads; phone "Today" with Leads, Projects, Alerts | — | |
| SAL-02 | W | Menu | Leads, Brochures, Proposals, Customers, WhatsApp, Projects, To-dos, Complaints, Attendance, Leave, Payslips. **No** Dashboard, Stocks, Settings | — | |
| SAL-03 | W+P | Add lead "E2E Lead S1" | Created, owner = me | — (self) | |
| SAL-04 | W | Edit the lead (city, products of interest) | Saved | — | |
| SAL-05 | W+P | Change status → **Follow-up** without a date | Save disabled / "Choose the follow-up date" | — | |
| SAL-06 | W+P | Follow-up with tomorrow's date and "Send quote" | Saved; sidebar shows Next follow-up | — | |
| SAL-07 | W | Set follow-up to **today**, run reminders after 9 am | — | Me: "Follow up today — E2E Lead S1: Send quote". Running again: nothing new | |
| SAL-08 | W+P | Status → **Measurement scheduled**, date + time, measurer E2E Measure | Saved; E2E Measure on the team; sidebar shows measurement date | E2E Measure: "You were added to a lead" | |
| SAL-09 | W | Team → Add person → Design → E2E Designer | On the team; lead moves to **Design in progress** (automatic, if it was before that) | E2E Designer: added alert | |
| SAL-10 | W | Team → Add person → Estimate → E2E Estimator | Listed as Estimate | E2E Estimator: "You are estimating a new lead" | |
| SAL-11 | W+P | Visits → Log visit, purpose Site visit, with a photo | Visit listed with purpose and Map (± accuracy) or "No location" | — | |
| SAL-12 | W+P | Log a visit with purpose **Measurement** on a lead at Measurement scheduled | Lead → Measurement done (timeline: Automatic) | Design lead + designers on team: "Measurement done — ready for design" | |
| SAL-13 | W | Send brochure (WhatsApp dialog) | WhatsApp opens with the link; timeline "Brochure sent" | — | |
| SAL-14 | W | Create proposal: items, amount → send | Lead → Proposal sent; wa.me link | — | |
| SAL-15 | W | Open the public proposal link in a private window | Page shows; after it loads | Me: "Proposal seen" (once only) | |
| SAL-16 | W | Lead → Status → **Won** → confirm | Customer + project created; lead locked | Admins: "New project" | |
| SAL-17 | W | Try to change the Won lead's status | Button disabled / refused "Ask an admin" | — | |
| SAL-18 | W | Projects → the new project | Opens (member or summary view with Lead journey) | — | |
| SAL-19 | W | Project payment panel | Order value, Received, **Due** visible (view only) | — | |
| SAL-20 | W | Handover to-do (when Installation is done): tick | Needs Final Delivery post; then done | Creator / notify list | |
| SAL-21 | W | Customers → open the new customer | Their projects listed | — | |
| SAL-22 | W | WhatsApp inbox (web) | Opens own conversations | — | |
| SAL-23 | P | Lead → Call | Dialer opens. Log call shows **Coming soon** | — | |
| SAL-24 | W+P | Attendance → check in / check out (GPS) | Today shows in / out times | — | |
| SAL-25 | W+P | Leave → apply 1 day casual | Request pending | No push alert: shows in Sales lead's and HR's Approvals (see [40-hr.md](40-hr.md)) | |

## Tests: Sales lead

| ID | On | Do | Expect | Alert | Result |
|---|---|---|---|---|---|
| SLD-01 | W | Leads list | Sees **all** leads, incl. E2E Sales 2's | — | |
| SLD-02 | W | Add person on someone else's lead (any part) | Allowed | That person | |
| SLD-03 | W | Leave → Approvals: approve E2E Sales's leave | Approved | — (E2E Sales sees it in Leave) | |

## Must NOT (plain Sales)

| ID | Check | Expect |
|---|---|---|
| SAL-N1 | Open E2E Sales 2's lead by URL | "Not found" |
| SAL-N2 | Leads → "Assigned to" filter | Not shown; asking for another owner by URL still shows only own leads |
| SAL-N3 | Assign a lead | No Assign button |
| SAL-N4 | Log a call by hand (web, phone, assistant) | "Coming soon"; server refuses |
| SAL-N5 | Upload a design / tick final design | Not offered; refused |
| SAL-N6 | Open /settings, /stocks, /hr/employees by URL | Not allowed / not found |
| SAL-N7 | Remove a Designer that the Design lead added, on a lead Sales does **not** own | Not offered |
