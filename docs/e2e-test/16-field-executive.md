# Field executive (E2E Field) — role `TECHNICIAN`

Site work: fixes complaints assigned to them, posts site photos on projects, and can be put on a lead's team (for example to help on a site visit). Cannot raise complaints.

## Tests

| ID | On | Do | Expect | Alert | Result |
|---|---|---|---|---|---|
| FLD-01 | W+P | Sign in | Web lands on Complaints; phone "Today" with Projects, Complaints, Alerts | — | |
| FLD-02 | W | Menu | Projects, To-dos, Complaints, Attendance, Leave, Payslips (no Leads) | — | |
| FLD-03 | W+P | Alerts → "You were added to a lead" (ADM-07) → open | The lead opens (Timeline, Visits, work tabs) | — | |
| FLD-04 | W+P | Log a visit on that lead | Saved (Visits permission is on for Field executives) | — | |
| FLD-05 | W+P | Complaints list | Only complaints assigned to them | — | |
| FLD-06 | W+P | Open the assigned complaint → Resolve with note + 2 photos | Resolved | Admins, the customer, who raised it: "Complaint resolved" | |
| FLD-07 | W+P | After the customer reopens it, open it again | Back to Assigned with the reason; resolve again | — (they get "reopened", see CUS) | |
| FLD-08 | W+P | Project (member) → Team tab post with photo | Posted | Admins + members | |
| FLD-09 | P | Check in with GPS, check out | Times recorded | — | |
| FLD-10 | W+P | Leave request | Pending | — (in approvers' Approvals list) | |

## Must NOT

| ID | Check | Expect |
|---|---|---|
| FLD-N1 | Raise a complaint | No button; API refuses |
| FLD-N2 | Open a lead they are not on by URL | "Not found" |
| FLD-N3 | Change a lead's status | Not offered; API refuses |
| FLD-N4 | Projects they are not a member of | Not listed; "Not found" by URL |
| FLD-N5 | Money anywhere | Never shown |
