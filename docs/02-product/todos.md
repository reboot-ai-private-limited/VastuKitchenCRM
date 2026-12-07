# To-dos (project management)

Basecamp-style to-dos inside each project, for the **team** (never the customer).

## Structure
- **Lists** group to-dos ("Procurement", "Site work") and show **"3/8 completed"**. A list can be renamed or archived (hidden, nothing deleted).
- A **to-do** has: title, notes, photos, one or more **assignees**, a **"when done, notify"** list, a **due date** (a plain calendar date, `YYYY-MM-DD`), and a **comment thread**. It can be completed, reopened, moved to another list of the same project, or deleted (by its creator or an Admin).
- **Who can use them:** the Admin and the project's members. The customer, and anyone not on the project, are told "not found".
- **Assignees and the notify list** must be active members of the project (or an Admin), so nobody gets an alert about something they cannot open.

## Locked to-dos (the master list)
Settings → **Projects** → Master to-do list holds the to-dos every project is given. Each project gets its own copy, so editing the master never changes a project that already has them. "Add these to every new project" is **off by default**; an Admin can also add them to one project from its To-dos tab.

- Per to-do: team, **waits for** (any number of others), due **N days after it opens** or **after the project starts**, assign to **nobody / department team / one person**, and the switches **needs a file**, **high impact**, **money**.
- They cannot be renamed, moved or deleted. A waiting one cannot be completed. An Admin may **Start anyway** or mark it **Not needed**, with a reason.
- Moving a due date needs a reason. Later dates never move by themselves; they show **Date at risk** and their people are told.
- Reopening one locks later untouched to-dos again; ones with work on them are marked **Check again**.
- **Money** to-dos are visible only to roles that may see payments, and write nothing in the project chat.

**Connected to Production.** Once the design is approved (which ticks "Design approved" itself), a Production record is opened that **mirrors the to-dos**, so project status, the board and Dispatch release work as before:
- The Production tab then shows only **payments** and **extra requirements**.
- "Payment cleared" needs a recorded payment (or an Admin's "Not needed" with a reason); it lets Dispatch and Installation onto the project.
- "Handover" needs every requirement resolved and the Final Delivery post, closes the project, and cannot be skipped.

Projects already running in Production are not touched, and the master to-dos cannot be added to them yet.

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
