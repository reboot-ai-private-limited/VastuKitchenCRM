# To-dos: history, files, design approval, team-lead overrides (phone changes)

What changed on the API and web on 2026-12-07, and exactly what the phone app has to do to match.
All contract changes are additive: an old build keeps working, it just misses these.

## 1. One stream: comments + history inside a to-do
- New: `GET /api/todos/:todoId/history` → `ProjectActivityDto[]`, **oldest first** (same shape as a
  timeline `ACTIVITY` item's `activity`). 404 for anyone who may not open the to-do.
- Merge it with `GET /api/todos/:todoId/comments` by time (`activity.at` / `comment.createdAt`) into
  one list. Insert a day marker wherever the day changes: **"Today"**, **"Yesterday"**, else
  **"5 Dec"** (business timezone, IST).
- A history line is one muted row: `<who> <what>` · time. Inside a to-do the title is already on
  screen, so use the short wording (web: `describeTodoLine` in `apps/web/lib/project-activity.ts`):

| type | text |
|---|---|
| TODO_CREATED | added this to-do: for Rakesh and Tanu, due 14 Dec |
| TODO_ASSIGNED | changed who it is assigned to: added Rakesh; removed Dev |
| TODO_DUE_CHANGED | changed the due date: 14 Dec → 18 Dec (reason) / set to … / removed the date |
| TODO_FILES_ADDED | added 3 files + previews (see 3) |
| TODO_COMPLETED | marked it done |
| TODO_REOPENED | reopened it |
| TODO_OPENED | "It is ready to start" (actor is null) |
| TODO_OVERRIDDEN | started it early (reason) |
| TODO_SKIPPED | marked it not needed (reason) |
| TODO_CLEARED | cleared it with money due (reason) |

  `data.reason` → show in brackets. `actor: null` with `data.auto`: `DESIGN` → "Design approval
  ticked it", `PAYMENT` → "Payments ticked it: enough was received" / "reopened it: a receipt was
  removed".
- Refetch history after any change to the to-do (save, tick, file, override), like comments.

## 2. Project chat lines
- Two new activity types can appear on the timeline: `TODO_FILES_ADDED` and `TODO_CLEARED`
  (`TODO_CLEARED` is hidden from the chat in practice, see below). `chat-stream.ts` already has a
  `default` case; give them real text: "added files to a to-do: <todoTitle> · 3 files".
- Add the details the web now shows after the title: assigned names, `from → to` dates, file count
  (web: `activityDetail`).
- Payment to-dos' lines never come in the timeline (stored hidden); they only appear in that
  to-do's history.

## 3. File previews
- `ProjectActivityDto.files?: { fileName, image, url, thumbUrl | null }[]` on `TODO_FILES_ADDED`
  lines, in both the timeline and the to-do history. Links are short-lived signed URLs: do not
  cache them past the response; refetch.
- Show `image` ones as small thumbnails (tap → full image), others as a file chip with the name
  (tap → open `url`). At most 12 per line.

## 4. "Mark done after upload"
- A "needs a file" to-do (`system.needsFile`) **no longer closes on upload by itself**.
- `PATCH /api/todos/:id` accepts `markDone: true` with `files`: when new files are among them, the
  to-do is completed after saving (only for needs-file, open, unlocked to-dos).
- UI: in the files card of an open, unlocked needs-file to-do, a switch **"Mark done after upload"**,
  **on by default**. Off → upload only; the person ticks it later. Ticking with no file is still
  refused ("Attach the file first, then mark it done.").
- Replace the note "Needs a file. It is done by itself when one is added." with "Needs a file before
  it can be done."

## 5. "Design approved" ticks the design
- `todo.system.approvesDesign === true` on that step. Ticking it (complete) **approves the
  project's design** and opens production. Before calling complete, confirm: title "Approve the
  design?", body "This approves the design and opens production. The next steps become ready for
  their teams.", buttons Cancel / **Approve design**.
- Allowed: Admin, Design team lead, the lead designer, any designer on the project's Design team.
  Others get 403 "Only the Admin, the Design team lead or a designer on this project can approve
  the design." — show it as a toast.
- After success, refetch the project (design stage) and the to-dos.
- `PATCH /api/projects/:id/design-stage` now also accepts any designer on the Design team: widen
  `canChangeDesignStage` in `info-sheet.tsx` to `isAdmin || (role === 'DESIGNER' && (isLead ||
  project.designer?.id === me || project.members.some(m => m.id === me)))`.

## 6. Start anyway / Not needed
- `system.canOverride` is now true for the Admin **and the team lead of the to-do's department**
  (`user.isLead && user.role === system.team`). The phone already shows the buttons from
  `canOverride`; nothing else to change. Reopening a "Not needed" one follows the same rule.

## 7. Assigning people who wait for payment clearance
- `project.members[].waiting === true` (Dispatch / Installation added before payment is cleared)
  may now be chosen as assignees and on "notify when done". In the picker show a small tag
  **"joins after payment"** next to their name.
- Their alerts are held; when payment clears they get one alert: "Assigned to you: <title>" or
  "You have N to-dos on <project>".
