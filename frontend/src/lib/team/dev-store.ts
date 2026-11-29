import type { Account, Workspace } from "@/lib/auth/types";
import { BackendError } from "@/lib/auth/server";
import { buildDevSeed, type DevSeed } from "./fixtures";
import type {
  CapacityApproval,
  CapacityDeclaration,
  Label,
  MainRoleUpdate,
  MemberCapacity,
  MySkillsResult,
  MySkillsUpdate,
  TeamOverview,
  TeamMembership,
  WorkspaceInvitation,
  WorkspaceRole,
} from "./types";

const globalForTeam = globalThis as typeof globalThis & {
  __cwrmTeamDevStates?: Map<string, DevSeed>;
};

const states = (globalForTeam.__cwrmTeamDevStates ??= new Map<string, DevSeed>());

function stateKey(workspaceId: string, userId: string, role: WorkspaceRole): string {
  return `${workspaceId}:${userId}:${role}`;
}

export function getDevState(account: Account, workspace: Workspace, role: WorkspaceRole): DevSeed {
  const key = stateKey(workspace.id, account.id, role);
  let state = states.get(key);
  if (!state) {
    state = buildDevSeed(account, workspace, role);
    states.set(key, state);
  }
  return state;
}

function findCapacity(state: DevSeed, userId: string): MemberCapacity {
  let item = state.capacities.find((entry) => entry.userId === userId);
  if (!item) {
    item = {
      workspaceId: state.workspaceId,
      userId,
      displayName: userId,
      declaredWeeklyHours: null,
      declaredAt: null,
      approvedWeeklyHours: null,
      approvedByUserId: null,
      approvedAt: null,
      status: "NOT_DECLARED",
      version: 0,
    };
    state.capacities.push(item);
  }
  return item;
}

export function toDevOverview(
  state: DevSeed,
  account: Account,
  workspace: Workspace,
  role: WorkspaceRole,
): TeamOverview {
  const teams = state.teams
    .filter((team) => {
      if (role === "MANAGER") return true;
      return (state.membersByTeam[team.id] ?? []).some((member) => member.userId === state.viewerId);
    })
    .map((team) => ({ ...team, members: state.membersByTeam[team.id] ?? [] }));

  const mySkills = state.mySkillsByUser[state.viewerId] ?? { skillIds: [], skillsVersion: 1 };

  return {
    source: "dev-fixture",
    workspace: { id: workspace.id, name: workspace.name },
    viewer: {
      userId: account.id,
      displayName: account.displayName,
      email: account.email,
      workspaceRole: role,
    },
    teams,
    roles: state.roles,
    skills: state.skills,
    mySkills: {
      skillIds: mySkills.skillIds,
      skillsVersion: mySkills.skillsVersion,
    },
    myInvitations: state.myInvitations,
    workspaceInvitations: role === "MANAGER" ? state.workspaceInvitations : [],
    myCapacity: findCapacity(state, state.viewerId),
    capacities: role === "MANAGER" ? state.capacities : [],
    capabilities: {
      canManageTeam: role === "MANAGER",
      canApproveCapacity: role === "MANAGER",
      canManageInvitations: role === "MANAGER",
      canEditOwnSkills: true,
    },
    contract: {
      baseline: "0.3.3-draft",
      skillsVersion: "0.3.4-draft P-01 (Review Candidate, chưa được duyệt)",
    },
  };
}

export function acceptDevInvitation(state: DevSeed, invitationId: string): WorkspaceInvitation {
  const invitation = state.myInvitations.find((entry) => entry.id === invitationId);
  if (!invitation) {
    throw new BackendError(404, "NOT_FOUND", "Không tìm thấy lời mời trong tài khoản hiện tại.");
  }
  if (invitation.invitedUserId !== state.viewerId) {
    throw new BackendError(403, "FORBIDDEN", "Chỉ tài khoản được mời mới có thể phản hồi lời mời này.");
  }
  if (invitation.status !== "PENDING") {
    throw new BackendError(409, "INVITATION_NOT_PENDING", "Lời mời đã được xử lý trước đó. Vui lòng tải lại.");
  }
  invitation.status = "ACCEPTED";
  return invitation;
}

export function declineDevInvitation(state: DevSeed, invitationId: string): WorkspaceInvitation {
  const invitation = state.myInvitations.find((entry) => entry.id === invitationId);
  if (!invitation) {
    throw new BackendError(404, "NOT_FOUND", "Không tìm thấy lời mời trong tài khoản hiện tại.");
  }
  if (invitation.invitedUserId !== state.viewerId) {
    throw new BackendError(403, "FORBIDDEN", "Chỉ tài khoản được mời mới có thể phản hồi lời mời này.");
  }
  if (invitation.status !== "PENDING") {
    throw new BackendError(409, "INVITATION_NOT_PENDING", "Lời mời đã được xử lý trước đó. Vui lòng tải lại.");
  }
  invitation.status = "DECLINED";
  return invitation;
}

export function setDevMainRole(
  state: DevSeed,
  teamId: string,
  userId: string,
  update: MainRoleUpdate,
): TeamMembership {
  if (state.viewerRole !== "MANAGER") {
    throw new BackendError(403, "FORBIDDEN", "Chỉ Manager được đặt Main Role cho thành viên Team.");
  }
  const members = state.membersByTeam[teamId];
  if (!members) {
    throw new BackendError(404, "NOT_FOUND", "Không tìm thấy Team trong workspace.");
  }
  const member = members.find((entry) => entry.userId === userId);
  if (!member) {
    throw new BackendError(404, "NOT_FOUND", "Không tìm thấy thành viên trong Team.");
  }
  if (member.version !== update.expectedVersion) {
    throw new BackendError(409, "VERSION_CONFLICT", "Dữ liệu thành viên đã thay đổi. Vui lòng tải lại trước khi thử tiếp.");
  }
  const role: Label | undefined =
    update.mainRoleId === null ? undefined : state.roles.find((entry) => entry.id === update.mainRoleId);
  if (update.mainRoleId !== null && !role) {
    throw new BackendError(422, "INVALID_MAIN_ROLE", "Main Role không thuộc workspace hiện tại.");
  }
  member.mainRoleId = role?.id ?? null;
  member.mainRoleName = role?.name ?? null;
  member.version += 1;
  return member;
}

export function replaceDevMySkills(state: DevSeed, update: MySkillsUpdate): MySkillsResult {
  const current = state.mySkillsByUser[state.viewerId] ?? { skillIds: [], skillsVersion: 1 };
  state.mySkillsByUser[state.viewerId] = current;

  if (update.expectedVersion !== current.skillsVersion) {
    throw new BackendError(
      409,
      "VERSION_CONFLICT",
      "Tập kỹ năng đã thay đổi ở phiên khác. Vui lòng tải lại dữ liệu mới nhất trước khi thử tiếp.",
    );
  }

  const invalid = update.skillIds.find((id) => !state.skills.some((skill) => skill.id === id));
  if (invalid) {
    throw new BackendError(422, "INVALID_SKILL", "Có kỹ năng không thuộc workspace hiện tại.");
  }

  const sameSet =
    update.skillIds.length === current.skillIds.length &&
    update.skillIds.every((id) => current.skillIds.includes(id));
  if (sameSet) {
    return { skillIds: current.skillIds, version: current.skillsVersion };
  }

  current.skillIds = update.skillIds;
  current.skillsVersion += 1;
  return { skillIds: current.skillIds, version: current.skillsVersion };
}

export function declareDevMyCapacity(state: DevSeed, update: CapacityDeclaration): MemberCapacity {
  const capacity = findCapacity(state, state.viewerId);
  if (capacity.version !== update.expectedVersion) {
    throw new BackendError(
      409,
      "VERSION_CONFLICT",
      "Định mức tuần đã thay đổi. Vui lòng tải lại dữ liệu mới nhất trước khi thử tiếp.",
    );
  }
  capacity.declaredWeeklyHours = update.declaredWeeklyHours;
  capacity.declaredAt = new Date().toISOString();
  capacity.status = "PENDING_APPROVAL";
  capacity.version += 1;
  return capacity;
}

export function approveDevCapacity(
  state: DevSeed,
  targetUserId: string,
  update: CapacityApproval,
): MemberCapacity {
  if (state.viewerRole !== "MANAGER") {
    throw new BackendError(403, "FORBIDDEN", "Chỉ Manager được duyệt định mức tuần.");
  }
  const capacity = state.capacities.find((entry) => entry.userId === targetUserId);
  if (!capacity) {
    throw new BackendError(404, "NOT_FOUND", "Không tìm thấy định mức tuần của thành viên.");
  }
  if (capacity.version !== update.expectedVersion) {
    throw new BackendError(
      409,
      "VERSION_CONFLICT",
      "Định mức tuần đã thay đổi. Vui lòng tải lại dữ liệu mới nhất trước khi thử tiếp.",
    );
  }
  if (capacity.status !== "PENDING_APPROVAL") {
    throw new BackendError(409, "INVALID_STATE_TRANSITION", "Chỉ duyệt được định mức đang chờ duyệt.");
  }
  capacity.approvedWeeklyHours = update.approvedWeeklyHours;
  capacity.approvedByUserId = state.viewerId;
  capacity.approvedAt = new Date().toISOString();
  capacity.status = "APPROVED";
  capacity.version += 1;
  return capacity;
}
