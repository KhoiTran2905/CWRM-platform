import type { Account, Workspace } from "@/lib/auth/types";
import type {
  Label,
  MemberCapacity,
  Team,
  TeamMembership,
  WorkspaceInvitation,
  WorkspaceRole,
} from "./types";

export interface DevSeed {
  workspaceId: string;
  viewerId: string;
  viewerRole: WorkspaceRole;
  teams: Team[];
  membersByTeam: Record<string, TeamMembership[]>;
  roles: Label[];
  skills: Label[];
  mySkillsByUser: Record<string, { skillIds: string[]; skillsVersion: number }>;
  myInvitations: WorkspaceInvitation[];
  workspaceInvitations: WorkspaceInvitation[];
  capacities: MemberCapacity[];
}

export const TEAM_MARKETING = "11111111-1111-4111-8111-111111111111";
export const TEAM_DELIVERY = "22222222-2222-4222-8222-222222222222";

export const ROLE_MARKETING_LEAD = "a1000000-0000-4000-8000-000000000001";
export const ROLE_CONTENT_SPECIALIST = "a1000000-0000-4000-8000-000000000002";
export const ROLE_GRAPHIC_DESIGNER = "a1000000-0000-4000-8000-000000000003";
export const ROLE_ANALYST = "a1000000-0000-4000-8000-000000000004";

export const SKILL_WRITING = "b1000000-0000-4000-8000-000000000001";
export const SKILL_FIGMA = "b1000000-0000-4000-8000-000000000002";
export const SKILL_DOCUMENTATION = "b1000000-0000-4000-8000-000000000003";
export const SKILL_SEO = "b1000000-0000-4000-8000-000000000004";

export const USER_MANAGER = "c1000000-0000-4000-8000-000000000001";
export const USER_CONTENT = "c1000000-0000-4000-8000-000000000002";
export const USER_DESIGNER = "c1000000-0000-4000-8000-000000000003";
export const USER_ANALYST = "c1000000-0000-4000-8000-000000000004";

const INVITATION_MY_Q4 = "d1000000-0000-4000-8000-000000000001";
const INVITATION_MY_WEB = "d1000000-0000-4000-8000-000000000002";
const INVITATION_MY_AUDIT = "d1000000-0000-4000-8000-000000000003";
const INVITATION_WS_CONTENT = "d1000000-0000-4000-8000-000000000004";
const INVITATION_WS_DESIGNER = "d1000000-0000-4000-8000-000000000005";
const INVITATION_WS_ANALYST = "d1000000-0000-4000-8000-000000000006";

const CREATED_AT = "2026-11-20T09:00:00.000Z";
const DECLARED_AT = "2026-11-22T08:30:00.000Z";
const APPROVED_AT = "2026-11-21T10:15:00.000Z";

function membership(
  id: string,
  teamId: string,
  userId: string,
  workspaceRole: WorkspaceRole,
  displayName: string,
  mainRoleId: string | null,
  mainRoleName: string | null,
  version: number,
): TeamMembership {
  return {
    id,
    teamId,
    userId,
    status: "ACTIVE",
    workspaceRole,
    mainRoleId,
    mainRoleName,
    displayName,
    version,
  };
}

function capacity(
  workspaceId: string,
  userId: string,
  displayName: string,
  declaredWeeklyHours: number | null,
  approvedWeeklyHours: number | null,
  status: MemberCapacity["status"],
  version: number,
  approvedByUserId: string | null = null,
): MemberCapacity {
  return {
    workspaceId,
    userId,
    displayName,
    declaredWeeklyHours,
    declaredAt: declaredWeeklyHours === null ? null : DECLARED_AT,
    approvedWeeklyHours,
    approvedByUserId,
    approvedAt: approvedWeeklyHours === null ? null : APPROVED_AT,
    status,
    version,
  };
}

export function buildDevSeed(account: Account, workspace: Workspace, role: WorkspaceRole): DevSeed {
  const workspaceId = workspace.id;
  const viewerId = account.id;
  const viewerName = account.displayName || account.email;

  const teams: Team[] = [
    { id: TEAM_MARKETING, workspaceId, name: "Marketing" },
    { id: TEAM_DELIVERY, workspaceId, name: "Nhóm B" },
  ];

  const roles: Label[] = [
    { id: ROLE_MARKETING_LEAD, workspaceId, name: "Marketing Lead", description: "Điều phối chiến dịch" },
    { id: ROLE_CONTENT_SPECIALIST, workspaceId, name: "Content Specialist", description: "Nội dung và biên tập" },
    { id: ROLE_GRAPHIC_DESIGNER, workspaceId, name: "Graphic Designer", description: "Thiết kế ấn phẩm" },
    { id: ROLE_ANALYST, workspaceId, name: "Analyst", description: "Phân tích và tài liệu" },
  ];

  const skills: Label[] = [
    { id: SKILL_WRITING, workspaceId, name: "Writing" },
    { id: SKILL_FIGMA, workspaceId, name: "Figma" },
    { id: SKILL_DOCUMENTATION, workspaceId, name: "Documentation" },
    { id: SKILL_SEO, workspaceId, name: "SEO" },
  ];

  const managerMembership = membership(
    "e1000000-0000-4000-8000-000000000001",
    TEAM_MARKETING,
    USER_MANAGER,
    "MANAGER",
    "Trưởng nhóm Marketing",
    ROLE_MARKETING_LEAD,
    "Marketing Lead",
    1,
  );
  const contentMembership = membership(
    "e1000000-0000-4000-8000-000000000002",
    TEAM_MARKETING,
    USER_CONTENT,
    "MEMBER",
    "Chuyên viên nội dung",
    ROLE_CONTENT_SPECIALIST,
    "Content Specialist",
    3,
  );
  const designerMembership = membership(
    "e1000000-0000-4000-8000-000000000003",
    TEAM_MARKETING,
    USER_DESIGNER,
    "MEMBER",
    "Thiết kế đồ họa",
    ROLE_GRAPHIC_DESIGNER,
    "Graphic Designer",
    2,
  );
  const analystMembership = membership(
    "e1000000-0000-4000-8000-000000000004",
    TEAM_DELIVERY,
    USER_ANALYST,
    "MEMBER",
    "Chuyên viên phân tích",
    ROLE_ANALYST,
    "Analyst",
    1,
  );

  const viewerMarketingMembership = membership(
    "e1000000-0000-4000-8000-000000000010",
    TEAM_MARKETING,
    viewerId,
    role,
    viewerName,
    role === "MANAGER" ? ROLE_MARKETING_LEAD : ROLE_CONTENT_SPECIALIST,
    role === "MANAGER" ? "Marketing Lead" : "Content Specialist",
    1,
  );

  const marketingMembers: TeamMembership[] =
    role === "MANAGER"
      ? [viewerMarketingMembership, contentMembership, designerMembership]
      : [managerMembership, viewerMarketingMembership, designerMembership];

  const deliveryMembers: TeamMembership[] = [analystMembership];

  const membersByTeam: Record<string, TeamMembership[]> =
    role === "MANAGER"
      ? { [TEAM_MARKETING]: marketingMembers, [TEAM_DELIVERY]: deliveryMembers }
      : { [TEAM_MARKETING]: marketingMembers };

  const myInvitations: WorkspaceInvitation[] = [
    {
      id: INVITATION_MY_Q4,
      workspaceId: "f1000000-0000-4000-8000-000000000001",
      workspaceName: "Chiến dịch Q4",
      invitedUserId: viewerId,
      invitedByUserId: USER_MANAGER,
      status: "PENDING",
      createdAt: CREATED_AT,
    },
    {
      id: INVITATION_MY_WEB,
      workspaceId: "f1000000-0000-4000-8000-000000000002",
      workspaceName: "Website Refresh",
      invitedUserId: viewerId,
      invitedByUserId: USER_MANAGER,
      status: "PENDING",
      createdAt: "2026-11-19T14:20:00.000Z",
    },
    {
      id: INVITATION_MY_AUDIT,
      workspaceId: "f1000000-0000-4000-8000-000000000003",
      workspaceName: "Brand Audit",
      invitedUserId: viewerId,
      invitedByUserId: USER_MANAGER,
      status: "ACCEPTED",
      createdAt: "2026-11-15T11:00:00.000Z",
    },
  ];

  const workspaceInvitations: WorkspaceInvitation[] =
    role === "MANAGER"
      ? [
          {
            id: INVITATION_WS_CONTENT,
            workspaceId,
            workspaceName: workspace.name,
            invitedUserId: USER_CONTENT,
            invitedByUserId: viewerId,
            status: "PENDING",
            createdAt: CREATED_AT,
          },
          {
            id: INVITATION_WS_DESIGNER,
            workspaceId,
            workspaceName: workspace.name,
            invitedUserId: USER_DESIGNER,
            invitedByUserId: viewerId,
            status: "ACCEPTED",
            createdAt: "2026-11-18T08:00:00.000Z",
          },
          {
            id: INVITATION_WS_ANALYST,
            workspaceId,
            workspaceName: workspace.name,
            invitedUserId: USER_ANALYST,
            invitedByUserId: viewerId,
            status: "DECLINED",
            createdAt: "2026-11-17T16:40:00.000Z",
          },
        ]
      : [];

  const myCapacity =
    role === "MANAGER"
      ? capacity(workspaceId, viewerId, viewerName, 40, 40, "APPROVED", 2, viewerId)
      : capacity(workspaceId, viewerId, viewerName, null, null, "NOT_DECLARED", 0);

  const capacities: MemberCapacity[] =
    role === "MANAGER"
      ? [
          myCapacity,
          capacity(workspaceId, USER_CONTENT, "Chuyên viên nội dung", 24, 20, "PENDING_APPROVAL", 3, viewerId),
          capacity(workspaceId, USER_DESIGNER, "Thiết kế đồ họa", 0, 0, "APPROVED", 1, viewerId),
          capacity(workspaceId, USER_ANALYST, "Chuyên viên phân tích", null, null, "NOT_DECLARED", 0),
        ]
      : [myCapacity];

  const mySkillsByUser: Record<string, { skillIds: string[]; skillsVersion: number }> = {
    [viewerId]: {
      skillIds: role === "MANAGER" ? [SKILL_SEO] : [SKILL_WRITING],
      skillsVersion: role === "MANAGER" ? 1 : 3,
    },
  };

  return {
    workspaceId,
    viewerId,
    viewerRole: role,
    teams,
    membersByTeam,
    roles,
    skills,
    mySkillsByUser,
    myInvitations,
    workspaceInvitations,
    capacities,
  };
}
