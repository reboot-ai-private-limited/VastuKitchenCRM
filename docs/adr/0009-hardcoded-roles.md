# ADR-0009: Hardcoded roles for the MVP (no permission system)

**Status:** Accepted (revisit if the client asks for custom roles)

## Context
We considered admin-editable roles with module × read/write permissions. That adds a role editor, record-scope rules, a permission cache and permission-aware UI in web and mobile, in a 1–2 week MVP where the client's roles are known.

## Decision
Seven fixed roles: `ADMIN, HR, SALES, DESIGNER, TECHNICIAN, OFFICE, CUSTOMER`. Role is stored as a string enum on the user. Routes gate access with `requireRole(...)`; use cases never check role names. "All vs assigned only" lives in one `scopeFor(user)` helper.
Differences that are **not** access differences are attributes, not roles: `attendanceType` (GPS/BIOMETRIC) and `designation` (a master-data label copied as text onto the user). Staff with no app need (floor staff, office boy) are users without a password.
There is no separate design-team board; "Design" is a filtered project list.

## Consequences
+ Small, fast, easy to explain and test.
+ Role checks are centralised in route files, so a later move to permissions touches only those.
− Client cannot create roles themselves; a new role is a code change.

## Revision 2 (2026-11-30): departments and a lead flag
The client's org chart grew to include operations departments, team leaders and a Super admin. The fixed-role approach stays; it is extended:

- **New roles** (one per department): `ESTIMATION, PRODUCTION, FACTORY` (Factory GM), `DISPATCH, ACCOUNTS, INSTALLATION`. `TECHNICIAN` is shown as "Field executive" and `OFFICE` as "Back office / Purchase"; their stored names do not change.
- **`isLead` on the user** (and the `lead` claim in the access token): Sales leader, Design head, and so on. A lead sees their whole department's records. That rule lives in `scopeFor(actor, module)` (`LEAD_SEES_ALL`), still the one place scope is decided.
- **Super admin = `ADMIN` + `isLead`**, with no separate role, so the many existing `role === 'ADMIN'` checks keep working. Only a Super admin creates, edits or promotes Admins. While no active Super admin exists, every Admin counts as one, so existing installs are not locked out (`identity/application/services/manager.ts`).
- **Field hiding** stays per-role in mappers (salary in `user.mapper.ts`; payment details in the operations mapper).

## Revision 3 (2026-11-30): roles & permissions master
The client wants to decide which team sees which section. The roles stay fixed (they carry
business rules: who works which production stage, who never sees money). What each role may OPEN
is now a **matrix the Admin edits** (Settings → Roles & permissions):

- Sections: dashboard, leads, proposals, customers, WhatsApp, projects, production, to-dos,
  complaints, stocks, attendance, employees, salary, settings, and **money** (project value and
  payment status). Each cell is No access / View / Edit, plus Their own / Everyone's for leads,
  proposals, projects and complaints.
- `DEFAULT_MATRIX` (contracts) reproduces the old fixed rules exactly; a test checks that every
  role's menu is unchanged under it. Admin is always everything; customers are not in the matrix.
- API: `requireSection(section, level)` replaces the coarse per-module `requireRole` gates;
  `scopeFor` reads the matrix scope (team leaders still widen it); payment visibility reads
  "money". The matrix lives in `access_matrix`, is loaded before the first request, and applies
  at once when saved. Fine-grained rules (a stage is worked by its own team, designer edits their
  own project's design stage, Admin-only actions) stay in code.
- Web: the menu and page gates follow the caller's row (`GET /api/access/me`).
