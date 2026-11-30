import { accessToken, backendRequest } from "@/lib/auth/server";
import type { TaskFormOptions } from "@/components/task/types";

interface PageResponse<T> {
  items?: T[];
  total?: number;
}

const CATALOG_PAGE_SIZE = 100;
const CATALOG_MAX_PAGES = 10;

async function fetchAllCatalogPages<T>(
  pathPrefix: string,
  token: string,
  label: string,
): Promise<{ items: T[]; failed: boolean; truncated: boolean }> {
  const items: T[] = [];
  let truncated = false;

  try {
    for (let page = 1; page <= CATALOG_MAX_PAGES; page += 1) {
      const separator = pathPrefix.includes("?") ? "&" : "?";
      const res = await backendRequest<PageResponse<T>>(
        `${pathPrefix}${separator}page=${page}&pageSize=${CATALOG_PAGE_SIZE}`,
        { token },
      );
      const batch = res?.items ?? [];
      items.push(...batch);
      const total = typeof res?.total === "number" ? res.total : undefined;
      if (batch.length < CATALOG_PAGE_SIZE) {
        break;
      }
      if (total !== undefined && items.length >= total) {
        break;
      }
      if (page === CATALOG_MAX_PAGES) {
        truncated = total === undefined || items.length < total;
      }
    }
    return { items, failed: false, truncated };
  } catch (error) {
    console.error(`[workspace-options] Failed to load ${label}:`, error);
    return { items, failed: items.length === 0, truncated: items.length > 0 };
  }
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
    return {
      teams: [],
      accountableUsers: [],
      failedTeamIds: [],
      teamsFailed: true,
      rolesFailed: true,
      skillsFailed: true,
      roles: [],
      skills: [],
    };
  }

  const accountableUsers: Array<{
    teamId: string;
    userId: string;
    displayName: string;
  }> = [];
  const failedTeamIds: string[] = [];

  const [teamsResult, rolesResult, skillsResult] = await Promise.all([
    fetchAllCatalogPages<TeamItem>(
      `/workspaces/${encodeURIComponent(workspaceId)}/teams`,
      token,
      "workspace teams",
    ),
    fetchAllCatalogPages<LabelItem>(
      `/workspaces/${encodeURIComponent(workspaceId)}/roles`,
      token,
      "workspace roles",
    ),
    fetchAllCatalogPages<LabelItem>(
      `/workspaces/${encodeURIComponent(workspaceId)}/skills`,
      token,
      "workspace skills",
    ),
  ]);

  const teams = teamsResult.items;
  const roles = rolesResult.items;
  const skills = skillsResult.items;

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
    teamsFailed: teamsResult.failed,
    rolesFailed: rolesResult.failed,
    skillsFailed: skillsResult.failed,
    rolesTruncated: rolesResult.truncated,
    skillsTruncated: skillsResult.truncated,
    roles: roles.map((r) => ({ id: r.id, name: r.name })),
    skills: skills.map((s) => ({ id: s.id, name: s.name })),
  };
}
