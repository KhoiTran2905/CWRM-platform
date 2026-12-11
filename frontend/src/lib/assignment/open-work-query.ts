import { OPEN_WORK_STATES, type OpenWorkState } from "@/lib/task/contract";

export function openWorkQuery(
  params: Record<string, string | string[] | undefined>,
) {
  const raw = typeof params.page === "string" ? Number(params.page) : 1;
  const page = Number.isSafeInteger(raw) && raw > 0 ? raw : 1;
  const state =
    typeof params.state === "string" &&
    (OPEN_WORK_STATES as readonly string[]).includes(params.state)
      ? (params.state as OpenWorkState)
      : undefined;
  return { page, state };
}
export function openWorkHref(page: number, state?: OpenWorkState) {
  const query = new URLSearchParams({ page: String(page) });
  if (state) query.set("state", state);
  return `/open-work?${query}`;
}
