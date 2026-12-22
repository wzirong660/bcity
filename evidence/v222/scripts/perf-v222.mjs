import { chromium } from 'playwright';import { readFileSync } from 'node:fs';const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const BASE01=JSON.parse(readFileSync('00_总揽/验收/整地道路地形修复-v221/restart/restart-v221-baseline.json','utf8')).state.raw;
const b=await chromium.connectOverCDP('http://127.0.0.1:9222');const p=b.contexts()[0].pages().slice(-1)[0];const errs=[];p.on('pageerror',e=>errs.push(String(e)));
const clean=async()=>p.evaluate(({raw})=>{for(const k of Object.keys(localStorage)){if(/^bcity-(world|meta|backup)-jianghui-[23](-|$)/.test(k)||k==='bcity-guide-min'||k.startsWith('bcity-starter-celebrated')||k==='bcity-tutorial-done'||k==='bcity-report'||k==='bcity-adv-tools'||k==='bcity-metro-cover')localStorage.removeItem(k);}localStorage.setItem('bcity-world-jianghui-1',raw);},{raw:BASE01});
const go=async(slot,extra='')=>{await p.goto(`http://127.0.0.1:47801/visual-prototype/world.html?preset=jianghui&slot=${slot}&single=1&hi=1&notutorial=1${extra}`,{waitUntil:'domcontentloaded'});await p.waitForFunction(()=>window.__bcityBoot&&window.__bcityBoot.completed&&window.__bcityWorldView,null,{timeout:40000}).catch(()=>{});await sleep(1500);};
await p.goto('http://127.0.0.1:47801/visual-prototype/index.html?single=1',{waitUntil:'domcontentloaded'});await clean();
await go(2,'');await p.evaluate(()=>window.__bcityRoadDebug.view(2910,2910,.5));await sleep(800);
const c=await p.evaluate(()=>window.__bcityWorldView.camera());const sp=(x,y)=>({x:(x-c.x)*c.scale+c.W/2,y:(y-c.y)*c.scale+c.H/2});
const dragW=async(a,b2,wait=750)=>{const A=sp(a[0],a[1]),B=sp(b2[0],b2[1]);await p.mouse.move(A.x,A.y);await sleep(60);await p.mouse.down();await sleep(50);for(let k=1;k<=7;k++){await p.mouse.move(A.x+(B.x-A.x)*k/7,A.y+(B.y-A.y)*k/7);await sleep(20);}await sleep(60);await p.mouse.up();await sleep(wait);};
await p.locator('[data-tool="road"]').click();await sleep(250);
for(const [a,b2] of [[[2540,2460],[3260,2460]],[[3340,2500],[3340,3300]],[[3300,3340],[2500,3340]],[[2460,3300],[2460,2500]]])await dragW(a,b2);
const det=await p.evaluate(()=>{const t0=performance.now();window.__bcityBlocks.invalidate();const bs=window.__bcityBlocks.blocks();const t1=performance.now();const t2=performance.now();const b2=window.__bcityBlocks.blocks();const t3=performance.now();return{firstMs:+(t1-t0).toFixed(1),secondMs:+(t3-t2).toFixed(1),n:bs.length};});
await p.locator('[data-tool="zone"]').click();await sleep(300);
const q=sp(2910,2910);
await p.evaluate(()=>{window.__raf=[];const t0=performance.now();const rg=t=>{window.__raf.push(t-t0);if(t-t0<2500)requestAnimationFrame(rg);};requestAnimationFrame(rg);});
for(let k=0;k<40;k++){await p.mouse.move(q.x-120+k*6,q.y-80+(k%7)*12);await sleep(22);}
const perf=await p.evaluate(()=>{const a=window.__raf;const d=[];for(let i=1;i<a.length;i++)d.push(+(a[i]-a[i-1]).toFixed(1));d.sort((x,y)=>x-y);return{n:d.length,p50:d[Math.floor(d.length*.5)],p95:d[Math.floor(d.length*.95)],max:d[d.length-1]};});
// old save compat: block=0 fresh, save, reload without param
await p.goto('http://127.0.0.1:47801/visual-prototype/index.html?single=1',{waitUntil:'domcontentloaded'});await clean();
await go(3,'&block=0');await p.evaluate(()=>window.__bcityRoadDebug.view(2910,2910,.5));await sleep(700);
await p.locator('[data-tool="road"]').click();await sleep(250);await dragW([2540,2460],[3260,2460]);await sleep(700);await p.locator('#save').click();await sleep(500);
await go(3,'');const oldCompat=await p.evaluate(()=>({mode:window.__bcityWorldView.zoneMode(),rawMode:JSON.parse(localStorage.getItem('bcity-world-jianghui-3')||'{}').zoneMode||null,guide:document.getElementById('guideCard')?.innerText?.slice(0,80),blocks:window.__bcityBlocks.blocks().length}));
console.log(JSON.stringify({det,perf,oldCompat,errs},null,1).slice(0,1800));await b.close();
