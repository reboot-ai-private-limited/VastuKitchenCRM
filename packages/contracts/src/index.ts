/**
 * @vastu/contracts — the wire format, shared by `apps/api` and (later) `apps/web` / `apps/mobile`.
 *
 * ZOD IS THE SOURCE OF TRUTH. Every request/response shape is a zod schema here, and its DTO type
 * is `z.infer<typeof schema>` — never a hand-written interface alongside it. The API validates
 * with the schema; web and mobile forms and clients reuse it; OpenAPI is generated from it.
 *
 * One file per domain. Add `export * from './<domain>.js'` below.
 */
export * from './http.js';
export * from './errors.js';
export * from './pagination.js';
export * from './auth.js';
export * from './phone.js';
export * from './countries.js';
export * from './health.js';
export * from './app.js';
export * from './identity.js';
export * from './productTypes.js';
export * from './leads.js';
export * from './customers.js';
export * from './proposals.js';
export * from './priceLists.js';
export * from './cubicleLines.js';
export * from './proposalTemplates.js';
export * from './proposalTemplates.seed.js';
export * from './notifications.js';
export * from './devices.js';
export * from './uploads.js';
export * from './settings.js';
export * from './projects.js';
export * from './todos.js';
export * from './todoMaster.js';
export * from './docs.js';
export * from './complaints.js';
export * from './hr.js';
export * from './hrPolicy.js';
export * from './hrSalary.js';
export * from './hrAttendance.js';
export * from './hrLeave.js';
export * from './hrPayroll.js';
export * from './hrLifecycle.js';
export * from './hrLoan.js';
export * from './dashboard.js';
export * from './stocks.js';
export * from './operations.js';
export * from './permissions.js';
export * from './whatsapp.js';
export * from './hrOnboarding.js';
export * from './states.js';
export * from './hrEmployeeCode.js';
export * from './hrExpense.js';
export * from './hrBiometric.js';
export * from './hrReports.js';
export * from './hrDepartments.js';
export * from './hrLetters.js';
export * from './assistant.js';
export * from './holidaysWb.js';
export * from './audit.js';
export * from './inventory.js';
export * from './cutSizes.js';
export * from './inventoryProducts.js';
export * from './inventoryImport.js';
export * from './inventoryPurchase.js';
export * from './inventorySales.js';
export * from './inventoryReturns.js';
export * from './inventoryCutPieces.js';
export * from './inventoryReport.js';
export * from './inventoryDamage.js';
export * from './boq.js';
export * from './gatepass.js';
export * from './inventoryAnalytics.js';
export * from './signIns.js';
export * from './dailyReport.js';
export * from './brochureLinks.js';
export * from './leadBrochures.js';
export * from './brochureMaster.js';
export * from './brochureVideo.js';
