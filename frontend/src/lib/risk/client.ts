import { readTaskResponse } from "@/lib/task/errors";
import { validatePage } from "@/lib/assignment/pagination";
import { alert, chatPayload, chatTurn, currentRisk, managerDashboard, myWorkDashboard, snapshot, threadView } from "./validation";
const base = "/api/risk";
async function request(path: string, init?: RequestInit): Promise<unknown> { const r = await fetch(base + path, { cache: "no-store", ...init }); if (r.status === 204 && r.ok) return undefined; return readTaskResponse(r); }
const json = (body: unknown): RequestInit => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
export async function loadRisk(id: string) { return currentRisk(await request(`/current/${id}`), id); }
export async function loadHistory(id: string, page: number) { const p = validatePage(await request(`/history/${id}?page=${page}&pageSize=5`), page, 5); return { ...p, items: p.items.map(v => snapshot(v, id)) }; }
export async function evaluateRisk(id: string) { await request(`/evaluate/${id}`, json({})); }
export async function loadThread(id: string) { return threadView(await request(`/thread/${id}`)); }
export async function sendChat(id: string, body: unknown) { return chatTurn(await request(`/message/${id}`, json(chatPayload(body)))); }
export async function deleteThread(id: string) { await request(`/thread/${id}`, { method: "DELETE" }); }
export async function loadAlerts(workspaceId: string, page: number) { const p = validatePage(await request(`/alerts/${workspaceId}?page=${page}&pageSize=10`), page, 10); return { ...p, items: p.items.map(alert) }; }
export async function markAlertRead(id: string) { await request(`/read/${id}`, json({})); }
export async function loadManagerDashboard(workspaceId: string, page: number) { return managerDashboard(await request(`/dashboard-manager/${workspaceId}?page=${page}&pageSize=10`), page, 10); }
export async function loadMyWorkDashboard(workspaceId: string, page: number) { return myWorkDashboard(await request(`/dashboard-my-work/${workspaceId}?page=${page}&pageSize=10`), page, 10); }
