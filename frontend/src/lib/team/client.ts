import { redirectToLoginIfExpired } from "@/lib/auth/client";
import type { ApiFailure, FieldErrors } from "@/lib/auth/types";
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

export class TeamClientError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public fields: FieldErrors = {},
    public details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "TeamClientError";
  }
}

async function readResponse<T>(response: Response): Promise<T> {
  if (response.status === 204) return undefined as T;
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const failure = body as ApiFailure | null;
    redirectToLoginIfExpired(response.status);
    throw new TeamClientError(
      response.status,
      failure?.error?.code ?? "API_ERROR",
      failure?.error?.message ?? "Yêu cầu chưa hoàn tất. Vui lòng thử lại.",
      failure?.error?.details?.fields ?? {},
      failure?.error?.details ?? {},
    );
  }
  return body as T;
}

async function mutate<T>(url: string, method: "POST" | "PATCH" | "PUT" | "DELETE", body?: unknown): Promise<T> {
  const response = await fetch(url, {
    method,
    cache: "no-store",
    headers: {
      Accept: "application/json",
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return readResponse<T>(response);
}

export async function fetchTeamOverview(): Promise<TeamOverview> {
  const response = await fetch("/api/team/overview", { cache: "no-store" });
  return readResponse<TeamOverview>(response);
}

export async function fetchMyInvitations(): Promise<WorkspaceInvitation[]> {
  const response = await fetch("/api/team/my-invitations", { cache: "no-store" });
  return readResponse<WorkspaceInvitation[]>(response);
}

export async function acceptInvitation(invitationId: string): Promise<WorkspaceInvitation | WorkspaceMembership> {
  return mutate<WorkspaceInvitation | WorkspaceMembership>(
    `/api/team/invitations/${encodeURIComponent(invitationId)}/accept`,
    "POST",
  );
}

export async function declineInvitation(invitationId: string): Promise<WorkspaceInvitation> {
  return mutate<WorkspaceInvitation>(
    `/api/team/invitations/${encodeURIComponent(invitationId)}/decline`,
    "POST",
  );
}

export async function inviteMember(email: string): Promise<WorkspaceInvitation> {
  return mutate<WorkspaceInvitation>("/api/team/invitations", "POST", { email });
}

export async function createTeam(name: string): Promise<Team> {
  return mutate<Team>("/api/team/teams", "POST", { name });
}

export async function addTeamMember(teamId: string, userId: string): Promise<TeamMembership> {
  return mutate<TeamMembership>(
    `/api/team/teams/${encodeURIComponent(teamId)}/members`,
    "POST",
    { userId },
  );
}

export async function removeTeamMember(teamId: string, userId: string): Promise<void> {
  return mutate<void>(
    `/api/team/teams/${encodeURIComponent(teamId)}/members/${encodeURIComponent(userId)}`,
    "DELETE",
  );
}

export async function updateMainRole(
  teamId: string,
  userId: string,
  update: MainRoleUpdate,
): Promise<TeamMembership> {
  return mutate<TeamMembership>(
    `/api/team/teams/${encodeURIComponent(teamId)}/members/${encodeURIComponent(userId)}/main-role`,
    "PATCH",
    update,
  );
}

export async function createRole(input: LabelCreateInput): Promise<Label> {
  return mutate<Label>("/api/team/roles", "POST", input);
}

export async function createSkill(input: LabelCreateInput): Promise<Label> {
  return mutate<Label>("/api/team/skills", "POST", input);
}

export async function saveMySkills(update: MySkillsUpdate): Promise<MySkillsResult> {
  return mutate<MySkillsResult>("/api/team/my-skills", "PUT", update);
}

export async function declareCapacity(update: CapacityDeclaration): Promise<MemberCapacity> {
  return mutate<MemberCapacity>("/api/team/my-capacity", "PUT", update);
}

export async function approveCapacity(userId: string, update: CapacityApproval): Promise<MemberCapacity> {
  return mutate<MemberCapacity>(
    `/api/team/capacities/${encodeURIComponent(userId)}/approve`,
    "POST",
    update,
  );
}
