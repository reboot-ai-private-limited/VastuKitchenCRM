import type {
  CommentDto,
  CreateCommentBodyDto,
  CreatePostBodyDto,
  CreateProjectBodyDto,
  DesignStage,
  LeadActivityDto,
  PaginatedDto,
  PostDto,
  PostPageDto,
  PostVisibility,
  HandoverReviewDto,
  ProjectDto,
  ProjectStage,
  SetMembersBodyDto,
  StaffRole,
  TeamCandidateDto,
  TimelinePageDto,
  TodoDto,
  UpdateProjectBodyDto,
} from '@vastu/contracts';
import { request } from '@/lib/api/client';

export const PROJECTS_PAGE_SIZE = 20;

export type ProjectsQuery = {
  page: number;
  pageSize?: number;
  search?: string;
  stage?: ProjectStage;
  designStage?: DesignStage;
  designerId?: string;
};

function qs(params: Record<string, string | number | undefined>) {
  const parts = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`);
  return parts.length ? `?${parts.join('&')}` : '';
}

export const listProjects = (q: ProjectsQuery, signal?: AbortSignal) =>
  request<PaginatedDto<ProjectDto>>(
    'GET',
    `/projects${qs({
      page: q.page,
      pageSize: q.pageSize ?? PROJECTS_PAGE_SIZE,
      search: q.search,
      stage: q.stage,
      designStage: q.designStage,
      designerId: q.designerId,
    })}`,
    undefined,
    { signal },
  );

export const getProject = (id: string, signal?: AbortSignal) =>
  request<ProjectDto>('GET', `/projects/${encodeURIComponent(id)}`, undefined, { signal });

export const createProject = (body: CreateProjectBodyDto) =>
  request<ProjectDto>('POST', '/projects', body);

export const updateProject = (id: string, body: UpdateProjectBodyDto) =>
  request<ProjectDto>('PATCH', `/projects/${encodeURIComponent(id)}`, body);

export const setProjectMembers = (id: string, body: SetMembersBodyDto) =>
  request<ProjectDto>('PUT', `/projects/${encodeURIComponent(id)}/members`, body);

/** Active staff of one department who may be put on the project (Admin, or that department's lead). */
export const listTeamCandidates = (id: string, dept: StaffRole, signal?: AbortSignal) =>
  request<TeamCandidateDto[]>(
    'GET',
    `/projects/${encodeURIComponent(id)}/team/${dept}/candidates`,
    undefined,
    { signal },
  );

/** Replaces one department's people on the project and names their team lead. */
export const setProjectTeam = (
  id: string,
  dept: StaffRole,
  body: { userIds: string[]; leadId: string | null },
) => request<ProjectDto>('PUT', `/projects/${encodeURIComponent(id)}/team/${dept}`, body);

export const getProjectJourney = (id: string, signal?: AbortSignal) =>
  request<LeadActivityDto[]>('GET', `/projects/${encodeURIComponent(id)}/journey`, undefined, { signal });

export const listPosts = (
  id: string,
  before?: string,
  signal?: AbortSignal,
  visibility?: PostVisibility,
  limit = 20,
) =>
  request<PostPageDto>(
    'GET',
    `/projects/${encodeURIComponent(id)}/posts${qs({ before, limit, visibility })}`,
    undefined,
    { signal },
  );

export const createPost = (id: string, body: CreatePostBodyDto) =>
  request<PostDto>('POST', `/projects/${encodeURIComponent(id)}/posts`, body);

export const approvePost = (projectId: string, postId: string) =>
  request<PostDto>(
    'POST',
    `/projects/${encodeURIComponent(projectId)}/posts/${encodeURIComponent(postId)}/approve`,
    {},
  );

export const createComment = (projectId: string, postId: string, body: CreateCommentBodyDto) =>
  request<CommentDto>(
    'POST',
    `/projects/${encodeURIComponent(projectId)}/posts/${encodeURIComponent(postId)}/comments`,
    body,
  );

export const getTimeline = (id: string, before?: string, signal?: AbortSignal, limit = 30) =>
  request<TimelinePageDto>(
    'GET',
    `/projects/${encodeURIComponent(id)}/timeline${qs({ before, limit })}`,
    undefined,
    { signal },
  );

export const listComments = (projectId: string, postId: string, signal?: AbortSignal) =>
  request<CommentDto[]>(
    'GET',
    `/projects/${encodeURIComponent(projectId)}/posts/${encodeURIComponent(postId)}/comments`,
    undefined,
    { signal },
  );

export const deletePost = (projectId: string, postId: string) =>
  request<unknown>('DELETE', `/projects/${encodeURIComponent(projectId)}/posts/${encodeURIComponent(postId)}`);

export const deleteComment = (projectId: string, postId: string, commentId: string) =>
  request<unknown>(
    'DELETE',
    `/projects/${encodeURIComponent(projectId)}/posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}`,
  );

export const changeStage = (id: string, stage: 'DESIGN' | 'PRODUCTION' | 'SITE') =>
  request<ProjectDto>('POST', `/projects/${encodeURIComponent(id)}/stage`, { stage });

export const changeDesignStage = (id: string, designStage: DesignStage) =>
  request<ProjectDto>('PATCH', `/projects/${encodeURIComponent(id)}/design-stage`, { designStage });

export const closeProject = (id: string) =>
  request<ProjectDto>('POST', `/projects/${encodeURIComponent(id)}/close`, {});

export const getHandoverReview = (id: string, signal?: AbortSignal) =>
  request<HandoverReviewDto>('GET', `/projects/${encodeURIComponent(id)}/review`, undefined, { signal });

export const postHandoverReview = (id: string, step: 'shared' | 'done' | 'waive', body: unknown) =>
  request<HandoverReviewDto>('POST', `/projects/${encodeURIComponent(id)}/review/${step}`, body);

export const inviteCustomer = ({ customerId, phone }: { customerId: string; phone: string }) =>
  request<{ url: string; expiresAt: string }>(
    'POST',
    `/identity/customers/${encodeURIComponent(customerId)}/invite`,
    { phone },
  );

export const listProjectTodos = (
  projectId: string,
  status: 'open' | 'done' | 'all' = 'open',
  signal?: AbortSignal,
  assignee?: 'me',
) =>
  request<TodoDto[]>(
    'GET',
    `/projects/${encodeURIComponent(projectId)}/todos${qs({ status, assignee })}`,
    undefined,
    { signal },
  );
