"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { getTask } from "@/lib/task/client";
import type { Task } from "@/lib/task/contract";
import { listTaskAssignments, toAssignmentErrorInfo, type Assignment } from "@/lib/assignment";
import { collectComplete } from "@/lib/assignment/pagination";
import { getRaci, getChecklists, raciMutation } from "@/lib/raci/client";
import type { ChecklistGroup, RaciView, RaciAction } from "@/lib/raci/contract";
type Snapshot={task:Task;raci:RaciView;groups:ChecklistGroup[];assignments:Assignment[]};
type Form="submit-review"|"return"|"contacts"|"accountable"|null;
export function RaciPanel({taskId,currentUserId,members,managers,catalogReady}:{catalogReady:boolean;taskId:string;currentUserId:string;members:Array<{userId:string;displayName:string}>;managers:Array<{userId:string;displayName:string}>}){
 const router=useRouter();const [data,setData]=useState<Snapshot|null>(null);const [error,setError]=useState<string|null>(null);const [notice,setNotice]=useState<string|null>(null);const [busy,setBusy]=useState(false);const [form,setForm]=useState<Form>(null);
 const [title,setTitle]=useState("");const [editItem,setEditItem]=useState<{id:string;title:string;version:number}|null>(null);
 const [reason,setReason]=useState("");const [progress,setProgress]=useState("");const [reworkIds,setReworkIds]=useState<string[]>([]);const [resultText,setResultText]=useState("");const [resultUrl,setResultUrl]=useState("");const [newA,setNewA]=useState("");const [consultants,setConsultants]=useState<string[]>([]);const [informed,setInformed]=useState<string[]>([]);
  const lock=useRef(false),seq=useRef(0),reloadRef=useRef<() => Promise<void>>(async()=>{});
  const fetchData=useCallback(async()=>{const [task,raci,groups,assignments]=await Promise.all([getTask(taskId),getRaci(taskId),getChecklists(taskId),collectComplete<Assignment>((page,pageSize)=>listTaskAssignments(taskId,{page,pageSize}))]);return {task,raci,groups,assignments:assignments.items};},[taskId]);
 useEffect(()=>{const key=++seq.current;fetchData().then(d=>{if(seq.current!==key)return;setData(d);setConsultants(d.raci.consultantUserIds);setInformed(d.raci.informedUserIds);}).catch(e=>{if(seq.current!==key)return;setData(null);setError(toAssignmentErrorInfo(e).message);});return()=>{seq.current+=1;};},[fetchData]);
  async function reload(){const key=++seq.current;try{const d=await fetchData();if(key!==seq.current)return;setData(d);setConsultants(d.raci.consultantUserIds);setInformed(d.raci.informedUserIds);setForm(null);setEditItem(null);}catch(e){if(key!==seq.current)return;setData(null);setForm(null);setEditItem(null);setError(toAssignmentErrorInfo(e).message);}}
  useEffect(()=>{reloadRef.current=reload;});
  useEffect(()=>{const handler=()=>{void reloadRef.current();};window.addEventListener("cwrm:execution-changed",handler);return()=>window.removeEventListener("cwrm:execution-changed",handler);},[]);
 async function run(action:RaciAction,id:string,body:unknown,success:string){if(lock.current)return;lock.current=true;setBusy(true);setError(null);setNotice(null);try{const response=await raciMutation<{warnings?:Array<{incompleteItemCount?:number}>}>(action,id,body);const incomplete=response?.warnings?.[0]?.incompleteItemCount;setNotice(incomplete?`${success} Còn ${incomplete} mục chưa hoàn thành.`:success);setTitle("");await reload();window.dispatchEvent(new Event("cwrm:assignments-changed"));router.refresh();}catch(e){const info=toAssignmentErrorInfo(e);setError(({PROGRESS_NOT_COMPLETE:"Tiến độ phải đạt 100% trước khi gửi nghiệm thu.",RESPONSIBLE_CONFIRMATION_MISSING:"Mọi người thực hiện cần xác nhận phần việc trước khi gửi nghiệm thu.",OPEN_BLOCKERS_EXIST:"Cần giải quyết các trở ngại đang mở trước khi gửi nghiệm thu."} as Record<string,string>)[info.code]??info.message);if([401,403,404].includes(info.status)){seq.current+=1;setData(null);setForm(null);setEditItem(null);router.refresh();}else if(info.status===409){await reload();}}finally{lock.current=false;setBusy(false);}}
 function open(next:Form){setForm(next);setError(null);setReason("");setProgress("");setReworkIds([]);setResultText("");setResultUrl("");setNewA("");}
 function toggle(id:string,values:string[],set:(a:string[])=>void){set(values.includes(id)?values.filter(v=>v!==id):[...values,id]);}
 const actions:readonly string[]=data?.task.availableActions??[];
 const names=new Map(members.map(m=>[m.userId,m.displayName]));
 function submitForm(e:React.FormEvent){e.preventDefault();if(!data||!form)return;
  const version={expectedVersion:data.task.version};
  if(form==="submit-review")void run(form,taskId,{...version,...(resultText.trim()?{resultText}:{}),...(resultUrl.trim()?{resultUrl}:{})},"Đã gửi công việc để nghiệm thu.");
  if(form==="contacts")void run(form,taskId,{...version,consultantUserIds:consultants,informedUserIds:informed},"Đã cập nhật người tham vấn và người nhận thông tin.");
  if(form==="accountable")void run(form,taskId,{...version,newAccountableUserId:newA,reason},"Đã chuyển người phê duyệt.");
  if(form==="return"){
   if(!/^\d+$/.test(progress.trim())||Number(progress)>99||reworkIds.length===0||reworkIds.some(id=>!data.groups.some(g=>g.assignmentId===id))){setError("Nhập tiến độ nguyên 0–99 và chọn người cần làm lại còn hiệu lực.");return;}
   void run(form,taskId,{...version,reason,progress:Number(progress),reworkAssignmentIds:reworkIds},"Đã trả lại công việc cho các thành viên được chọn.");
  }
 }
 if(!data)return <section className="panel raci-panel" aria-labelledby="raci-heading"><h2 id="raci-heading">Trách nhiệm và phần việc</h2>{error?<div role="alert"><p>{error}</p><button className="button button-secondary" onClick={()=>{setError(null);void reload();}}>Thử lại</button></div>:<p role="status">Đang tải trách nhiệm và phần việc…</p>}</section>;
 return <section className="panel raci-panel" aria-labelledby="raci-heading">
  <style jsx>{`.raci-panel{min-width:0;margin-bottom:20px}.raci-group{border:1px solid var(--border);padding:14px;border-radius:8px;margin-top:12px;min-width:0}.raci-item,.raci-buttons{display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin-top:10px}.raci-item label{flex:1;min-width:0;overflow-wrap:anywhere}.raci-form{display:grid;gap:12px;margin-top:16px;padding-top:16px;border-top:1px solid var(--border)}.raci-form input,.raci-form textarea{max-width:100%}.raci-caption{font-size:13px;color:var(--muted)}@media(max-width:640px){.raci-buttons .button{flex:1 1 auto}.raci-item{align-items:flex-start}}`}</style>
  <div className="section-header"><div><p className="eyebrow">TRÁCH NHIỆM VÀ NGHIỆM THU</p><h2 id="raci-heading">Trách nhiệm và phần việc</h2></div><button className="button button-secondary" disabled={busy} onClick={()=>{setError(null);void reload();}}>Tải lại phần việc</button></div>
  {error&&<div className="task-alert task-alert-error" role="alert">{error}</div>}{notice&&<div className="task-alert task-alert-success" role="status">{notice}</div>}
  <p>Người phê duyệt: <strong>{data.task.accountableUser.displayName}</strong> · {data.groups.length} người thực hiện · Tiến độ {data.task.progress}%</p>
  <p className="raci-caption">Tham vấn: {data.raci.consultantUserIds.map(id=>names.get(id)).filter(Boolean).join(", ")||`${data.raci.consultantUserIds.length} người`} · Nhận thông tin: {data.raci.informedUserIds.map(id=>names.get(id)).filter(Boolean).join(", ")||`${data.raci.informedUserIds.length} người`}. Vai trò tham vấn/nhận thông tin không cấp thêm quyền hệ thống.</p>
  <div className="raci-buttons">
   {actions.includes("START")&&<button className="button button-primary" disabled={busy} onClick={()=>void run("start",taskId,{expectedVersion:data.task.version},"Đã bắt đầu công việc.")}>Bắt đầu công việc</button>}
   {actions.includes("SUBMIT_REVIEW")&&<button className="button button-primary" disabled={busy} onClick={()=>open("submit-review")}>Gửi nghiệm thu</button>}
   {actions.includes("APPROVE")&&<button className="button button-primary" disabled={busy} onClick={()=>void run("approve",taskId,{expectedVersion:data.task.version},"Đã phê duyệt hoàn thành.")}>Phê duyệt hoàn thành</button>}
   {actions.includes("RETURN")&&<button className="button button-secondary" disabled={busy} onClick={()=>open("return")}>Trả lại để làm lại</button>}
   {actions.includes("UPDATE_RACI_CONTACTS")&&<button className="button button-secondary" disabled={busy||!catalogReady} onClick={()=>open("contacts")}>Sửa người tham vấn/nhận thông tin</button>}
   {actions.includes("TRANSFER_ACCOUNTABILITY")&&<button className="button button-secondary" disabled={busy||!catalogReady||!managers.some(m=>m.userId!==data.task.accountableUserId)} onClick={()=>open("accountable")}>Chuyển người phê duyệt</button>}
  </div>
  {data.groups.length===0&&<p className="raci-caption">Chưa có người thực hiện đã nhận việc.</p>}
  {data.groups.map(g=>{const owner=g.userId===currentUserId;const assignment=data.assignments.find(a=>a.id===g.assignmentId&&!a.endedAt&&a.status==="ACCEPTED");const editable=owner&&actions.includes("EDIT_CHECKLIST")&&Boolean(assignment);return <article className="raci-group" key={g.assignmentId}>
   <h3>{g.displayName}</h3><p className="raci-caption">{g.taskRoleName??"Chưa gán vai trò chuyên môn"} · {g.confirmedAt?"Đã xác nhận phần việc":"Chưa xác nhận phần việc"}</p>
   {g.items.length===0&&<p className="raci-caption">Chưa có mục cần thực hiện.</p>}
   {g.items.map(item=><div className="raci-item" key={item.id}>
    <label><input type="checkbox" aria-label={`Hoàn thành: ${item.title}`} checked={item.isDone} disabled={busy||!editable} onChange={e=>void run("checklist-update",item.id,{expectedVersion:item.version,isDone:e.target.checked},"Đã cập nhật mục cần thực hiện.")}/>{" "}{item.title}</label>
    {editable&&<><button className="button button-secondary" disabled={busy} onClick={()=>setEditItem({id:item.id,title:item.title,version:item.version})}>Sửa mục</button><button className="button button-secondary" disabled={busy} onClick={()=>void run("checklist-delete",item.id,{expectedVersion:item.version},"Đã xóa mục cần thực hiện.")}>Xóa mục</button></>}
    {editItem?.id===item.id&&<form className="raci-item" onSubmit={e=>{e.preventDefault();void run("checklist-update",item.id,{expectedVersion:editItem.version,title:editItem.title},"Đã đổi tên mục cần thực hiện.");}}><label className="field">Tên mục mới<input required value={editItem.title} disabled={busy} onChange={e=>setEditItem({...editItem,title:e.target.value})}/></label><button className="button button-primary" disabled={busy}>Lưu tên mục</button></form>}
   </div>)}
   {editable&&<form className="raci-item" onSubmit={e=>{e.preventDefault();void run("checklist-create",g.assignmentId,{title},"Đã thêm mục cần thực hiện.");}}><label className="field">Mục cần thực hiện mới<input required value={title} disabled={busy} onChange={e=>setTitle(e.target.value)}/></label><button className="button button-secondary" disabled={busy||!title.trim()}>Thêm mục</button></form>}
   {owner&&assignment&&<div className="raci-buttons">{actions.includes("CONFIRM_ASSIGNMENT")&&<button className="button button-primary" disabled={busy} onClick={()=>void run("confirm",g.assignmentId,{expectedVersion:assignment.version},"Đã xác nhận phần việc.")}>Xác nhận phần việc</button>}{actions.includes("UNCONFIRM_ASSIGNMENT")&&<button className="button button-secondary" disabled={busy} onClick={()=>void run("unconfirm",g.assignmentId,{expectedVersion:assignment.version},"Đã hủy xác nhận phần việc.")}>Hủy xác nhận</button>}</div>}
  </article>})}
  {form&&<form className="raci-form" onSubmit={submitForm}>
   {form==="submit-review"&&<><label className="field">Kết quả thực hiện (không bắt buộc)<textarea value={resultText} disabled={busy} onChange={e=>setResultText(e.target.value)}/></label><label className="field">Đường dẫn kết quả (không bắt buộc)<input type="url" value={resultUrl} disabled={busy} onChange={e=>setResultUrl(e.target.value)}/></label></>}
   {form==="contacts"&&members.map(m=><div key={m.userId} className="raci-item"><strong>{m.displayName}</strong><label><input type="checkbox" checked={consultants.includes(m.userId)} disabled={busy} onChange={()=>toggle(m.userId,consultants,setConsultants)}/> Tham vấn</label><label><input type="checkbox" checked={informed.includes(m.userId)} disabled={busy} onChange={()=>toggle(m.userId,informed,setInformed)}/> Nhận thông tin</label></div>)}
   {form==="accountable"&&<label className="field">Người phê duyệt mới<select aria-label="Người phê duyệt mới" required value={newA} disabled={busy||managers.length===0} onChange={e=>setNewA(e.target.value)}><option value="">Chọn quản lý trong Team</option>{managers.filter(m=>m.userId!==data.task.accountableUserId).map(m=><option key={m.userId} value={m.userId}>{m.displayName}</option>)}</select></label>}
   {(form==="return"||form==="accountable")&&<label className="field">Lý do (bắt buộc)<textarea required value={reason} disabled={busy} onChange={e=>setReason(e.target.value)}/></label>}
   {form==="return"&&<><label className="field">Tiến độ khi trả lại (0–99)<input aria-label="Tiến độ khi trả lại" type="number" min={0} max={99} step={1} required value={progress} disabled={busy} onChange={e=>setProgress(e.target.value)}/></label><fieldset><legend>Chọn người cần làm lại</legend>{data.groups.map(g=><label key={g.assignmentId} className="raci-item"><input type="checkbox" checked={reworkIds.includes(g.assignmentId)} disabled={busy} onChange={()=>toggle(g.assignmentId,reworkIds,setReworkIds)}/>{g.displayName}</label>)}</fieldset></>}
   <div className="raci-buttons"><button className="button button-primary" disabled={busy}>{busy?"Đang lưu…":"Lưu phần việc"}</button><button type="button" className="button button-secondary" disabled={busy} onClick={()=>setForm(null)}>Đóng</button></div>
  </form>}
 </section>;
}
