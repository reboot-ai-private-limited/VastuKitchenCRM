import type { StaffRole } from '@vastu/contracts';

/** Longest one team's line may be, so the message stays short on a phone. */
export const MAX_LINE = 100;

/** What one person did today. Missing numbers are zero. */
export interface Work {
  calls: number;
  brochuresSent: number;
  proposalsSent: number;
  won: number;
  visits: number;
  designs: number;
  estimates: number;
  gatePasses: number;
  tasksDone: number;
}

export interface Person {
  userId: string;
  role: string;
  active: boolean;
  onAttendance: boolean;
}

export interface ReportInput {
  /** Business date, `YYYY-MM-DD`. */
  date: string;
  people: Person[];
  /** User ids with attendance on `date`. */
  present: Set<string>;
  work: Map<string, Partial<Work>>;
  newLeads: number;
  overdueTasks: number;
  /** True when there were more overdue tasks than were counted. */
  overdueCapped: boolean;
  openComplaints: number;
}

type Metric = [key: keyof Work, one: string, many: string];

const TASKS: Metric = ['tasksDone', 'task done', 'tasks done'];

interface Team {
  name: string;
  roles: StaffRole[];
  metrics: Metric[];
}

/** In the order of the template's `{{3}}` to `{{9}}`. */
const TEAMS: Team[] = [
  {
    name: 'Sales team',
    roles: ['SALES'],
    metrics: [
      ['calls', 'call', 'calls'],
      ['brochuresSent', 'brochure', 'brochures'],
      ['proposalsSent', 'proposal', 'proposals'],
      ['won', 'won', 'won'],
    ],
  },
  { name: 'Measurement team', roles: ['MEASUREMENT'], metrics: [['visits', 'visit', 'visits'], TASKS] },
  { name: 'Design team', roles: ['DESIGNER'], metrics: [['designs', 'design', 'designs'], TASKS] },
  {
    name: 'Estimation team',
    roles: ['ESTIMATION'],
    metrics: [['estimates', 'estimate', 'estimates'], TASKS],
  },
  { name: 'Factory team', roles: ['PRODUCTION', 'FACTORY'], metrics: [TASKS] },
  {
    name: 'Dispatch and installation',
    roles: ['DISPATCH', 'INSTALLATION', 'TECHNICIAN'],
    metrics: [['gatePasses', 'gate pass', 'gate passes'], TASKS],
  },
  { name: 'Office and accounts', roles: ['OFFICE', 'ACCOUNTS', 'HR'], metrics: [TASKS] },
];

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** WhatsApp refuses a variable with line breaks, tabs or long runs of spaces. */
const clean = (text: string): string => {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > MAX_LINE ? `${flat.slice(0, MAX_LINE - 1)}…` : flat;
};

function teamLine(team: Team, input: ReportInput): string {
  const members = input.people.filter(
    (p) => p.active && (team.roles as string[]).includes(p.role),
  );
  // A member since switched off may still have done something today.
  const worked = input.people.filter((p) => (team.roles as string[]).includes(p.role));
  const sales = team.roles.includes('SALES');
  const newLeads = sales ? [count(input.newLeads, 'new lead', 'new leads')] : [];
  if (members.length === 0) return clean(['no staff', ...newLeads].join(' · '));

  const tracked = members.filter((p) => p.onAttendance);
  const attendance = tracked.length
    ? [`${tracked.filter((p) => input.present.has(p.userId)).length}/${tracked.length} in`]
    : [];
  const numbers = team.metrics.map(([key, one, many]) =>
    count(
      worked.reduce((sum, p) => sum + (input.work.get(p.userId)?.[key] ?? 0), 0),
      one,
      many,
    ),
  );
  // Calls, then the leads that came in, then what went out.
  if (sales) numbers.splice(1, 0, ...newLeads);
  return clean([...attendance, ...numbers].join(' · '));
}

/** `Thu, 24 Dec`, the same on every server whatever its locale data. */
const dayLabel = (date: string): string => {
  const [weekday, day, month] = new Date(`${date}T00:00:00Z`).toUTCString().split(/[ ,]+/);
  return `${weekday}, ${Number(day)} ${month}`;
};

/** The ten values of the `daily_team_report` template, `{{1}}` first. */
export function reportVariables(input: ReportInput): string[] {
  const inTeams = new Set<string>(TEAMS.flatMap((t) => t.roles));
  const tracked = input.people.filter((p) => p.active && p.onAttendance && inTeams.has(p.role));
  const present = tracked.filter((p) => input.present.has(p.userId)).length;
  const overdue = `${input.overdueTasks}${input.overdueCapped ? '+' : ''} overdue ${
    input.overdueTasks === 1 && !input.overdueCapped ? 'task' : 'tasks'
  }`;
  return [
    dayLabel(input.date),
    `${present} of ${tracked.length}`,
    ...TEAMS.map((team) => teamLine(team, input)),
    `${overdue} · ${count(input.openComplaints, 'open complaint', 'open complaints')}`,
  ];
}

/** Must match the template registered in WA AGENT, which holds the real wording. */
export function reportText(v: string[]): string {
  return [
    `*Daily team report* – ${v[0]}`,
    `Staff present today: ${v[1]}`,
    '',
    `*Sales team:* ${v[2]}`,
    `*Measurement team:* ${v[3]}`,
    `*Design team:* ${v[4]}`,
    `*Estimation team:* ${v[5]}`,
    `*Factory team:* ${v[6]}`,
    `*Dispatch and installation:* ${v[7]}`,
    `*Office and accounts:* ${v[8]}`,
    '',
    `Needs attention: ${v[9]}`,
    'Open the dashboard below to see names and full numbers.',
  ].join('\n');
}
