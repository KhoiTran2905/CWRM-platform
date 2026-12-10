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
 const manager=await auth('manager@example.com'),member=await auth('content@example.com');
 const mc=await context(manager),uc=await context(member),p=await mc.newPage(),u=await uc.newPage();
 p.setDefaultTimeout(25000);u.setDefaultTimeout(25000);
 const direct=await create(manager,'Direct'),ow=await create(manager,'OpenWork','OPEN_WORK');
 await p.goto(BASE+'/tasks/'+direct.id,{waitUntil:'networkidle'});
 await p.getByRole('button',{name:'Giao việc trực tiếp',exact:true}).click();
 await p.locator('label').filter({hasText:'Chuyên viên nội dung'}).locator('input[type=checkbox]').check();
 const sent=await mutation(p,()=>p.getByRole('button',{name:'Gửi lời mời',exact:true}).click(),'/direct-assignments');
 check(sent.status()===201,'Direct UI POST '+sent.status());
 await p.waitForFunction(()=>document.body.innerText.includes('1/1'));
 const success=await p.getByText('Đã gửi lời mời nhận việc.',{exact:false}).isVisible().catch(()=>false);
 record('UI-02 Direct POST and slot',true,{http:sent.status(),noticeVisible:success});
 await shot(p,'direct-after-send');
 record('UI-02 success notice survives refresh',success,{text:(await p.locator('#assignment-panel-heading').locator('xpath=ancestor::section').innerText()).slice(-1200)});
 await u.goto(BASE+'/my-work',{waitUntil:'networkidle'});
 const card=u.locator('article').filter({hasText:direct.title});
 await card.getByRole('button',{name:'Chấp nhận',exact:true}).click();
 await u.getByText('Đã chấp nhận công việc.',{exact:false}).waitFor();
 const updated=await good(manager,'/tasks/'+direct.id);
 check(updated.status==='TO_DO'&&updated.responsibleUsers.some(x=>x.userId===CONTENT),'Accept must create R without starting');
 record('Accept UI creates R without auto-start',true,{taskVersion:updated.version,status:updated.status});
 const ar=(await good(member,'/tasks/'+direct.id+'/assignments')).items.find(x=>x.userId===CONTENT);
 const stale=await api(member,'/assignments/'+ar.id+'/respond','POST',{expectedVersion:1,response:'DECLINED'});
 record('Stale assignment version does not overwrite',stale.status===409,{status:stale.status,code:stale.data.error?.code});
 await u.goto(BASE+'/tasks/'+direct.id,{waitUntil:'networkidle'});
 record('Member has no Manager assignment control',await u.getByRole('button',{name:'Giao việc trực tiếp',exact:true}).count()===0);
 await p.goto(BASE+'/tasks/'+ow.id,{waitUntil:'networkidle'});
 await p.getByRole('button',{name:/Mở đăng ký/}).click();
 await p.getByText('Đã mở đăng ký nhận việc tự do.',{exact:true}).waitFor();
 await u.goto(BASE+'/tasks/'+ow.id,{waitUntil:'networkidle'});
 await u.getByRole('button',{name:/Gửi yêu cầu nhận việc/}).click();
 await u.getByText('Đã gửi yêu cầu nhận việc.',{exact:false}).waitFor();
 const pend=await good(manager,'/tasks/'+ow.id);
 record('Open Work pending does not reserve a slot',pend.occupiedSlots===0,{occupiedSlots:pend.occupiedSlots});
 await p.goto(BASE+'/tasks/'+ow.id,{waitUntil:'networkidle'});
 await p.getByRole('button',{name:'Duyệt',exact:true}).first().click();
 await p.getByText('Đã duyệt yêu cầu nhận việc.',{exact:true}).waitFor();
 const filled=await good(manager,'/tasks/'+ow.id);
 record('Approve UI fills task and closes Open Work',filled.openWork.state==='CLOSED'&&filled.openWork.closedReason==='FILLED'&&filled.status==='TO_DO',{state:filled.openWork.state,closedReason:filled.openWork.closedReason});
 await p.getByText('Đã đóng — đủ người',{exact:true}).waitFor();
 await shot(p,'open-work-filled');
 const parallel=await create(manager,'Concurrent');
 const [a,b]=await Promise.all([api(manager,'/tasks/'+parallel.id+'/direct-assignments','POST',{userIds:[CONTENT],expectedVersion:parallel.version}),api(manager,'/tasks/'+parallel.id+'/direct-assignments','POST',{userIds:[DESIGNER],expectedVersion:parallel.version})]);
 record('Concurrent direct claims only one winner',Number(a.status===201)+Number(b.status===201)===1,{statuses:[a.status,b.status],occupiedSlots:(await good(manager,'/tasks/'+parallel.id)).occupiedSlots});
 const mobile=await context(member,{width:390,height:844});const mp=await mobile.newPage();await mp.goto(BASE+'/my-work',{waitUntil:'networkidle'});await mp.emulateMedia({colorScheme:'dark'});
 const overflow=await mp.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
 record('My Work mobile overflow',overflow<=2,{overflow});await shot(mp,'my-work-mobile');
 const list=await p.goto(BASE+'/open-work?page=2',{waitUntil:'networkidle'});
 record('Open Work real pagination route',list.status()===200&&await p.getByRole('navigation',{name:'Phân trang việc mở'}).count()===1);
}
main().catch(e=>{record('Harness interrupted',false,{message:e.message});console.error(e.stack);process.exitCode=1;}).finally(async()=>{if(browser)await browser.close();fs.writeFileSync(path.join(__dirname,'browser-followup-results.json'),JSON.stringify({ranAt:new Date().toISOString(),backend:'276576a0db6dbc2a8ed86eea738f6223fe7224be',tasks,results},null,2));if(results.some(r=>!r.pass))process.exitCode=1;});
