# Gate pass

A slip for goods leaving the factory, tied to a project.

## Who
The **Factory team lead** and **Admin**. Factory and Admin have the `gatePass` permission by default; within Factory only the team lead may use it. The driver or installer needs no login: they show the pass on a phone or on paper.

## Flow
1. Make the pass, from **Gate pass** in the menu or from inside the project's Dispatch to-do. There is no separate approval.
2. Share the PDF or print it.
3. At the gate, check the number and count, then press **Gone out**.

A pass is **Issued**, **Gone out** (who and when; once only) or **Cancelled** (with a reason). It cannot be edited: cancel it and make a new one. It shows no prices or payment details.

## Items and part loads
- Items come from the project's **BOQ**, each with Total, Sent and Left. A pass can never take more than is left, counting passes still waiting at the gate.
- **Add other item** covers anything not in the BOQ.
- The project chat records what went out.

## It only records
A gate pass changes no stock and no to-do: deliver in Inventory and tick Dispatch as usual.

## The lock
System setting **A gate pass only after Dispatch is released** (`gatePass.requireDispatchRelease`, under Production, on by default).
- **On:** no pass, and no "Gone out", until the Dispatch to-do has opened (packing done and payment cleared, or an Admin's "Start anyway").
- **Off:** a pass can be made for any project that is not closed.

## Audit
Made, gone out and cancelled are written to the audit log (Super admin).
