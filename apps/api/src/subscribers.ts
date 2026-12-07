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
  projects,
  identity,
  leads,
  assistant,
  todos,
  docs,
}: AppContainers): void {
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

  // A lead was won → create its project. Idempotent (one per won lead), so a replay is harmless.
  events.on('lead.won', async (e) => {
    await projects.contract.createFromWonLead({
      leadId: e.leadId,
      customerId: e.customerId,
      name: e.name,
      byUserId: e.byUserId,
      ...(e.again ? { again: true } : {}),
    });
  });

  // The customer opened a proposal → tell the person who sent it.
  events.on('proposal.seen', async (e) => {
    if (e.sentById === null) return;
    await notifications.contract.notify({
      userId: e.sentById,
      type: 'PROPOSAL_SEEN',
      title: 'Proposal seen',
      body: `${e.customerName} just opened proposal ${e.number}.`,
      ref: { kind: 'PROPOSAL', id: e.proposalId },
      // A proposal's first view happens once; the key makes even a replayed event harmless.
      dedupeKey: `proposal-seen:${e.proposalId}`,
    });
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
