export type WorkspaceRole = "MANAGER" | "MEMBER";
export type MembershipStatus = "ACTIVE" | "INACTIVE";
export type InvitationStatus = "PENDING" | "ACCEPTED" | "DECLINED";
export type CapacityStatus = "NOT_DECLARED" | "PENDING_APPROVAL" | "APPROVED";

export interface WorkspaceSummary {
  id: string;
  name: string;
}

export interface Team {
  id: string;
  workspaceId: string;
  name: string;
}

export interface TeamMembership {
  id: string;
  teamId: string;
  userId: string;
  status: MembershipStatus;
  workspaceRole: WorkspaceRole;
  mainRoleId: string | null;
  mainRoleName: string | null;
  displayName?: string;
  version: number;
}

export interface Label {
  id: string;
  workspaceId: string;
  name: string;
  description?: string | null;
}

export interface WorkspaceInvitation {
  id: string;
  workspaceId: string;
  workspaceName: string;
  invitedUserId: string;
  invitedByUserId?: string;
  status: InvitationStatus;
  createdAt: string;
}

export interface WorkspaceMembership {
  id: string;
  workspaceId: string;
  userId: string;
  role: WorkspaceRole;
  status: MembershipStatus;
  displayName?: string;
  skillIds?: string[];
  skillsVersion?: number;
}

export interface MemberCapacity {
  workspaceId: string;
  userId: string;
  displayName: string;
  declaredWeeklyHours: number | null;
  declaredAt: string | null;
  approvedWeeklyHours: number | null;
  approvedByUserId: string | null;
  approvedAt: string | null;
  status: CapacityStatus;
  version: number;
}

export interface TeamView extends Team {
  members: TeamMembership[];
}

export interface Viewer {
  userId: string;
  displayName: string;
  email: string;
  workspaceRole: WorkspaceRole;
}

export interface TeamCapabilities {
  canManageTeam: boolean;
  canApproveCapacity: boolean;
  canManageInvitations: boolean;
  canEditOwnSkills: boolean;
}

export interface TeamOverview {
  source: "dev-fixture" | "api";
  workspace: WorkspaceSummary;
  viewer: Viewer;
  teams: TeamView[];
  roles: Label[];
  skills: Label[];
  mySkills: {
    skillIds: string[];
    skillsVersion: number | null;
  };
  myInvitations: WorkspaceInvitation[];
  workspaceInvitations: WorkspaceInvitation[];
  workspaceMembers?: WorkspaceMembership[];
  myCapacity: MemberCapacity | null;
  capacities: MemberCapacity[];
  capabilities: TeamCapabilities;
  contract?: {
    baseline: string;
    skillsVersion: string;
  };
}

export interface LabelCreateInput {
  name: string;
  description?: string;
}

export interface MySkillsResult {
  skillIds: string[];
  version: number;
}

export interface MySkillsUpdate {
  skillIds: string[];
  expectedVersion: number;
}

export interface CapacityDeclaration {
  declaredWeeklyHours: number;
  expectedVersion: number;
}

export interface CapacityApproval {
  approvedWeeklyHours: number;
  expectedVersion: number;
}

export interface MainRoleUpdate {
  mainRoleId: string | null;
  expectedVersion: number;
}
