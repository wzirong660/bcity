#!/usr/bin/env node
// v224 大城性能基线：10h 真实城（189 栋）→ 注入到 1000 栋（合成压力，仅性能测量）→ 对照 buildingChecks / zone hover / pan / elev 层。
import { chromium } from 'playwright';import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';import { join } from 'node:path';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const OUT=process.env.BIGCITY_OUT||'evidence/v224/bigcity';mkdirSync(OUT,{recursive:true});
const SAVE=readFileSync(process.env.BIGCITY_SAVE||'evidence/v224/longrun/final-save.json','utf8');
const b=await chromium.connectOverCDP('http://127.0.0.1:9222');const p=b.contexts()[0].pages().slice(-1)[0];const errs=[];p.on('pageerror',e=>errs.push(String(e)));
const out={when:new Date().toISOString(),source:'v224 10h longrun final-save (real 189 栋/441 格) + synthetic clones to 1000',cases:{},errs};
const log=(...a)=>console.log(...a);
try{
  await p.goto('http://127.0.0.1:47801/visual-prototype/index.html?single=1',{waitUntil:'domcontentloaded'});
  await p.evaluate(({raw})=>{for(const k of Object.keys(localStorage)){if(/^bcity-(world|meta|backup)-jianghui-[23](-|$)/.test(k)||k==='bcity-guide-min'||k.startsWith('bcity-starter-celebrated')||k==='bcity-tutorial-done'||k==='bcity-tutorial-block-done'||k==='bcity-report'||k==='bcity-adv-tools'||k==='bcity-metro-cover')localStorage.removeItem(k);}localStorage.setItem('bcity-world-jianghui-2',raw);localStorage.setItem('bcity-meta-jianghui-2','{"name":"大城性能基线"}');},{raw:SAVE});
  await p.goto('http://127.0.0.1:47801/visual-prototype/world.html?preset=jianghui&slot=2&single=1&hi=1&notutorial=1',{waitUntil:'domcontentloaded'});
  await p.waitForFunction(()=>window.__bcityBoot&&window.__bcityBoot.completed&&window.__bcityWorldView&&window.__bcityBuildings,null,{timeout:40000}).catch(()=>{});await sleep(1800);
  await p.evaluate(()=>window.__bcityRoadDebug.view(2940,2960,.25));await sleep(900);
  await p.evaluate(()=>window.__bcityTime.pause());
  const measure=async(label)=>{const cv=await p.locator('#world').boundingBox();const cx=cv.x+cv.width/2,cy=cv.y+cv.height/2;const r={};const run=async(fn)=>{await p.evaluate(()=>{window.__raf=[];window.__lt=[];try{window.__lo&&window.__lo.disconnect();}catch(e){}try{window.__lo=new PerformanceObserver(l=>{for(const e of l.getEntries())window.__lt.push(Math.round(e.duration));}).observe({entryTypes:['longtask']});}catch(e){}const t0=performance.now();const rg=t=>{window.__raf.push(t-t0);if(t-t0<1500)requestAnimationFrame(rg);};requestAnimationFrame(rg);});await fn();await sleep(650);return await p.evaluate(()=>{const a=(window.__raf||[]).slice().sort((x,y)=>x-y);const d=[];for(let i=1;i<a.length;i++)d.push(a[i]-a[i-1]);d.sort((x,y)=>x-y);const q=f=>d.length?+d[Math.min(d.length-1,Math.floor(d.length*f))].toFixed(1):null;return{rafP50:q(.5),rafP95:q(.95),max:d[d.length-1]||null,over33:d.filter(x=>x>33).length,lt:(window.__lt||[]).filter(x=>x>=20),n:d.length};});};
    await p.locator('[data-tool="cursor"]').click();await sleep(200);
    r.pan=await run(async()=>{await p.mouse.move(cx,cy);await p.mouse.down();for(let i=1;i<=16;i++){await p.mouse.move(cx+i*8,cy+i*3);await sleep(24);}await p.mouse.up();});
    await p.locator('[data-tool="zone"]').click();await sleep(250);
    r.zoneHover=await run(async()=>{for(let i=0;i<40;i++){await p.mouse.move(cx-150+i*8,cy-80+(i%9)*14);await sleep(22);}});
    await p.locator('[data-tool="cursor"]').click();await sleep(150);
    await p.evaluate(()=>window.__bcityTerrain.setLayer('elev'));await sleep(500);
    r.elevPan=await run(async()=>{await p.mouse.move(cx,cy);await p.mouse.down();for(let i=1;i<=14;i++){await p.mouse.move(cx+i*6,cy+i*2);await sleep(24);}await p.mouse.up();});
    await p.evaluate(()=>window.__bcityTerrain.setLayer(''));await sleep(250);
    const chk=await p.evaluate(()=>{const times=[];for(let i=0;i<4;i++){const t=performance.now();const c=window.__bcityBuildings.checks();times.push(+(performance.now()-t).toFixed(1));if(i===0)window.__chkViol=Object.fromEntries(Object.entries(c.checks||{}).filter(([k,v])=>Array.isArray(v)&&v.length).map(([k,v])=>[k,v.length]));}return{times,cold:times[0],warm:times.slice(1),viol:window.__chkViol||{}};});
    r.checks=chk;r.bld=await p.evaluate(()=>window.__bcityBuildings.stats().count);r.zones=await p.evaluate(()=>window.__bcityWorldView.landCells().length);r.memory=await p.evaluate(()=>performance.memory?performance.memory.usedJSHeapSize:null);
    out.cases[label]=r;log(label,JSON.stringify(r).slice(0,700));return r;
  };
  await measure('B189-real');
  await p.screenshot({path:join(OUT,'01-189-real.png')});
  // inject synthetic clones to 1000
  const inj=await p.evaluate(()=>{const B=window.__bcityBuildings;const arr=B.all();const before=arr.length;const orig=arr.slice();let i=0;while(arr.length<1000){const src=orig[i%orig.length];const c=JSON.parse(JSON.stringify(src));c.id='syn'+(++i);c.synthetic=true;const k=Math.floor(i/12);c.footprint.x+=((i%9)-4)*38;c.footprint.y+=((k%9)-4)*38;arr.push(c);}return{before,after:arr.length};});
  log('injected',JSON.stringify(inj));
  await sleep(700);await p.screenshot({path:join(OUT,'02-1000-synthetic.png')});
  await measure('B1000-synthetic');
  // cleanup
  await p.goto('http://127.0.0.1:47801/visual-prototype/index.html?single=1',{waitUntil:'domcontentloaded'});
  await p.evaluate(()=>{for(const k of Object.keys(localStorage)){if(/^bcity-(world|meta|backup)-jianghui-[23](-|$)/.test(k)||k==='bcity-guide-min'||k.startsWith('bcity-starter-celebrated')||k==='bcity-tutorial-done'||k==='bcity-tutorial-block-done'||k==='bcity-report'||k==='bcity-adv-tools'||k==='bcity-metro-cover')localStorage.removeItem(k);}});
  writeFileSync(join(OUT,'perf.json'),JSON.stringify(out,null,1));log('DONE errs',errs.length);
}catch(e){out.error=String(e&&e.stack||e);out.errs=errs;writeFileSync(join(OUT,'perf.json'),JSON.stringify(out,null,1));console.error('BIGCITY_ERR',String(e&&e.stack||e));}
await b.close();
