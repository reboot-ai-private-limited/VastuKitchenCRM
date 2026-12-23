import type { LeadActivityDto, LeadStatus } from '@vastu/contracts';
import { formatDuration } from '@/lib/format';
import { STATUS_LABEL } from '@/lib/leads';

const OUTCOME: Record<string, string> = {
  INTERESTED: 'Interested',
  CALL_BACK: 'Call back',
  NOT_INTERESTED: 'Not interested',
  NO_ANSWER: 'No answer',
  WRONG_NUMBER: 'Wrong number',
};

const WORK: Record<string, string> = {
  MEASUREMENT: 'Measurement',
  DESIGN: 'Design',
  ESTIMATE: 'Estimate',
};
const VISIT: Record<string, string> = {
  MEASUREMENT: 'Measurement visit',
  SITE: 'Site visit',
  FOLLOW_UP: 'Follow-up visit',
  OTHER: 'Visit',
};
const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
const status = (v: unknown): string =>
  typeof v === 'string' && v in STATUS_LABEL ? STATUS_LABEL[v as LeadStatus] : String(v ?? '?');

/** One timeline entry as a headline plus an optional detail line. `data` is loosely typed by the API, so read it defensively. */
export function describeActivity(a: LeadActivityDto): { title: string; detail?: string } {
  const d = a.data;
  const who = a.by?.name;
  switch (a.type) {
    case 'CREATED':
      return {
        title: who ? `Lead added by ${who}` : 'Lead added',
        detail: str(d['source']) ? `Source: ${str(d['source'])}` : undefined,
      };
    case 'ASSIGNED': {
      const to = str(d['toName']);
      return {
        title: to ? `Assigned to ${to}` : 'Unassigned',
        detail: who ? `By ${who}` : undefined,
      };
    }
    case 'STATUS_CHANGED': {
      const note = str(d['note']);
      const lost = str(d['lostReason']);
      // The same status again: a date moved, or an update logged.
      const again = d['from'] === d['to'];
      const date = str(d['followUpAt']) ?? str(d['scheduledAt']);
      const moved = again && d['rescheduled'] === true && !!date;
      return {
        title: moved
          ? `${d['to'] === 'FOLLOW_UP' ? 'Follow-up' : status(d['to']).replace(/ scheduled$/i, '')} rescheduled to ${day(date)}`
          : again
            ? `${status(d['to'])}: update`
            : `${status(d['from'])} → ${status(d['to'])}`,
        detail:
          [
            d['automatic'] === true ? 'Automatic' : null,
            who && `By ${who}`,
            lost && `Reason: ${lost}`,
            !moved && str(d['followUpAt']) && `Follow up ${day(str(d['followUpAt'])!)}`,
            !moved && str(d['scheduledAt']) && `On ${day(str(d['scheduledAt'])!)}`,
            str(d['measurer']) && `Measures: ${str(d['measurer'])}`,
            note,
          ]
            .filter(Boolean)
            .join(' · ') || undefined,
      };
    }
    case 'CALL': {
      const answered = d['answered'] === true;
      const sec = typeof d['durationSec'] === 'number' ? d['durationSec'] : 0;
      const outcome = str(d['outcome']);
      return {
        title: answered ? `Call answered (${formatDuration(sec)})` : 'Call not answered',
        detail:
          [who && `By ${who}`, outcome && OUTCOME[outcome]].filter(Boolean).join(' · ') ||
          undefined,
      };
    }
    case 'WORK_ADDED': {
      const kind = WORK[str(d['kind']) ?? ''] ?? 'Work';
      return {
        title: `${d['final'] === true ? 'Final' : 'Draft'} ${kind.toLowerCase()} added`,
        detail: [who && `By ${who}`, str(d['note'])].filter(Boolean).join(' · ') || undefined,
      };
    }
    case 'TEAM_CHANGED': {
      const added = str(d['added']);
      return {
        title: added
          ? `${added} added to the team`
          : `${str(d['removed']) ?? 'Someone'} removed from the team`,
        detail: who ? `By ${who}` : undefined,
      };
    }
    case 'VISIT':
      return {
        title: VISIT[str(d['purpose']) ?? ''] ?? 'Visit',
        detail: [who && `By ${who}`, str(d['note'])].filter(Boolean).join(' · ') || undefined,
      };
    case 'DESIGN_COMPLETED': {
      const count =
        typeof d['mediaCount'] === 'number' && d['mediaCount'] > 0
          ? `${d['mediaCount']} file${d['mediaCount'] === 1 ? '' : 's'}`
          : null;
      return {
        title: 'Design completed',
        detail:
          [who && `By ${who}`, count, str(d['note'])].filter(Boolean).join(' · ') || undefined,
      };
    }
    case 'PROPOSAL_SENT':
      return {
        title:
          `${d['kind'] === 'BROCHURE' ? 'Brochure' : 'Proposal'} ${str(d['number']) ?? ''} sent`.replace(
            '  ',
            ' ',
          ),
        detail: who ? `By ${who}` : undefined,
      };
    case 'PROPOSAL_SEEN':
      return {
        title:
          `Customer opened ${d['kind'] === 'BROCHURE' ? 'brochure' : 'proposal'} ${str(d['number']) ?? ''}`.trim(),
      };
    case 'PROJECT_CREATED':
      return {
        title: `Project created${str(d['projectName']) ? `: ${str(d['projectName'])}` : ''}`,
      };
    case 'PROJECT_CLOSED':
      return {
        title: `Project closed${str(d['projectName']) ? `: ${str(d['projectName'])}` : ''}`,
      };
  }
}
