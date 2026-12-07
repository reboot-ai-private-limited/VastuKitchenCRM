# Admin (E2E Admin)

The owner. Sees and does everything; most alerts about projects and complaints come here. Phone home is the dashboard ("Home").

## Tests

| ID | On | Do | Expect | Alert | Result |
|---|---|---|---|---|---|
| ADM-01 | W+P | Sign in | Web lands on Dashboard; phone on Home with Projects, Leads, Alerts tabs | — | |
| ADM-02 | W | Open the menu | Dashboard, Leads, Brochures, Proposals, Customers, WhatsApp, Projects, To-dos, Complaints, Stocks, all HR pages, Settings | — | |
| ADM-03 | W | Dashboard, range = today, then last 7 days | Counters (open leads by status, projects, complaints, pipeline value), Staff today, People, Needs attention, Recent customer activity all load | — | |
| ADM-04 | W | Leads → Add lead "E2E Lead A", no owner | Lead created, status New, Unassigned | Every **other** Admin: "New lead" | |
| ADM-05 | W | Assign E2E Lead A to E2E Sales | Owner shows E2E Sales | E2E Sales: "New lead assigned to you" | |
| ADM-06 | W | Leads → Import CSV with 3 rows (1 duplicate phone, 1 bad phone) | Result: 1 created, 1 duplicate, 1 invalid with reasons | — | |
| ADM-07 | W | Lead → Team → Add person → Other → E2E Field | E2E Field on the team row, part "Other" | E2E Field: "You were added to a lead" | |
| ADM-08 | W | Remove E2E Field from the team (×) | Gone from the row; timeline "removed from the team" | — | |
| ADM-09 | W | Change status to any stage, then Won → confirm | Customer account made; project created; lead locked | Admins: "New project" (others) | |
| ADM-10 | W | On a Won lead → Change status → Contacted | Allowed (Admin only). Project still exists | — | |
| ADM-11 | W | Create a project by hand for an existing customer | Project made, no lead link | Other Admins: "New project" | |
| ADM-12 | W | Project → Members → add E2E Designer, E2E Field | Both listed | Each: "You were added to a project" | |
| ADM-13 | W | Project → To-dos → add the Production to-dos (if not automatic) | 16 locked cards; first one "Design approved" open, others waiting | Design team: "Ready to start" | |
| ADM-14 | W | On a waiting to-do → **Start anyway** with a reason | It opens; reason on the card | Its people: "Ready to start" | |
| ADM-15 | W | On a to-do → **Not needed** with a reason | Marked not needed; next ones may open | — | |
| ADM-16 | W | Settings → each section opens; change "Company name", save, reset | Saved and reset; proposal page shows the new name | — | |
| ADM-17 | W | Settings → Roles and permissions: turn **Visits** on for Office, save; sign in as Office | Office now sees "Log visit" on a lead; turn it off again | — | |
| ADM-18 | W | Settings → Projects → Production to-do: open the editor, view the flow | Cards and arrows show; editing master does not change existing projects | — | |
| ADM-19 | W | Complaints → assign an open complaint to E2E Field | Status Assigned | E2E Field: "A complaint was assigned to you" | |
| ADM-20 | W | Close a resolved complaint | Closed, final | Customer: "Your complaint was closed" | |
| ADM-21 | W | Close a project (needs a Final Delivery post with a photo) | Without the post: refused with a message. With it: Closed | Members + customer: "Project delivered" | |
| ADM-22 | W | Stocks → add item "E2E Hinge", opening 10; OUT 3; OUT 20 | Balance 7; OUT 20 refused (not enough stock) | — | |
| ADM-23 | W | WhatsApp inbox opens; open a chat | Loads | — | |
| ADM-24 | W | `POST /api/reminders/run` twice (see setup) | First run reports counts; second run sends nothing new | per rule | |
| ADM-25 | W+P | Assistant: ask "how many open leads?" | Answers with a number matching the dashboard | — | |
| ADM-26 | W+P | Alerts: open each new alert from ADM tests | Each opens the right lead / project / complaint | — | |
| ADM-27 | P | Leads tab → open a lead → Call | Phone dialer opens. Manual call log shows "Coming soon" | — | |
| ADM-28 | W | Lead → Calls tab | History visible; "Coming soon" note, no log form | — | |

## Must NOT

| ID | Check | Expect |
|---|---|---|
| ADM-N1 | Settings → Roles: try to remove Admin's own access | Admin row cannot be changed (always everything) |
| ADM-N2 | Close a project with no Final Delivery post | Refused |
| ADM-N3 | Complete the Handover to-do while an extra requirement is open | Refused |
