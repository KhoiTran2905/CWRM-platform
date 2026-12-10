import assert from "node:assert/strict";
import test from "node:test";
import {
  loadWorkspaceFormOptions,
  type CatalogRequestFn,
} from "./workspace-options";

function parsePageParams(path: string): { basePath: string; page: number; pageSize: number } {
  const [basePath, query = ""] = path.split("?");
  const params = new URLSearchParams(query);
  return {
    basePath,
    page: Number(params.get("page") ?? "1"),
    pageSize: Number(params.get("pageSize") ?? "100"),
  };
}

test("page 2 error on teams catalog marks teamsFailed=true and omits partial page-1 teams", async () => {
  const requestFn: CatalogRequestFn = async <T>(path: string): Promise<T> => {
    const { basePath, page, pageSize } = parsePageParams(path);
    if (basePath === "/workspaces/ws-1/teams") {
      if (page === 1) {
        return {
          items: Array.from({ length: pageSize }, (_, index) => ({
            id: `team-${index + 1}`,
            name: `Team ${index + 1}`,
          })),
          total: pageSize + 5,
        } as T;
      }
      throw new Error("Simulated page 2 failure");
    }
    return { items: [], total: 0 } as T;
  };

  const result = await loadWorkspaceFormOptions(requestFn, "ws-1");

  assert.equal(result.teamsFailed, true);
  assert.equal(result.teamsTruncated, false);
  assert.deepEqual(result.teams, []);
  assert.deepEqual(result.accountableUsers, []);
  assert.deepEqual(result.failedTeamIds, []);
});

test("page 2 error on team members marks team as failed and discards partial page-1 managers", async () => {
  const requestFn: CatalogRequestFn = async <T>(path: string): Promise<T> => {
    const { basePath, page, pageSize } = parsePageParams(path);
    if (basePath === "/workspaces/ws-1/teams") {
      return {
        items: [
          { id: "team-broken", name: "Broken Team" },
          { id: "team-ok", name: "Healthy Team" },
        ],
        total: 2,
      } as T;
    }
    if (basePath === "/teams/team-broken/members") {
      if (page === 1) {
        return {
          items: Array.from({ length: pageSize }, (_, index) => ({
            userId: `broken-mgr-${index + 1}`,
            displayName: `Broken Manager ${index + 1}`,
            status: "ACTIVE",
            workspaceRole: "MANAGER",
          })),
          total: pageSize + 10,
        } as T;
      }
      throw new Error("Simulated page 2 member failure");
    }
    if (basePath === "/teams/team-ok/members") {
      return {
        items: [
          {
            userId: "ok-mgr-1",
            displayName: "Healthy Manager",
            status: "ACTIVE",
            workspaceRole: "MANAGER",
          },
        ],
        total: 1,
      } as T;
    }
    return { items: [], total: 0 } as T;
  };

  const result = await loadWorkspaceFormOptions(requestFn, "ws-1");

  assert.equal(result.teamsFailed, false);
  assert.equal(result.teamsTruncated, false);
  assert.deepEqual(result.failedTeamIds, ["team-broken"]);
  assert.deepEqual(result.accountableUsers, [
    {
      teamId: "team-ok",
      userId: "ok-mgr-1",
      displayName: "Healthy Manager",
    },
  ]);
});

test("hitting maxPages on teams sets teamsTruncated=true and omits partial teams list", async () => {
  const requestFn: CatalogRequestFn = async <T>(path: string): Promise<T> => {
    const { basePath, page, pageSize } = parsePageParams(path);
    if (basePath === "/workspaces/ws-1/teams") {
      return {
        items: Array.from({ length: pageSize }, (_, index) => ({
          id: `team-${page}-${index + 1}`,
          name: `Team ${page}-${index + 1}`,
        })),
        total: pageSize * 11,
      } as T;
    }
    return { items: [], total: 0 } as T;
  };

  const result = await loadWorkspaceFormOptions(requestFn, "ws-1");

  assert.equal(result.teamsFailed, false);
  assert.equal(result.teamsTruncated, true);
  assert.deepEqual(result.teams, []);
  assert.deepEqual(result.accountableUsers, []);
});

test("hitting maxPages on team members adds team.id to failedTeamIds and omits partial accountableUsers", async () => {
  const requestFn: CatalogRequestFn = async <T>(path: string): Promise<T> => {
    const { basePath, page, pageSize } = parsePageParams(path);
    if (basePath === "/workspaces/ws-1/teams") {
      return {
        items: [
          { id: "team-huge", name: "Huge Team" },
          { id: "team-small", name: "Small Team" },
        ],
        total: 2,
      } as T;
    }
    if (basePath === "/teams/team-huge/members") {
      return {
        items: Array.from({ length: pageSize }, (_, index) => ({
          userId: `huge-mgr-${page}-${index + 1}`,
          displayName: `Huge Manager ${page}-${index + 1}`,
          status: "ACTIVE",
          workspaceRole: "MANAGER",
        })),
        total: pageSize * 12,
      } as T;
    }
    if (basePath === "/teams/team-small/members") {
      return {
        items: [
          {
            userId: "small-mgr-1",
            displayName: "Small Manager",
            status: "ACTIVE",
            workspaceRole: "MANAGER",
          },
        ],
        total: 1,
      } as T;
    }
    return { items: [], total: 0 } as T;
  };

  const result = await loadWorkspaceFormOptions(requestFn, "ws-1");

  assert.equal(result.teamsFailed, false);
  assert.equal(result.teamsTruncated, false);
  assert.deepEqual(result.failedTeamIds, ["team-huge"]);
  assert.deepEqual(result.accountableUsers, [
    {
      teamId: "team-small",
      userId: "small-mgr-1",
      displayName: "Small Manager",
    },
  ]);
});

test("CWRM-45: tải milestone cho từng team và gắn đúng teamId", async () => {
  const requestFn: CatalogRequestFn = async <T>(path: string): Promise<T> => {
    const { basePath } = parsePageParams(path);
    if (basePath === "/workspaces/ws-1/teams") {
      return {
        items: [
          { id: "team-a", name: "Team A" },
          { id: "team-b", name: "Team B" },
        ],
        total: 2,
      } as T;
    }
    if (basePath === "/teams/team-a/milestones") {
      return {
        items: [
          {
            id: "m-a1",
            teamId: "team-a",
            name: "Mốc A1",
            status: "OPEN",
            deadlineAt: "2026-12-01T00:00:00.000Z",
          },
        ],
        total: 1,
      } as T;
    }
    if (basePath === "/teams/team-b/milestones") {
      return {
        items: [
          {
            id: "m-b1",
            teamId: "team-b",
            name: "Mốc B1",
            status: "READY",
            deadlineAt: "2026-12-02T00:00:00.000Z",
          },
        ],
        total: 1,
      } as T;
    }
    return { items: [], total: 0 } as T;
  };

  const result = await loadWorkspaceFormOptions(requestFn, "ws-1");

  assert.deepEqual(result.milestoneFailedTeamIds, []);
  assert.deepEqual(result.milestoneTruncatedTeamIds, []);
  assert.deepEqual(
    [...(result.milestones ?? [])].sort((a, b) => a.id.localeCompare(b.id)),
    [
      {
        id: "m-a1",
        teamId: "team-a",
        name: "Mốc A1",
        status: "OPEN",
        deadlineAt: "2026-12-01T00:00:00.000Z",
      },
      {
        id: "m-b1",
        teamId: "team-b",
        name: "Mốc B1",
        status: "READY",
        deadlineAt: "2026-12-02T00:00:00.000Z",
      },
    ],
  );
});

test("CWRM-45: lỗi tải milestone đánh dấu team và giữ milestone của team khác", async () => {
  const requestFn: CatalogRequestFn = async <T>(path: string): Promise<T> => {
    const { basePath, page, pageSize } = parsePageParams(path);
    if (basePath === "/workspaces/ws-1/teams") {
      return {
        items: [
          { id: "team-broken", name: "Broken Team" },
          { id: "team-ok", name: "Healthy Team" },
        ],
        total: 2,
      } as T;
    }
    if (basePath === "/teams/team-broken/milestones") {
      if (page === 1) {
        return {
          items: Array.from({ length: pageSize }, (_, index) => ({
            id: `m-broken-${index + 1}`,
            teamId: "team-broken",
            name: `Mốc l?i ${index + 1}`,
            status: "OPEN",
            deadlineAt: "2026-12-01T00:00:00.000Z",
          })),
          total: pageSize + 2,
        } as T;
      }
      throw new Error("Simulated page 2 milestone failure");
    }
    if (basePath === "/teams/team-ok/milestones") {
      return {
        items: [
          {
            id: "m-ok-1",
            teamId: "team-ok",
            name: "Mốc OK",
            status: "OPEN",
            deadlineAt: "2026-12-03T00:00:00.000Z",
          },
        ],
        total: 1,
      } as T;
    }
    return { items: [], total: 0 } as T;
  };

  const result = await loadWorkspaceFormOptions(requestFn, "ws-1", {
    pageSize: 2,
  });

  assert.deepEqual(result.milestoneFailedTeamIds, ["team-broken"]);
  assert.deepEqual(result.milestoneTruncatedTeamIds, []);
  assert.deepEqual(
    (result.milestones ?? []).map((milestone) => milestone.id),
    ["m-ok-1"],
  );
});

test("CWRM-45: cắt trang milestone đánh dấu milestoneTruncatedTeamIds", async () => {
  const requestFn: CatalogRequestFn = async <T>(path: string): Promise<T> => {
    const { basePath, page, pageSize } = parsePageParams(path);
    if (basePath === "/workspaces/ws-1/teams") {
      return {
        items: [{ id: "team-huge", name: "Huge Team" }],
        total: 1,
      } as T;
    }
    if (basePath === "/teams/team-huge/milestones") {
      return {
        items: Array.from({ length: pageSize }, (_, index) => ({
          id: `m-huge-${page}-${index + 1}`,
          teamId: "team-huge",
          name: `Mốc ${page}-${index + 1}`,
          status: "OPEN",
          deadlineAt: "2026-12-01T00:00:00.000Z",
        })),
        total: pageSize * 5,
      } as T;
    }
    return { items: [], total: 0 } as T;
  };

  const result = await loadWorkspaceFormOptions(requestFn, "ws-1", {
    maxPages: 1,
    pageSize: 1,
  });

  assert.deepEqual(result.milestoneFailedTeamIds, []);
  assert.deepEqual(result.milestoneTruncatedTeamIds, ["team-huge"]);
  assert.deepEqual(
    (result.milestones ?? []).map((milestone) => milestone.id),
    ["m-huge-1-1"],
  );
});

test("45-F04: trang ngắn nhưng chưa đủ total phải đánh dấu milestoneFailedTeamIds", async () => {
  const requestFn: CatalogRequestFn = async <T>(path: string): Promise<T> => {
    const { basePath } = parsePageParams(path);
    if (basePath === "/workspaces/ws-1/teams") {
      return {
        page: 1,
        pageSize: 2,
        items: [{ id: "team-short", name: "Short Page Team" }],
        total: 1,
      } as T;
    }
    if (basePath === "/teams/team-short/milestones") {
      return {
        page: 1,
        pageSize: 2,
        total: 3,
        items: [
          {
            id: "m-short-1",
            teamId: "team-short",
            name: "Mốc 1",
            status: "OPEN",
            deadlineAt: "2026-12-01T00:00:00.000Z",
          },
        ],
      } as T;
    }
    return { items: [], total: 0 } as T;
  };

  const result = await loadWorkspaceFormOptions(requestFn, "ws-1", {
    pageSize: 2,
  });

  assert.deepEqual(result.milestoneFailedTeamIds, ["team-short"]);
  assert.deepEqual(result.milestoneTruncatedTeamIds, []);
  assert.deepEqual(result.milestones ?? [], []);
});