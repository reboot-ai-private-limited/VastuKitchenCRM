# 0. Setup

## Where

- **Database:** the current dev database (`vastu_kitchen_crm` on Atlas). It is a dev environment, so test records are fine. Name every test record with the prefix **`E2E`** (leads, projects, customers, complaints, stock items) so they are easy to find and delete later.
- **Web:** the dev site (or `pnpm --filter @vastu/web exec next dev --webpack`). Use a separate browser profile, or a private window, per signed-in person.
- **Phone:** an Android phone with the dev build installed. Location and notifications allowed. One phone can switch accounts; two phones make the cross-role alert checks faster.

## Accounts: one per role

Admin → **Employees → Add** creates them. Use these names so results are readable. Phone numbers: any unused ones; write them in the team's password manager with the passwords, **not** in this repo.

| Account name | Role | Team lead? | Attendance |
|---|---|---|---|
| E2E Admin | Admin | — | none |
| E2E Sales | Sales | no | GPS |
| E2E Sales Lead | Sales | **yes** | GPS |
| E2E Office | Back office / Purchase | no | GPS |
| E2E Measure | Measurement | no | GPS |
| E2E Measure Lead | Measurement | **yes** | GPS |
| E2E Designer | Designer | no | GPS |
| E2E Design Lead | Designer | **yes** | GPS |
| E2E Estimator | Estimation | no | GPS |
| E2E Estimation Head | Estimation | **yes** | GPS |
| E2E Field | Field executive | no | GPS |
| E2E Production | Production | yes | Biometric |
| E2E Factory | Factory GM | yes | Biometric |
| E2E Dispatch | Dispatch | yes | GPS |
| E2E Installer | Installation | yes | GPS |
| E2E Accounts | Accounts | yes | GPS |
| E2E HR | HR | — | GPS |
| E2E Customer | Customer | — | created by winning a lead (journey J1) |

A second Sales person (**E2E Sales 2**) is useful for "cannot see someone else's lead" checks.

## Settings before starting (Admin, web)

| Setting | Value for the tests | Where |
|---|---|---|
| Roles and permissions | **Reset to defaults** first, so the matrix in [01-role-matrix.md](01-role-matrix.md) holds | Settings → Roles and permissions |
| "Create a project automatically when a lead is won" | On | Settings → Projects → Settings |
| "Add these to every new project" | On (or add them per project in J1) | Settings → Projects → Production to-do |
| Reminder days (unseen, no action, stuck, complaint) | Leave defaults: 2, 2, 2, 3 | Settings |
| `FEATURE_CALL_LOGGING` (server `.env`) | `coming_soon` (default) | server |

## Making reminders run now

Reminders (follow-up at 9 am, proposal unseen, stuck lead, overdue to-do, overdue complaint) run every hour by themselves. To test without waiting: as Admin, open the API docs (`/api/docs`) and call **`POST /api/reminders/run`**. Running it twice must not send anything twice.

For time-based ones, set the date in the past instead of waiting (e.g. a follow-up dated today, a to-do due yesterday).

## Reset between rounds

Delete or mark Lost the `E2E` leads, close or archive `E2E` projects, and archive `E2E` stock items. Do not delete the accounts: the next round reuses them.
