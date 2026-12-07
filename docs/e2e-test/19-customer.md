# Customer (E2E Customer)

Created when their lead is won (journey J1). Signs in with the lead's phone number. Sees only their own project's **Client** tab, files shared with them, and their complaints.

## Tests

| ID | On | Do | Expect | Alert | Result |
|---|---|---|---|---|---|
| CUS-01 | W+P | Admin: project → **Invite customer**; open the link, set a password; then sign in with the lead's phone | Lands on their project | — | |
| CUS-02 | W+P | Project feed | Only Client-tab posts; no Team tab, no to-dos | — | |
| CUS-03 | W+P | Comment on a render "change the colour" | Posted | Admins + members: "New comment" | |
| CUS-04 | W+P | **Approve** the design post (team post with photos) | Approved once, with name and time; "Design approved" to-do ticks itself | Admins + members: "Design approved" | |
| CUS-05 | W+P | Approve again | Not offered | — | |
| CUS-06 | W+P | Docs | Flat list of files shared with them only | — | |
| CUS-07 | W+P | Upload a file | Listed (shared) | Members + Admins: "New file" | |
| CUS-08 | W+P | Staff shares a file with them | Appears | Customer: "New document shared with you" | |
| CUS-09 | W+P | Raise a complaint on their project, 3 photos | Open | Every Admin: "New complaint" | |
| CUS-10 | W+P | After it is resolved: **Reopen** with a reason | Back to Assigned | Field executive + Admins: "Complaint reopened" | |
| CUS-11 | W+P | After close | Final; no buttons | Customer received "Your complaint was closed" | |
| CUS-12 | W+P | Project delivered (Admin closes) | Shows Delivered | Customer: "Project delivered" | |

## Must NOT

| ID | Check | Expect |
|---|---|---|
| CUS-N1 | Team-tab posts, to-dos, project members' phone numbers | Never shown |
| CUS-N2 | Team-only files by URL | "Not found" |
| CUS-N3 | Money, payment to-do, order value | Never shown |
| CUS-N4 | Another customer's project by URL | "Not found" |
| CUS-N5 | Leads, proposals list, staff pages | Not in the menu; refused |
| CUS-N6 | Proposal public link from another customer | Shows only that proposal, no ids or staff phones |
