# To-dos (project management)

Basecamp-style to-dos inside each project, for the **team** (never the customer).

## Structure
- **Lists** group to-dos ("Procurement", "Site work") and show **"3/8 completed"**. A list can be renamed or archived (hidden, nothing deleted).
- A **to-do** has: title, notes, photos, one or more **assignees**, a **"when done, notify"** list, a **due date** (a plain calendar date, `YYYY-MM-DD`), and a **comment thread**. It can be completed, reopened, moved to another list of the same project, or deleted (by its creator or an Admin).
- **Who can use them:** the Admin and the project's members. The customer, and anyone not on the project, are told "not found".
- **Assignees and the notify list** must be active members of the project (or an Admin), so nobody gets an alert about something they cannot open.

## Locked to-dos (the master list)
Settings → **Projects** → **Production to-do** holds the to-dos every project is given. Each project gets its own copy, so editing the master never changes a project that already has them. "Add these to every new project" is **off by default**; an Admin can also add them to one project from its To-dos tab.

- Per to-do: team, **waits for** (any number of others), due **N days after it opens** or **after the project starts**, assign to **nobody / department team / one person**, and the switches **needs a file**, **high impact**, **money**.
- They cannot be renamed, moved or deleted. A waiting one cannot be completed. An Admin may **Start anyway** or mark it **Not needed**, with a reason.
- Moving a due date needs a reason. Later dates never move by themselves; they show **Date at risk** and their people are told.
- Reopening one locks later untouched to-dos again; ones with work on them are marked **Check again**.
- **Money** to-dos are visible only to roles that may see payments, and write nothing in the project chat.

**Connected to Production.** Once the design is approved (which ticks "Design approved" itself), a Production record is opened that **mirrors the to-dos**, so project status, the board and Dispatch release work as before:
- **How it gets done:** someone ticks it; or **uploading a file** finishes it; or a **payment** to-do finishes once its share of the order value is received (reopening if a receipt is removed). Accounts may "Clear with balance due" with a reason. Payments are recorded inside the to-do.
- **Extra requirement:** its own section and dialog (what, which team, optional charge). Photos, files and voice notes attach to it. A charge (Accounts/Admin only, after design approval) is added to the order value, so **Due** includes it. Handover waits for all of them.
- "Handover" also needs the Final Delivery post, closes the project, and cannot be skipped.

**Files:** several at once, up to 30 a to-do, each with who added it and when. Files and photos also appear under **Docs → To-dos → <to-do>**, marked Production or Extra; nothing is copied, and they are removed from the to-do, not from Docs. A payment to-do's folder is restricted to people who see money. Voice notes and videos stay on the to-do. The Admin can switch Docs off per master to-do and for other to-dos.

The project's To-dos tab shows cards under **All / Production / Other**. There is **no Production tab**. A project still run by hand in Production gets **Move to to-dos** (Admin), or `src/scripts/move-to-todos.ts` moves them all, keeping finished steps, dates and files. "Start production" is refused everywhere. Not built yet: mobile screens ([what the app has to change](../mobile/features/todos-and-production.md)), and completion by scanning a code.

## Notifications
Only the people involved are told, never the person who did it — and, unlike the project feed, **not every Admin** (to keep the owner's phone quiet).

| Event | Told |
|---|---|
| Assigned (at creation or later) | the **newly** added assignees |
| Due date changed or removed | the assignees |
| **Completed** | the creator **and** everyone on "when done, notify" |
| Comment | assignees, the creator and earlier commenters |
| **Overdue** (a reminder rule) | the assignees (or, with none, the creator), **once per due date** |

Completing is **idempotent and atomic**: five simultaneous taps complete it once and alert once.

## Business calendar
"Due on the 14th" is judged in the **business's timezone** (`BUSINESS_TIMEZONE`, default `Asia/Kolkata`), not UTC: at 11 pm in Siliguri on the 14th the to-do is still due *today*. Dates are stored and compared as `YYYY-MM-DD` strings.

## My assignments
`GET /api/todos/mine` lists everything assigned to me across projects, **most urgent first**, each with its project and list and a `bucket`: **OVERDUE**, **TODAY**, **UPCOMING** or **NO_DATE** (completed items are NO_DATE). A person removed from a project stops seeing its to-dos.

## Project timeline
Every to-do action — created, assigned, due date changed, completed, reopened — writes a **compact activity line** on the project's timeline (the "change log"). `GET /api/projects/:id/timeline` returns **posts and activity in one stream**, newest first, with a time cursor. The customer's timeline is posts only (their Client tab); activity is team-only.

## Out of scope (for now)
Subscribe-to-a-list, groups within a list, hill chart, drag-and-drop ordering, recurring to-dos, assigning to people outside the project.
