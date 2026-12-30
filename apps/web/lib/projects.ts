import { designSettled } from '@vastu/contracts';
import {
  DESIGN_STAGES,
  PROJECT_STAGES,
  type DesignStage,
  type ProjectDto,
  type ProjectStage,
  type RoleName,
} from '@vastu/contracts';

export const STAGE_LABEL: Record<ProjectStage, string> = {
  DESIGN: 'Design',
  PRODUCTION: 'Production',
  SITE: 'Site',
  CLOSED: 'Closed',
};

export const DESIGN_STAGE_LABEL: Record<DesignStage, string> = {
  NOT_STARTED: 'Not started',
  IN_DESIGN: 'In design',
  SHARED: 'Shared with client',
  APPROVED: 'Approved',
  NOT_NEEDED: 'Not needed',
};

export interface ProjectFilters {
  search: string;
  stage: ProjectStage | null;
  designStage: DesignStage | null;
  designerId: string | null;
  page: number;
  view: 'cards' | 'table';
}

export const DEFAULT_PROJECT_FILTERS: ProjectFilters = {
  search: '',
  stage: null,
  designStage: null,
  designerId: null,
  page: 1,
  view: 'cards',
};

const oneOf = <T extends string>(list: readonly T[], v: string | null): T | null =>
  v && (list as readonly string[]).includes(v) ? (v as T) : null;

export function parseProjectFilters(params: { get(name: string): string | null }): ProjectFilters {
  const page = Number.parseInt(params.get('page') ?? '', 10);
  return {
    search: (params.get('q') ?? '').trim(),
    stage: oneOf(PROJECT_STAGES, params.get('stage')),
    designStage: oneOf(DESIGN_STAGES, params.get('design')),
    designerId: params.get('designer') || null,
    page: Number.isFinite(page) && page >= 1 ? page : 1,
    view: params.get('view') === 'table' ? 'table' : 'cards',
  };
}

export function projectFiltersToSearch(f: ProjectFilters): string {
  const p = new URLSearchParams();
  if (f.search) p.set('q', f.search);
  if (f.stage) p.set('stage', f.stage);
  if (f.designStage) p.set('design', f.designStage);
  if (f.designerId) p.set('designer', f.designerId);
  if (f.page > 1) p.set('page', String(f.page));
  if (f.view === 'table') p.set('view', 'table');
  const s = p.toString();
  return s ? `?${s}` : '';
}

/** What the signed-in person may do on a project. Cosmetic: the API is the real gate. */
export function projectPermissions(
  role: RoleName | undefined,
  userId: string | undefined,
  p?: ProjectDto,
  lead?: boolean,
) {
  const isAdmin = role === 'ADMIN';
  const isCustomer = role === 'CUSTOMER';
  // The API says what the caller is (a department head overseeing the project counts as a member).
  const isMember =
    !!p &&
    (p.myAccess === 'MEMBER' ||
      p.myAccess === 'ADMIN' ||
      (!!userId && p.members.some((m) => m.id === userId && !m.waiting)));
  // The lead designer, any designer on the project's Design team, or the Design team lead.
  const isDesigner =
    !!p &&
    !!userId &&
    (p.designer?.id === userId ||
      (role === 'DESIGNER' && (!!lead || p.members.some((m) => m.id === userId))));
  return {
    isAdmin,
    isCustomer,
    isMember,
    /** Sales who own the lead but are not on the project see a summary, never the feeds. */
    summaryOnly: !isAdmin && !isCustomer && !isMember,
    createProject: isAdmin,
    editProject: isAdmin || (role === 'SALES' && !!p?.assignedSales && p.stage !== 'CLOSED'),
    manageMembers: isAdmin,
    /** Staff a department: the Admin any; a team leader / head their own department. */
    manageTeam: role === 'SALES' ? !!p?.assignedSales && p.stage !== 'CLOSED' : isAdmin || (!!lead && !!role && role !== 'CUSTOMER' && role !== 'HR'),
    changeStage: isAdmin,
    changeDesignStage: isAdmin || isDesigner,
    invite: isAdmin || role === 'SALES',
    seesTeam: isAdmin || isMember,
    /** Admin, the Design head, or the project's own designer (the API checks the design is approved). */
    sendToProduction: isAdmin || (role === 'DESIGNER' && (isDesigner || !!lead)),
  };
}

/** A project is "on the design board" until the customer approves the design. */
export const isOnDesignBoard = (p: Pick<ProjectDto, 'designStage' | 'stage'>) =>
  p.stage !== 'CLOSED' && !designSettled(p.designStage);
