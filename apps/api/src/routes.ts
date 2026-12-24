import { Router } from 'express';
import type { RoleName } from '@vastu/contracts';
import type { AppContainers } from './container.js';
import { permission } from './shared/access/permissions.js';
import { buildAppConfigRouter } from './shared/http/appConfig.route.js';
import { buildDesignStudioRouter } from './modules/design-studio/routes.js';
import { buildUploadRelayRouter } from './shared/storage/uploadRelay.route.js';

/** Mounts every module's router under /api/<module>. */
export function buildApiRouter(containers: AppContainers): Router {
  const router = Router();
  router.use('/health', containers.health.buildRouter());
  router.use('/app', buildAppConfigRouter());
  router.use('/uploads', buildUploadRelayRouter(containers.uploadRelay));
  router.use('/settings', containers.settings.buildRouter());
  router.use('/product-types', containers.settings.buildProductTypesRouter());
  router.use('/countries', containers.settings.buildCountriesRouter());
  router.use(
    '/identity',
    containers.identity.buildRouter({
      canAccessCustomer: async (actor: { id: string; role: RoleName; isLead: boolean }, customerId: string) => {
        if (actor.role === 'ADMIN' || permission(actor.role, 'customers').scope === 'ALL') {
          return true;
        }
        try {
          await containers.leads.contract.findCustomerLead(actor, customerId);
          return true;
        } catch {
          const projs = await containers.projects.contract.getCustomerProjects([customerId]);
          for (const p of projs) {
            try {
              await containers.projects.contract.getProjectAccess(actor, p.id);
              return true;
            } catch {
              // continue checking other projects of this customer
            }
          }
          return false;
        }
      },
    }),
  );
  router.use('/notifications', containers.notifications.buildRouter());
  router.use('/leads', containers.leads.buildRouter());
  router.use('/proposals', containers.proposals.buildRouter());
  router.use('/proposal-templates', containers.proposals.buildTemplatesRouter());
  router.use('/price-lists', containers.proposals.buildPriceListsRouter());
  router.use('/projects', containers.projects.buildRouter());
  router.use('/public/proposals', containers.proposals.buildPublicRouter());
  router.use('/complaints', containers.complaints.buildRouter());
  router.use('/customers', containers.customers.buildRouter());
  router.use('/attendance', containers.hr.buildAttendanceRouter());
  router.use('/salary', containers.hr.buildSalaryRouter());
  router.use('/targets', containers.hr.buildTargetsRouter());
  router.use('/hr', containers.hr.buildHrSettingsRouter());
  router.use('/stocks', containers.stocks.buildRouter());
  router.use('/audit', containers.audit.buildRouter());
  router.use('/inventory', containers.inventory.buildRouter());
  router.use('/dashboard', containers.dashboard.buildRouter());
  router.use('/daily-report', containers.dailyReport.buildRouter());
  router.use('/operations', containers.operations.buildRouter());
  router.use('/access', containers.access.buildRouter());
  router.use('/reminders', containers.reminders.buildRouter());
  router.use('/whatsapp', containers.whatsapp.buildRouter());
  router.use('/assistant', containers.assistant.buildRouter());
  // To-dos own full paths (/projects/:id/todos, /todos/:id …), so this router is mounted at the root
  // of /api — and LAST, so it can never sit in front of another module's routes.
  router.use('/', containers.todos.buildRouter());
  router.use('/', containers.boq.buildRouter());
  router.use('/', containers.gatepass.buildRouter());
  router.use('/', containers.docs.buildRouter());
  router.use('/', buildDesignStudioRouter(containers.designStudio));
  return router;
}
