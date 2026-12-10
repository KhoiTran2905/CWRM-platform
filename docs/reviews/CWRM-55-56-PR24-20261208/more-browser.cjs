// Creates test fixtures: run only against the dedicated QA database.
if (!process.env.CWRM_QA_PASSWORD) throw new Error('Set CWRM_QA_PASSWORD for the isolated QA seed accounts.');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require(process.env.CWRM_PLAYWRIGHT_MODULE || 'playwright');
const API='http://127.0.0.1:4101/api/v1', BASE=process.env.QA_BASE??'http://localhost:3161';
const WS='44444444-4444-4444-8444-444444444444',TEAM='55555555-5555-4555-8555-555555555555';
const CONTENT='22222222-2222-4222-8222-222222222222', DESIGNER='33333333-3333-4333-8333-333333333333';
const MANAGER='11111111-1111-4111-8111-111111111111';
const stamp=Date.now(), results=[],tasks=[];
let browser;
function record(name,pass,details){results.push({name,pass,details});console.log(JSON.stringify(results.at(-1)));}
function check(value,message){if(!value)throw new Error(message);}
async function auth(email){const r=await fetch(API+'/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password:process.env.CWRM_QA_PASSWORD})});const s=await r.json();check(r.ok&&s.accessToken,'QA login failed '+r.status);return s;}
async function api(session,url,method='GET',body){const r=await fetch(API+url,{method,headers:{Authorization:'Bearer '+session.accessToken,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});const data=await r.json();return {status:r.status,data};}
async function good(session,url,method='GET',body){const r=await api(session,url,method,body);check(r.status<300,url+' '+r.status+' '+JSON.stringify(r.data));return r.data;}
async function create(session,name,mode='DIRECT',requiredPeople=1){const t=await good(session,'/tasks','POST',{teamId:TEAM,title:({Direct:"Viết nội dung giới thiệu sản phẩm",OpenWork:"Thiết kế bộ nhận diện",Concurrent:"Chuẩn bị bài đăng ra mắt",Decline:"Biên tập thông cáo báo chí",RoleCancel:"Phân công biên tập nội dung",WithdrawRejectClose:"Thiết kế hình ảnh sự kiện",TwoTabs:"Chuẩn bị tài liệu chiến dịch"}[name]??"Chuẩn bị nội dung truyền thông")+" · "+String(stamp).slice(-4),accountableUserId:MANAGER,deadlineAt:'2030-01-01T10:15:37.123Z',deadlineType:'FLEXIBLE',priority:'MEDIUM',assignmentMode:mode,requiredPeople,requiredRoleIds:[],requiredSkillIds:[]});tasks.push(t.id);return t;}
async function context(session,viewport={width:1440,height:1000}){const c=await browser.newContext({viewport});await c.addCookies([{name:'cwrm_access',value:session.accessToken,url:BASE,httpOnly:true,sameSite:'Lax'},{name:'cwrm_workspace',value:WS,url:BASE,httpOnly:true,sameSite:'Lax'}]);return c;}
async function mutation(page,click,part){const pending=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().includes(part));await click();return await pending;}
async function shot(page,name){await page.screenshot({path:path.join(__dirname,name+'.png'),fullPage:true});}
async function main(){
 browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 const manager=await auth('manager@example.com'), member=await auth('content@example.com');
 const mc=await context(manager),uc=await context(member),p=await mc.newPage(),u=await uc.newPage();
 p.setDefaultTimeout(20000);u.setDefaultTimeout(20000);
 const direct=await create(manager,'Decline');
 const [assignment]=await good(manager,'/tasks/'+direct.id+'/direct-assignments','POST',{userIds:[CONTENT],expectedVersion:direct.version});
 await u.goto(BASE+'/my-work',{waitUntil:'networkidle'});
 const card=u.locator('article').filter({hasText:direct.title});
 await card.getByRole('button',{name:'Từ chối',exact:true}).click();
 await card.getByRole('button',{name:/Xác nhận/}).click();
 await u.getByText('Đã từ chối công việc.',{exact:true}).waitFor();
 const declined=(await good(member,'/tasks/'+direct.id+'/assignments')).items.find(x=>x.id===assignment.id);
 record('Decline UI without reason releases slot',declined.status==='DECLINED'&&declined.responseReason===null&&(await good(manager,'/tasks/'+direct.id)).occupiedSlots===0);
 const role=await create(manager,'RoleCancel');
 const [ra]=await good(manager,'/tasks/'+role.id+'/direct-assignments','POST',{userIds:[CONTENT],expectedVersion:role.version});
 await p.goto(BASE+'/tasks/'+role.id,{waitUntil:'networkidle'});
 let item=p.locator('article').filter({hasText:'Chuyên viên nội dung'});
 await item.getByRole('button',{name:'Đổi vai trò',exact:true}).click();
 record('Role edit requires reason before submit',await item.getByRole('button',{name:'Lưu vai trò',exact:true}).isDisabled());
 await item.getByRole('combobox').selectOption({label:'Content'});
 await item.getByRole('textbox').fill('QA cập nhật vai trò');
 await item.getByRole('button',{name:'Lưu vai trò',exact:true}).click();
 await p.getByText('Đã cập nhật vai trò trong công việc.',{exact:true}).waitFor();
 const roleUpdated=(await good(manager,'/tasks/'+role.id+'/assignments')).items.find(x=>x.id===ra.id);
 record('Role UI uses latest Assignment.version',roleUpdated.taskRoleName==='Content'&&roleUpdated.version>ra.version);
 await item.getByRole('button',{name:'Hủy lời mời',exact:true}).click();
 await item.getByRole('textbox').fill('QA hủy lời giao');
 await item.getByRole('button',{name:'Xác nhận',exact:true}).click();
 await p.getByText('Đã hủy lời mời nhận việc.',{exact:true}).waitFor();
 record('Cancel pending after role change uses refreshed version',(await good(manager,'/tasks/'+role.id)).occupiedSlots===0);
 const ow=await create(manager,'WithdrawRejectClose','OPEN_WORK');
 await good(manager,'/tasks/'+ow.id+'/open-work/open','POST',{expectedVersion:ow.version});
 await u.goto(BASE+'/tasks/'+ow.id,{waitUntil:'networkidle'});
 await u.getByRole('button',{name:'Gửi yêu cầu nhận việc',exact:true}).click();
 await u.getByRole('button',{name:'Rút yêu cầu',exact:true}).waitFor();
 const req=(await good(member,'/tasks/'+ow.id+'/open-work/requests')).items.find(x=>x.status==='PENDING');
 await u.getByRole('button',{name:'Rút yêu cầu',exact:true}).click();
 await u.getByText('Đã rút yêu cầu nhận việc.',{exact:true}).waitFor();
 record('Withdraw pending UI succeeds',(await good(member,'/tasks/'+ow.id+'/open-work/requests')).items.find(x=>x.id===req.id).status==='WITHDRAWN');
 const again=await api(member,'/open-work-requests/'+req.id+'/withdraw','POST');
 record('PM10431 withdraw non-pending returns 422',again.status===422&&again.data.error?.code==='INVALID_STATE_TRANSITION');
 await u.getByRole('button',{name:'Gửi yêu cầu nhận việc',exact:true}).click();
 await u.getByRole('button',{name:'Rút yêu cầu',exact:true}).waitFor();
 await p.goto(BASE+'/tasks/'+ow.id,{waitUntil:'networkidle'});
 await p.getByRole('button',{name:'Từ chối',exact:true}).click();
 const reason=p.locator('textarea');await reason.fill('QA chưa phù hợp thời gian');
 await p.getByRole('button',{name:/Xác nhận từ chối/}).click();
 await p.getByText('Đã từ chối yêu cầu nhận việc.',{exact:true}).waitFor();
 record('Manager rejects request through UI',(await good(manager,'/tasks/'+ow.id+'/open-work/requests')).items.some(x=>x.status==='REJECTED'&&x.decisionReasonCode==='MANAGER_REJECTED'));
 await p.getByRole('button',{name:'Đóng đăng ký',exact:true}).click();
 await p.getByText('Đã đóng đăng ký nhận việc tự do.',{exact:true}).waitFor();
 record('Manager close shows MANAGER_CLOSED',(await good(manager,'/tasks/'+ow.id)).openWork.closedReason==='MANAGER_CLOSED');
 await p.getByRole('button',{name:'Mở đăng ký',exact:true}).click();
 await p.getByText('Đã mở đăng ký nhận việc tự do.',{exact:true}).waitFor();
 record('Manager can reopen when still missing R',(await good(manager,'/tasks/'+ow.id)).openWork.state==='OPEN');
 const ct=await create(manager,'TwoTabs', 'DIRECT',2);
 const pc2=await context(manager),p2=await pc2.newPage();
 await Promise.all([p.goto(BASE+'/tasks/'+ct.id,{waitUntil:'networkidle'}),p2.goto(BASE+'/tasks/'+ct.id,{waitUntil:'networkidle'})]);
 for(const [pg,who] of [[p,'Chuyên viên nội dung'],[p2,'Thiết kế đồ họa']]){
   await pg.getByRole('button',{name:'Giao việc trực tiếp',exact:true}).click();
   await pg.locator('label').filter({hasText:who}).locator('input[type=checkbox]').check();
 }
 await mutation(p,()=>p.getByRole('button',{name:'Gửi lời mời',exact:true}).click(),'/direct-assignments');
 const conflict=await mutation(p2,()=>p2.getByRole('button',{name:'Gửi lời mời',exact:true}).click(),'/direct-assignments');
 await p2.getByRole('button',{name:'Tải lại dữ liệu',exact:true}).waitFor();
 record('Two-tab stale Task.version shows reload instead of retry',conflict.status()===409&&(await good(manager,'/tasks/'+ct.id)).occupiedSlots===1);
 await shot(p2,'two-tab-conflict');
 await p2.getByRole('button',{name:'Tải lại dữ liệu',exact:true}).click();
 await p2.waitForLoadState('networkidle');
 await p2.getByRole('button',{name:'Gửi lời mời',exact:true}).waitFor({state:'visible'});
 const recovered=await mutation(p2,()=>p2.getByRole('button',{name:'Gửi lời mời',exact:true}).click(),'/direct-assignments');
 record('Reload after conflict updates Task.version so retry succeeds',recovered.status()===201&&(await good(manager,'/tasks/'+ct.id)).occupiedSlots===2);
 await p.goto(BASE+'/open-work?page=999999',{waitUntil:'networkidle'});
 const pagination=await p.getByRole('navigation',{name:'Phân trang việc mở'}).innerText();
 record('Out-of-range Open Work page redirects to last valid page',!p.url().includes('999999')&&!pagination.includes('999999'),{url:p.url(),pagination});
}
main().catch(e=>{record('Harness interrupted',false,{message:e.message});console.error(e.stack);process.exitCode=1;}).finally(async()=>{if(browser)await browser.close();fs.writeFileSync(path.join(__dirname,'more-browser-results.json'),JSON.stringify({ranAt:new Date().toISOString(),tasks,results},null,2));if(results.some(r=>!r.pass))process.exitCode=1;});
