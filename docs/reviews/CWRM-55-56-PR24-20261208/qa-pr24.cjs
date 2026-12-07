// Creates test fixtures: run only against the dedicated QA database.
if (!process.env.CWRM_QA_PASSWORD) throw new Error('Set CWRM_QA_PASSWORD for the isolated QA seed accounts.');
const fs=require('node:fs'),path=require('node:path');
const {chromium}=require(process.env.CWRM_PLAYWRIGHT_MODULE || 'playwright');
const API='http://127.0.0.1:4101/api/v1',BASE='http://localhost:3161';
const WS='44444444-4444-4444-8444-444444444444',TEAM='55555555-5555-4555-8555-555555555555';
const M='11111111-1111-4111-8111-111111111111',C='22222222-2222-4222-8222-222222222222',D='33333333-3333-4333-8333-333333333333';
const results=[],tasks=[];let browser;const stamp=String(Date.now()).slice(-5);
function check(name,pass,details){results.push({name,pass,details});console.log(JSON.stringify(results.at(-1)));if(!pass)throw Error(name);}
async function auth(email){const r=await fetch(API+'/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password:process.env.CWRM_QA_PASSWORD})});if(!r.ok)throw Error('login '+r.status);return r.json();}
async function api(s,url,method='GET',body){const r=await fetch(API+url,{method,headers:{Authorization:'Bearer '+s.accessToken,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,data:await r.json()};}
async function good(...args){const r=await api(...args);if(r.status>=300)throw Error(args[1]+' '+r.status+' '+JSON.stringify(r.data));return r.data;}
async function create(s,title,slots=1,mode='DIRECT'){const t=await good(s,'/tasks','POST',{teamId:TEAM,title:title+' · '+stamp,accountableUserId:M,deadlineAt:'2030-01-01T10:15:37.123Z',deadlineType:'FLEXIBLE',priority:'MEDIUM',assignmentMode:mode,requiredPeople:slots,requiredRoleIds:[],requiredSkillIds:[]});tasks.push(t.id);return t;}
async function assign(s,t,ids){const fresh=await good(s,'/tasks/'+t.id);return good(s,'/tasks/'+t.id+'/direct-assignments','POST',{userIds:ids,expectedVersion:fresh.version});}
async function accept(s,a){return good(s,'/assignments/'+a.id+'/respond','POST',{response:'ACCEPTED',expectedVersion:a.version});}
async function ctx(s){const c=await browser.newContext({viewport:{width:1440,height:1000}});await c.addCookies([{name:'cwrm_access',value:s.accessToken,url:BASE,httpOnly:true,sameSite:'Lax'},{name:'cwrm_workspace',value:WS,url:BASE,httpOnly:true,sameSite:'Lax'}]);return c;}
function panel(p){return p.locator('section.withdrawal-panel');}
async function visit(p,id){await p.goto(BASE+'/tasks/'+id,{waitUntil:'networkidle'});await panel(p).getByRole('button',{name:'Tải lại',exact:true}).waitFor();await p.waitForFunction(()=>!document.querySelector('.withdrawal-panel')?.innerText.includes('Đang tải yêu cầu'));}
async function mutation(p,part,fn){const wait=p.waitForResponse(r=>r.request().method()==='POST'&&r.url().includes('/api/withdrawals/'+part));await fn();const r=await wait;const data=await r.json();if(r.status()>=300)throw Error(part+' '+r.status()+' '+JSON.stringify(data));await p.waitForLoadState('networkidle');return data;}
async function confirm(p,part){return mutation(p,part,()=>panel(p).getByRole('button',{name:'Xác nhận',exact:true}).click());}
async function request(p,reason){await panel(p).getByRole('button',{name:'Xin rút khỏi công việc',exact:true}).click();await panel(p).getByRole('textbox').fill(reason);return confirm(p,'request');}
async function main(){
 const manager=await auth('manager@example.com'),content=await auth('content@example.com'),designer=await auth('designer@example.com');
 browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 const mc=await ctx(manager),cc=await ctx(content),dc=await ctx(designer),p=await mc.newPage(),u=await cc.newPage(),d=await dc.newPage();
 const t=await create(manager,'Biên tập kế hoạch truyền thông',2);const aa=await assign(manager,t,[C,D]);await accept(content,aa.find(a=>a.userId===C));await accept(designer,aa.find(a=>a.userId===D));
 const memberGet=[];u.on('request',r=>{if(r.method()==='GET'&&r.url().includes('/api/withdrawals/workspace/'))memberGet.push(r.url());});
 await visit(u,t.id);const w1=await request(u,'Xin bàn giao công việc');
 check('UI request preserves active R',w1.status==='PENDING'&&(await good(manager,'/tasks/'+t.id)).responsibleUsers.length===2);
 await panel(u).getByRole('button',{name:'Hủy yêu cầu xin rút',exact:true}).click();const cancelled=await confirm(u,'cancel');
 check('UI cancel in same session uses Withdrawal.version',cancelled.status==='CANCELLED'&&cancelled.version>w1.version);
 check('Stale request version rejected', (await api(content,'/withdrawal-requests/'+w1.id+'/cancel','POST',{expectedVersion:w1.version})).status===409);
 await visit(u,t.id);const w2=await request(u,'Cần điều chỉnh phân công');await visit(u,t.id);
 check('Member reload exposes API gap without using Manager list',await panel(u).getByText('Chưa tải được chi tiết yêu cầu để hủy.',{exact:false}).isVisible()&&memberGet.length===0);
 await visit(p,t.id);await panel(p).getByRole('button',{name:'Từ chối xin rút',exact:true}).click();
 await panel(p).getByRole('button',{name:'Xác nhận',exact:true}).click();
 check('Reject blank reason blocked by browser',await panel(p).getByRole('textbox').evaluate(e=>!e.checkValidity()));
 await panel(p).getByRole('textbox').fill('Cần hoàn tất bàn giao');const rejected=await confirm(p,'reject');
 check('UI Manager rejection retains both R',rejected.status==='REJECTED'&&(await good(manager,'/tasks/'+t.id)).responsibleUsers.length===2);
 await visit(u,t.id);const w3=await request(u,'Đã bàn giao đủ thông tin');await visit(p,t.id);
 const row=panel(p).locator('article').filter({hasText:'Đã bàn giao đủ thông tin'});await row.getByRole('button',{name:'Duyệt xin rút',exact:true}).click();await confirm(p,'approve');
 const after=await good(manager,'/tasks/'+t.id);check('UI approval ends only selected R',after.responsibleUsers.length===1&&!after.responsibleUsers.some(x=>x.userId===C));
 await p.screenshot({path:path.join(__dirname,'manager-withdrawal-history.png'),fullPage:true});
 const single=await create(manager,'Chuẩn bị tài liệu bàn giao');const [a]=await assign(manager,single,[C]);await accept(content,a);await visit(u,single.id);const last=await request(u,'Xin đổi người phụ trách');
 await visit(p,single.id);check('Last R approval hidden',await panel(p).getByRole('button',{name:'Duyệt xin rút',exact:true}).count()===0);
 const denied=await api(manager,'/withdrawal-requests/'+last.id+'/approve','POST',{expectedVersion:last.version});
 check('API refuses last R withdrawal and preserves pending',denied.status===422&&denied.data.error.code==='RESPONSIBILITY_REQUIRED'&&(await good(manager,'/workspaces/'+WS+'/withdrawal-requests?taskId='+single.id)).items[0].status==='PENDING');
 await panel(p).getByRole('button',{name:'Chọn người thay thế',exact:true}).click();await panel(p).getByLabel('Người thay thế',{exact:true}).selectOption(D);await panel(p).getByRole('textbox').fill('Thay người phụ trách kế hoạch');const replacement=await confirm(p,'replacement');
 const waiting=await good(manager,'/tasks/'+single.id);check('Replacement pending does not occupy extra slot/end old R',replacement.source==='REPLACEMENT'&&replacement.status==='PENDING_ACCEPTANCE'&&waiting.occupiedSlots===1&&waiting.responsibleUsers[0].userId===C);
 await p.screenshot({path:path.join(__dirname,'replacement-pending.png'),fullPage:true});
 await good(designer,'/assignments/'+replacement.id+'/respond','POST',{response:'DECLINED',expectedVersion:replacement.version});
 check('Replacement decline preserves old R',(await good(manager,'/tasks/'+single.id)).responsibleUsers[0].userId===C);
 await visit(p,single.id);await panel(p).getByRole('button',{name:'Chọn người thay thế',exact:true}).click();await panel(p).getByLabel('Người thay thế',{exact:true}).selectOption(D);await panel(p).getByRole('textbox').fill('Bàn giao theo lịch mới');const replacement2=await confirm(p,'replacement');
 await d.goto(BASE+'/my-work',{waitUntil:'networkidle'});const card=d.locator('article').filter({hasText:single.title}).filter({has:d.getByRole('button',{name:'Chấp nhận',exact:true})});await card.getByRole('button',{name:'Chấp nhận',exact:true}).click();await d.getByText('Đã chấp nhận công việc.',{exact:false}).waitFor();
 const replaced=await good(manager,'/tasks/'+single.id),history=await good(manager,'/tasks/'+single.id+'/assignments');
 check('Replacement UI accept atomically swaps R',replaced.responsibleUsers.length===1&&replaced.responsibleUsers[0].userId===D&&history.items.some(x=>x.userId===C&&x.endedReason==='REPLACED'));
 check('Replacement auto-resolves pending withdrawal',(await good(manager,'/workspaces/'+WS+'/withdrawal-requests?taskId='+single.id)).items.find(x=>x.id===last.id).status==='APPROVED');
 const forbidden=await cc.request.get(BASE+'/api/withdrawals/workspace/'+WS);check('Member cannot read Manager request endpoint',forbidden.status()===403);
 const origin=await mc.request.post(BASE+'/api/withdrawals/cancel/'+w3.id,{headers:{Origin:'https://untrusted.invalid'},data:{expectedVersion:1}});check('Cross-origin mutation rejected',origin.status()===403);
 const invalid=await mc.request.post(BASE+'/api/withdrawals/replacement/'+replacement2.id,{headers:{Origin:BASE},data:{expectedVersion:1,replacementUserId:D,reason:' '}});check('Proxy rejects blank reason',invalid.status()===400);
 const ow=await create(manager,'Thiết kế bộ ảnh sự kiện',2,'OPEN_WORK');let opened=await good(manager,'/tasks/'+ow.id+'/open-work/open','POST',{expectedVersion:ow.version});
 const r1=await good(content,'/tasks/'+ow.id+'/open-work/requests','POST',{expectedVersion:opened.version});await good(manager,'/open-work-requests/'+r1.id+'/approve','POST',{expectedVersion:(await good(manager,'/tasks/'+ow.id)).version});
 const before=await good(manager,'/tasks/'+ow.id);const r2=await good(designer,'/tasks/'+ow.id+'/open-work/requests','POST',{expectedVersion:before.version});
 const v=await good(manager,'/tasks/'+ow.id);await good(manager,'/tasks/'+ow.id+'/required-people','PATCH',{requiredPeople:1,expectedVersion:v.version});
 const closed=await good(manager,'/tasks/'+ow.id),rq=await good(manager,'/tasks/'+ow.id+'/open-work/requests');check('Lower requiredPeople closes FILLED and rejects queue',closed.openWork.state==='CLOSED'&&closed.openWork.closedReason==='FILLED'&&rq.items.find(x=>x.id===r2.id).status==='REJECTED');
 await good(manager,'/tasks/'+ow.id+'/required-people','PATCH',{requiredPeople:2,expectedVersion:closed.version});check('Raise requiredPeople does not reopen',(await good(manager,'/tasks/'+ow.id)).openWork.state==='CLOSED');
 const temp=await create(manager,'Chuẩn bị hình ảnh chiến dịch',1,'OPEN_WORK');await good(manager,'/tasks/'+temp.id+'/open-work/open','POST',{expectedVersion:temp.version});await assign(manager,temp,[D]);
 await p.goto(BASE+'/open-work?state=TEMPORARILY_FULL',{waitUntil:'networkidle'});check('UI backend state filter shows temporary full fixture',await p.getByText(temp.title,{exact:true}).isVisible());
 const filtered=await good(manager,'/tasks?workspaceId='+WS+'&assignmentMode=OPEN_WORK&openWorkState=TEMPORARILY_FULL&page=1&pageSize=100');check('Backend filters actual TEMPORARILY_FULL before pagination',filtered.items.every(x=>x.openWork.state==='TEMPORARILY_FULL')&&filtered.items.some(x=>x.id===temp.id));
 await p.screenshot({path:path.join(__dirname,'open-work-filter.png'),fullPage:true});
 await p.setViewportSize({width:320,height:900});await visit(p,single.id);const layout=await p.evaluate(()=>{const m=document.querySelector('main');return {overflow:m.scrollWidth-m.clientWidth,text:m.innerText};});
 check('Mobile layout and product copy',layout.overflow<=2&&!/Codex|expectedVersion|backendReady|TODO/.test(layout.text),{overflow:layout.overflow});await p.screenshot({path:path.join(__dirname,'replacement-mobile.png'),fullPage:true});
 check('Backend health',(await fetch(API+'/health')).status===200);
}
main().catch(e=>{results.push({name:'Harness completed',pass:false,details:e.message});console.error(e.stack);process.exitCode=1;}).finally(async()=>{if(browser)await browser.close();fs.writeFileSync(path.join(__dirname,'results.json'),JSON.stringify({backend:'276576a0db6dbc2a8ed86eea738f6223fe7224be',frontendBase:'398941a0f6db5e5bb71a5f9185f83e65a7a52847 + uncommitted',results,tasks},null,2));});
