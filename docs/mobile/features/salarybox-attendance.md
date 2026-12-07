# SalaryBox attendance: what it means for the mobile app

For the mobile team. Server work is on `main` (`339c697`, `991f142`).

## Summary

**No change is required. The current app keeps working.** The API changes only add things, and everything to do with SalaryBox happens on the server. Two small additions are recommended.

SalaryBox is the service behind the Showroom and Factory biometric machines. An employee is **linked** when HR has said who they are in SalaryBox (done on the web).

## What users will see, with no app change

| Behaviour | Detail |
|---|---|
| Corrections can reach SalaryBox | A day saved from the app (`correct-day-sheet.tsx`), or an approved correction request, is also sent to SalaryBox when the person is linked **and** a Super admin has switched sending on. It is off by default. The app's save succeeds even if sending fails. |
| Sent punches are permanent | SalaryBox has no way to delete a punch. |
| Removals are not sent | Removing a day removes it here only. SalaryBox keeps its punches, and the day stays removed here. Saving the day again brings it back. |
| "Corrected" badge | It now also shows on a day HR **added** by hand, not only on an edited one. |
| Times can change | A day imported from a machine, that nobody here corrected, follows SalaryBox. Its in or out time can change later, including to an earlier time. |
| In-time only | If HR saves a day with no out-time, a later machine out-punch fills it. |

## Recommended changes

Both use one read:

```
GET /api/hr/employees/{userId}/biometric/write-back
→ data: { "linked": boolean, "sending": boolean }
```

- Type: `WriteBackDto` from `@vastu/contracts`.
- Needs **Attendance: edit** permission.
- On `403` or any other error, show nothing. Never block saving or deciding on this call.
- When `linked` is `false`, show nothing.

### P1: tell the user before saving or removing

In `apps/mobile/src/features/attendance/correct-day-sheet.tsx`, when `linked` is `true`:

| Where | `sending` | Text |
|---|---|---|
| Save | `true` | These times will also be sent to SalaryBox. A punch sent there cannot be removed. |
| Save | `false` | Sending to SalaryBox is off, so this changes our records only. |
| Remove confirmation | either | SalaryBox keeps its punches for this day. The day stays removed here. |

### P2: the same on approving a correction request

In `apps/mobile/src/features/hr/approvals-screen.tsx`, on the confirmation for **approving** an attendance correction (not leave, not rejecting), show the Save text above for the requester's `userId`. An approver without Attendance: edit gets a `403` and sees nothing.

## Not needed in the app

These stay on the web: work locations, the biometric machine list and machine pages, linking or creating employees from a machine, the import and sent-corrections logs, and the Super admin switch (Settings → HR).

## Checks for the recommended changes

1. Linked person, sending on: Save shows the "will also be sent" text.
2. Linked person, sending off: Save shows the "our records only" text.
3. Unlinked person: no text anywhere.
4. Linked person, Remove: the "keeps its punches" text, with sending on or off.
5. A user without Attendance: edit approves a request: no text, and approval works.
6. The write-back read fails (offline or server error): saving still works.

Testing with sending **on** writes real punches to SalaryBox. Agree the person and day with HR first.
