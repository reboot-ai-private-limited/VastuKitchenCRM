# 0. Setup

## Where

- **Database:** the current dev database (`vastu_kitchen_crm` on Atlas). It is a dev environment, so test records are fine. Name every test record with the prefix **`E2E`** (leads, projects, customers, complaints, stock items) so they are easy to find and delete later.
- **Web:** the dev site (or `pnpm --filter @vastu/web exec next dev --webpack`). Use a separate browser profile, or a private window, per signed-in person.
- **Phone:** an Android phone with the dev build installed. Location and notifications allowed. One phone can switch accounts; two phones make the cross-role alert checks faster.

## Accounts: one per role (from the demo seed)

These come from the demo seeds (`seed-demo.ts`, `seed-demo-ops.ts`, `seed-test-accounts.ts`) and already exist in the dev database; every login below was checked on 2026-12-07. The test files call people by their **test name** ("E2E Sales"); the table says which account that is.

**Passwords:** the Admin uses `demo-admin-123`; every other staff account uses `demo-pass-123`. They are demo passwords for the **dev database only**: never create these accounts or passwords on production (the seed scripts refuse to run there).

| Test name | Account | Phone (login id) | Role | Team lead |
|---|---|---|---|---|
| E2E Admin | Owner | 9000000001 | Admin | — |
| E2E Sales | Anil Gurung | 9000000012 | Sales | no |
| E2E Sales 2 | Ravi Sharma | 9000000011 | Sales | no |
| E2E Sales Lead | Rohit Sen | 9000000038 | Sales | **yes** |
| E2E Office | Rita Ghosh | 9000000018 | Office | no |
| E2E Office 2 (purchase) | Suman Saha | 9000000032 | Office | no |
| E2E Measure | Pintu Das | 9000000043 | Measurement | no |
| E2E Measure Lead | Manoj Barman | 9000000042 | Measurement | **yes** |
| E2E Designer | Sneha Roy | 9000000014 | Designer | no |
| E2E Designer 2 | Kiran Thapa | 9000000015 | Designer | no |
| E2E Design Lead | Dev Mukherjee | 9000000013 | Designer | **yes** |
| E2E Estimator | Ritu Das | 9000000039 | Estimation | no |
| E2E Estimation Head | Ankita Paul | 9000000037 | Estimation | **yes** |
| E2E Field | Tarun Das | 9000000016 | Field executive | no |
| E2E Field 2 | Bikash Rai | 9000000017 | Field executive | no |
| E2E Production | Priya Basak | 9000000031 | Production | no |
| E2E Factory | Gopal Mondal | 9000000033 | Factory | **yes** |
| E2E Factory 2 | Raju Sarkar | 9000000040 | Factory | no |
| E2E Dispatch | Rakesh Thapa | 9000000035 | Dispatch | no |
| E2E Installer | Bijoy Barman | 9000000036 | Installation | no |
| E2E Installer 2 | Sanjay Roy | 9000000041 | Installation | no |
| E2E Accounts | Mitali Dutta | 9000000034 | Accounts | no |
| E2E HR | Hema Pal | 9000000020 | HR | — |

Bimal Sarkar (9000000019, Office) has no login on purpose: biometric-only floor staff, useful for HR attendance tests.

**Customers** have no password. Demo customers (Mr Bose 9000000201, Mrs Ghosh 9000000202, Mr Paul 9000000203, Mrs Dey 9000000204, Mr Saha 9000000205, Mrs Roy 9000000206, Mrs Kundu 9000000207) each own a demo project. To sign in as one, the Admin creates an **invite link** for that customer (their project → **Invite customer**, or `POST /api/identity/customers/{id}/invite`) and the customer sets a password from it. **E2E Customer** is the customer made when the journey J1 lead is won; invite them the same way.

**Do not use** the other Admin and HR accounts in the database: they belong to real people.

If an account is missing (a fresh database), start the API and run, in order: `pnpm --filter @vastu/api seed:demo`, `seed:test-accounts`. (`seed:ops` also makes the operations people but stops at "Start production", which is retired; create them by hand from the table if needed.)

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
