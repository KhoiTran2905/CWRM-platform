import { accessToken, backendRequest } from "@/lib/auth/server";
import type { MilestoneOption, TaskFormOptions } from "@/lib/task/types";

interface PageResponse<T> {
  page?: number;
  pageSize?: number;
  total?: number;
  items?: T[];
}

export type CatalogRequestFn = <T>(path: string) => Promise<T>;

export interface LoadWorkspaceFormOptionsConfig {
  maxPages?: number;
  pageSize?: number;
}

const CATALOG_PAGE_SIZE = 100;
const CATALOG_MAX_PAGES = 10;

async function fetchAllCatalogPages<T>(
  pathPrefix: string,
  requestFn: CatalogRequestFn,
  label: string,
  maxPages = CATALOG_MAX_PAGES,
  pageSize = CATALOG_PAGE_SIZE,
): Promise<{ items: T[]; failed: boolean; truncated: boolean }> {
  const items: T[] = [];
  let truncated = false;
  let expectedTotal: number | undefined;

  try {
    for (let page = 1; page <= maxPages; page += 1) {
      const separator = pathPrefix.includes("?") ? "&" : "?";
      const res = await requestFn<PageResponse<T>>(
        `${pathPrefix}${separator}page=${page}&pageSize=${pageSize}`,
      );
      if (
        !res ||
        !Array.isArray(res.items) ||
        typeof res.total !== "number" ||
        !Number.isInteger(res.total) ||
        res.total < 0
      ) {
        return { items: [], failed: true, truncated: false };
      }
      if (
        res.page !== undefined &&
        (!Number.isInteger(res.page) || res.page !== page)
      ) {
        return { items: [], failed: true, truncated: false };
      }
      const effectivePageSize =
        res.pageSize === undefined ? pageSize : res.pageSize;
      if (
        !Number.isInteger(effectivePageSize) ||
        effectivePageSize < 1 ||
        effectivePageSize > pageSize ||
        res.items.length > effectivePageSize
      ) {
        return { items: [], failed: true, truncated: false };
      }
      if (expectedTotal === undefined) {
        expectedTotal = res.total;
      } else if (expectedTotal !== res.total) {
        return { items: [], failed: true, truncated: false };
      }

      const batch = res.items;
      items.push(...batch);

      if (items.length > expectedTotal) {
        return { items: [], failed: true, truncated: false };
      }
      if (items.length === expectedTotal) {
        break;
      }
      if (batch.length < effectivePageSize) {
        // Trang ngắn bất thường khi chưa đủ total -> coi là danh mục lỗi/thiếu.
        return { items: [], failed: true, truncated: false };
      }
      if (page === maxPages) {
        truncated = items.length < expectedTotal;
      }
    }
    return { items, failed: false, truncated };
  } catch (error) {
    console.error(`[workspace-options] Failed to load ${label}:`, error);
    return { items: [], failed: true, truncated: false };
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

interface MilestoneItem {
  id: string;
  teamId?: string;
  name: string;
  status: "OPEN" | "READY" | "COMPLETED";
  deadlineAt: string;
}

/**
 * Pure loader for workspace task form options. Accepts `requestFn` so callers
 * can inject `backendRequest` in Next.js or a mock in unit tests.
 */
export async function loadWorkspaceFormOptions(
  requestFn: CatalogRequestFn,
  workspaceId: string,
  config?: LoadWorkspaceFormOptionsConfig,
): Promise<TaskFormOptions> {
  const maxPages = config?.maxPages ?? CATALOG_MAX_PAGES;
  const pageSize = config?.pageSize ?? CATALOG_PAGE_SIZE;

  const accountableUsers: Array<{
    teamId: string;
    userId: string;
    displayName: string;
  }> = [];
  const failedTeamIds: string[] = [];
  const milestones: MilestoneOption[] = [];
  const milestoneFailedTeamIds: string[] = [];
  const milestoneTruncatedTeamIds: string[] = [];

  const [teamsResult, rolesResult, skillsResult] = await Promise.all([
    fetchAllCatalogPages<TeamItem>(
      `/workspaces/${encodeURIComponent(workspaceId)}/teams`,
      requestFn,
      "workspace teams",
      maxPages,
      pageSize,
    ),
    fetchAllCatalogPages<LabelItem>(
      `/workspaces/${encodeURIComponent(workspaceId)}/roles`,
      requestFn,
      "workspace roles",
      maxPages,
      pageSize,
    ),
    fetchAllCatalogPages<LabelItem>(
      `/workspaces/${encodeURIComponent(workspaceId)}/skills`,
      requestFn,
      "workspace skills",
      maxPages,
      pageSize,
    ),
  ]);

  const teamsIncomplete = teamsResult.failed || teamsResult.truncated;
  const teams = teamsIncomplete ? [] : teamsResult.items;
  const roles = rolesResult.items;
  const skills = skillsResult.items;

  // Load ACTIVE workspace managers and milestones for each team.
  await Promise.all(
    teams.map(async (team) => {
      const [membersResult, milestonesResult] = await Promise.all([
        fetchAllCatalogPages<MemberItem>(
          `/teams/${encodeURIComponent(team.id)}/members`,
          requestFn,
          `members for team ${team.id}`,
          maxPages,
          pageSize,
        ),
        fetchAllCatalogPages<MilestoneItem>(
          `/teams/${encodeURIComponent(team.id)}/milestones`,
          requestFn,
          `milestones for team ${team.id}`,
          maxPages,
          pageSize,
        ),
      ]);

      if (membersResult.failed || membersResult.truncated) {
        failedTeamIds.push(team.id);
      } else {
        for (const member of membersResult.items) {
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
      }

      if (milestonesResult.failed) {
        milestoneFailedTeamIds.push(team.id);
        return;
      }
      if (milestonesResult.truncated) {
        milestoneTruncatedTeamIds.push(team.id);
      }
      for (const milestone of milestonesResult.items) {
        milestones.push({
          id: milestone.id,
          teamId: milestone.teamId ?? team.id,
          name: milestone.name,
          status: milestone.status,
          deadlineAt: milestone.deadlineAt,
        });
      }
    }),
  );

  return {
    teams: teams.map((t) => ({ id: t.id, name: t.name })),
    accountableUsers,
    failedTeamIds,
    teamsFailed: teamsResult.failed,
    teamsTruncated: teamsResult.truncated,
    rolesFailed: rolesResult.failed,
    skillsFailed: skillsResult.failed,
    rolesTruncated: rolesResult.truncated,
    skillsTruncated: skillsResult.truncated,
    roles: roles.map((r) => ({ id: r.id, name: r.name })),
    skills: skills.map((s) => ({ id: s.id, name: s.name })),
    milestones,
    milestoneFailedTeamIds,
    milestoneTruncatedTeamIds,
  };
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
      teamsTruncated: false,
      rolesFailed: true,
      skillsFailed: true,
      roles: [],
      skills: [],
      milestones: [],
      milestoneFailedTeamIds: [],
      milestoneTruncatedTeamIds: [],
    };
  }

  return loadWorkspaceFormOptions(
    (path) => backendRequest(path, { token }),
    workspaceId,
  );
}
