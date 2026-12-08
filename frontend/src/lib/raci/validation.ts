import { TaskApiError } from "@/lib/task/errors";
import type { RaciAction } from "./contract";
export const RACI_ACTIONS: RaciAction[] = ["start","submit-review","approve","return","contacts","accountable","checklist-create","checklist-update","checklist-delete","confirm","unconfirm"];
export const uuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export function raciPayload(action: RaciAction, value: unknown): Record<string, unknown> {
 const invalid = (): never => { throw new TaskApiError(400,"VALIDATION_ERROR","Kiểm tra phiên bản và các trường đã nhập."); };
 if (!value || typeof value !== "object" || Array.isArray(value)) return invalid();
 const b=value as Record<string,unknown>;
 const keys:Record<RaciAction,string[]>={start:["expectedVersion"],approve:["expectedVersion"],confirm:["expectedVersion"],unconfirm:["expectedVersion"],"checklist-delete":["expectedVersion"],"checklist-create":["title","position"],"checklist-update":["title","isDone","position","expectedVersion"],contacts:["expectedVersion","consultantUserIds","informedUserIds"],accountable:["expectedVersion","newAccountableUserId","reason"],"submit-review":["expectedVersion","resultText","resultUrl"],return:["expectedVersion","reason","progress","reworkAssignmentIds"]};
 if(Object.keys(b).some(k=>!keys[action].includes(k)))return invalid();
 const out:Record<string,unknown>={};
 if(action!=="checklist-create"){if(!Number.isSafeInteger(b.expectedVersion)||Number(b.expectedVersion)<1)return invalid();out.expectedVersion=b.expectedVersion;}
 const text=(key:string,max:number,required=false)=>{if(b[key]===undefined){if(required)invalid();return;}if(typeof b[key]!=="string")return invalid();const s=(b[key] as string).trim();if(!s||Array.from(s).length>max)return invalid();out[key]=s;};
 if(action==="checklist-create"||action==="checklist-update"){text("title",240,action==="checklist-create");if(b.position!==undefined){if(!Number.isSafeInteger(b.position)||Number(b.position)<0||Number(b.position)>2147483647)return invalid();out.position=b.position;}if(b.isDone!==undefined){if(typeof b.isDone!=="boolean")return invalid();out.isDone=b.isDone;}}
 if(action==="accountable"){if(!uuid(b.newAccountableUserId))return invalid();out.newAccountableUserId=b.newAccountableUserId;text("reason",10000,true);}
 if(action==="submit-review"){text("resultText",10000);text("resultUrl",2048);if(out.resultUrl!==undefined){try{const u=new URL(out.resultUrl as string);if(!["http:","https:"].includes(u.protocol))return invalid();}catch{return invalid();}}}
 const ids=(key:string,requiredNonempty=false)=>{const a=b[key];if(!Array.isArray(a)||a.some(id=>!uuid(id))||new Set(a).size!==a.length||(requiredNonempty&&a.length===0))return invalid();out[key]=a;};
 if(action==="contacts"){ids("consultantUserIds");ids("informedUserIds");}
 if(action==="return"){text("reason",10000,true);if(!Number.isSafeInteger(b.progress)||Number(b.progress)<0||Number(b.progress)>99)return invalid();out.progress=b.progress;ids("reworkAssignmentIds",true);}
 return out;
}
