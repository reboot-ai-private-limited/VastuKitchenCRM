# Operations teams: Production, Factory, Dispatch, Installation

They work from the project's locked to-dos. Each to-do opens when the ones it waits for are done, and its team hears "Ready to start". Run this file during journey J1, when the project reaches each stage.

Default flow of locked to-dos (Settings → Projects → Production to-do):
Design approved → Final BOQ → Cut list, Hardware BOQ, Appliances list, Stone list (Production) → Material ready (Office) → Pasting → Cutting → Edge binding → Boring → Packing (Factory) → Payment cleared (Accounts) → Dispatch → Installation → Handover (Sales).

## Production (E2E Production)

| ID | On | Do | Expect | Alert | Result |
|---|---|---|---|---|---|
| PRD-01 | W+P | Sign in | Web lands on Projects; phone "Today" with Projects, To-dos, Alerts | — | |
| PRD-02 | W+P | After Final BOQ is done: Alerts → "Ready to start: Cut list" | Opens the to-do | — | |
| PRD-03 | W | Cut list: tick without a file | Refused: needs a file | — | |
| PRD-04 | W | Upload 2 files to Cut list | Done; files listed with who and when; also in Docs → To-dos → Cut list (Production badge) | Members: "New file" | |
| PRD-05 | W | Finish Hardware BOQ, Appliances list, Stone list | Material ready (Office) opens when Cut list and Hardware BOQ are done | Office: "Ready to start" | |
| PRD-06 | W | Move a due date (needs a reason) | Saved; later to-dos show "Date at risk" if affected | Their people: "Date at risk" | |
| PRD-07 | W | Raise an extra requirement (what, team, photo) | Listed under Extra | Admins + members: "Additional requirement" | |
| PRD-08 | W | Reopen a finished list | Later untouched to-dos lock again; ones with work show "Check again" | — | |

## Factory (E2E Factory)

| ID | On | Do | Expect | Alert | Result |
|---|---|---|---|---|---|
| FAC-01 | W+P | Alert "Ready to start: Pasting" after lists + Material ready | Opens | — | |
| FAC-02 | W | Tick Pasting → Cutting → Edge binding → Boring → Packing in order | Each opens the next | Factory team each time | |
| FAC-03 | W | Tick Cutting while Pasting is open | Refused: still waiting | — | |
| FAC-04 | W | After Packing | Payment cleared (Accounts) opens | Accounts + Admins + Sales: "Ready for dispatch: collect payment" | |

## Dispatch (E2E Dispatch)

| ID | On | Do | Expect | Alert | Result |
|---|---|---|---|---|---|
| DSP-01 | W+P | Before payment is cleared: Projects list | Project **not** listed; by URL "Not found" | — | |
| DSP-02 | W+P | After Accounts clears payment | Project appears | "Ready to start: Dispatch" | |
| DSP-03 | W | Tick Dispatch | Installation opens | Installation team: "Ready to start" | |

## Installation (E2E Installer)

| ID | On | Do | Expect | Alert | Result |
|---|---|---|---|---|---|
| INS-01 | W+P | Before payment is cleared | Project invisible | — | |
| INS-02 | W+P | Post site photos (Team tab), tick Installation | Done; Handover opens | Sales: "Ready to start: Handover" | |

## Must NOT (all four)

| ID | Check | Expect |
|---|---|---|
| OPS-N1 | Payment to-do, order value, receipts, Due | Never shown (card and Docs folder hidden) |
| OPS-N2 | Rename, move or delete a locked to-do | Not offered |
| OPS-N3 | Start anyway / Not needed | Admin only |
| OPS-N4 | Leads | No Leads menu; any lead "Not found" |
| OPS-N5 | Old "Start production" (phone Production segment) | Refused ("replaced by to-dos"); phone segment is a known **Gap** |
