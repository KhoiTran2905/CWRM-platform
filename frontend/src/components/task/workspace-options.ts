import { accessToken, backendRequest } from "@/lib/auth/server";
import type { TaskFormOptions } from "@/components/task/types";

interface PageResponse<T> {
  items?: T[];
}

interface TeamItem {
  id: string;
  name: string;
}

interface LabelItem {
  id: string;
  name: string;
}

interface MemberItem {
  userId: string;
  displayName: string;
  status: string;
  workspaceRole: string;
}

export async function getWorkspaceFormOptions(
  workspaceId: string,
): Promise<TaskFormOptions> {
  const token = await accessToken();
  if (!token) {
    return { teams: [], accountableUsers: [], failedTeamIds: [], roles: [], skills: [] };
  }

  let teams: TeamItem[] = [];
  let roles: LabelItem[] = [];
  let skills: LabelItem[] = [];
  const accountableUsers: Array<{
    teamId: string;
    userId: string;
    displayName: string;
  }> = [];
  const failedTeamIds: string[] = [];

  try {
    const teamsRes = await backendRequest<PageResponse<TeamItem>>(
      `/workspaces/${encodeURIComponent(workspaceId)}/teams?pageSize=100`,
      { token },
    );
    teams = teamsRes?.items ?? [];
  } catch (error) {
    console.error("[workspace-options] Failed to load workspace teams:", error);
    teams = [];
  }

  try {
    const rolesRes = await backendRequest<PageResponse<LabelItem>>(
      `/workspaces/${encodeURIComponent(workspaceId)}/roles?pageSize=100`,
      { token },
    );
    roles = rolesRes?.items ?? [];
  } catch (error) {
    console.error("[workspace-options] Failed to load workspace roles:", error);
    roles = [];
  }

  try {
    const skillsRes = await backendRequest<PageResponse<LabelItem>>(
      `/workspaces/${encodeURIComponent(workspaceId)}/skills?pageSize=100`,
      { token },
    );
    skills = skillsRes?.items ?? [];
  } catch (error) {
    console.error("[workspace-options] Failed to load workspace skills:", error);
    skills = [];
  }

  // Load ACTIVE workspace managers for each team as eligible Accountable (A) users
  await Promise.all(
    teams.map(async (team) => {
      try {
        const membersRes = await backendRequest<PageResponse<MemberItem>>(
          `/teams/${encodeURIComponent(team.id)}/members?pageSize=100`,
          { token },
        );
        const members = membersRes?.items ?? [];
        for (const member of members) {
          if (
            member.status === "ACTIVE" &&
            member.workspaceRole === "MANAGER"
          ) {
            accountableUsers.push({
              teamId: team.id,
              userId: member.userId,
              displayName: member.displayName || "Manager chưa có tên hiển thị",
            });
          }
        }
      } catch (error) {
        console.error(
          `[workspace-options] Failed to load members for team ${team.id}:`,
          error,
        );
        failedTeamIds.push(team.id);
      }
    }),
  );

  return {
    teams: teams.map((t) => ({ id: t.id, name: t.name })),
    accountableUsers,
    failedTeamIds,
    roles: roles.map((r) => ({ id: r.id, name: r.name })),
    skills: skills.map((s) => ({ id: s.id, name: s.name })),
  };
}
