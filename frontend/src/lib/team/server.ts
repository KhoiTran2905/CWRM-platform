import type { Account, Workspace } from "@/lib/auth/types";
import { BackendError, accessToken, backendRequest, getAccount, getSelectedWorkspace } from "@/lib/auth/server";
import type {
  CapacityApproval,
  CapacityDeclaration,
  Label,
  LabelCreateInput,
  MainRoleUpdate,
  MemberCapacity,
  MySkillsResult,
  MySkillsUpdate,
  Team,
  TeamMembership,
  TeamOverview,
  WorkspaceInvitation,
  WorkspaceMembership,
} from "./types";

interface TeamContext {
  account: Account;
  workspace: Workspace;
  token: string;
}

async function requireContext(): Promise<TeamContext> {
  const token = await accessToken();
  if (!token) throw new BackendError(401, "UNAUTHENTICATED", "Vui lòng đăng nhập để tiếp tục.");
  const [account, workspace] = await Promise.all([getAccount(), getSelectedWorkspace()]);
  if (!account) throw new BackendError(401, "UNAUTHENTICATED", "Phiên đăng nhập không còn hiệu lực.");
  if (!workspace) throw new BackendError(400, "WORKSPACE_REQUIRED", "Vui lòng chọn một Workspace trước khi tiếp tục.");
  return { account, workspace, token };
}

async function requireInvitationToken(): Promise<string> {
  const token = await accessToken();
  if (!token) throw new BackendError(401, "UNAUTHENTICATED", "Vui lòng đăng nhập để xem lời mời.");
  return token;
}

export async function listMyInvitations(): Promise<WorkspaceInvitation[]> {
  return listPage<WorkspaceInvitation>(pagePath("/workspace-invitations"), await requireInvitationToken());
}

async function listPage<T>(path: string, token: string): Promise<T[]> {
  const data = await backendRequest<{ items?: T[] }>(path, { token });
  if (!Array.isArray(data.items)) {
    throw new BackendError(502, "INVALID_API_RESPONSE", "API trả danh sách không đúng định dạng dự kiến.");
  }
  return data.items;
}

function pagePath(path: string): string {
  return `${path}${path.includes("?") ? "&" : "?"}page=1&pageSize=100`;
}

function normalizeMySkillsResponse(body: unknown, fallbackVersion: number): MySkillsResult {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new BackendError(502, "INVALID_API_RESPONSE", "API trả tập kỹ năng không đúng định dạng dự kiến.");
  }
  const data = body as { skillIds?: unknown; labelIds?: unknown; version?: unknown; skillsVersion?: unknown };
  const ids = Array.isArray(data.skillIds)
    ? data.skillIds.map(String)
    : Array.isArray(data.labelIds)
      ? data.labelIds.map(String)
      : [];
  const version =
    typeof data.version === "number"
      ? data.version
      : typeof data.skillsVersion === "number"
        ? data.skillsVersion
        : fallbackVersion;
  return {
    skillIds: ids,
    version,
  };
}

function mergeMissingMemberCapacities(
  workspaceId: string,
  capacities: MemberCapacity[],
  workspaceMembers: WorkspaceMembership[],
): MemberCapacity[] {
  const byUser = new Set(capacities.map((entry) => entry.userId));
  const missing: MemberCapacity[] = workspaceMembers
    .filter((member) => member.status === "ACTIVE" && !byUser.has(member.userId))
    .map((member) => ({
      workspaceId,
      userId: member.userId,
      displayName: member.displayName ?? member.userId,
      declaredWeeklyHours: null,
      declaredAt: null,
      approvedWeeklyHours: null,
      approvedByUserId: null,
      approvedAt: null,
      status: "NOT_DECLARED",
      version: 0,
    }));
  return [...capacities, ...missing];
}

export async function getTeamOverview(): Promise<TeamOverview> {
  const { account, workspace, token } = await requireContext();
  const membership = await backendRequest<WorkspaceMembership>(
    `/workspaces/${encodeURIComponent(workspace.id)}/members/${encodeURIComponent(account.id)}`,
    { token },
  );
  const role = membership.role;

  const [teams, roles, skills, myInvitations, myCapacity] = await Promise.all([
    listPage<Team>(pagePath(`/workspaces/${encodeURIComponent(workspace.id)}/teams`), token),
    listPage<Label>(pagePath(`/workspaces/${encodeURIComponent(workspace.id)}/roles`), token),
    listPage<Label>(pagePath(`/workspaces/${encodeURIComponent(workspace.id)}/skills`), token),
    listPage<WorkspaceInvitation>(pagePath("/workspace-invitations"), token),
    backendRequest<MemberCapacity>(`/workspaces/${encodeURIComponent(workspace.id)}/my-capacity`, { token }).catch(
      (error: unknown) => {
        if (error instanceof BackendError && error.status === 404) return null;
        throw error;
      },
    ),
  ]);

  const teamViews = await Promise.all(
    teams.map(async (team) => ({
      ...team,
      members: await listPage<TeamMembership>(
        pagePath(`/teams/${encodeURIComponent(team.id)}/members`),
        token,
      ),
    })),
  );

  const [workspaceInvitations, rawCapacities, workspaceMembers] =
    role === "MANAGER"
      ? await Promise.all([
          listPage<WorkspaceInvitation>(
            pagePath(`/workspaces/${encodeURIComponent(workspace.id)}/invitations`),
            token,
          ),
          listPage<MemberCapacity>(pagePath(`/workspaces/${encodeURIComponent(workspace.id)}/capacities`), token),
          listPage<WorkspaceMembership>(pagePath(`/workspaces/${encodeURIComponent(workspace.id)}/members`), token),
        ])
      : [[] as WorkspaceInvitation[], [] as MemberCapacity[], [] as WorkspaceMembership[]];

  const capacities =
    role === "MANAGER"
      ? mergeMissingMemberCapacities(workspace.id, rawCapacities, workspaceMembers)
      : rawCapacities;

  const skillsVersion = typeof membership.skillsVersion === "number" ? membership.skillsVersion : null;

  return {
    source: "api",
    workspace: { id: workspace.id, name: workspace.name },
    viewer: {
      userId: account.id,
      displayName: account.displayName,
      email: account.email,
      workspaceRole: role,
    },
    teams: teamViews,
    roles,
    skills,
    mySkills: {
      skillIds: Array.isArray(membership.skillIds) ? membership.skillIds : [],
      skillsVersion,
    },
    myInvitations,
    workspaceInvitations,
    workspaceMembers,
    myCapacity,
    capacities,
    capabilities: {
      canManageTeam: role === "MANAGER",
      canApproveCapacity: role === "MANAGER",
      canManageInvitations: role === "MANAGER",
      canEditOwnSkills: true,
    },
  };
}

export async function acceptInvitation(invitationId: string): Promise<WorkspaceMembership> {
  return backendRequest<WorkspaceMembership>(
    `/workspace-invitations/${encodeURIComponent(invitationId)}/accept`,
    { method: "POST", token: await requireInvitationToken() },
  );
}

export async function declineInvitation(invitationId: string): Promise<WorkspaceInvitation> {
  return backendRequest<WorkspaceInvitation>(
    `/workspace-invitations/${encodeURIComponent(invitationId)}/decline`,
    { method: "POST", token: await requireInvitationToken() },
  );
}

export async function inviteWorkspaceMember(email: string): Promise<WorkspaceInvitation> {
  const context = await requireContext();
  return backendRequest<WorkspaceInvitation>(
    `/workspaces/${encodeURIComponent(context.workspace.id)}/invitations`,
    { method: "POST", body: { email }, token: context.token },
  );
}

export async function createTeam(name: string): Promise<Team> {
  const context = await requireContext();
  return backendRequest<Team>(
    `/workspaces/${encodeURIComponent(context.workspace.id)}/teams`,
    { method: "POST", body: { name }, token: context.token },
  );
}

export async function addTeamMember(teamId: string, userId: string): Promise<TeamMembership> {
  const context = await requireContext();
  return backendRequest<TeamMembership>(
    `/teams/${encodeURIComponent(teamId)}/members`,
    { method: "POST", body: { userId }, token: context.token },
  );
}

export async function removeTeamMember(teamId: string, userId: string): Promise<void> {
  const context = await requireContext();
  await backendRequest<void>(
    `/teams/${encodeURIComponent(teamId)}/members/${encodeURIComponent(userId)}`,
    { method: "DELETE", token: context.token },
  );
}

export async function updateTeamMemberMainRole(
  teamId: string,
  userId: string,
  update: MainRoleUpdate,
): Promise<TeamMembership> {
  const context = await requireContext();
  return backendRequest<TeamMembership>(
    `/teams/${encodeURIComponent(teamId)}/members/${encodeURIComponent(userId)}`,
    { method: "PATCH", body: update, token: context.token },
  );
}

export async function createRole(input: LabelCreateInput): Promise<Label> {
  const context = await requireContext();
  return backendRequest<Label>(
    `/workspaces/${encodeURIComponent(context.workspace.id)}/roles`,
    { method: "POST", body: input, token: context.token },
  );
}

export async function createSkill(input: LabelCreateInput): Promise<Label> {
  const context = await requireContext();
  return backendRequest<Label>(
    `/workspaces/${encodeURIComponent(context.workspace.id)}/skills`,
    { method: "POST", body: input, token: context.token },
  );
}

export async function replaceMySkills(update: MySkillsUpdate): Promise<MySkillsResult> {
  const context = await requireContext();
  const body = await backendRequest<unknown>(
    `/workspaces/${encodeURIComponent(context.workspace.id)}/my-skills`,
    { method: "PUT", body: update, token: context.token },
  );
  return normalizeMySkillsResponse(body, update.expectedVersion);
}

export async function declareMyCapacity(update: CapacityDeclaration): Promise<MemberCapacity> {
  const context = await requireContext();
  return backendRequest<MemberCapacity>(
    `/workspaces/${encodeURIComponent(context.workspace.id)}/my-capacity`,
    { method: "PUT", body: update, token: context.token },
  );
}

export async function approveCapacity(userId: string, update: CapacityApproval): Promise<MemberCapacity> {
  const context = await requireContext();
  return backendRequest<MemberCapacity>(
    `/workspaces/${encodeURIComponent(context.workspace.id)}/members/${encodeURIComponent(userId)}/capacity/approve`,
    { method: "POST", body: update, token: context.token },
  );
}
