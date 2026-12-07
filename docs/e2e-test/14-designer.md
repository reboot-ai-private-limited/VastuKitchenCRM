# Designer (E2E Designer) and Design lead (E2E Design Lead)

Designs the kitchen on the lead (drafts, then a final), then on the project shares renders with the customer and gets "Design approved". The Design lead sees every lead from Measurement done on and every project, and is the only designer who marks a design final.

## Tests: Designer

| ID | On | Do | Expect | Alert | Result |
|---|---|---|---|---|---|
| DES-01 | W+P | Sign in | Web lands on Projects; phone "Today" with Projects, To-dos, Alerts | — | |
| DES-02 | W | Menu | Leads, Projects, To-dos, Complaints, Attendance, Leave, Payslips | — | |
| DES-03 | W+P | Leads list | Only leads they are on | — | |
| DES-04 | W | Design tab → Add design: renders + PDF, final off | **Draft** listed; lead → Design in progress if it was earlier (Automatic) | — | |
| DES-05 | W | Add design v2 | Newest first | — | |
| DES-06 | W | Status → Design done | Refused: "Only the design team lead marks a design done" | — | |
| DES-07 | W+P | Log a visit (Site visit) | Saved | — | |
| DES-08 | W+P | Project (member) → post renders on the **Client** tab | Post visible to the customer | Admins + members + customer: "New post" | |
| DES-09 | W+P | Post on the **Team** tab | Not visible to the customer | Admins + members only | |
| DES-10 | W | "Design approved" to-do: tick (or it ticks itself when the customer approves) | Done; Final BOQ opens | Estimation team: "Ready to start" | |
| DES-11 | W+P | Raise a complaint on a project they are on | Open | Admins: "New complaint" | |

## Tests: Design lead

| ID | On | Do | Expect | Alert | Result |
|---|---|---|---|---|---|
| DLD-01 | W | Leads list | Every lead from Measurement done on (and own) | — | |
| DLD-02 | W | Alert "Measurement done — ready for design" → open → Team → Add person → Design → E2E Designer | Added; lead → Design in progress | E2E Designer: added alert | |
| DLD-03 | W | Design tab → Add with **"This is the final design"** ticked | **Final**; lead → **Design done** | Estimators (else Estimation heads) + owner + team: "Design completed — ready for estimate" | |
| DLD-04 | W | After Estimate done, add another final design (a revision) | Lead goes back to Design done | Same as DLD-03 | |
| DLD-05 | W | Projects list | Every project | — | |

## Must NOT

| ID | Check | Expect |
|---|---|---|
| DES-N1 | Open a lead they are not on (plain Designer) by URL | "Not found" |
| DES-N2 | Plain Designer: final tick on a design | Not shown; API `403` |
| DES-N3 | Statuses outside measurement / design / estimate | Not offered; API refuses |
| DES-N4 | Estimate or Measurement tab → Add | No button; API refuses |
| DES-N5 | Payment panel, amounts, payment to-do | Never shown |
| DES-N6 | Calls tab, proposals, brochures | Not shown |
