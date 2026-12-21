# Gate pass

A slip for goods leaving the factory, tied to a project.

## Who
The **Factory team lead** and **Admin**. Factory and Admin have the `gatePass` permission by default; within Factory only the team lead may use it. The driver or installer needs no login: they show the pass on a phone or on paper.

## Flow
1. The project's **Dispatch** to-do opens (packing done, payment cleared, or an Admin's "Start anyway"). Before that no pass can be made or let out.
2. Make the pass, from **Gate pass** in the menu (lists projects ready to dispatch) or from inside the Dispatch to-do. There is no separate approval.
3. Share the PDF or print it.
4. At the gate, check the number and count, then press **Gone out**.

A pass is **Issued**, **Gone out** (who and when; once only) or **Cancelled** (with a reason). It cannot be edited: cancel it and make a new one. It shows no prices or payment details.

## Items and part loads
- Items come from the project's **BOQ**, each with Total, Sent and Left. A pass can never take more than is left, counting passes still waiting at the gate.
- **Add other item** covers anything not in the BOQ.
- **Not sending** marks a line used up in the factory, so it does not hold up Dispatch.
- When everything is sent or marked Not sending, Dispatch is marked done and Installation opens. A project with no BOQ is asked "Is this everything?" in its project or Dispatch view.
- The project chat records what went out.

## Stock
System setting **Gate pass delivers stock** (`inventory.gatePassDeliversStock`, on by default).
- **On:** Gone out also delivers the sent quantities from the project's sales order. Goods are never stopped at the gate: whatever is not reserved in stock is not deducted, and is shown on the pass. Do not validate the same delivery again by hand; the stock movement note carries the pass number.
- **Off:** the pass only records what left; deliver it in Inventory.

## Audit
Made, gone out, cancelled, Not sending changes and Dispatch completion are written to the audit log (Super admin).
