# To-dos and production: what the app has to change

For the mobile team. Server behaviour: [docs/02-product/todos.md](../../02-product/todos.md). Types: `@vastu/contracts` (`todos.ts`, `todoMaster.ts`, `operations.ts`, `docs.ts`). The web app is the reference: `apps/web/components/todos/`.

All paths start with `/api`. Responses are in `data`; errors carry `message`. **Show the server's `message`** for `400`, `403` and `409`: it is written for the user.

## 1. What changed

The step-by-step Production workflow is gone. Each project now has **locked to-dos** copied from the Admin's master list (16 by default): Design approved → Final BOQ → the production lists → Material → factory steps → Payment → Dispatch → Installation → Handover. A to-do opens when the ones it waits for are done.

The server still keeps a production record, updated from the to-dos, so project steps and boards keep working. `GET /operations/:projectId` still works.

## 2. Remove the old Production screen

Remove `features/projects/operations-segment.tsx`, the `production` tab in `project-detail-screen.tsx`, and these calls. Send old `?tab=production` links to To-dos.

| Call | Now |
|---|---|
| `POST /operations/:id/start` | Always `409` |
| `PUT /operations/:id/stages/:stage/forecast` | `409` on projects run from to-dos |
| `PUT /operations/:id/stages/:stage/items/:item` | `409` on projects run from to-dos |
| `POST /operations/:id/stages/:stage/complete` | `409` on projects run from to-dos |

**Keep:** reading the job (`GET /operations/:id`, for money and old requirements; `404` means no record yet, which is normal), payments, order value, and resolving old requirements.

A project with `fromTodos: false` is still run the old way. An Admin moves it on the web ("Move to to-dos"). The app does not need this.

## 3. What a to-do now contains

`TodoDto` additions:

| Field | Meaning |
|---|---|
| `system` | `null` for an ordinary to-do; otherwise a locked one (below) |
| `files[]` | `publicId, fileName, resourceType, url, addedBy, addedAt` (the last two may be `null`) |
| `siteRequirement` | An extra requirement (§7) |
| `extraTeam`, `charge` | Its department and price. `charge` is `null` when free **or** the viewer may not see money |

`system` fields:

| Field | Show |
|---|---|
| `team` | Department name |
| `highImpact` | Red mark |
| `locked` | Lock icon, no tick, "Waits for …" from `waitingFor[]`, and "Goes to {team} when it opens" |
| `needsFile` | "Upload file" instead of tick |
| `paymentPercent` | Not `null` = payment to-do (§6) |
| `skippedReason` / `overrideReason` / `clearedReason` | "Not needed: …" / "Started early: …" / "Cleared with amount due: …" |
| `checkAgain` | "Check again" (something earlier was reopened) |
| `dateAtRisk` | "Date at risk" |
| `canOverride` | Admin actions (§8) |

A locked system to-do **cannot** be renamed, moved or deleted (`canDelete` is `false`). Payment to-dos are **not returned at all** to people who may not see money, so do not assume a fixed count; they see that dependency named "Office".

## 4. Screen

To-dos tab with three filters: **All**, **Production** (`system != null`, shows done/total), **Other**. Groups: **Ready** (open, not locked), **Waiting** (locked), **Done** (expanded by default). Extra requirements get their own section, outside these groups. Each card shows due date, people, "Added {createdAt}", file count and one action:

| Card | Action |
|---|---|
| Payment | Record payment (opens the detail) |
| `needsFile`, no file yet | Upload file |
| Otherwise, not locked | Mark done (`POST /todos/:id/complete`) |
| Done | Reopen (`POST /todos/:id/reopen`) |

Expect these refusals (`409`): still waiting; file missing; design not approved yet ("Design approved" ticks itself from the Design tab); payment not reached; open extra requirements before Handover; Handover without a Final Delivery post. Handover closes the project.

Changing the due date of a system to-do that already has one needs `dueReason` (3+ characters) in `PATCH /todos/:id`, else `400`. The app's edit form does not send it today. Later to-dos keep their own dates.

## 5. Files

1. `POST /projects/:projectId/todo-files/sign` → upload ticket (one per file).
2. Multipart `POST` to `ticket.url`: every entry of `ticket.fields`, then `Content-Type` (the file's type), then the file under `ticket.fileField`. Storage answers `204`.
3. `PATCH /todos/:todoId` with the **whole** list (existing plus new), 30 at most:

```json
{ "files": [ { "publicId": "<ticket.publicId>", "fileName": "cutlist.xlsx", "resourceType": "raw" } ] }
```

Use `resourceType: "image"` for pictures. Removing a file is the same call without it. Allow picking several at once and show who added each and when. Offer a voice recording on extra requirements.

A `needsFile` to-do that is open completes **by itself** when a file arrives, so refetch the list after the patch.

## 6. Payment to-dos

Done automatically once `paymentPercent` of the order value (plus extras) is received, and reopened if a receipt is removed. Show payments **inside the to-do**, from `GET /operations/:projectId` → `money`:

| Label | Field |
|---|---|
| Order value | `money.orderValue` (`null`: "Set order value") |
| (+ extras) | `money.extras` (new) |
| Received | `money.paid` |
| **Due** (not "Balance") | `money.balance` (already includes extras) |

- Record: `POST /operations/:projectId/payments` `{ amount, mode, paidOn?, reference?, note? }`
- Remove and set order value: the calls the app already has.
- Clear with money still due (Accounts/Admin): `POST /todos/:todoId/clear` `{ "reason": "…" }`
- Payments can be recorded only after design approval.

Refetch to-dos after any money change.

## 7. Extra requirements

Replaces "raise a requirement". It is an ordinary to-do:

`POST /todo-lists/:listId/todos`

```json
{ "title": "One more shelf", "siteRequirement": true, "team": "INSTALLATION", "charge": 2500 }
```

- Use a list other than "Project plan"; create one named "To-dos" if there is none.
- `team` and `charge` are optional. With a `team` and no `assigneeIds`, that department's project members are assigned.
- `charge` (whole rupees): only roles that may record payments (`403` otherwise), only after design approval (`409`). Hide the field from others.
- Handover waits until every extra is done.
- Requirements raised the old way stay in `job.requirements`. List them too and keep **Resolve** until they are gone.

## 8. Admin actions

When `system.canOverride`: **Start anyway** (if `locked`) `POST /todos/:id/start`, and **Not needed** `POST /todos/:id/skip`, both `{ "reason": "…" }` (3+ characters). Handover cannot be skipped.

## 9. Chat and notifications

Add to `activityText` (`features/projects/chat-stream.ts`) and `TODO_ACTION_LABEL` (`chat-segment.tsx`). Title in `data.todoTitle`; `data.todoId`, `data.team`, `data.highImpact` are set.

| Type | Text |
|---|---|
| `TODO_OPENED` | "Next step is ready to start: …" (no actor) |
| `TODO_OVERRIDDEN` | "{name} started a to-do early: …" |
| `TODO_SKIPPED` | "{name} marked a to-do not needed: …" |

Payment to-dos never appear in chat. Notification types are unchanged.

## 10. Docs

Files and photos on to-dos appear under **Docs → To-dos → {to-do}**.

- `FolderDto.tag`: `PRODUCTION` or `EXTRA` → show a badge. `restricted: true` folders are only sent to people who see money.
- `DocFileDto.fromTodo: true`: it cannot be deleted from Docs (`409`; `canDelete` is `false`). Remove it from the to-do.
- Voice notes and videos stay on the to-do only.

## 11. Test checklist

- [ ] No Production tab; an old `?tab=production` link opens To-dos.
- [ ] A waiting to-do cannot be ticked and says what it waits for.
- [ ] Upload two files at once; both show name and date; the file to-do completes; they appear in Docs.
- [ ] As Admin or Accounts: record part, then full payment; the payment to-do completes at its share.
- [ ] As Factory: no payment to-do, no amounts, no restricted folder.
- [ ] Add a charged extra: **Due** goes up; Handover is refused until the extra is done.
- [ ] Change a system due date: a reason is asked for.
- [ ] Start anyway and Not needed work for Admin only.
- [ ] The three new chat lines read correctly.

Not built on the server, so do not build in the app: completion by scanning a code.
