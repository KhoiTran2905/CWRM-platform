import { readTaskResponse, TaskApiError } from "@/lib/task/errors";
import { collectComplete } from "@/lib/assignment/pagination";
import { raciPayload, uuid } from "./validation";
import type { ChecklistGroup, RaciAction, RaciView } from "./contract";
export async function getRaci(id:string):Promise<RaciView>{const data=await readTaskResponse<RaciView>(await fetch(`/api/raci/task/${id}`,{cache:"no-store"}));if(!data||!uuid(data.accountableUserId)||[data.responsibleUserIds,data.consultantUserIds,data.informedUserIds].some(a=>!Array.isArray(a)||a.some(v=>!uuid(v))))throw new TaskApiError(502,"INVALID_API_RESPONSE","Dữ liệu trách nhiệm không hợp lệ.");return data;}
export async function getChecklists(id:string):Promise<ChecklistGroup[]>{
 const result=await collectComplete<ChecklistGroup>(async(page,pageSize)=>readTaskResponse(await fetch(`/api/raci/checklists/${id}?page=${page}&pageSize=${pageSize}`,{cache:"no-store"})));
 const seen=new Set<string>();for(const g of result.items){if(!uuid(g.assignmentId)||seen.has(g.assignmentId)||!uuid(g.userId)||!Array.isArray(g.items)||g.items.some(x=>!uuid(x.id)||x.assignmentId!==g.assignmentId||!Number.isSafeInteger(x.version)||x.version<1||typeof x.isDone!=="boolean"||typeof x.title!=="string"))throw new TaskApiError(502,"INVALID_API_RESPONSE","Danh sách phần việc chưa đầy đủ hoặc không hợp lệ.");seen.add(g.assignmentId);}return result.items;
}
export async function raciMutation<T=unknown>(action:RaciAction,id:string,value:unknown):Promise<T>{if(!uuid(id))throw new TaskApiError(400,"VALIDATION_ERROR","Mã đối tượng không hợp lệ.");const body=raciPayload(action,value);const response=await fetch(`/api/raci/${action}/${id}`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});if(response.status===204)return undefined as T;return readTaskResponse<T>(response);}
