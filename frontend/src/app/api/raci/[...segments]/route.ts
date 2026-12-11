import { accessToken } from "@/lib/auth/server";
import { sameOrigin, forbiddenOrigin } from "@/lib/auth/route-utils";
import { taskBackendRequest } from "@/lib/task/backend";
import { TaskApiError } from "@/lib/task/errors";
import { taskFailureResponse, taskJson, readJsonObject } from "@/lib/task/route-helpers";
import { validatePage } from "@/lib/assignment/pagination";
import { raciPayload, RACI_ACTIONS, uuid } from "@/lib/raci/validation";
import type { RaciAction } from "@/lib/raci/contract";
type Context={params:Promise<{segments:string[]}>};
async function token(){const t=await accessToken();if(!t)throw new TaskApiError(401,"UNAUTHENTICATED","Vui lòng đăng nhập lại.");return t;}
async function route(context:Context){const {segments}=await context.params;if(segments.length!==2||!uuid(segments[1]))throw new TaskApiError(400,"VALIDATION_ERROR","Mã đối tượng không hợp lệ.");return segments;}
export async function GET(req:Request,context:Context){try{
 const [kind,id]=await route(context);if(!["task","checklists"].includes(kind))throw new TaskApiError(404,"NOT_FOUND","Không tìm thấy dữ liệu.");
 const query=new URL(req.url).searchParams;for(const key of query.keys())if(!["page","pageSize"].includes(key)||query.getAll(key).length!==1)throw new TaskApiError(400,"VALIDATION_ERROR","Phân trang không hợp lệ.");
 const data=await taskBackendRequest<unknown>(`/tasks/${id}/${kind==="task"?"raci":`checklists?${query}`}`,{token:await token()});return taskJson(kind==="task"?data:validatePage(data));
 }catch(e){return taskFailureResponse(e);}}
export async function POST(req:Request,context:Context){if(!sameOrigin(req))return forbiddenOrigin();try{
 const [raw,id]=await route(context);if(!RACI_ACTIONS.includes(raw as RaciAction))throw new TaskApiError(404,"NOT_FOUND","Không tìm thấy thao tác.");const action=raw as RaciAction;
 const body=raciPayload(action,await readJsonObject(req));
 const paths:Record<RaciAction,[string,"POST"|"PUT"|"PATCH"|"DELETE"]>={start:[`/tasks/${id}/start`,"POST"],"submit-review":[`/tasks/${id}/submit-review`,"POST"],approve:[`/tasks/${id}/approve`,"POST"],return:[`/tasks/${id}/return`,"POST"],contacts:[`/tasks/${id}/raci/contacts`,"PUT"],accountable:[`/tasks/${id}/accountable`,"POST"],"checklist-create":[`/assignments/${id}/checklist-items`,"POST"],"checklist-update":[`/checklist-items/${id}`,"PATCH"],"checklist-delete":[`/checklist-items/${id}`,"DELETE"],confirm:[`/assignments/${id}/confirm`,"POST"],unconfirm:[`/assignments/${id}/unconfirm`,"POST"]};
 const [path,method]=paths[action];const data=await taskBackendRequest<unknown>(path,{method,body,token:await token()});
 if(action==="checklist-delete")return new Response(null,{status:204,headers:{"Cache-Control":"no-store"}});
 return taskJson(data,action==="checklist-create"?201:200);
 }catch(e){return taskFailureResponse(e);}}
