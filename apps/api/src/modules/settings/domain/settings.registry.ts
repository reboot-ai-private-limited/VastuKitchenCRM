import { COMPANY_PROFILE, DEFAULT_PROPOSAL_TERMS } from '@/config/company.js';
import { env } from '@/config/env.js';
import { parseWeeklyOff } from '@/shared/time/weeklyOff.js';
import type { SettingRegistry } from './setting.entity.js';

/**
 * Every setting: its label, rules and default. Adding a setting = a line in
 * `SETTING_TYPES` (contracts) and one here; the Admin screen and the API fill themselves in.
 *
 * Time values are in DAYS (decimals allowed, so a demo can use minutes). The reminder defaults
 * come from `.env`, so existing deployments keep behaving the same until an Admin changes them.
 */
export const SETTINGS: SettingRegistry = {
  'projects.autoCreateOnWon': {
    group: 'Projects',
    label: 'Create a project automatically when a lead is won',
    description:
      'On: winning a lead creates its project at once. Off: Admins are alerted to create it by hand. Applies to leads won from now on.',
    type: 'boolean',
    default: true,
  },
  'projects.googleReviewLink': {
    group: 'Projects',
    label: 'Google review link',
    description:
      'Sent to the customer before handover. Paste the "Ask for reviews" link from your Google Business profile.',
    type: 'text',
    default: '',
    maxLength: 500,
    check: (text) =>
      text === '' || /^https:\/\/\S+$/.test(text) ? null : 'Paste a full link starting with https://',
  },
  'projects.reviewMessage': {
    group: 'Projects',
    label: 'Review request message',
    description:
      'What is sent with the link. {customer}, {company}, {project} and {link} are filled in.',
    type: 'longText',
    default:
      'Hi {customer}, thank you for choosing {company}. We would be grateful if you could share your experience in a Google review: {link}',
    maxLength: 1000,
  },
  'inventory.allowStandalonePurchase': {
    group: 'Inventory',
    label: 'Allow purchase orders that do not come from a project BOQ',
    description:
      'On: Purchase has a "New quotation" button, for stock or anything else. Off: purchase quotations are made only from a project BOQ ("Create orders").',
    type: 'boolean',
    default: true,
  },
  'inventory.allowStandaloneSales': {
    group: 'Inventory',
    label: 'Allow sales orders that do not come from a project',
    description:
      'On: Sales has a "New quotation" button. Off: sales quotations are made only from a project BOQ ("Create orders").',
    type: 'boolean',
    default: true,
  },
  'gatePass.requireDispatchRelease': {
    group: 'Production',
    label: 'A gate pass only after Dispatch is released',
    description:
      'On: no gate pass, and nothing marked "Gone out", until the project’s Dispatch to-do has opened (packing done and payment cleared, or started early by an Admin). Off: the factory lead can make a pass for any open project.',
    type: 'boolean',
    default: true,
  },
  'leads.autoAssignToCreator': {
    group: 'Leads',
    label: 'A lead added by a sales person or Admin is assigned to them',
    description:
      'On: a lead a sales person or Admin adds is theirs from the start. Off: it stays unassigned until a Sales leader or Admin assigns it. Leads added by others, such as Back office, always start unassigned.',
    type: 'boolean',
    default: true,
  },
  'leads.leadersHandOutUnassigned': {
    group: 'Leads',
    label: 'Sales leaders can see and assign unassigned leads',
    description:
      'On: a Sales leader sees the Unassigned filter, opens unassigned leads and hands them out (one by one or in bulk). Off: only Admins deal with unassigned leads; leaders can still assign the leads on their team.',
    type: 'boolean',
    default: true,
  },
  'whatsapp.leadersSeeAll': {
    group: 'Leads',
    label: 'Sales leaders see every WhatsApp chat',
    description:
      'On: a Sales team lead sees all chats, including numbers that match no lead. Off: they see only the chats of leads they own, like their team; only Admins see the rest. Which teams get WhatsApp at all is set in Roles and permissions.',
    type: 'boolean',
    default: true,
  },
  'leads.measurementLeadAssigns': {
    group: 'Leads',
    label: 'Measurement team lead can assign their people',
    description:
      'On: the Measurement team lead sees a lead as soon as a sales person owns it, is alerted, and puts their own people on it. Off: only Admins, the Sales leader and the lead owner do that; the team lead sees the lead from the measurement stage on, as before. People already on a lead stay.',
    type: 'boolean',
    default: true,
  },
  'leads.estimationLeadAssigns': {
    group: 'Leads',
    label: 'Estimation team lead can assign their people',
    description:
      'On: the Estimation team lead sees a lead as soon as a sales person owns it, is alerted, and puts their own people on it. Off: only Admins, the Sales leader and the lead owner do that; the team lead sees the lead from the estimation stage on, as before. People already on a lead stay.',
    type: 'boolean',
    default: true,
  },
  'leads.stuckDays': {
    group: 'Leads',
    label: 'A lead is "stuck" after (days)',
    description:
      'An open lead whose status has not changed for this long is flagged as stuck and triggers reminders.',
    type: 'number',
    default: env.LEAD_STUCK_DAYS,
    min: 0.0001,
    max: 365,
  },
  'reminders.unseenDays': {
    group: 'Reminders',
    label: 'Remind when a proposal is not opened after (days)',
    description:
      'A sent proposal the customer has not opened after this long alerts its owner, once.',
    type: 'number',
    default: env.REMINDER_UNSEEN_DAYS,
    min: 0.0001,
    max: 365,
  },
  'reminders.noActionDays': {
    group: 'Reminders',
    label: 'Remind when an opened proposal gets no action after (days)',
    description:
      'A proposal the customer opened, with the lead status unchanged since, alerts its owner after this long, once.',
    type: 'number',
    default: env.REMINDER_NO_ACTION_DAYS,
    min: 0.0001,
    max: 365,
  },
  'reminders.stagnantMax': {
    group: 'Reminders',
    label: 'Stagnant-lead reminders per stuck period (at most)',
    description:
      'A stuck lead is reminded every "stuck" interval, up to this many times, until its status changes.',
    type: 'number',
    default: env.REMINDER_STAGNANT_MAX,
    min: 1,
    max: 20,
    integer: true,
  },
  'reminders.complaintDays': {
    group: 'Reminders',
    label: 'Complaint not resolved after (days)',
    description:
      'An Open or Assigned complaint older than this reminds the technician, or the Admins when nobody is assigned. Once per complaint.',
    type: 'number',
    default: env.REMINDER_COMPLAINT_DAYS,
    min: 0.0001,
    max: 365,
  },
  'reports.dailyEnabled': {
    group: 'Reports',
    superAdminOnly: true,
    label: 'Send the daily team report on WhatsApp',
    description:
      'On: every day, weekly offs and holidays included, each Super admin gets a short summary of what every team did.',
    type: 'boolean',
    default: false,
  },
  'reports.dailyTime': {
    group: 'Reports',
    superAdminOnly: true,
    label: 'Time to send it',
    description: '24-hour time, such as 18:00. It goes out within five minutes of this.',
    type: 'text',
    default: '18:00',
    maxLength: 5,
    check: (text) =>
      /^([01]\d|2[0-3]):[0-5]\d$/.test(text) ? null : 'Use a 24-hour time such as 18:00',
  },
  'hr.salaryboxWriteBack': {
    group: 'HR',
    superAdminOnly: true,
    label: 'Send HR attendance corrections to SalaryBox',
    description:
      'On: when HR corrects the times of someone linked to a biometric machine, they are sent to SalaryBox too. Punches sent there cannot be removed.',
    type: 'boolean',
    default: false,
  },
  'hr.expenses': {
    group: 'HR',
    label: 'Expense claims',
    description: 'On: staff and HR can add expense claims with an optional proof. Claims already made can still be decided and paid when off.',
    type: 'boolean',
    default: false,
  },
  'hr.expensePayWithSalary': {
    group: 'HR',
    label: 'Pay approved expenses with salary',
    description: 'On: an approved claim goes on the next payslip. Off: it is paid separately. HR can change this for each claim.',
    type: 'boolean',
    default: false,
  },
  'hr.expenseProofAbove': {
    group: 'HR',
    label: 'Expense proof needed above (₹)',
    description: 'A claim above this amount needs a photo or PDF. 0: proof is always optional.',
    type: 'number',
    default: 0,
    min: 0,
    max: 1000000,
    integer: true,
  },
  // Only seeds the weekly-off rule in HR settings, which is where it is changed now.
  'hr.weeklyOff': {
    group: 'HR',
    hidden: true,
    label: 'Weekly off',
    description:
      'Days off, used to count working days for salary. "SUN" = every Sunday; "SAT:1,3" = 1st and 3rd Saturday; "THU:2" = 2nd Thursday. Separate rules with ";", e.g. "SUN; SAT:1,3".',
    type: 'text',
    default: 'SUN',
    maxLength: 100,
    check: (text) => {
      const parsed = parseWeeklyOff(text);
      return parsed.ok ? null : parsed.problem;
    },
  },
  'docs.maxFileMb': {
    group: 'Documents',
    label: 'Largest document that can be uploaded (MB)',
    description:
      "Files above this size are refused. Photos are capped separately (UPLOAD_MAX_IMAGE_MB); raise this only if your storage can hold bigger files.",
    type: 'number',
    default: 10,
    min: 1,
    max: 100,
    integer: true,
  },
  'proposals.defaultTerms': {
    group: 'Proposals',
    label: 'Default terms on a new proposal',
    description:
      'Printed on every new proposal (editable per proposal). Existing proposals are not changed.',
    type: 'longText',
    default: DEFAULT_PROPOSAL_TERMS,
  },
  'proposals.alertAdminsSeen': {
    group: 'Proposals',
    label: 'Tell Admins when a customer opens a brochure or proposal',
    description:
      'The sender and the lead owner are always told. On: every Admin is told too (once per brochure or proposal).',
    type: 'boolean',
    default: false,
  },
  'proposals.alertAdminsSent': {
    group: 'Proposals',
    label: 'Tell Admins when a brochure or proposal is sent',
    description:
      'The lead owner is told when someone else sends one. On: every Admin is told too (not the one who sent it).',
    type: 'boolean',
    default: false,
  },
  'company.name': {
    group: 'Company',
    label: 'Company name',
    description: 'Printed on proposals and used in the WhatsApp message.',
    type: 'text',
    default: COMPANY_PROFILE.name,
  },
  'company.tagline': {
    group: 'Company',
    label: 'Tagline',
    description: 'Printed under the company name on proposals.',
    type: 'text',
    default: COMPANY_PROFILE.tagline,
  },
  'company.address': {
    group: 'Company',
    label: 'Address',
    description: 'Printed on proposals.',
    type: 'longText',
    default: COMPANY_PROFILE.address,
    maxLength: 400,
  },
  'company.phone': {
    group: 'Company',
    label: 'Phone',
    description: 'Printed on proposals, as the number customers can call.',
    type: 'text',
    default: COMPANY_PROFILE.phone,
    maxLength: 40,
  },
  'ai.enabled': {
    group: 'Assistant',
    label: 'Turn on Vaastu Agent',
    description: 'Lets staff ask questions and run everyday work from the Vaastu Agent page.',
    type: 'boolean',
    default: true,
  },
  'ai.requireWhatsappApproval': {
    group: 'Assistant',
    label: 'Ask before sending WhatsApp messages',
    description:
      'On: every WhatsApp reply waits for your approval first. Off: single replies go out right away when you ask.',
    type: 'boolean',
    default: false,
  },
};
