import { chromium } from 'playwright';import { readFileSync, writeFileSync } from 'node:fs';const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const BASE01=JSON.parse(readFileSync('00_总揽/验收/整地道路地形修复-v221/restart/restart-v221-baseline.json','utf8')).state.raw;
const b=await chromium.connectOverCDP('http://127.0.0.1:9222');const p=b.contexts()[0].pages().slice(-1)[0];const errs=[];p.on('pageerror',e=>errs.push(String(e)));
const out={};const clean=async()=>p.evaluate(({raw})=>{for(const k of Object.keys(localStorage)){if(/^bcity-(world|meta|backup)-jianghui-[23](-|$)/.test(k)||k==='bcity-guide-min'||k.startsWith('bcity-starter-celebrated')||k==='bcity-tutorial-done'||k==='bcity-report'||k==='bcity-adv-tools'||k==='bcity-metro-cover')localStorage.removeItem(k);}localStorage.setItem('bcity-world-jianghui-1',raw);},{raw:BASE01});
const go=async(slot,extra='')=>{await p.goto(`http://127.0.0.1:47801/visual-prototype/world.html?preset=jianghui&slot=${slot}&single=1&hi=1${extra}`,{waitUntil:'domcontentloaded'});await p.waitForFunction(()=>window.__bcityBoot&&window.__bcityBoot.completed&&window.__bcityWorldView,null,{timeout:40000}).catch(()=>{});await sleep(1500);};
// 1) RELOAD current block save slot2
await go(2,'&notutorial=1');
out.reload=await p.evaluate(()=>{const raw=JSON.parse(localStorage.getItem('bcity-world-jianghui-2')||'{}');const land=raw.land||[];return{mode:window.__bcityWorldView.zoneMode(),zoneModeRaw:raw.zoneMode,blocks:window.__bcityBlocks.blocks().map(b=>({label:b.label,cells:b.cells.length,comms:b.comms,hb:b.hasBuildings})),bld:window.__bcityBuildings.all().length,checks:window.__bcityBuildings.checks().ok,comm:window.__bcityCommunities?.list?.()?.map(c=>({name:c.name,style:c.style})),tier:document.getElementById('tierName')?.textContent,guide:document.getElementById('guideCard')?.innerText?.slice(0,160),dock:document.querySelector('.tool[data-tool="zone"]')?.textContent,sch:document.querySelector('#zoneBar [data-zone="school"]')?.style.display,time:raw.time};});
// 2) TUTORIAL fresh slot3
await p.goto('http://127.0.0.1:47801/visual-prototype/index.html?single=1',{waitUntil:'domcontentloaded'});await clean();
await go(3,'&tutorial=1');
out.tut1=await p.evaluate(()=>({on:document.getElementById('tutorial')?.style.display,title:document.getElementById('tutTitle')?.textContent,step:document.getElementById('tutStep')?.textContent,text:document.getElementById('tutText')?.textContent?.slice(0,60)}));
await p.locator('#tutNext').click();await sleep(500);out.tut2=await p.evaluate(()=>({title:document.getElementById('tutTitle')?.textContent,step:document.getElementById('tutStep')?.textContent,tool:document.querySelector('.tool.on')?.dataset.tool}));
await p.screenshot({path:'/tmp/v222/50-tutorial-block.png'});
for(let i=0;i<4;i++){await p.locator('#tutNext').click();await sleep(350);}
out.tutEnd=await p.evaluate(()=>({title:document.getElementById('tutTitle')?.textContent,hidden:document.getElementById('tutorial')?.style.display,tutDone:localStorage.getItem('bcity-tutorial-done')}));
// 3) UNDO/REDO on fresh slot3 block mode (tutorial hidden)
await p.goto('http://127.0.0.1:47801/visual-prototype/index.html?single=1',{waitUntil:'domcontentloaded'});await clean();
await go(3,'&notutorial=1');
await p.evaluate(()=>window.__bcityRoadDebug.view(2910,2910,.5));await sleep(800);
const c=await p.evaluate(()=>window.__bcityWorldView.camera());const sp=(x,y)=>({x:(x-c.x)*c.scale+c.W/2,y:(y-c.y)*c.scale+c.H/2});
const dragW=async(a,b2,wait=750)=>{const A=sp(a[0],a[1]),B=sp(b2[0],b2[1]);await p.mouse.move(A.x,A.y);await sleep(60);await p.mouse.down();await sleep(50);for(let k=1;k<=7;k++){await p.mouse.move(A.x+(B.x-A.x)*k/7,A.y+(B.y-A.y)*k/7);await sleep(20);}await sleep(60);await p.mouse.up();await sleep(wait);};
out.blockPerf=await p.evaluate(()=>{const t0=performance.now();window.__bcityBlocks.invalidate();const bs=window.__bcityBlocks.blocks();const t1=performance.now();return{ms:+(t1-t0).toFixed(1),n:bs.length};});
await p.locator('[data-tool="road"]').click();await sleep(250);
for(const [a,b2] of [[[2540,2460],[3260,2460]],[[3340,2500],[3340,3300]],[[3300,3340],[2500,3340]],[[2460,3300],[2460,2500]]])await dragW(a,b2);
await p.locator('[data-tool="zone"]').click();await sleep(250);const q=sp(2910,2910);await p.mouse.move(q.x,q.y);await sleep(400);await p.mouse.click(q.x,q.y);await sleep(500);
await p.locator('#blockBubble [data-btype="res"]').click();await sleep(900);await p.evaluate(()=>window.__bcityTime.pause());await sleep(200);
out.beforeUndo=await p.evaluate(()=>({zoned:JSON.parse(localStorage.getItem('bcity-world-jianghui-3')||'{}').land?.filter(([k,v])=>v.zoneId).length,prep:JSON.parse(localStorage.getItem('bcity-world-jianghui-3')||'{}').prep?.length,undo:window.__bcityUndo.size(),blocks:window.__bcityBlocks.blocks().map(b=>({label:b.label,res:b.res}))}));
await p.evaluate(()=>window.__bcityUndo.undo());await sleep(700);
out.afterUndo=await p.evaluate(()=>({zoned:JSON.parse(localStorage.getItem('bcity-world-jianghui-3')||'{}').land?.filter(([k,v])=>v.zoneId).length,prep:JSON.parse(localStorage.getItem('bcity-world-jianghui-3')||'{}').prep?.length,undo:window.__bcityUndo.size(),redo:window.__bcityUndo.redoSize(),landNow:(()=>{let n=0;for(const k of Object.keys(localStorage)){}return null})(),blocks:window.__bcityBlocks.blocks().map(b=>({label:b.label,res:b.res}))}));
await p.evaluate(()=>window.__bcityUndo.redo());await sleep(700);
out.afterRedo=await p.evaluate(()=>({zoned:JSON.parse(localStorage.getItem('bcity-world-jianghui-3')||'{}').land?.filter(([k,v])=>v.zoneId).length,prep:JSON.parse(localStorage.getItem('bcity-world-jianghui-3')||'{}').prep?.length,undo:window.__bcityUndo.size(),redo:window.__bcityUndo.redoSize(),blocks:window.__bcityBlocks.blocks().map(b=>({label:b.label,res:b.res})),checks:window.__bcityBuildings.checks().ok}));
// bubble after buildings + add community + undo
await sleep(2500);await p.evaluate(()=>window.__bcityTime.pause());await p.mouse.move(q.x,q.y);await sleep(250);await p.mouse.click(q.x,q.y);await sleep(500);
out.bubble2=await p.evaluate(()=>document.getElementById('blockBubble')?.innerText?.slice(0,260));
await p.screenshot({path:'/tmp/v222/51-bubble-existing.png'});
const cbtn=await p.locator('#blockBubble [data-bact="comm"]').count();out.commBtn=cbtn;
if(cbtn){await p.locator('#blockBubble [data-bact="comm"]').click();await sleep(800);}
out.afterComm=await p.evaluate(()=>({comms:window.__bcityCommunities?.list?.()?.map(c=>({name:c.name,cells:c.cells.length})),checks:window.__bcityBuildings.checks().ok,labels:window.__bcityLabels?.drawn}));
if(cbtn){await p.evaluate(()=>window.__bcityUndo.undo());await sleep(600);}
out.afterCommUndo=await p.evaluate(()=>({comms:window.__bcityCommunities?.list?.()?.map(c=>({name:c.name,cells:c.cells.length})),checks:window.__bcityBuildings.checks().ok}));
// 4) OLD SAVE compat: old control slot3 was overwritten; use slot2? save copy? skip; test 01 now
await p.goto('http://127.0.0.1:47801/visual-prototype/index.html?single=1',{waitUntil:'domcontentloaded'});await p.evaluate(({raw})=>localStorage.setItem('bcity-world-jianghui-1',raw),{raw:BASE01});
await go(1,'&notutorial=1');await sleep(500);
out.one=await p.evaluate(()=>{const raw=JSON.parse(localStorage.getItem('bcity-world-jianghui-1')||'{}');return{mode:window.__bcityWorldView.zoneMode(),dock:document.querySelector('.tool[data-tool="zone"]')?.textContent,sch:document.querySelector('#zoneBar [data-zone="school"]')?.style.display,blocks:(()=>{try{return window.__bcityBlocks.blocks().length}catch(e){return 'err'}})(),guide:document.getElementById('guideCard')?.innerText?.slice(0,100),bld:window.__bcityBuildings.all().length,labels:window.__bcityLabels?.drawn,checks:window.__bcityBuildings.checks().ok,ov:window.__bcityBuildings.checks().checks.overlap.length,tier:document.getElementById('tierName')?.textContent,rawKeys:Object.keys(raw).sort().join(',')};});
out.errs=errs;writeFileSync('/tmp/v222/test-v222.json',JSON.stringify(out,null,1));
console.log(JSON.stringify({reload:out.reload,tut1:out.tut1,tut2:out.tut2,tutEnd:out.tutEnd,blockPerf:out.blockPerf,beforeUndo:out.beforeUndo,afterUndo:out.afterUndo,afterRedo:out.afterRedo,bubble2:out.bubble2,commBtn:out.commBtn,afterComm:out.afterComm,afterCommUndo:out.afterCommUndo,one:out.one,errs:out.errs},null,1).slice(0,4200));await b.close();
