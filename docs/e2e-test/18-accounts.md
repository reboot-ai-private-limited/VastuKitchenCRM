# Accounts (E2E Accounts)

The only department besides Admin that edits money: records receipts on the payment to-do, clears the project for dispatch, and sets charges on extra requirements.

## Tests

| ID | On | Do | Expect | Alert | Result |
|---|---|---|---|---|---|
| ACC-01 | W+P | Sign in | Web lands on Projects; phone "Today" with Projects, To-dos, Alerts | — | |
| ACC-02 | W | Project → payment panel | Order value, Received, **Due**, extras | — | |
| ACC-03 | W | Set order value (if empty) | Saved; Due updates | — | |
| ACC-04 | W | Payment cleared to-do → record a receipt of 50% | Received / Due update; to-do still open (needs 100%) | Admins + Sales: "Payment received" | |
| ACC-05 | W | Record the rest | To-do completes itself; Dispatch opens | Admins + Sales: "Cleared for dispatch"; Dispatch: "Ready to start" | |
| ACC-06 | W | Remove a receipt | To-do reopens | — | |
| ACC-07 | W | **Clear with balance due** with a reason | Completes; reason recorded | as ACC-05 | |
| ACC-08 | W | Extra requirement → set a charge (after design approval) | Added to order value; Due includes it | — | |
| ACC-09 | W | Docs → To-dos → Payment folder | Visible (restricted folder) | — | |

## Must NOT

| ID | Check | Expect |
|---|---|---|
| ACC-N1 | Charge on an extra before design is approved | Refused |
| ACC-N2 | Leads | Not in the menu; "Not found" |
| ACC-N3 | Settings, HR payroll | Not allowed (HR payroll is the HR module, not customer money) |
