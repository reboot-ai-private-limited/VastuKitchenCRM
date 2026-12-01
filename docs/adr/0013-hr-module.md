# ADR-0013: A reusable HR module: dated policies, a day ledger and a pure engine

**Status:** Accepted

## Context

HR started small: check-in, a monthly salary sheet (fixed salary × days present ÷ working days), salaried or contractual pay, and weekly offs. We now need:
- salary components (percentages of CTC, formulas, "the rest of the CTC");
- Indian statutory deductions (EPF, ESI, professional tax);
- leave, a payroll run lifecycle, and the employee lifecycle.

Every org configures these differently, so they live in HR Settings. Other products on the same stack need the same module.

## Decision

The module has four layers, and each one feeds the next:

1. **Policies.** Dated (`effectiveFrom`) and scoped (org → role/designation/employment type → employee) HR Settings. A change applies from a date and never rewrites the past. Saved CTCs and finalized months change only through an explicit "re-apply" with a preview.
2. **Day ledger.** One resolved status per employee per day: present, absent, half day, weekly off, holiday, leave type or LOP. Attendance, leave, holidays and weekly offs write into it. Payroll reads only the ledger.
3. **Engine** (`apps/api/src/modules/hr/engine/`). Pure functions with no database, no clock and no app imports. dependency-cruiser enforces this with the `hr-engine-is-pure` rule. Every amount the engine returns comes with a plain-words explanation. Money leaves the engine as integer paise; formulas are written in rupees.
4. **Payroll runs.** Frozen snapshots of their inputs and of the policy versions used: draft → review → finalized → paid, plus off-cycle runs (full and final settlement, bonus).

Country rules sit in packs (`engine/packs/in/`) behind one handler interface. Their rates and ceilings are editable data with defaults, never constants that payroll reads directly.

HR collections carry a `tenantId` (default `'default'`) so a multi-tenant product can adopt them without a migration.

## Extraction path

When a second product needs the module:
- move `engine/` to `packages/hr-engine`;
- move the HR contracts to `packages/hr-contracts`;
- keep the Mongo adapters and routes per host, behind the ports in `modules/hr/domain/ports.ts`.

## Consequences

- The engine can be tested exhaustively with plain unit tests, and it can be reused anywhere.
  − Shapes are defined once in the engine and once in the Zod contracts. Contract tests keep the two in step.
- Payroll stays explainable and auditable because every input is either dated or snapshotted.
  − There is more data to store than with a single mutable salary row.
