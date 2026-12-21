# To-dos (project management)

Basecamp-style to-dos inside each project, for the **team** (never the customer).

## Structure
- **Lists** group to-dos ("Procurement", "Site work") and show **"3/8 completed"**. A list can be renamed or archived (hidden, nothing deleted).
- A **to-do** has: title, notes, photos, one or more **assignees**, a **"when done, notify"** list, a **due date** (a plain calendar date, `YYYY-MM-DD`), and a **comment thread**. It can be completed, reopened, moved to another list of the same project, or deleted (by its creator or an Admin).
- **Who can use them:** the Admin and the project's members. The customer, and anyone not on the project, are told "not found".
- **Assignees and the notify list** must be active members of the project (or an Admin), so nobody gets an alert about something they cannot open. People added to Dispatch or Installation before payment is cleared ("joins after payment" in the picker) may be chosen too: their alerts are held, and when payment clears and they join, each gets **one** alert about the open to-dos already theirs. Overdue reminders skip them until then.

## Locked to-dos (the master list)
Settings → **Projects** → **Production to-do** holds the to-dos every project is given. Each project gets its own copy, so editing the master never changes a project that already has them. "Add these to every new project" is **off by default**; an Admin can also add them to one project from its To-dos tab.

- Per to-do: team, **waits for** (any number of others), due **N days after it opens** or **after the project starts**, assign to **nobody / department team / team lead / one person** (see [Who gets a to-do](#who-gets-a-to-do)), and the switches **needs a file**, **high impact**, **money**.
- They cannot be renamed, moved or deleted. A waiting one cannot be completed. The Admin, or the **team lead of the to-do's department** (e.g. the Factory lead for a Factory step), may **Start anyway** or mark it **Not needed**, with a reason, and bring a "Not needed" one back.
- Moving a due date needs a reason. Later dates never move by themselves; they show **Date at risk** and their people are told.
- Reopening one locks later untouched to-dos again; ones with work on them are marked **Check again**.
- **Money** to-dos are visible only to roles that may see payments, and write nothing in the project chat.

**Measurement.** The first step of the default list, before Design approved, which waits for it. It holds several measurements (title, note, photos/files), each **Preliminary** until one is switched to **Final**; that completes the step. Switching it off (or reopening the step) reopens it; there is never more than one Final. Added by anyone in Measurement, an assignee or the Admin; marked Final by the Measurement team lead, an assignee or the Admin (with "assign to department team", that is everyone of Measurement on the project). Measurements taken at lead stage show inside as preliminary and can be copied in with **Make final**. Every new project gets it, even with auto-add off. Older data: `src/scripts/add-measurement-step.ts` (dry run by default).

**Design approved.** Ticking the "Design approved" to-do **is** the approval (after a confirm: "This approves the design and opens production"): the Admin, the Design team lead, the lead designer or any designer on the project's Design team may do it; anyone else is told who can. Approving the design any other way (the Design stage menu, the customer approving a design post) still ticks it by itself.

**Connected to Production.** Once the design is approved, a Production record is opened that **mirrors the to-dos**, so project status, the board and Dispatch release work as before:
- **How it gets done:** someone ticks it; or, on a "needs a file" to-do, uploading with **Mark done after upload** (on by default) finishes it — switch it off to add more files and tick it later; it can never be ticked with no file; or a **payment** to-do finishes once its share of the order value is received (reopening if a receipt is removed). Accounts may "Clear with balance due" with a reason. Payments are recorded inside the to-do.
- **Extra requirement:** its own section and dialog (what, which team, optional charge). Photos, files and voice notes attach to it. A charge (Accounts/Admin only, after design approval) is added to the order value, so **Due** includes it. Handover waits for all of them.
- "Handover" also needs the Final Delivery post, closes the project, and cannot be skipped.

**Dispatch** is ticked by hand. The [gate passes](gate-pass.md) for the project show inside it.

**Files:** several at once, up to 30 a to-do, each with who added it and when. Files and photos also appear under **Docs → To-dos → <to-do>**, marked Production or Extra; nothing is copied, and they are removed from the to-do, not from Docs. A payment to-do's folder is restricted to people who see money. Voice notes and videos stay on the to-do. The Admin can switch Docs off per master to-do and for other to-dos.

The project's To-dos tab shows cards under **All / Production / Other**. There is **no Production tab**. A project still run by hand in Production gets **Move to to-dos** (Admin), or `src/scripts/move-to-todos.ts` moves them all, keeping finished steps, dates and files. "Start production" is refused everywhere. Not built yet: mobile screens ([what the app has to change](../mobile/features/todos-and-production.md)), and completion by scanning a code.

## Who gets a to-do
- **Team lead:** the project's lead for the department. **Department team:** everyone of the department on the project.
- **Nobody of the department on the project:** the department head is put on the project as its lead and given the to-do (with several heads, the first by name). Dispatch and Installation heads still wait for payment. No head: it stays unassigned and the Admins are told.
- **Team lead, but no lead on the project:** the head, else everyone of the department there.
- **The lead's account is off:** they keep it and the Admins are told to reassign. Leave and attendance are not looked at.
- Someone added to a team later is **not** put on its to-dos by this.

**Handing on.** The Admin, the department head and the project's lead for that department can give a master to-do or an extra requirement to anyone active in that department; if not on the project, they join it.

## Ticking, closing and defaults
- A to-do is marked done only from inside it (green **Mark done**); lists and cards have no tick boxes.
- Project To-dos tabs show **all**; an **Assigned to me** checkbox narrows them.
- A **closed project is read-only**: no edits, ticks or comments until it is reopened.
- "Design approved" marked **Not needed** sets the design to *Not needed*, so production, payments and extra charges still open.
- Customers are never offered "Approve design" on chat posts.

## Project value
Each charged extra is its own line (description, date, who); a removed one stays, struck through and not counted.

Lives on the project's **Payments** tab with receipts and extra charges (only for people who may see money), not on To-dos. The project edit form no longer changes it. Extra requirements are ordinary to-dos marked as extra; one **Add** button offers To-do or Extra requirement.

The value is a history of amounts (date, note, who), shown with **Total** (value + extras), **Received** and **Due**. Admin and Accounts add entries; a reduction needs a note. Anything set before the history appears as **Starting value**.

## Customer invites
One one-time link per phone number. A family member's number is saved as an extra login number; a new link replaces only that number's earlier one.

## Statuses
A master to-do may have **statuses** (Settings → master list). The first is the start; the last means done and is reached with Mark done. The design to-do has *Ready for design → In design → Shared with customer → Changes requested → Approved*, and its steps set the project's design stage. The team doing it (or an Admin) changes them; each change is written in the to-do and the project chat. Every new project gets the design to-do, even with auto-add off. Projects copy the list when their to-dos are added, so later edits do not change them.

## Notifications
Only the people involved are told, never the person who did it — and, unlike the project feed, **not every Admin** (to keep the owner's phone quiet).

| Event | Told |
|---|---|
| Assigned (at creation or later) | the **newly** added assignees (held for people waiting on payment clearance) |
| Joined after payment clearance | each joiner, once: their open to-dos on the project |
| Due date changed or removed | the assignees |
| **Completed** | the creator **and** everyone on "when done, notify" |
| Comment | assignees, the creator and earlier commenters |
| **Overdue** (a reminder rule) | the assignees (or, with none, the creator), **once per due date** |

Completing is **idempotent and atomic**: five simultaneous taps complete it once and alert once.

## Business calendar
"Due on the 14th" is judged in the **business's timezone** (`BUSINESS_TIMEZONE`, default `Asia/Kolkata`), not UTC: at 11 pm in Siliguri on the 14th the to-do is still due *today*. Dates are stored and compared as `YYYY-MM-DD` strings.

## My assignments
`GET /api/todos/mine` lists everything assigned to me across projects, **most urgent first**, each with its project and list and a `bucket`: **OVERDUE**, **TODAY**, **UPCOMING** or **NO_DATE** (completed items are NO_DATE). A person removed from a project stops seeing its to-dos.

## Project timeline and the to-do's own history
Every to-do action — created, assigned / unassigned, due date set or moved (with the reason), **files or photos added** (`TODO_FILES_ADDED`, with previews), done, reopened, ready to start, started early, not needed, **cleared with money due** (`TODO_CLEARED`) — writes a **compact activity line**. `GET /api/projects/:id/timeline` returns **posts and activity in one stream** (the project chat), newest first, with a time cursor. The customer's timeline is posts only (their Client tab); activity is team-only.

Inside a to-do, **comments and its history lines share one chat-style stream**, oldest first, with "Today" / "Yesterday" / "5 Dec" markers (`GET /api/todos/:id/history` + the comments). **Payment** to-dos' lines are stored as *hidden*: never in the project chat, but in the to-do's own history for the people who may open it. Files lines store only file ids; links are made fresh each time they are read.

## Out of scope (for now)
Subscribe-to-a-list, groups within a list, hill chart, drag-and-drop ordering, recurring to-dos, assigning to people outside the project.
