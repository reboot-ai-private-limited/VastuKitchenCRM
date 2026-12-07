# 1. Role matrix

The rules every role file checks. Source: the default roles & permissions matrix (`packages/contracts/src/permissions.ts`), the web menu (`apps/web/lib/nav.ts`), the phone tabs (`apps/mobile/src/constants/roles.ts`) and the alert code. If the Admin changes the matrix in Settings, this table no longer holds: reset it first ([00-setup.md](00-setup.md)).

"Own" = only records they are on. "All" = every record.

## 1.1 What each role opens

| Role | Web menu | Phone tabs (+ More) | Leads | Projects | Money (payments) | Complaints | Stock |
|---|---|---|---|---|---|---|---|
| **Admin** | Everything incl. Dashboard, Settings, all HR | Home, Projects, Leads, Alerts | All | All | All, edit | All | Yes |
| **HR** | Dashboard (staff only), HR pages | Board, Team, Alerts | — | — | — | — | — |
| **Sales** | Leads, Brochures, Proposals, Customers, WhatsApp, Projects, To-dos, Complaints, Attendance, Leave, Payslips | Today, Leads, Projects, Alerts | Own (owner or on team) | Own (+ summary of their won leads' projects) | Own, view | Own | — |
| **Sales lead** | as Sales | as Sales | **All** | Own | Own, view | Own | — |
| **Office** | Leads, Customers, WhatsApp, Projects, To-dos, Complaints, Stocks, Attendance, Leave, Payslips | Today, Leads, Customers, Alerts | All (add, view; no status change) | Own | — | **All** | Yes |
| **Measurement** | Leads, Projects, To-dos, Complaints, Attendance, Leave, Payslips | Today, Leads, Projects, Alerts | Own (on the team) | Own | — | Own | — |
| **Measurement lead** | as Measurement | as Measurement | Own + every lead from Measurement scheduled on | Own | — | Own | — |
| **Designer** | Leads, Projects, To-dos, Complaints, Attendance, Leave, Payslips | Today, Projects, To-dos, Alerts | Own (on the team) | Own | — | Own | — |
| **Design lead** | as Designer | as Designer | Own + every lead from Measurement done on | **All** | — | Own | — |
| **Estimation** | Leads, Projects, To-dos, Complaints, Attendance, Leave, Payslips | Today, Leads, To-dos, Alerts | Own (estimator or on team) | Own | — | Own | — |
| **Estimation head** | as Estimation | as Estimation | Own + every lead from Measurement done on | Every project past design | — | Own | — |
| **Field executive** | Projects, To-dos, Complaints, Attendance, Leave, Payslips | Today, Projects, Complaints, Alerts | Only leads they are put on (reached from the alert) | Own | — | Assigned to them | — |
| **Production / Factory** | Projects, To-dos, Complaints, Attendance, Leave, Payslips | Today, Projects, To-dos, Alerts | — | Own; heads: every project past design | — | Own | — |
| **Dispatch / Installation** | as Production | Dispatch: Projects, To-dos; Installation: Projects, Complaints | — | Own, **only after payment is cleared** | — | Own | — |
| **Accounts** | as Production | Today, Projects, To-dos, Alerts | — | Own; head: every project past design | **All, edit** | Own | — |
| **Customer** | Projects (own), Complaints | Project, Docs, Complaints | — | Own, **Client tab only** | — | Own | — |

## 1.2 What each role does (and the key limits)

| Role | Main actions | Key limits |
|---|---|---|
| Admin | Everything: assign leads, any status, move a Won lead back, create projects, members, close projects, assign and close complaints, settings, roles matrix | — |
| Sales | Add leads (become owner), edit, change status (not a Won lead), team on own leads, brochure, proposal, visits, Won → project, Handover to-do | Cannot assign; manual call log is "Coming soon"; sees only own leads |
| Office | Add / import leads, view all leads, customers, WhatsApp, complaints (raise, see all), stock, Material ready to-do | No status change, no calls tab, no proposals, no money |
| Measurement | Statuses Measurement scheduled / done; measurement entries (drafts); visits | Final measurement only for the Measurement lead; other statuses refused |
| Designer | Design statuses; design drafts; visits; project posts; Design approved to-do | "Design done" and final design only for the Design lead |
| Estimation | Estimate statuses; estimate drafts; Final BOQ to-do | Final estimate only for the Estimation head |
| Field executive | Visits on leads they are on; complaints assigned to them (resolve); project posts | Cannot raise complaints |
| Production / Factory | Their to-dos (lists, cutting…), files, extra requirements | No money, ever |
| Dispatch / Installation | Dispatch / Installation to-dos | Project invisible until payment is cleared; no money |
| Accounts | Payment to-do: record receipts, "Clear with balance due", charges on extras | — |
| HR | Employees, attendance, leave, payroll, payslips, letters, HR masters | No leads, projects, money of customers |
| Customer | See own project's Client tab, post/comment, **approve design**, docs shared with them, raise and reopen complaints | Never sees Team tab, to-dos, staff files, money |

## 1.3 Alerts: who gets what

The person who did the action is never alerted about it.

| Alert | When | Who gets it |
|---|---|---|
| New lead (`LEAD_CREATED`) | A lead is added | Its owner; with no owner every Admin |
| Lead assigned (`LEAD_ASSIGNED`) | Admin assigns a lead | The new owner |
| Added to a lead (`LEAD_TEAM_ADDED`) | Put on a lead's team (also the measurer when measurement is booked) | That person |
| "You are estimating a new lead" | Added as estimator | The estimator |
| "Measurement done — ready for design" | Lead reaches Measurement done | Design lead(s) (else all designers) + designers on the team |
| "Design completed — ready for estimate" | Final design | Estimators (else Estimation heads), the owner (else Admins), the team |
| "Estimate done — ready to send proposal" | Lead reaches Estimate done | The owner (else Admins) + the team |
| Follow-up today / missed (`LEAD_FOLLOW_UP`) | 9 am on the follow-up day | The owner, else every Admin |
| Lead stuck (`LEAD_STAGNANT`) | No status change for N days | The owner, else every Admin |
| Brochure / Proposal seen | Customer first opens it | Who sent it + lead owner (+ Admins if switched on) |
| Brochure / Proposal sent | First send | Lead owner if someone else sent it (+ Admins if switched on) |
| Proposal unseen / no action | N days after sending / after seen | Who sent it (owner), else Admins |
| Lead won — no project yet | Won while auto-create is off | Every Admin |
| New project / added to project | Project made / member added | Admins / the new member |
| Project post, comment | Someone posts | Admins + members (Client tab: + the customer) |
| Design approved | Customer approves | Admins + members |
| Project delivered | Project closed | Admins + members + the customer |
| To-do assigned / due date changed | Assign / date moved | The new assignees / the assignees |
| Ready to start | A locked to-do opens | Its people (department team or person) |
| Date at risk | An earlier to-do ends too late | That to-do's people |
| To-do completed | Ticked | Its creator + "notify when done" people |
| To-do comment | Comment | Assignees, creator, earlier commenters |
| To-do overdue | Day after due | Assignees, else creator (once per date) |
| Payment received / Cleared for dispatch / "Ready for dispatch: collect payment" | Payment to-do activity | Admins + the project's Sales person (money roles only) |
| Additional requirement | Extra requirement raised | Admins + project members |
| New file / file shared | Doc uploaded / shared with client | Members / the customer; a customer upload: members + Admins |
| Complaint raised | New complaint | Every Admin |
| Complaint assigned | Assigned | The assignee |
| Complaint resolved | Resolved | Admins, the customer, who raised it |
| Complaint reopened | Reopened | The assignee and Admins |
| Complaint closed | Closed | The customer |
| Complaint overdue | Not resolved after 3 days | The assignee, else every Admin |
| HR | Leave, corrections, probation, exit | **No push alerts**: Approvals lists and the HR Overview. See [40-hr.md](40-hr.md) |
