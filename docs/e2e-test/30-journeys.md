# Cross-role journeys

Run after the role files. Each journey hands work from one person to the next; at every step the **Alert** column says who must get what. Keep one browser window (or phone) per person open, and tick the alert in **that** person's bell.

## J1. Enquiry to handover (the main flow)

Lead: **E2E Journey Kitchen**. Settings as in [00-setup.md](00-setup.md) (project made on Won; Production to-dos added).

| Step | Who | On | Do | Expect | Alert |
|---|---|---|---|---|---|
| J1-01 | Office | W | Add the lead (no owner) | New, unassigned | Admins: "New lead" |
| J1-02 | Admin | W | Assign to E2E Sales | Owner E2E Sales | E2E Sales: "New lead assigned to you" |
| J1-03 | Sales | P | Call (dialer), then status Contacted | Contacted | — |
| J1-04 | Sales | W | Send brochure | Brochure sent on timeline | — |
| J1-05 | Sales | W+P | Follow-up for today, "Call about site visit" | Next follow-up shown | 9 am run: E2E Sales "Follow up today" |
| J1-06 | Sales | W | Measurement scheduled: tomorrow 11:00, measurer E2E Measure | Measurement date shown; E2E Measure on team | E2E Measure: "You were added to a lead" |
| J1-07 | Measure | P | Log visit, purpose Measurement, photos, GPS | Lead → **Measurement done** (Automatic) | Design lead: "Measurement done — ready for design" |
| J1-08 | Measure | W | Measurement tab: upload sheet (draft) | Draft listed | — |
| J1-09 | Design lead | W | Team → add E2E Designer (Design) | Lead → **Design in progress** (Automatic) | E2E Designer: added |
| J1-10 | Designer | W | Design draft with renders | Draft listed | — |
| J1-11 | Design lead | W | Final design | Lead → **Design done** | Estimators/heads + E2E Sales + team: "Design completed — ready for estimate" |
| J1-12 | Est. head | W | Team → add E2E Estimator; status Estimate scheduled with date | Estimate date shown | E2E Estimator: "You are estimating a new lead" |
| J1-13 | Estimator | W | Estimate draft (BOQ) | Draft | — |
| J1-14 | Est. head | W | Final estimate | Lead → **Estimate done** | E2E Sales + team: "Estimate done — ready to send proposal" |
| J1-15 | Sales | W | Create and send proposal | Lead → Proposal sent | — |
| J1-16 | Customer | W | Open the proposal link (private window) | Page loads | E2E Sales: "Proposal seen" (once) |
| J1-17 | Sales | W | Won → confirm | Customer account; project; lead locked | Admins: "New project" |
| J1-18 | Admin | W | Members: Designer, Estimator, Production, Factory, Office, Accounts, Dispatch, Installer, Field | Added (Dispatch, Installer shown as waiting for payment) | Each: "You were added to a project" |
| J1-19 | Designer | W | Client-tab post with renders | Customer sees it | Admins + members + customer: "New post" |
| J1-20 | Customer | P | Approve the design | "Design approved" to-do ticks itself; Final BOQ opens | Admins + members: "Design approved"; Estimation: "Ready to start" |
| J1-21 | Estimator | W | Final BOQ: upload file | Done; 4 Production lists open | Production: "Ready to start" |
| J1-22 | Production | W | Finish the 4 lists (files) | Material ready opens | Office: "Ready to start" |
| J1-23 | Office | W | Tick Material ready | Pasting opens | Factory: "Ready to start" |
| J1-24 | Production | W | Raise an extra requirement "extra drawer" | Listed | Admins + members: "Additional requirement" |
| J1-25 | Accounts | W | Charge ₹5,000 on the extra | Order value + 5,000; Due updated | — |
| J1-26 | Factory | W | Pasting → … → Packing | Payment cleared opens | Accounts, Admins, Sales: "Ready for dispatch: collect payment" |
| J1-27 | Dispatch | W | Projects list | Project **not** visible yet | — |
| J1-28 | Accounts | W | Receipts up to 100% (incl. the extra) | Payment to-do done | Admins + Sales: "Payment received", "Cleared for dispatch" |
| J1-29 | Dispatch | P | Project now visible; tick Dispatch | Installation opens | Installation: "Ready to start" |
| J1-30 | Installer | P | Site photos (Team), tick Installation | Handover opens | E2E Sales: "Ready to start: Handover" |
| J1-31 | Sales | W | Handover while the extra is still open | Refused | — |
| J1-32 | Production | W | Close the extra requirement | Closed | — |
| J1-33 | Sales / Admin | W | Final Delivery post with photo; tick Handover | Project closed (Delivered) | Members + customer: "Project delivered" |
| J1-34 | Admin | W | Dashboard | Won value includes the project; overdue lists empty | — |

## J2. Complaint after delivery

| Step | Who | On | Do | Expect | Alert |
|---|---|---|---|---|---|
| J2-01 | Customer | P | Raise complaint "hinge loose", 2 photos | Open | Admins: "New complaint" |
| J2-02 | Admin | W | Assign to E2E Field | Assigned | E2E Field: "A complaint was assigned to you" |
| J2-03 | — | W | Leave it 3 days (or back-date), run reminders | — | E2E Field: complaint overdue (once) |
| J2-04 | Field | P | Resolve with note + photo | Resolved | Admins, customer: "Complaint resolved" |
| J2-05 | Customer | P | Reopen "still loose" | Assigned again, reopen count 1 | Field + Admins: "Complaint reopened" |
| J2-06 | Field | P | Resolve again | Resolved | as J2-04 |
| J2-07 | Admin | W | Close | Closed, final | Customer: "Your complaint was closed" |

## J3. Lost lead and reminders

| Step | Who | On | Do | Expect | Alert |
|---|---|---|---|---|---|
| J3-01 | Sales | W | New lead, leave it 2+ days (or back-date status), run reminders | Shows "Stuck" | E2E Sales: lead stuck |
| J3-02 | Sales | W | Send a proposal, never open it; after 2 days run reminders | — | E2E Sales: proposal not opened |
| J3-03 | Sales | W | Lost without a reason | Refused | — |
| J3-04 | Sales | W | Lost with a reason | Lost; reason on the lead | — |
| J3-05 | Measure | W | Log a Measurement visit on the Lost lead | Saved; status stays **Lost** | — |
| J3-06 | Sales | W | Reopen: status Contacted | Allowed; reason cleared | — |

## J4. Repeat customer

| Step | Who | On | Do | Expect | Alert |
|---|---|---|---|---|---|
| J4-01 | Sales | W | Customers → E2E Customer → Start new project | Lead back to New | — |
| J4-02 | Sales | W | Take it to Won again | A **second** project | Admins: "New project" |
| J4-03 | Admin | W | Move it away from Won and back | **No** third project | — |
