import type {
  Milestone,
  MilestoneConfirmInput,
  MilestoneCreateInput,
  MilestoneListQuery,
  MilestonePage,
  MilestonePatchInput,
} from "./contract";
import { readTaskResponse } from "./errors";
import { milestoneListQueryToSearchParams } from "./validation";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    cache: "no-store",
    ...init,
    headers: {
      Accept: "application/json",
      ...init?.headers,
    },
  });
  return readTaskResponse<T>(response);
}

/**
 * Client trình duyệt gọi proxy nội bộ Next.js; token vẫn nằm trong cookie
 * HttpOnly nên không bao giờ xuất hiện trong JavaScript.
 */
export function listMilestones(
  teamId: string,
  query: MilestoneListQuery = {},
): Promise<MilestonePage> {
  const params = milestoneListQueryToSearchParams(query);
  const suffix = params.toString();
  return request<MilestonePage>(
    `/api/teams/${encodeURIComponent(teamId)}/milestones${
      suffix ? `?${suffix}` : ""
    }`,
  );
}

export function createMilestone(
  teamId: string,
  input: MilestoneCreateInput,
): Promise<Milestone> {
  return request<Milestone>(
    `/api/teams/${encodeURIComponent(teamId)}/milestones`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
  );
}

export function updateMilestone(
  milestoneId: string,
  input: MilestonePatchInput,
): Promise<Milestone> {
  return request<Milestone>(
    `/api/milestones/${encodeURIComponent(milestoneId)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
  );
}

export function confirmMilestoneCompletion(
  milestoneId: string,
  input: MilestoneConfirmInput,
): Promise<Milestone> {
  return request<Milestone>(
    `/api/milestones/${encodeURIComponent(milestoneId)}/confirm-completion`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
  );
}
