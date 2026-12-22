import { chromium } from 'playwright';import { readFileSync, writeFileSync } from 'node:fs';const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const BASE01=JSON.parse(readFileSync('00_总揽/验收/整地道路地形修复-v221/restart/restart-v221-baseline.json','utf8')).state.raw;
const b=await chromium.connectOverCDP('http://127.0.0.1:9222');const p=b.contexts()[0].pages().slice(-1)[0];const errs=[];p.on('pageerror',e=>errs.push(String(e)));
const clean=async()=>p.evaluate(({raw})=>{for(const k of Object.keys(localStorage)){if(/^bcity-(world|meta|backup)-jianghui-[23](-|$)/.test(k)||k==='bcity-guide-min'||k.startsWith('bcity-starter-celebrated')||k==='bcity-tutorial-done'||k==='bcity-report'||k==='bcity-adv-tools'||k==='bcity-metro-cover')localStorage.removeItem(k);}localStorage.setItem('bcity-world-jianghui-1',raw);},{raw:BASE01});
await p.goto('http://127.0.0.1:47801/visual-prototype/index.html?single=1',{waitUntil:'domcontentloaded'});await clean();
await p.goto('http://127.0.0.1:47801/visual-prototype/world.html?preset=jianghui&slot=2&single=1&hi=1&notutorial=1',{waitUntil:'domcontentloaded'});
await p.waitForFunction(()=>window.__bcityBoot&&window.__bcityBoot.completed&&window.__bcityWorldView&&window.__bcityBlocks,null,{timeout:40000}).catch(()=>{});await sleep(1600);
await p.screenshot({path:'/tmp/v222/final/01-fresh-block-mode.png'});
await p.evaluate(()=>window.__bcityRoadDebug.view(3400,2910,.42));await sleep(900);
const c=await p.evaluate(()=>window.__bcityWorldView.camera());const sp=(x,y)=>({x:(x-c.x)*c.scale+c.W/2,y:(y-c.y)*c.scale+c.H/2});
const dragW=async(a,b2,wait=750)=>{const A=sp(a[0],a[1]),B=sp(b2[0],b2[1]);await p.mouse.move(A.x,A.y);await sleep(60);await p.mouse.down();await sleep(50);for(let k=1;k<=7;k++){await p.mouse.move(A.x+(B.x-A.x)*k/7,A.y+(B.y-A.y)*k/7);await sleep(20);}await sleep(60);await p.mouse.up();await sleep(wait);};
await p.locator('[data-tool="road"]').click();await sleep(250);
for(const [a,b2] of [[[2520,2460],[3300,2460]],[[3360,2520],[3360,3300]],[[3300,3360],[2520,3360]],[[2460,3300],[2460,2520]],[[3440,2460],[4260,2460]],[[4320,2520],[4320,3360]],[[4260,3420],[3440,3420]],[[3420,3360],[3420,2520]]])await dragW(a,b2);
await sleep(700);await p.screenshot({path:'/tmp/v222/final/02-two-blocks.png'});
await p.locator('[data-tool="zone"]').click();await sleep(350);
const clickBlock=async(x,y)=>{const q=sp(x,y);await p.mouse.move(q.x,q.y);await sleep(500);await p.mouse.click(q.x,q.y);await sleep(650);};
await clickBlock(2910,2910);await p.screenshot({path:'/tmp/v222/final/03-block-hover-bubble.png'});
await p.locator('#blockBubble [data-btype="res"]').click();await sleep(1400);
const b2=await p.evaluate(()=>{const bs=window.__bcityBlocks.blocks();return bs.find(b=>b.cx>3500);});
await clickBlock(b2.cx,b2.cy);await p.screenshot({path:'/tmp/v222/final/04-compound-bubble.png'});
await p.locator('#blockBubble [data-btype="mixed"]').click();await sleep(2600);
await p.evaluate(()=>window.__bcityTime.pause());await sleep(300);await p.screenshot({path:'/tmp/v222/final/05-two-blocks-grown.png'});
const st1=await p.evaluate(()=>({tick:window.__bcityTime.tick,bld:window.__bcityBuildings.all().length,pop:document.getElementById('sPop')?.textContent,checks:window.__bcityBuildings.checks().ok,blocks:window.__bcityBlocks.blocks().map(b=>({label:b.label,mix:b.mix,res:b.res,com:b.com,park:b.park,comms:b.comms,hb:b.hasBuildings,conn:b.connected})),comms:window.__bcityCommunities?.list?.()?.map(c=>({name:c.name,style:c.style,cells:c.cells.length})),blockLabels:window.__bcityBlockLabels,guide:document.getElementById('guideCard')?.innerText?.slice(0,520),tier:document.getElementById('tierName')?.textContent}));
// avenue upgrade + school
await p.locator('[data-tool="road"]').click();await sleep(300);const rp=sp(2850,2460);await p.mouse.move(rp.x,rp.y);await sleep(250);await p.mouse.click(rp.x,rp.y);await sleep(600);
if(await p.locator('#roadBubble [data-up="avenue"]').count()){await p.locator('#roadBubble [data-up="avenue"]').click();await sleep(800);}
await p.locator('.use[data-amenity="school"]').click();await sleep(300);const sq=sp(2850,2600);await p.mouse.move(sq.x,sq.y);await sleep(350);await p.mouse.click(sq.x,sq.y);await sleep(1600);
await p.evaluate(()=>window.__bcityTime.pause());await sleep(300);await p.screenshot({path:'/tmp/v222/final/06-small-city.png'});
const st2=await p.evaluate(()=>({tier:document.getElementById('tierName')?.textContent,amen:JSON.parse(localStorage.getItem('bcity-world-jianghui-2')||'{}').amenities?.map(a=>a.type),roads:[...new Set(JSON.parse(localStorage.getItem('bcity-world-jianghui-2')||'{}').roads?.map(r=>r.level))],guide:document.getElementById('guideCard')?.innerText?.slice(0,220),checks:window.__bcityBuildings.checks().ok,bld:window.__bcityBuildings.all().length,pop:document.getElementById('sPop')?.textContent,toast:document.getElementById('toast')?.textContent}));
// reload
await p.locator('#save').click();await sleep(700);await p.reload({waitUntil:'domcontentloaded'});await p.waitForFunction(()=>window.__bcityBoot&&window.__bcityBoot.completed&&window.__bcityWorldView&&window.__bcityBlocks,null,{timeout:40000}).catch(()=>{});await sleep(1700);
await p.evaluate(()=>window.__bcityRoadDebug.view(3400,2910,.42));await sleep(1000);await p.screenshot({path:'/tmp/v222/final/07-reloaded.png'});
const st3=await p.evaluate(()=>({mode:window.__bcityWorldView.zoneMode(),blocks:window.__bcityBlocks.blocks().map(b=>({label:b.label,cells:b.cells.length,comms:b.comms,hb:b.hasBuildings})),comms:window.__bcityCommunities?.list?.()?.map(c=>({name:c.name,cells:c.cells.length})),bld:window.__bcityBuildings.all().length,checks:window.__bcityBuildings.checks().ok,tier:document.getElementById('tierName')?.textContent,guide:document.getElementById('guideCard')?.innerText?.slice(0,180),time:window.__bcityTime.playing,dock:document.querySelector('.tool[data-tool="zone"]')?.textContent,sch:document.querySelector('#zoneBar [data-zone="school"]')?.style.display}));
const out={st1,st2,st3,errs};writeFileSync('/tmp/v222/final/demo-v222.json',JSON.stringify(out,null,1));
console.log(JSON.stringify(out,null,1).slice(0,3200));await b.close();
