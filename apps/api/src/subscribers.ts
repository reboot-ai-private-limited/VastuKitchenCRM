import type { AppContainers } from './container.js';

/**
 * Event wiring, at the composition root: this is the one place that knows both who announces an
 * event and who reacts to it, so no lower module ever imports a higher one.
 *
 * Handlers must be IDEMPOTENT: a handler that throws is only logged (the event bus), never retried.
 */
export function registerSubscribers({
  events,
  notifications,
  hr,
  projects,
  proposals,
  identity,
  leads,
  assistant,
  todos,
  docs,
  settings,
}: AppContainers): void {
  events.on('employee.roleChanged', async ({ userId, before, after }) => {
    await notifications.contract.notify({
      userId,
      type: 'EMPLOYEE_ROLE_CHANGED',
      title: 'Your role changed',
      body: before + ' → ' + after,
    });
  });
  events.on('employee.departmentChanged', async ({ userId, before, after }) => {
    const names = await hr.contract.departmentNames();
    const label = (id: string | null) => id ? names.get(id) ?? 'Unknown department' : 'Unassigned';
    await notifications.contract.notify({
      userId,
      type: 'EMPLOYEE_DEPARTMENT_CHANGED',
      title: 'Your department changed',
      body: label(before) + ' → ' + label(after),
    });
  });

  /**
   * Who hears about a brochure/proposal: the sender and the lead's owner, and every Admin only when
   * the Admin switched that on in Settings. `skip` (whoever did it) is never told.
   */
  const proposalAudience = async (
    e: { leadId: string; sentById: string | null },
    adminSetting: 'proposals.alertAdminsSeen' | 'proposals.alertAdminsSent',
    skip: string | null,
  ): Promise<string[]> => {
    const [lead] = await leads.contract.getLeadStates([e.leadId]);
    const ids = new Set<string>();
    if (e.sentById) ids.add(e.sentById);
    if (lead?.assignedToId) ids.add(lead.assignedToId);
    if (await settings.contract.get(adminSetting))
      for (const id of await identity.contract.getActiveAdminIds()) ids.add(id);
    if (skip) ids.delete(skip);
    return [...ids];
  };
  const kindWord = (kind: 'BROCHURE' | 'FILES') => (kind === 'BROCHURE' ? 'brochure' : 'proposal');
  const capital = (w: string) => w[0]!.toUpperCase() + w.slice(1);

  events.on('project.designApproved', async (e) => {
    await todos.contract.onDesignApproved(e.projectId);
  });

  // Files attached to a to-do also show under Docs → To-dos.
  events.on('todo.filesChanged', async (e) => {
    await docs.contract.syncTodoFiles(e);
  });

  events.on('project.paymentsChanged', async (e) => {
    await todos.contract.onPaymentsChanged(e.projectId);
  });

  // A project was made → give it the locked to-dos, if the Admin switched that on.
  events.on('project.created', async (e) => {
    await todos.contract.onProjectCreated(e.projectId, e.byUserId);
  });

  // A lead was won → create the chosen projects. Idempotent, so a replay is harmless.
  events.on('lead.won', async (e) => {
    const types = await todos.contract.liveProjectTypes();
    const keysOf = (id: string) => types.find((t) => t.id === id)?.interestKeys;
    // Nobody was asked (the phone app, the assistant): the first kind the interests point at.
    const suggested = e.projects
      ? []
      : await todos.contract.suggestProjectTypes(e.interests ?? []);
    await projects.contract.createFromWonLead({
      leadId: e.leadId,
      customerId: e.customerId,
      name: e.name,
      byUserId: e.byUserId,
      ...(e.again ? { again: true } : {}),
      ...(e.at ? { at: e.at } : {}),
      ...(e.projects
        ? {
            // A type archived since the dialog opened falls back to the original one.
            projects: e.projects.map((p) => ({
              projectTypeId: keysOf(p.projectTypeId) ? p.projectTypeId : null,
              name: p.name,
              siteAddress: p.siteAddress,
              salesBrief: p.salesBrief,
              interestKeys: keysOf(p.projectTypeId) ?? [],
            })),
          }
        : suggested[0]
          ? { projectTypeId: suggested[0].projectTypeId }
          : {}),
    });
  });

  // Remember which proposal turned the lead into a customer (and forget it if an Admin takes Won back).
  events.on('lead.wonChanged', async (e) => {
    if (e.won) await proposals.contract.markConverted(e.leadId, e.at);
    else await proposals.contract.unmarkConverted(e.leadId);
  });

  // The customer opened a brochure or proposal → tell the sender and the lead owner (Admins: setting).
  events.on('proposal.seen', async (e) => {
    const word = kindWord(e.kind);
    for (const userId of await proposalAudience(e, 'proposals.alertAdminsSeen', null)) {
      await notifications.contract.notify({
        userId,
        type: 'PROPOSAL_SEEN',
        title: `${capital(word)} seen`,
        body: `${e.customerName} just opened ${word} ${e.number}.`,
        ref: { kind: 'PROPOSAL', id: e.proposalId },
        // A first view happens once; the key (per person) makes even a replayed event harmless.
        dedupeKey: `proposal-seen:${e.proposalId}`,
      });
    }
  });

  // A brochure or proposal went out → tell the lead owner if someone else sent it (Admins: setting).
  events.on('proposal.sent', async (e) => {
    const word = kindWord(e.kind);
    const [sender] = await identity.contract.getUserSummaries([e.sentById]);
    const by = sender ? ` by ${sender.name}` : '';
    for (const userId of await proposalAudience(e, 'proposals.alertAdminsSent', e.sentById)) {
      await notifications.contract.notify({
        userId,
        type: 'PROPOSAL_SENT',
        title: `${capital(word)} sent`,
        body: `${capital(word)} ${e.number} sent to ${e.customerName}${by}.`,
        ref: { kind: 'PROPOSAL', id: e.proposalId },
        dedupeKey: `proposal-sent:${e.proposalId}`,
      });
    }
  });

  // A lead was assigned → tell the new assignee (not when you assign to yourself, or unassign).
  events.on('lead.assigned', async (e) => {
    if (e.toUserId === null || e.toUserId === e.byUserId) return;
    await notifications.contract.notify({
      userId: e.toUserId,
      type: 'LEAD_ASSIGNED',
      title: 'New lead assigned to you',
      body: `${e.leadName} (${e.leadPhone})`,
      ref: { kind: 'LEAD', id: e.leadId },
    });
  });

  // A lead got its first owner → the Estimation team leads can assign their
  // people, unless the Admin switched that team lead off in Settings.
  const alertTeamLeads = async (e: { leadId: string; leadName: string; byUserId: string }) => {
    const roles: string[] = [];
    if (await settings.contract.get('leads.estimationLeadAssigns')) roles.push('ESTIMATION');
    if (roles.length === 0) return;
    const heads = (await identity.contract.getStaff()).filter(
      (u) => u.active && u.isLead && roles.includes(u.role) && u.id !== e.byUserId,
    );
    await Promise.all(
      heads.map((u) =>
        notifications.contract.notify({
          userId: u.id,
          type: 'LEAD_ASSIGNED',
          title: 'New lead: assign your person',
          body: e.leadName,
          ref: { kind: 'LEAD', id: e.leadId },
          dedupeKey: `lead-team-lead:${e.leadId}`,
        }),
      ),
    );
  };
  events.on('lead.assigned', async (e) => {
    if (e.firstOwner) await alertTeamLeads(e);
  });
  events.on('lead.created', async (e) => {
    if (e.assignedToId !== null) await alertTeamLeads(e);
  });

  // The new owner takes over any handover waiting on this lead's projects.
  events.on('lead.assigned', async (e) => {
    if (e.toUserId === null) return;
    for (const { projectId, ownerId } of await projects.contract.salesOwnerChanged(e.leadId))
      await todos.contract.onSalesOwnerChanged(projectId, ownerId);
  });

  // A lead was created → tell its owner, or every Admin when nobody owns it yet. The person who
  // created it already knows.
  events.on('lead.created', async (e) => {
    const recipients =
      e.assignedToId !== null ? [e.assignedToId] : await identity.contract.getActiveAdminIds();
    await Promise.all(
      recipients
        .filter((userId) => userId !== e.byUserId)
        .map((userId) =>
          notifications.contract.notify({
            userId,
            type: 'LEAD_CREATED',
            title: 'New lead',
            body: `${e.leadName} (${e.leadPhone}) via ${e.source}`,
            ref: { kind: 'LEAD', id: e.leadId },
            dedupeKey: `lead-created:${e.leadId}`,
          }),
        ),
    );
  });

  // Measurement done → the design team lead(s), who hand it out; every designer if there is none.
  events.on('lead.measurementDone', async (e) => {
    const staff = (await identity.contract.getStaff()).filter(
      (u) => u.active && u.role === 'DESIGNER',
    );
    const teamLeads = staff.filter((u) => u.isLead);
    const team = await leads.contract.teamOf(e.leadId);
    const designers = [
      ...new Set([...(teamLeads.length > 0 ? teamLeads : staff).map((u) => u.id), ...team]),
    ].filter((id) => id !== e.byUserId);
    await Promise.all(
      designers.map((userId) =>
        notifications.contract.notify({
          userId,
          type: 'LEAD_ASSIGNED',
          title: 'Measurement done — ready for design',
          body: `${e.leadName} is ready for design.`,
          ref: { kind: 'LEAD', id: e.leadId },
        }),
      ),
    );
  });

  // Design done → the lead's estimators (else the Estimation heads) and the Sales owner (or Admins).
  events.on('lead.designCompleted', async (e) => {
    const { userIds: estimators } = await leads.contract.estimatorsOf(e.leadId);
    const estimationHeads = (await identity.contract.getStaff())
      .filter((u) => u.active && u.role === 'ESTIMATION' && u.isLead)
      .map((u) => u.id);
    const owner =
      e.assignedToId !== null ? [e.assignedToId] : await identity.contract.getActiveAdminIds();
    const team = await leads.contract.teamOf(e.leadId);
    const recipients = [
      ...new Set([...(estimators.length > 0 ? estimators : estimationHeads), ...owner, ...team]),
    ];
    await Promise.all(
      recipients
        .filter((userId) => userId !== e.byUserId)
        .map((userId) =>
          notifications.contract.notify({
            userId,
            type: 'FILE_ADDED',
            title: 'Design completed — ready for estimate',
            body: `${e.designerName} uploaded design for ${e.leadName}${e.mediaCount > 0 ? ` (${e.mediaCount} file${e.mediaCount === 1 ? '' : 's'})` : ''}.`,
            ref: { kind: 'LEAD', id: e.leadId },
          }),
        ),
    );
  });

  // Estimate done → notify the Sales owner (or Admins) that the proposal is ready to send on WhatsApp.
  events.on('lead.estimateDone', async (e) => {
    const owner =
      e.assignedToId !== null ? [e.assignedToId] : await identity.contract.getActiveAdminIds();
    const recipients = [...new Set([...owner, ...(await leads.contract.teamOf(e.leadId))])];
    await Promise.all(
      recipients
        .filter((userId) => userId !== e.byUserId)
        .map((userId) =>
          notifications.contract.notify({
            userId,
            type: 'LEAD_ASSIGNED',
            title: 'Estimate done — ready to send proposal',
            body: `${e.leadName}'s design estimate is done. Ready to send the proposal on WhatsApp.`,
            ref: { kind: 'LEAD', id: e.leadId },
          }),
        ),
    );
  });

  events.on('lead.estimatorsAssigned', async (e) => {
    await Promise.all(
      e.userIds
        .filter((userId) => userId !== e.byUserId)
        .map((userId) =>
          notifications.contract.notify({
            userId,
            type: 'LEAD_ASSIGNED',
            title: 'You are estimating a new lead',
            body: `${e.leadName}: prepare the estimate / BOQ.`,
            ref: { kind: 'LEAD', id: e.leadId },
            dedupeKey: `lead-estimator:${e.leadId}:${userId}`,
          }),
        ),
    );
  });

  // Someone was put on a lead's team → tell them what for.
  events.on('lead.reassignmentNeeded', async (e) => {
    await notifications.contract.notify({
      userId: e.ownerId,
      type: 'LEAD_REASSIGNMENT_NEEDED',
      title: 'Lead needs reassignment',
      body: `${e.employeeName} changed roles. Assign a replacement on ${e.leadName}.`,
      ref: { kind: 'LEAD', id: e.leadId },
      dedupeKey: `lead-reassign:${e.leadId}:${e.at.getTime()}:${e.employeeName}`,
    });
  });
  events.on('lead.teamAdded', async (e) => {
    const what = {
      MEASUREMENT: 'take the measurement',
      DESIGN: 'work on the design',
      ESTIMATE: 'prepare the estimate',
      OTHER: 'help on it',
    }[e.part];
    await notifications.contract.notify({
      userId: e.userId,
      type: 'LEAD_TEAM_ADDED',
      title: 'You were added to a lead',
      body: `${e.leadName}: ${what}.`,
      ref: { kind: 'LEAD', id: e.leadId },
      dedupeKey: `lead-team:${e.leadId}:${e.userId}:${e.part}`,
    });
  });

  // Automated Admin WhatsApp prompt channel (no prefix; active ADMIN sender phones only)
  events.on('whatsapp.inboundTextReceived', async (e) => {
    await assistant.handleWhatsappAdminPrompt.execute(e);
  });

  // Hybrid RAG incremental indexing (emitted by Slice 5 module repositories on create/update/delete)
  events.on('rag.documentChanged', async (e) => {
    await assistant.indexer.indexDocument(e);
  });

  events.on('rag.documentDeleted', async (e) => {
    await assistant.indexer.removeDocument(e.sourceType, e.entityId);
  });
}
