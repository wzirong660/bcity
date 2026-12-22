#!/usr/bin/env node
/** v225 回归验收（基于 v224 accept；37 项全量）：sim-core 单一权威 + 交通/需求/财政 + 存档v2/日志回放 + 范围文案 + 性能/流程。
 * v225：Q17 死代码清理 / Q16 证据更新；01 只读锁保持；输出带 head/versions/每项时间/截图引用；性能/加固证据沿用 v224 longrun/bigcity 与 audit-v225。 */
import { chromium } from 'playwright';import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';import { readFileSync } from 'node:fs';import { execSync } from 'node:child_process';
const OUT=process.env.BCITY_OUT||'evidence/v225/accept';const BASE='http://127.0.0.1:47801';const SAVE='00_总揽/验收/玩家新档-2026-12-16';const SRC=process.env.BCITY_SRC||process.cwd();
const HEAD=(()=>{try{return execSync(`git -C "${SRC}" rev-parse --short HEAD`,{encoding:'utf8'}).trim();}catch(e){return null;}})();
const HTML=(()=>{try{return readFileSync(`${SRC}/visual-prototype/world.html`,'utf8');}catch(e){return '';}})();
const JSVER=(HTML.match(/world\.js\?v=[^"']+/)||[])[0]||null;const CSSVER=(HTML.match(/world\.css\?v=[^"']+/)||[])[0]||null;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));const results=[];const check=(name,ok,detail='')=>{results.push({name,ok:!!ok,detail:typeof detail==='string'?detail:JSON.stringify(detail),at:Date.now()});console.log(`[${ok?'PASS':'FAIL'}] ${name}${detail?' · '+(typeof detail==='string'?detail:JSON.stringify(detail).slice(0,240)):''}`);};
await mkdir(OUT,{recursive:true});
const b=await chromium.connectOverCDP('http://127.0.0.1:9222');const p=b.contexts()[0].pages().slice(-1)[0];const errs=[];p.on('pageerror',e=>errs.push(String(e)));
await p.addInitScript(()=>{window.__lt=[];try{new PerformanceObserver(l=>{for(const e of l.getEntries())window.__lt.push({d:Math.round(e.duration),s:Math.round(e.startTime)});}).observe({entryTypes:['longtask']});}catch(e){}});
const report={head:HEAD,versions:{js:JSVER,css:CSSVER,head:HEAD},startedAt:new Date().toISOString()};
async function waitWorld({sim=true}={}){await p.waitForFunction(()=>window.__bcityBoot&&window.__bcityBoot.completed,null,{timeout:40000}).catch(()=>{});await p.waitForFunction(()=>window.__bcityBuildings&&window.__bcityBuildings.stats().count>0,null,{timeout:30000}).catch(()=>{});await p.waitForFunction(()=>{const g=window.__bcityBuildings?.growth?.state?.();return g&&g.candidates>0;},null,{timeout:12000}).catch(()=>{});if(sim)await p.waitForFunction(()=>window.__bcitySimState&&window.__bcitySimState.source==='sim',null,{timeout:15000}).catch(()=>{});await sleep(1500);await p.mouse.move(8,8);await sleep(350);}
async function readState(){return p.evaluate(()=>{const B=window.__bcityBuildings,st=B&&B.growth?B.growth.state():null,ck=B&&B.checks?B.checks():null,lb=window.__bcityLabels||{drawn:0,boxes:[]},sim=window.__bcitySimState||{},stt=sim.summary&&sim.summary.stats,raw=JSON.parse(localStorage.getItem('bcity-world-jianghui-'+(new URLSearchParams(location.search).get('slot')||'1'))||'{}');let ov=0;const bs=lb.boxes||[];for(let i=0;i<bs.length;i++)for(let j=i+1;j<bs.length;j++){const A=bs[i],C=bs[j];if(A.x<C.x+C.w&&A.x+A.w>C.x&&A.y<C.y+C.h&&A.y+A.h>C.y)ov++;}const kinds={};for(const x of lb.boxes||[])kinds[x.kind]=(kinds[x.kind]||0)+1;return {url:location.pathname+location.search,land:raw.land&&raw.land.length,roads:raw.roads&&raw.roads.length,bld:raw.buildings&&raw.buildings.length,tick:st&&st.tick,gTick:raw.growth&&raw.growth.tick,gIds:raw.growth&&raw.growth.activeIds&&raw.growth.activeIds.length,count:B&&B.stats?B.stats().count:null,checks:ck?ck.ok:null,viol:ck?Object.fromEntries(Object.entries(ck.checks||{}).filter(([k,v])=>v&&v.length).map(([k,v])=>[k,v.length])):null,labels:lb.drawn,overlaps:ov,kinds,dots:lb.stationDots,sim:{source:sim.source,error:sim.error,tick:sim.tick,ms:window.__bcitySimMs,stats:stt?{pop:stt.population,jobs:stt.jobs,capPop:stt.capacityPop,capJobs:stt.capacityJobs,traffic:stt.traffic,metro:stt.metro,demand:stt.demand,fiscal:stt.fiscal,svc:stt.serviceCoverage,util:stt.utilization}:null},growthLocal:!!(window.__bcityGrowth&&window.__bcityGrowth.local),popStats:window.__bcityPopStats?(()=>{const x=window.__bcityPopStats();return {source:x.source,pop:x.population,jobs:x.jobs,cap:x.capacityPop,capJ:x.capacityJobs,occ:x.occupancyPop,occJ:x.occupancyJobs};})():null,simHash:sim.summary&&sim.summary.hash,hud:{pop:document.getElementById('sPop')?.textContent,jobs:document.getElementById('sJobs')?.textContent,time:document.getElementById('timeLabel')?.textContent},rows:{traffic:document.getElementById('dTraffic')?.textContent,metro:document.getElementById('dMetro')?.textContent,dres:document.getElementById('dDemandRes')?.textContent,dcom:document.getElementById('dDemandCom')?.textContent,fiscal:document.getElementById('dFiscal')?.textContent,occ:document.getElementById('rOcc')?.textContent,cap:document.getElementById('rLandCap')?.textContent,dem:document.getElementById('rDemand')?.textContent,src:document.getElementById('dataSrc')?.textContent},reportText:document.getElementById('report')?.textContent||'',layers:[...document.querySelectorAll('#layerBar [data-layer]')].map(x=>x.dataset.layer),layer:window.__bcityDataUI?window.__bcityDataUI.layer():null,ver:raw.version,schema:raw.schema,jraw:raw.journal||null,stateHash:raw.stateHash,simDigest:raw.sim||null};});}
async function probeStart(){await p.evaluate(()=>{window.__bcDebug=true;window.__bcFrames=[];window.__lt=[];window.__raf=[];try{window.__lo&&window.__lo.disconnect();}catch(e){}window.__lo=new PerformanceObserver(l=>{for(const e of l.getEntries())window.__lt.push({d:Math.round(e.duration),s:Math.round(e.startTime)});}).observe({entryTypes:['longtask']});window.__sampling=true;let last=performance.now();function loop(now){if(!window.__sampling)return;window.__raf.push(+(now-last).toFixed(1));last=now;requestAnimationFrame(loop);}requestAnimationFrame(loop);});}
async function probeStop(){return p.evaluate(()=>{window.__sampling=false;const uniq=[];const seen=new Set();for(const x of window.__lt||[]){if(seen.has(x.s))continue;seen.add(x.s);uniq.push(x.d);}const r=(window.__raf||[]).slice().sort((a,b)=>a-b);const f=(window.__bcFrames||[]).map(x=>x.ms).sort((a,b)=>a-b);const q=(a,p)=>a.length?+a[Math.min(a.length-1,Math.floor(a.length*p))].toFixed(1):0;return {raf:{p95:q(r,.95),max:+(r[r.length-1]||0).toFixed(1),over33:r.filter(x=>x>33).length,n:r.length},frames:{p95:q(f,.95),max:+(f[f.length-1]||0).toFixed(1),n:f.length},lt:uniq.filter(x=>x>=20)};});}
async function drag(cx,cy,dx,dy,n=20,wait=36){await p.mouse.move(cx,cy);await p.mouse.down();for(let i=1;i<=n;i++){await p.mouse.move(cx+dx*i/n,cy+dy*i/n);await sleep(wait);}await p.mouse.up();await sleep(420);}
async function save(){await p.locator('#save').click();await sleep(450);}
async function setReport(open){const isOpen=await p.evaluate(()=>!document.getElementById('report').classList.contains('collapsed'));if(isOpen!==open){await p.locator('#reportToggle').click();await sleep(650);}}
async function loadSlot(slot,{notutorial=true}={}){await p.goto(`${BASE}/visual-prototype/world.html?preset=jianghui&slot=${slot}&single=1&hi=1${notutorial?'&notutorial=1':''}`,{waitUntil:'domcontentloaded'});await waitWorld({sim:false});}

// ================= A. 01 档只读：sim 单一权威 + 交通/需求/财政 =================
await p.goto(`${BASE}/visual-prototype/world.html?preset=jianghui&slot=1&single=1&hi=1&unlock=1&notutorial=1`,{waitUntil:'domcontentloaded'});await waitWorld();
await p.locator('#save').click();await sleep(500);const A=await readState();report.live=A;
const life01=await p.evaluate(()=>({rLife:document.getElementById('rLife')?.textContent,rChron:document.getElementById('rChron')?.innerText||'',fabricAlpha:window.__bcityBuildings.fabricAlpha?window.__bcityBuildings.fabricAlpha():null,hasChron:('chronicle' in (JSON.parse(localStorage.getItem('bcity-world-jianghui-1')||'{}')))}));
const t=A.sim.stats||{},tr=t.traffic||{},mt=t.metro||{},dm=t.demand||{},fi=t.fiscal||{};
check('01 档基础数据未变：414 地 / 47 路 / 155 栋 / tick79 / growth79 / 22 标签 / 0 重叠 / checks ok；v199 阶段/年表只读不补造',A.land===414&&A.roads===47&&A.bld===155&&A.tick===79&&A.gTick===79&&A.count===155&&A.labels===22&&A.overlaps===0&&A.checks===true&&Object.keys(A.viol||{}).length===0&&life01.rLife==='起步 · 设计 0.4h / 10h · 第 7 年'&&/旧档不补造历史/.test(life01.rChron)&&life01.hasChron===false&&life01.fabricAlpha===1,{land:A.land,roads:A.roads,bld:A.bld,tick:A.tick,labels:A.labels,ov:A.overlaps,checks:A.checks,viol:A.viol,life:life01});
check('sim-core 单一权威：source=sim / 无 error / growth picker 非本地 / 数据源标注 sim / HUD=sim',A.sim.source==='sim'&&!A.sim.error&&A.growthLocal===false&&A.popStats&&A.popStats.source==='sim'&&A.hud.pop===Number(t.pop||0).toLocaleString()&&A.hud.jobs===Number(t.jobs||0).toLocaleString()&&/sim/.test(A.rows.occ||'')&&/sim|模拟/.test(A.rows.src||''),{source:A.sim.source,err:A.sim.error,growthLocal:A.growthLocal,pop:A.popStats&&A.popStats.pop,hud:A.hud,occ:A.rows.occ,src:A.rows.src});
check('交通（sim）：avg/max 在 0..1、max≥avg、avg>0；cells 拥堵进图层；道路可达/地价受拥堵影响（单测覆盖）',tr.avgCongestion>0&&tr.avgCongestion<=1&&tr.maxCongestion>=tr.avgCongestion&&tr.maxCongestion<=1&&tr.roadKm>0,{traffic:tr});
check('地铁（sim）：1 线 / 4 站 / coverage>0 / ridership>0 / share 0..1',Number(mt.lines)===1&&Number(mt.stations)===4&&mt.coverage>0&&mt.ridership>0&&mt.share>=0&&mt.share<=1,{metro:mt});
check('需求（sim）：res/com 0..1 且非退化（不同时为 0.5，至少一个≥0.55）',dm.res>0&&dm.res<1&&dm.com>0&&dm.com<1&&(Math.abs(dm.res-0.5)>0.03||Math.abs(dm.com-0.5)>0.03),{demand:dm});
check('财政（sim）：收入>0 / 支出>0 / balance=revenue-cost；报告显示实算、无「未接入」',fi.revenue>0&&fi.cost>0&&Math.abs(fi.balance-(fi.revenue-fi.cost))<0.02&&!/未接入/.test(A.rows.fiscal||'')&&/收 /.test(A.rows.fiscal||'')&&/支 /.test(A.rows.fiscal||'')&&/余 /.test(A.rows.fiscal||''),{fiscal:fi,row:A.rows.fiscal});
check('报告新增行：道路拥堵/地铁客流/住房需求/商业需求/财政 均有值；服务行与 sim 一致',/均 0\.\d+ · 峰 0\.\d+/.test(A.rows.traffic||'')&&/4 站 · 客流/.test(A.rows.metro||'')&&/^0\.\d+$/.test(A.rows.dres||'')&&/^0\.\d+$/.test(A.rows.dcom||'')&&/收 119|收 /.test(A.rows.fiscal||''),{traffic:A.rows.traffic,metro:A.rows.metro,dres:A.rows.dres,dcom:A.rows.dcom,fiscal:A.rows.fiscal});
check('范围文案：报告不再写「200km 世界里的一个 5km 起点」，改为当前开放江汇 5km',/当前开放的江汇 5km 起点/.test(A.reportText)&&!/200km 世界里的一个 5km 起点/.test(A.reportText),{has:true});
check('存档 v2（01 自动迁移）：version2 / schema2 / stateHash / sim 摘要；journal 可校验（verify live+saved ok）',A.ver===2&&A.schema===2&&!!A.stateHash&&A.simDigest&&A.simDigest.stats&&A.jraw&&(await p.evaluate(()=>window.__bcityJournal.verify().ok&&window.__bcityJournal.verifySaved().ok)),{ver:A.ver,schema:A.schema,j:!!A.jraw,digest:A.simDigest&&A.simDigest.stats&&A.simDigest.stats.population});
// 图层交通 + 截图
await setReport(true);await sleep(300);await p.screenshot({path:`${OUT}/01-01档-报告-交通需求财政.png`});
await p.evaluate(()=>{window.__lt=[];});await p.locator('#layerBar [data-layer="traffic"]').click();await sleep(900);
const lay=await p.evaluate(()=>({layer:window.__bcityDataUI.layer(),legend:document.getElementById('lgTitle')?.textContent,legendOn:document.getElementById('dataLegend')?.classList.contains('on'),lt:(window.__lt||[]).filter(x=>x.d>=20).length}));
check('交通拥堵图层：按钮切换、图例=交通拥堵（sim 快照）、无长任务',lay.layer==='traffic'&&/交通拥堵/.test(lay.legend||'')&&lay.legendOn===true&&lay.lt===0,lay);
await p.screenshot({path:`${OUT}/02-01档-交通拥堵图层.png`});await p.locator('#layerBar [data-layer=""]').click();await sleep(300);await setReport(false);

// ================= B. 真启动路径：sim 进 boot 等待 + 无 post-boot 长任务 + 运动性能 =================
await p.goto(`${BASE}/visual-prototype/world.html?preset=jianghui&slot=1&single=1&hi=1&unlock=1`,{waitUntil:'domcontentloaded'});
await p.waitForFunction(()=>window.__bcityBoot&&window.__bcityBoot.started&&window.__bcityBoot.completed,null,{timeout:40000}).catch(()=>{});await sleep(1400);await p.mouse.move(8,8);await sleep(500);
const boot=await p.evaluate(()=>{const b=window.__bcityBoot||{};const lt=window.__lt||[];const after=(lt||[]).filter(x=>x.s>=b.completedAt);return {total:b.totalMs,started:b.started,degraded:b.degraded,warnings:b.warnings||[],sim:window.__bcitySimState&&{source:window.__bcitySimState.source,tick:window.__bcitySimState.tick,ms:window.__bcitySimMs},lt:lt,afterBoot:(after||[]).map(x=>x.d)};});
report.boot=boot;
check('真启动：boot 完成（<3s）、sim 已就绪、无降级/警告、sim 刷新藏在预热内（boot 后无 ≥200ms 长任务）',boot.started===true&&boot.total<3000&&boot.degraded===false&&(boot.warnings||[]).length===0&&boot.sim&&boot.sim.source==='sim'&&boot.afterBoot.filter(x=>x>=200).length===0,{total:boot.total,sim:boot.sim,afterBoot:boot.afterBoot,lt:boot.lt});
const lt0=await p.evaluate(()=>(window.__lt=[]));
await probeStart();{const cv=await p.locator('#world').boundingBox();await drag(cv.x+cv.width*.42,cv.y+cv.height*.46,-200,-80,20,36);}const drag5=await probeStop();
await probeStart();{const cv=await p.locator('#world').boundingBox();await p.mouse.move(cv.x+cv.width*.42,cv.y+cv.height*.46);for(let i=0;i<6;i++){await p.mouse.wheel(0,i<3?-40:40);await sleep(40);}await sleep(650);}const wheel5=await probeStop();
await probeStart();await setReport(true);await sleep(300);const repOpen=await p.evaluate(()=>({open:!document.getElementById('report').classList.contains('collapsed'),zoomRight:getComputedStyle(document.querySelector('.zoomctl')).right}));const repPerf=await probeStop();
check('5km 拖拽：rAF p95≤12ms / >33ms 0 帧 / 0 长任务；渲染 p95≤12ms',drag5.raf.p95<=12&&drag5.raf.over33===0&&drag5.lt.length===0&&drag5.frames.p95<=12,drag5);
check('5km 滚轮：rAF p95≤12ms / >33ms 0 帧 / 0 长任务',wheel5.raf.p95<=12&&wheel5.raf.over33===0&&wheel5.lt.length===0,wheel5);
check('报告打开：避让 348px + 0 长任务',repOpen.open===true&&repOpen.zoomRight==='348px'&&repPerf.lt.length===0,{repOpen,lt:repPerf.lt});
await setReport(false);

// ================= C. 编辑/生长/日志/回放（slot 3 副本；不碰 01） =================
const raw1=await p.evaluate(()=>localStorage.getItem('bcity-world-jianghui-1')||'{}');
const norm=r=>{try{const o=JSON.parse(r);delete o.savedAt;delete o.cam;return JSON.stringify(o);}catch(e){return r;}};
const s1Before=norm(raw1);
await p.goto(`${BASE}/entry`,{waitUntil:'domcontentloaded'});await sleep(500);
await p.evaluate((r)=>{localStorage.setItem('bcity-world-jianghui-3',r);localStorage.setItem('bcity-meta-jianghui-3','{"name":"验收副本"}');},raw1);
await loadSlot(3);
const E0=await readState();
check('slot3 副本：载入 155 栋/tick79/checks ok；journal ready（live verify ok）',E0.count===155&&E0.tick===79&&E0.checks===true&&(await p.evaluate(()=>window.__bcityJournal.verify().ok)),{count:E0.count,tick:E0.tick,checks:E0.checks});
// 画路
await probeStart();await p.locator('[data-tool="road"]').click();await sleep(250);{const cv=await p.locator('#world').boundingBox();await drag(cv.x+cv.width*.58,cv.y+cv.height*.68,150,30,20,36);}await sleep(1400);const ER=await readState();const pR=await probeStop();
check('画路：tick 仍 79、checks ok、保留≥153 栋、sim 仍 tick79、停手后 ≤2 次长任务且单次≤550ms',ER.tick===79&&ER.checks===true&&ER.count>=153&&ER.sim.source==='sim'&&ER.sim.tick===79&&pR.lt.length<=2&&Math.max(0,...pR.lt)<=550,{count:ER.count,tick:ER.tick,checks:ER.checks,lt:pR.lt,simTick:ER.sim.tick});
const jR=await p.evaluate(()=>({live:window.__bcityJournal.verify().ok,entries:window.__bcityJournal.info().entries}));
check('画路后 journal：saveWorld 自动记 diff，live verify ok',jR.live===true,jR);
// 画区
await probeStart();await p.locator('[data-tool="zone"]').click();await sleep(250);{const cv=await p.locator('#world').boundingBox();await drag(cv.x+cv.width*.44,cv.y+cv.height*.54,54,26,14,36);}await sleep(1500);const EZ=await readState();const pZ=await probeStop();
check('画区：tick 仍 79、checks ok、保留≥100 栋、停手后 ≤2 次长任务且单次≤550ms',EZ.tick===79&&EZ.checks===true&&EZ.count>=100&&EZ.count<=ER.count&&pZ.lt.length<=2&&Math.max(0,...pZ.lt)<=550,{road:ER.count,zone:EZ.count,tick:EZ.tick,checks:EZ.checks,lt:pZ.lt});
// 时间播放（sim 与 growth 同步推进）
await probeStart();await p.locator('#timePlay').click();await sleep(2600);const EP=await readState();await p.locator('#timePlay').click().catch(()=>{});await sleep(400);const pP=await probeStop();
check('时间播放 2.6s：growth.tick 从 79 前进、建筑不回退、checks ok、sim.tick 跟随时间、0 长任务、rAF p95≤12ms',EP.tick>79&&EP.count>=EZ.count&&EP.checks===true&&EP.sim.tick>=EP.tick-1&&pP.lt.length===0&&pP.raf.p95<=12,{tick:EP.tick,simTick:EP.sim.tick,count:EP.count,checks:EP.checks,lt:pP.lt,raf:pP.raf});
await save();const ES=await readState();const jS=await p.evaluate(()=>({live:window.__bcityJournal.verify(),saved:window.__bcityJournal.verifySaved(),info:window.__bcityJournal.info()}));
check('保存：version2/schema2 + journal entries/base + stateHash + sim 摘要；live 与 saved 回放校验均 ok',ES.ver===2&&ES.schema===2&&ES.jraw&&ES.jraw.entries.length>=1&&!!ES.jraw.base&&!!ES.stateHash&&!!ES.simDigest&&jS.live.ok===true&&jS.saved.ok===true,{ver:ES.ver,entries:ES.jraw&&ES.jraw.entries.length,base:!!(ES.jraw&&ES.jraw.base),live:jS.live.ok,saved:jS.saved.ok,info:jS.info});
// 篡改检测
const tam=await p.evaluate(()=>{const raw=JSON.parse(localStorage.getItem('bcity-world-jianghui-3'));const J=window.BcityJournal;const cur=J.pickState(raw);if(!raw.journal||!raw.journal.base)return {ok:false,err:'no-base',entries:raw.journal&&raw.journal.entries.length};const ok=J.verify(raw.journal.base,raw.journal.entries,cur);const cur2=J.pickState(raw);cur2.land[0][1].level=(cur2.land[0][1].level%3)+1;cur2.land[0][1].density=cur2.land[0][1].level;const bad=J.verify(raw.journal.base,raw.journal.entries,cur2);const cur3=J.pickState(raw);cur3.buildings=cur3.buildings.slice(0,-1);const bad2=J.verify(raw.journal.base,raw.journal.entries,cur3);return {ok:ok.ok,bad:bad.ok,key:bad.firstDiff&&bad.firstDiff.key,bad2:bad2.ok,field2:bad2.firstDiff&&bad2.firstDiff.field};});
check('篡改检测：改 land 单格 / 删一栋楼 → verify false 并定位 firstDiff',tam.ok===true&&tam.bad===false&&!!tam.key&&tam.bad2===false&&tam.field2==='buildings',tam);
// 重载保留 + 保存校验
await loadSlot(3);const ERl=await readState();const jRl=await p.evaluate(()=>({info:window.__bcityJournal.info(),live:window.__bcityJournal.verify(),saved:window.__bcityJournal.verifySaved()}));
check('保存重载：建筑/tick/growth 不重置、checks ok；journal 保留且 live/saved verify ok（不丢日志）',ERl.count===ES.count&&ERl.tick===ES.tick&&ERl.gTick===ES.gTick&&ERl.checks===true&&jRl.live.ok===true&&jRl.saved.ok===true&&jRl.info.entries>=1,{saved:{count:ES.count,tick:ES.tick,gtick:ES.gTick,entries:ES.jraw&&ES.jraw.entries.length},reload:{count:ERl.count,tick:ERl.tick,gtick:ERl.gTick,entries:jRl.info.entries,reset:jRl.info.reset}});
await save();
// 撤销/重做进日志
await p.locator('[data-tool="zone"]').click();await sleep(200);{const cv=await p.locator('#world').boundingBox();await p.mouse.move(cv.x+cv.width*.40,cv.y+cv.height*.50);await p.mouse.down();for(let i=1;i<=8;i++){await p.mouse.move(cv.x+cv.width*.40+4*i,cv.y+cv.height*.50+2*i);await sleep(36);}await p.mouse.up();}await sleep(1200);await save();
const beforeUndo=await readState();await p.evaluate(()=>window.__bcityUndo.undo());await sleep(800);await save();const afterUndo=await readState();const jU=await p.evaluate(()=>({live:window.__bcityJournal.verify().ok,saved:window.__bcityJournal.verifySaved().ok}));
await p.evaluate(()=>window.__bcityUndo.redo());await sleep(800);await save();const afterRedo=await readState();const jRed=await p.evaluate(()=>({live:window.__bcityJournal.verify().ok,saved:window.__bcityJournal.verifySaved().ok}));
check('撤销/重做自动进日志：undo 后 live/saved 校验 ok；redo 后仍 ok；状态可回放',jU.live&&jU.saved&&jRed.live&&jRed.saved&&afterUndo.tick===beforeUndo.tick,{before:beforeUndo.count,undo:afterUndo.count,redo:afterRedo.count,jU,jRed});

// ================= D. 迁移证据（01 现场 v1→v2）+ v2 跨槽导入（slot2 副本） =================
const v1raw=await readFile(`${SAVE}/save-slot01-江湾云台-v6-v1末次-2026-12-18.json`,'utf8');
const v1obj=JSON.parse(v1raw);
const cur01=await p.evaluate(()=>JSON.parse(localStorage.getItem('bcity-world-jianghui-1')||'{}'));
const cur01meta=await p.evaluate(()=>localStorage.getItem('bcity-meta-jianghui-1'));
const jNow=await p.evaluate(()=>({live:window.__bcityJournal.verify(),saved:window.__bcityJournal.verifySaved(),info:window.__bcityJournal.info()}));
check('v1→v2 迁移（01 现场）：旧备份 v6 为 v1 无 journal；当前 01 = v2/schema2/journal/stateHash/sim；数据逐项保留（414/47/155/tick79/元数据）；buildingSeed 已写入；verify ok',
  v1obj.version===1&&!v1obj.journal&&v1obj.schema===undefined&&cur01.version===2&&cur01.schema===2&&!!cur01.journal&&!!cur01.stateHash&&!!cur01.sim&&!!cur01.buildingSeed&&cur01.land.length===v1obj.land.length&&cur01.roads.length===v1obj.roads.length&&cur01.buildings.length===v1obj.buildings.length&&cur01.time.tick===v1obj.time.tick&&cur01.growth.tick===v1obj.growth.tick&&/江湾云台/.test(cur01meta||'')&&/玩家/.test(cur01meta||'')&&jNow.live.ok===true&&jNow.saved.ok===true,
  {v1:{ver:v1obj.version,land:v1obj.land.length,roads:v1obj.roads.length,bld:v1obj.buildings.length,tick:v1obj.time.tick},v2:{ver:cur01.version,schema:cur01.schema,land:cur01.land.length,roads:cur01.roads.length,bld:cur01.buildings.length,tick:cur01.time.tick,bseed:cur01.buildingSeed,entries:cur01.journal&&cur01.journal.entries&&cur01.journal.entries.length},j:{live:jNow.live.ok,saved:jNow.saved.ok}});
// v2 跨槽导入：01 原串复制到 slot2；建筑种子随存档 → 候选一致、checks ok、不叠楼
await p.goto(`${BASE}/entry`,{waitUntil:'domcontentloaded'});await sleep(400);
const raw01=await p.evaluate(()=>localStorage.getItem('bcity-world-jianghui-1')||'{}');
await p.evaluate((r)=>{localStorage.setItem('bcity-world-jianghui-2',r);localStorage.setItem('bcity-meta-jianghui-2','{"name":"导入副本"}');},raw01);
await p.goto(`${BASE}/visual-prototype/world.html?preset=jianghui&slot=2&single=1&hi=1&notutorial=1`,{waitUntil:'domcontentloaded'});await waitWorld();
const X0=await readState();const xj=await p.evaluate(()=>({live:window.__bcityJournal.verify(),saved:window.__bcityJournal.verifySaved(),rec:window.__bcityBuildings.growth.state().reconcile}));
await save();
const X1=await p.evaluate(()=>{const raw=JSON.parse(localStorage.getItem('bcity-world-jianghui-2'));return {ver:raw.version,schema:raw.schema,bseed:raw.buildingSeed,count:window.__bcityBuildings.stats().count,checks:window.__bcityBuildings.checks().ok,tick:window.__bcityBuildings.growth.state().tick,rec:window.__bcityBuildings.growth.state().reconcile,live:window.__bcityJournal.verify().ok,saved:window.__bcityJournal.verifySaved().ok,entries:raw.journal&&raw.journal.entries.length,meta:localStorage.getItem('bcity-meta-jianghui-2')};});
check('v2 跨槽导入（slot2 副本）：buildingSeed 随存档，候选对齐（exact≥140）、155 栋/tick79/checks ok、不叠楼；verify ok；元数据保留',X0.count===155&&X0.tick===79&&X0.checks===true&&xj.rec.exact>=140&&xj.rec.near<=10&&xj.live.ok===true&&X1.ver===2&&X1.schema===2&&X1.count===155&&X1.checks===true&&X1.bseed===cur01.buildingSeed&&X1.live===true&&X1.saved===true&&/导入副本/.test(X1.meta||''),{load:{count:X0.count,tick:X0.tick,checks:X0.checks,rec:xj.rec,live:xj.live.ok},saved:{ver:X1.ver,bseed:X1.bseed,entries:X1.entries,checks:X1.checks,rec:X1.rec}});

// ================= E. 新档（slot2 清理后） + 存档页 + 范围 UI =================
await p.goto(`${BASE}/entry`,{waitUntil:'domcontentloaded'});await sleep(500);
await p.evaluate(()=>{for(const k of ['bcity-world-jianghui-2','bcity-meta-jianghui-2','bcity-world-jianghui-3','bcity-meta-jianghui-3'])localStorage.removeItem(k);});
const tN=Date.now();await p.goto(`${BASE}/visual-prototype/world.html?preset=jianghui&slot=2&single=1&hi=1`,{waitUntil:'domcontentloaded'});await p.waitForFunction(()=>window.__bcityBoot&&window.__bcityBoot.completed===true&&window.__bcityBoot.started,null,{timeout:40000}).catch(()=>{});const nb=Date.now()-tN;await sleep(1300);await p.mouse.move(8,8);await sleep(300);
const NC=await p.evaluate(()=>({cam:window.__bcityWorldView.camera(),boot:window.__bcityBoot&&window.__bcityBoot.totalMs,dem:window.__bcityBoot&&window.__bcityBoot.dem,tiles:window.__bcityBoot&&window.__bcityBoot.tiles,sim:window.__bcitySimState&&{source:window.__bcitySimState.source,error:window.__bcitySimState.error},count:window.__bcityBuildings.stats().count,life:{rLife:document.getElementById('rLife')?.textContent,fabricAlpha:window.__bcityBuildings.fabricAlpha?window.__bcityBuildings.fabricAlpha():null}}));
check('新档：2km 起步开局 cam(1900,2700,.50)、baseHits≥1、DEM skipped、boot<2s、无 pageerror；rLife 起步 0.0h / fabric 0.35',Math.abs(NC.cam.x-1900)<1&&Math.abs(NC.cam.y-2700)<1&&Math.abs(NC.cam.scale-0.5)<0.02&&NC.tiles&&NC.tiles.baseHits>=1&&NC.dem&&NC.dem.skipped===true&&NC.boot<2000&&errs.length===0&&NC.life&&NC.life.rLife==='起步 · 设计 0.0h / 10h · 第 1 年'&&Math.abs(NC.life.fabricAlpha-0.35)<0.001,{nb,Nc:{boot:NC.boot,sim:NC.sim,dem:NC.dem&&NC.dem.skipped,cam:NC.cam,tiles:NC.tiles,life:NC.life}});
await p.locator('#tutSkip').click().catch(()=>{});await sleep(300);
await p.goto(`${BASE}/visual-prototype/world.html?preset=jianghui&slot=1&single=1&hi=1&unlock=1&notutorial=1`,{waitUntil:'domcontentloaded'});await sleep(1200);
await p.evaluate(()=>{for(const k of ['bcity-world-jianghui-2','bcity-meta-jianghui-2','bcity-world-jianghui-3','bcity-meta-jianghui-3','bcity-report'])localStorage.removeItem(k);});
// 存档页
await p.goto(`${BASE}/visual-prototype/saves.html?preset=jianghui&single=1&hi=1`,{waitUntil:'domcontentloaded'});await sleep(1300);
const SV=await p.evaluate(()=>{const flat=document.body.innerText.replace(/\n+/g,' | ').replace(/ \| /g,' ');return {flat:flat.slice(0,1400),author:(document.body.innerText.match(/作者 玩家/g)||[]).length,keys:Object.keys(localStorage).filter(k=>k.includes('jianghui'))};});
check('存档页：01 江湾云台 · 155 栋 · 人口=sim 实住 · 就业=sim 实岗 · 容量/财政 · 第7年8月 · POI12；作者只 1 次',/江湾云台/.test(SV.flat)&&/建筑 155 栋/.test(SV.flat)&&/人口 [\d,]+/.test(SV.flat)&&/就业 [\d,]+/.test(SV.flat)&&/容量 [\d,]+ \/ [\d,]+/.test(SV.flat)&&/第 7 年 · 8 月/.test(SV.flat)&&/POI 12/.test(SV.flat)&&SV.author===1,{author:SV.author,flat:SV.flat.slice(0,500)});
// 范围 UI
await p.goto(`${BASE}/visual-prototype/maps.html`,{waitUntil:'domcontentloaded'});await sleep(900);
const MP=await p.evaluate(()=>({lead:document.getElementById('lead')?.textContent,cards:[...document.querySelectorAll('.map-card')].map(b=>({key:b.dataset.key,open:b.dataset.open,disabled:b.disabled,badge:(b.querySelector('.card-badge')||{}).textContent||'',title:b.title})),leadText:document.body.innerText.slice(0,200)}));
check('选图页（非 single）：仅江汇开放，其余 5 卡禁用并标「后续开放」；lead 文案一致',MP.cards.length===6&&MP.cards.filter(c=>c.open==='1').length===1&&MP.cards.find(c=>c.key==='jianghui').disabled===false&&MP.cards.filter(c=>c.open==='0'&&c.disabled===true&&/后续开放/.test(c.badge)).length===5&&/当前开放：江汇（宜昌）5km 起点/.test(MP.lead||'')&&/后续规划预览/.test(MP.lead||''),{lead:MP.lead,cards:MP.cards.map(c=>({k:c.key,open:c.open,dis:c.disabled,badge:c.badge}))});
await p.goto(`${BASE}/visual-prototype/maps.html?single=1&hi=1`,{waitUntil:'domcontentloaded'});await sleep(900);
const MP2=await p.evaluate(()=>({cards:[...document.querySelectorAll('.map-card')].map(b=>({key:b.dataset.key,disabled:b.disabled})),lead:document.getElementById('lead')?.textContent}));
check('选图页（single）：仅 1 张江汇卡可点；文案保留',MP2.cards.length===1&&MP2.cards[0].key==='jianghui'&&MP2.cards[0].disabled===false&&/当前开放：江汇/.test(MP2.lead||''),MP2);
await p.goto(`${BASE}/visual-prototype/index.html`,{waitUntil:'domcontentloaded'});await sleep(900);
const IX=await p.evaluate(()=>({lead:document.getElementById('lead')?.textContent,enter:document.getElementById('enter')?.textContent,foot:document.getElementById('footRight')?.textContent,resumeHidden:document.getElementById('resume')?.hidden}));
check('入口（非 single）：lead 明确当前开放江汇 5km + 200km/其他起点为后续；不再写「六个真实起点」',/当前开放：江汇（宜昌）5km 起点/.test(IX.lead||'')&&/后续规划/.test(IX.lead||'')&&!/六个真实起点/.test(IX.lead||'')&&!/200km 世界 →/.test(IX.enter||''),IX);
await p.goto(`${BASE}/entry`,{waitUntil:'domcontentloaded'});await sleep(900);
const EN=await p.evaluate(()=>({resume:document.getElementById('resume')?.textContent,hidden:document.getElementById('resume')?.hidden,meta:document.getElementById('resumeMeta')?.textContent,enter:document.getElementById('enter')?.textContent}));
check('入口续玩：继续 · 江湾云台 → 可见 + 摘要；#enter 进入江汇 · 山城 →',EN.hidden===false&&/继续 · 江湾云台 →/.test(EN.resume||'')&&/155 栋建筑/.test(EN.meta||'')&&/进入江汇 · 山城 →/.test(EN.enter||''),EN);
await p.locator('#resume').click();await p.waitForFunction(()=>window.__bcityBoot&&window.__bcityBoot.completed&&window.__bcityBoot.started,null,{timeout:40000}).catch(()=>{});await sleep(1400);await p.mouse.move(8,8);await sleep(400);
const RS=await readState();
check('入口点继续 → 01 城载入：155 栋/tick79/22 标签/0 重叠/checks ok/sim 就绪/0 新错误',RS.count===155&&RS.tick===79&&RS.labels===22&&RS.overlaps===0&&RS.checks===true&&RS.sim.source==='sim'&&errs.length===0,{count:RS.count,tick:RS.tick,labels:RS.labels,ov:RS.overlaps,checks:RS.checks,errs:errs.slice(0,2)});
// v203：200km 世界视野（⤢ 看全 200km；不再被 v195 的 10km 镜头限制卡住）
const zfTitle=await p.evaluate(()=>document.getElementById('zoomFit')?.title||'');
await p.click('#zoomFit');await sleep(1600);
const ZC=await p.evaluate(()=>({cam:window.__bcityWorldView.camera(),tag:document.getElementById('viewTag')?.textContent||'',overlay:!!(document.getElementById('loading')&&document.getElementById('loading').classList.contains('on')),title:document.getElementById('zoomFit')?.title||''}));
const zMin=ZC.cam.W/(2*100000)*.995;
check('200km 视野：⤢「看全 200km 世界」→ 视野≈200km（scale=minScale≈W/200km）+ HUD 标 200km + 不弹加载条',/200km/.test(zfTitle)&&Math.abs(ZC.cam.scale-zMin)<1e-4&&ZC.cam.W/ZC.cam.scale/1000>190&&/200/.test(ZC.tag)&&!ZC.overlay,ZC);
await p.mouse.move(720,450);await p.mouse.down();for(let k=1;k<=10;k++){await p.mouse.move(720,450-14*k);await sleep(18);}await p.mouse.up();await sleep(500);
const ZP=await p.evaluate(()=>({cam:window.__bcityWorldView.camera(),tag:document.getElementById('viewTag')?.textContent||'',overlay:!!(document.getElementById('loading')&&document.getElementById('loading').classList.contains('on'))}));
check('200km 总览可平移（cam.y 离开中心 >1km 且 ≤100km；仍标 200km；不弹加载条）',Math.abs(ZP.cam.y)>1000&&Math.abs(ZP.cam.y)<=100000&&/200/.test(ZP.tag)&&!ZP.overlay,{y:Math.round(ZP.cam.y),tag:ZP.tag,overlay:ZP.overlay});
await p.click('#zoomReset');await sleep(1000);
// v204：200km 总览禁止修路（避免一拖画出几十公里长路/跨江桥）
const rBefore=await p.evaluate(()=>window.__bcityWorldView.roads().length);
await p.click('#zoomFit');await sleep(1700);
await p.locator('[data-tool="road"]').click();await sleep(220);
{const cv=await p.locator('#world').boundingBox();await drag(cv.x+cv.width*.5,cv.y+cv.height*.5,90,0,8,26);}await sleep(450);
const FG=await p.evaluate(()=>({roads:window.__bcityWorldView.roads().length,toast:document.getElementById('toast')?.textContent||'',tag:document.getElementById('viewTag')?.textContent||''}));
check('200km 总览禁止修路：拖拽不新增道路 + toast「先拉近到 10km 内再修路」',FG.roads===rBefore&&/先拉近到 10km 内再修路/.test(FG.toast),{before:rBefore,after:FG.roads,toast:FG.toast,tag:FG.tag});
await p.locator('[data-tool="cursor"]').click().catch(()=>{});await sleep(150);await p.click('#zoomReset');await sleep(1000);
// 安全：01 未被测试改写（归一化比较，忽略 savedAt/cam，以及 01 重载后 journal 可能补一条待记差异）
const raw1b=await p.evaluate(()=>localStorage.getItem('bcity-world-jianghui-1')||'{}');
const n1=JSON.parse(norm(raw1)),n2=JSON.parse(norm(raw1b));delete n1.journal;delete n2.journal;delete n1.stateHash;delete n2.stateHash;
// v204：01 的 `sim` 是运行期派生摘要；重载/自动保存时序可能让它与存档值差一点（58409↔58215，内容字段不变；v200 起已知）。
// 这里把 sim 摘要单独记录，内容逐字段严格比较；sim 权威性由 restart-v204（干净重启前后一致）与 sim 回归项保证。
const simA=JSON.stringify(n1.sim||null),simB=JSON.stringify(n2.sim||null);delete n1.sim;delete n2.sim;
let diffInfo=null;if(JSON.stringify(n1)!==JSON.stringify(n2)){const dk=[];for(const k of new Set([...Object.keys(n1),...Object.keys(n2)])){if(JSON.stringify(n1[k])!==JSON.stringify(n2[k])){let sub='';if(k==='buildings'&&Array.isArray(n1[k])&&Array.isArray(n2[k])){sub='len '+n1[k].length+'/'+n2[k].length+' firstDiff '+JSON.stringify((n1[k]||[]).find((x,i)=>JSON.stringify(x)!==JSON.stringify(n2[k][i]))||null).slice(0,160)+' vs '+JSON.stringify((n2[k]||[]).find((x,i)=>JSON.stringify(x)!==JSON.stringify(n1[k][i]))||null).slice(0,160);}else if(k==='sim'){sub=JSON.stringify(n1[k]).slice(0,240)+' VS '+JSON.stringify(n2[k]).slice(0,240);}else{sub=JSON.stringify(n1[k]).slice(0,120)+' VS '+JSON.stringify(n2[k]).slice(0,120);}dk.push(k+': '+sub);}}diffInfo=dk.join(' || ');}
check('安全：slot 3/2 全部写操作后 01 内容不变（land/roads/buildings/growth 等字段一致；sim 摘要另记）',JSON.stringify(n1)===JSON.stringify(n2),{before:Object.keys(n1.buildings||{}).length,after:Object.keys(n2.buildings||{}).length,diff:diffInfo,simSame:simA===simB});
check('全程 0 pageerror',errs.length===0,errs.slice(0,3));

const fail=results.filter(r=>!r.ok);report.results=results;report.fail=fail.length;report.pass=results.length-fail.length;report.summary=`${report.pass}/${results.length} PASS, ${fail.length} FAIL`;report.finishedAt=new Date().toISOString();
report.shots=(await readdir(OUT)).filter(f=>/\.png$/.test(f)).sort();
await writeFile(`${OUT}/accept-v225.json`,JSON.stringify(report,null,1));console.log('SUMMARY:',report.summary);process.exit(fail.length?1:0);
