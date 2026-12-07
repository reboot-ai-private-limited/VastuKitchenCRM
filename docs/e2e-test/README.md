# End-to-end test pack (manual)

A checklist to test the whole app **role by role**, on the **web and the phone**, by hand. Written 2026-12-07 against `main` (`f6e1f3c`). HR is tested last, on its own.

Each row can later become an automated test (Playwright for the web, ARTEMIS for the phone). Until then a person runs it and fills in the result.

## Files, in the order to run them

| # | File | What |
|---|---|---|
| 0 | [00-setup.md](00-setup.md) | Accounts, test data, phones, how to trigger reminders |
| 1 | [01-role-matrix.md](01-role-matrix.md) | One table: every role, what they see, do, must not do, and which alerts they get |
| 2 | [10-admin.md](10-admin.md) | Admin (the owner) |
| 3 | [11-sales.md](11-sales.md) | Sales and the Sales lead |
| 4 | [12-office.md](12-office.md) | Back office / Purchase |
| 5 | [13-measurement.md](13-measurement.md) | Measurement and its lead |
| 6 | [14-designer.md](14-designer.md) | Designer and the Design lead |
| 7 | [15-estimation.md](15-estimation.md) | Estimation and the Estimation head |
| 8 | [16-field-executive.md](16-field-executive.md) | Field executive (role `TECHNICIAN`) |
| 9 | [17-operations-teams.md](17-operations-teams.md) | Production, Factory, Dispatch, Installation |
| 10 | [18-accounts.md](18-accounts.md) | Accounts |
| 11 | [19-customer.md](19-customer.md) | The customer's own app |
| 12 | [30-journeys.md](30-journeys.md) | Whole flows across roles: lead → project → handover → complaint |
| 13 | [40-hr.md](40-hr.md) | HR module, separately, last |

Do the role files first: each checks one person's screens and limits. The journeys then check that the hand-overs and alerts between people work.

## How to read a test row

| Column | Meaning |
|---|---|
| **ID** | `ADM-07`, `SAL-12`… Quote it in bug reports. |
| **On** | `W` web, `P` phone, `W+P` both. Do `W+P` rows twice. |
| **Do** | What the tester does, as that role. |
| **Expect** | What must happen on screen. |
| **Alert** | Who gets which alert (bell on the web, push/Alerts tab on the phone). "—" = nobody. Check it **signed in as that person**. |
| **Result** | `Pass`, `Fail`, `Gap` (screen not built, see below) or `Skip`. Add the bug number. |

Every role file also has a **Must NOT** table: things that role must be unable to see or do. A page that opens when it should not is a **Fail**, even if nothing breaks. "Not found" (404) is the correct answer for a record outside someone's reach; the app never says "forbidden" for those, so ids cannot be probed.

## Phone gaps known today

Some phone screens are not built yet (see [../mobile/STATUS.md](../mobile/STATUS.md)). Mark those rows **Gap**, not Fail:

- Lead team, Measurement / Design / Estimate tabs, visit purpose, dated statuses, "Coming soon" on calls ([../mobile/features/lead-team-and-work.md](../mobile/features/lead-team-and-work.md)).
- Locked to-dos, to-do files, extra requirements, payments inside to-dos; the old Production segment is broken.
- Stock (to build). WhatsApp inbox, Settings and HR administration are web only **by decision**: there is nothing to test on the phone for them.

## Reporting a failure

Write: the ID, the account used, web or phone (and app version), what you did, what you expected, what happened, a screenshot. One bug per ID.

## Rounds

Copy the tables into a sheet (or this folder, `results/<date>.md`) per round, so each round's Pass/Fail stays on record.
