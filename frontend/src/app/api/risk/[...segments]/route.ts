import { accessToken } from "@/lib/auth/server";
import { sameOrigin, forbiddenOrigin } from "@/lib/auth/route-utils";
import { taskBackendRequest } from "@/lib/task/backend";
import { TaskApiError } from "@/lib/task/errors";
import { taskFailureResponse, taskJson, readJsonObject } from "@/lib/task/route-helpers";
import { validatePage } from "@/lib/assignment/pagination";
import { alert, chatPayload, chatTurn, currentRisk, managerDashboard, myWorkDashboard, snapshot, threadView, uuid } from "@/lib/risk/validation";
type Context = { params: Promise<{ segments: string[] }> };
async function credentials() { const token = await accessToken(); if (!token) throw new TaskApiError(401, "UNAUTHENTICATED", "Vui lòng đăng nhập lại."); return token; }
async function route(context: Context) { const { segments } = await context.params; if (segments.length !== 2 || !uuid(segments[1])) throw new TaskApiError(400, "VALIDATION_ERROR", "Mã đối tượng không hợp lệ."); return segments; }
function query(request: Request) { const q = new URL(request.url).searchParams; for (const k of q.keys()) if (!["page", "pageSize"].includes(k) || q.getAll(k).length !== 1) throw new TaskApiError(400, "VALIDATION_ERROR", "Phân trang không hợp lệ."); for (const k of ["page", "pageSize"]) { const v = q.get(k); if (v !== null && (!/^[1-9]\d*$/.test(v) || !Number.isSafeInteger(Number(v)) || (k === "pageSize" && Number(v) > 100))) throw new TaskApiError(400, "VALIDATION_ERROR", "Phân trang không hợp lệ."); } return q.toString(); }
function failure(e: unknown) { const safe = e instanceof TaskApiError && [401, 403, 404, 409].includes(e.status) ? new TaskApiError(e.status, e.code, "Không thể truy cập dữ liệu hiện tại. Vui lòng tải lại.") : e; const response = taskFailureResponse(safe); response.headers.set("Cache-Control", "no-store"); return response; }
export async function GET(request: Request, context: Context) { try {
 const [kind, id] = await route(context); const token = await credentials(); const q = query(request);
 if (kind === "current") return taskJson(currentRisk(await taskBackendRequest(`/tasks/${id}/risk-snapshots/current`, { token }), id));
 if (kind === "thread") return taskJson(threadView(await taskBackendRequest(`/tasks/${id}/ai-thread`, { token })));
 if (kind === "dashboard-manager") return taskJson(managerDashboard(await taskBackendRequest(`/dashboard/manager?workspaceId=${id}&${q}`, { token })));
 if (kind === "dashboard-my-work") { const sp = new URL(request.url).searchParams; const p = sp.get("page") ?? "1"; const ps = sp.get("pageSize") ?? "10"; return taskJson(myWorkDashboard(await taskBackendRequest(`/dashboard/my-work?workspaceId=${id}&myTasksPage=${p}&myTasksPageSize=${ps}`, { token }))); }
 if (!["history", "alerts"].includes(kind)) throw new TaskApiError(404, "NOT_FOUND", "Không tìm thấy dữ liệu.");
 const path = kind === "history" ? `/tasks/${id}/risk-snapshots?${q}` : `/alerts?workspaceId=${id}&${q}`;
 const p = validatePage(await taskBackendRequest(path, { token })); return taskJson({ ...p, items: p.items.map(v => kind === "history" ? snapshot(v, id) : alert(v)) });
 } catch(e) { return failure(e); } }
export async function POST(request: Request, context: Context) { if (!sameOrigin(request)) return forbiddenOrigin(); try {
 const [kind, id] = await route(context); const token = await credentials(); const body = await readJsonObject(request);
 if (kind === "message") return taskJson(chatTurn(await taskBackendRequest(`/tasks/${id}/ai-thread/messages`, { method: "POST", token, body: chatPayload(body) })));
 if (!body || Object.keys(body).length) throw new TaskApiError(400, "VALIDATION_ERROR", "Thao tác này không nhận dữ liệu bổ sung.");
 if (kind === "evaluate") { await taskBackendRequest(`/tasks/${id}/risk-snapshots`, { method: "POST", token, body: {} }); return taskJson({ requested: true }); }
 if (kind === "read") { await taskBackendRequest(`/alerts/${id}/read`, { method: "POST", token, body: {} }); return taskJson({ read: true }); }
 throw new TaskApiError(404, "NOT_FOUND", "Không tìm thấy thao tác.");
 } catch(e) { return failure(e); } }
export async function DELETE(request: Request, context: Context) { if (!sameOrigin(request)) return forbiddenOrigin(); try { const [kind, id] = await route(context); if (kind !== "thread") throw new TaskApiError(404, "NOT_FOUND", "Không tìm thấy hội thoại."); await taskBackendRequest(`/tasks/${id}/ai-thread`, { method: "DELETE", token: await credentials() }); return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } }); } catch(e) { return failure(e); } }
