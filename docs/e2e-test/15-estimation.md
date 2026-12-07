# Estimation (E2E Estimator) and Estimation head (E2E Estimation Head)

Prepares the estimate on the lead and the Final BOQ on the project. The head sees every lead from Measurement done on and every project past design, and marks an estimate final.

## Tests: Estimator

| ID | On | Do | Expect | Alert | Result |
|---|---|---|---|---|---|
| EST-01 | W+P | Sign in | Web lands on Leads; phone "Today" with Leads, To-dos, Alerts | — | |
| EST-02 | W+P | Alerts → "You are estimating a new lead" | Opens the lead | — | |
| EST-03 | W+P | Leads list | Only leads they estimate or are on | — | |
| EST-04 | W+P | Status → Estimate scheduled without a date | Refused / Save disabled | — | |
| EST-05 | W+P | Estimate scheduled with a date | Saved; sidebar "Estimate on" | — | |
| EST-06 | W | Estimate tab → Add: BOQ xlsx, final off | **Draft** listed | — | |
| EST-07 | W | Status → Estimate done (banner "Mark estimate done") | Allowed | Owner + team: "Estimate done — ready to send proposal" | |
| EST-08 | W | Project → "Final BOQ / costing" to-do (opens after Design approved) → upload file | File finishes it; next Production to-dos open | Production team: "Ready to start" | |

## Tests: Estimation head

| ID | On | Do | Expect | Alert | Result |
|---|---|---|---|---|---|
| EHD-01 | W | Leads list | Every lead from Measurement done on | — | |
| EHD-02 | W | Team → Add person → Estimate → E2E Estimator | Added | E2E Estimator: "You are estimating a new lead" | |
| EHD-03 | W | Estimate tab → Add with **final** ticked | **Final**; lead → Estimate done | Owner + team: "Estimate done…" | |
| EHD-04 | W | Projects list | Every project past design | — | |

## Must NOT

| ID | Check | Expect |
|---|---|---|
| EST-N1 | Open a lead not on (plain estimator) | "Not found" |
| EST-N2 | Status other than Design done / Estimate scheduled / Estimate done | Not offered; refused |
| EST-N3 | Final tick as plain estimator | Not shown; API `403` |
| EST-N4 | Design / Measurement tab → Add | No button; refused |
| EST-N5 | Money on the project (order value, receipts) | Never shown |
