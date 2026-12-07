# Measurement (E2E Measure) and Measurement lead (E2E Measure Lead)

New department (2026-12-07). Goes to site, logs the measurement visit, uploads the measurement sheet. Sees only leads they are on; the lead also sees every lead from Measurement scheduled on, to hand them out.

Setup: a lead **E2E Lead M1** at Measurement scheduled with E2E Measure as measurer (SAL-08).

## Tests: Measurement

| ID | On | Do | Expect | Alert | Result |
|---|---|---|---|---|---|
| MEA-01 | W+P | Sign in | Web lands on Leads; phone "Today" with Leads, Projects, Alerts | — | |
| MEA-02 | W+P | Alerts → "You were added to a lead" → open | E2E Lead M1 opens | — | |
| MEA-03 | W+P | Leads list | Only E2E Lead M1 (and other leads they are on) | — | |
| MEA-04 | W+P | Log visit, purpose **Measurement**, photos, location on | Visit saved with Map (± m); lead → **Measurement done** (Automatic on timeline) | Design lead(s): "Measurement done — ready for design" | |
| MEA-05 | P | Log a visit with location off | Saved; shows **"No location"** | — | |
| MEA-06 | W | Measurement tab → Add measurement: note + PDF sheet, final **off** | Listed as **Draft**, newest first | — | |
| MEA-07 | W | Add a second draft | Newest on top | — | |
| MEA-08 | W+P | Change status → Measurement scheduled (re-measure) with a date | Allowed | — | |
| MEA-09 | W | Attendance check-in, leave request | Work as for any staff | — | |

## Tests: Measurement lead

| ID | On | Do | Expect | Alert | Result |
|---|---|---|---|---|---|
| MLD-01 | W | Leads list | Every lead at Measurement scheduled or later (and own) | — | |
| MLD-02 | W | On a lead at Measurement scheduled → Team → Add person | Only the **Measurement** part offered; adds E2E Measure | E2E Measure: added alert | |
| MLD-03 | W | Measurement tab → Add with **"This is the final measurement"** ticked | Saved as **Final**; lead → Measurement done | Design lead(s) alert | |
| MLD-04 | W | Remove E2E Measure from the team | Removed | — | |

## Must NOT

| ID | Check | Expect |
|---|---|---|
| MEA-N1 | Open a lead they are not on by URL | "Not found" |
| MEA-N2 | Status picker | Only Measurement scheduled / Measurement done offered; others refused by the API |
| MEA-N3 | Tick "final" as plain Measurement | Checkbox not shown; API refuses (`403`) |
| MEA-N4 | Design or Estimate tab → Add | No Add button; API refuses |
| MEA-N5 | Measurement lead adds a Designer | Not offered; API refuses |
| MEA-N6 | Money, proposals, brochures | Never shown |
