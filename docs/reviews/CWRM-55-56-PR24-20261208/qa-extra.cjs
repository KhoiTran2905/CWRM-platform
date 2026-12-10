// Creates test fixtures: run only against the dedicated QA database.
if (!process.env.CWRM_QA_PASSWORD) throw new Error('Set CWRM_QA_PASSWORD for the isolated QA seed accounts.');
const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const {chromium}=require(process.env.CWRM_PLAYWRIGHT_MODULE || 'playwright');
const API='http://127.0.0.1:4101/api/v1',BASE='http://localhost:3161',WS='44444444-4444-4444-8444-444444444444',TEAM='55555555-5555-4555-8555-555555555555';
const M='11111111-1111-4111-8111-111111111111',C='22222222-2222-4222-8222-222222222222',D='33333333-3333-4333-8333-333333333333';
let browser;const results=[];function check(name,pass,details){results.push({name,pass,details});console.log(JSON.stringify(results.at(-1)));if(!pass)throw Error(name);}
async function auth(email){return (await fetch(API+'/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password:process.env.CWRM_QA_PASSWORD})})).json();}
async function good(s,url,method='GET',body){const r=await fetch(API+url,{method,headers:{Authorization:'Bearer '+s.accessToken,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});const data=await r.json();if(!r.ok)throw Error(url+' '+r.status+' '+JSON.stringify(data));return data;}
async function context(s){const c=await browser.newContext({viewport:{width:1440,height:1000}});await c.addCookies([{name:'cwrm_access',value:s.accessToken,url:BASE,httpOnly:true,sameSite:'Lax'},{name:'cwrm_workspace',value:WS,url:BASE,httpOnly:true,sameSite:'Lax'}]);return c;}
async function main(){
 const manager=await auth('manager@example.com'),member=await auth('content@example.com'),designer=await auth('designer@example.com');
 const t=await good(manager,'/tasks','POST',{teamId:TEAM,title:'Rà soát tài liệu bàn giao · '+String(Date.now()).slice(-5),accountableUserId:M,deadlineAt:'2030-01-01T10:15:37.123Z',deadlineType:'FLEXIBLE',priority:'MEDIUM',assignmentMode:'DIRECT',requiredPeople:2,requiredRoleIds:[],requiredSkillIds:[]});
 const aa=await good(manager,'/tasks/'+t.id+'/direct-assignments','POST',{userIds:[C,D],expectedVersion:t.version});
 for(const a of aa)await good(a.userId===C?member:designer,'/assignments/'+a.id+'/respond','POST',{response:'ACCEPTED',expectedVersion:a.version});
 const a=(await good(member,'/tasks/'+t.id+'/assignments')).items.find(a=>a.userId===C);
 const w=await good(member,'/assignments/'+a.id+'/withdrawal-requests','POST',{expectedVersion:a.version,reason:'Điều chỉnh lịch bàn giao'});
 browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 const mc=await context(manager),cc=await context(member),p=await mc.newPage();
 await p.goto(BASE+'/tasks/'+t.id,{waitUntil:'networkidle'});const panel=p.locator('section.withdrawal-panel');await panel.getByRole('button',{name:'Từ chối xin rút',exact:true}).click();await panel.getByRole('textbox').fill('Phản hồi từ tab cũ');
 await good(manager,'/withdrawal-requests/'+w.id+'/reject','POST',{expectedVersion:w.version,decisionReason:'Quyết định từ tab khác'});
 const response=p.waitForResponse(r=>r.url().includes('/api/withdrawals/reject/')&&r.request().method()==='POST');await panel.getByRole('button',{name:'Xác nhận',exact:true}).click();const stale=await response;
 await panel.getByRole('alert').waitFor();check('Stale decision UI shows conflict and does not overwrite',stale.status()===409&&(await panel.getByRole('alert').innerText()).includes('Dữ liệu đã được thay đổi'));
 const current=(await good(manager,'/workspaces/'+WS+'/withdrawal-requests?taskId='+t.id)).items.find(x=>x.id===w.id);check('Other tab decision preserved',current.version===2&&current.decisionReason==='Quyết định từ tab khác');
 const u=await cc.newPage();await u.route('**/api/tasks/'+t.id+'/assignments?*',r=>r.fulfill({status:403,contentType:'application/json',body:JSON.stringify({error:{code:'FORBIDDEN',message:'Bạn không có quyền thực hiện thao tác này.',details:{}}})}));
 await u.goto(BASE+'/tasks/'+t.id,{waitUntil:'networkidle'});const up=u.locator('section.withdrawal-panel');await up.getByRole('alert').waitFor();check('Member list load error is visible and mutation disabled',await up.getByRole('button',{name:'Xin rút khỏi công việc',exact:true}).count()===0&&await up.getByRole('alert').isVisible());
 const query='/tasks?workspaceId='+WS+'&assignmentMode=OPEN_WORK&openWorkState=CLOSED&pageSize=20&page=';
 let first=await good(manager,query+'1');
 if(first.total>20){
   await p.goto(BASE+'/open-work?state=CLOSED&page=1',{waitUntil:'networkidle'});const ids1=await p.locator('article.opportunity-card h2 a').evaluateAll(es=>es.map(e=>e.getAttribute('href')));
   await p.getByRole('link',{name:'Trang sau',exact:true}).click();await p.waitForLoadState('networkidle');const second=await good(manager,query+'2');const ids2=await p.locator('article.opportunity-card h2 a').evaluateAll(es=>es.map(e=>e.getAttribute('href')));
   check('Filtered pagination keeps state and matches complete server pages',p.url().includes('state=CLOSED')&&ids1.length===first.items.length&&ids2.length===second.items.length&&first.items.every(t=>ids1.includes('/tasks/'+t.id))&&second.items.every(t=>ids2.includes('/tasks/'+t.id)));
 }else {await p.goto(BASE+'/open-work?state=CLOSED&page=1',{waitUntil:'networkidle'});check('Filtered pagination metadata matches server',first.items.length===first.total,{note:'CLOSED data does not exceed one page'});}
 const before=p.url();await p.getByRole('combobox').selectOption('NOT_OPENED');await p.getByRole('button',{name:'Áp dụng',exact:true}).click();await p.waitForLoadState('networkidle');check('Changing state resets page',!p.url().includes('page=2')&&p.url().includes('state=NOT_OPENED'),{before,after:p.url()});
 await p.goto(BASE+'/open-work?state=TEMPORARILY_FULL&page=999999',{waitUntil:'networkidle'});check('Out-of-range redirect preserves filter',!p.url().includes('999999')&&p.url().includes('state=TEMPORARILY_FULL'));
 await p.setViewportSize({width:390,height:844});await p.screenshot({path:path.join(__dirname,'open-work-mobile-filter.png'),fullPage:true});
 const done=JSON.parse(fs.readFileSync(path.join(__dirname,'results.json'))),ids=done.tasks;
 const sql=`SELECT json_build_object('ended', (SELECT json_agg(json_build_object('status',status,'endedReason',ended_reason,'endedAt',ended_at)) FROM assignments WHERE task_id IN (${ids.map(id=>"'"+id+"'::uuid").join(',')}) AND ended_at IS NOT NULL), 'auditCount',(SELECT count(*) FROM audit_logs WHERE object_id IN (SELECT id FROM assignments WHERE task_id IN (${ids.map(id=>"'"+id+"'::uuid").join(',')})) OR object_id IN (SELECT w.id FROM withdrawal_requests w JOIN assignments a ON a.id=w.assignment_id WHERE a.task_id IN (${ids.map(id=>"'"+id+"'::uuid").join(',')}))));`;
 const db=spawnSync('docker',['exec','cwrm-qa-pr23-db','psql','-U','cwrm_qa23','-d','cwrm_qa_pr23','-At','-c',sql],{encoding:'utf8',windowsHide:true});if(db.status!==0)throw Error('QA DB proof query failed');const proof=JSON.parse(db.stdout.trim());fs.writeFileSync(path.join(__dirname,'db-proof.json'),JSON.stringify(proof,null,2));check('PostgreSQL persists ended history and audit',proof.auditCount>0&&proof.ended.some(x=>x.endedReason==='WITHDRAWN')&&proof.ended.some(x=>x.endedReason==='REPLACED'));
}
main().catch(e=>{results.push({name:'Extra harness completed',pass:false,details:e.message});console.error(e.stack);process.exitCode=1;}).finally(async()=>{if(browser)await browser.close();fs.writeFileSync(path.join(__dirname,'extra-results.json'),JSON.stringify(results,null,2));});
