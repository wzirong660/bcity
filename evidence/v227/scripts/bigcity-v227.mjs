#!/usr/bin/env node
// v227 大城性能基线（重叠干净版）：真实 10h 城 189 栋 + 811 个克隆楼排在城外环带（120m 格、避开已建，SAT 校验 0 重叠）→ 1000 栋。
// 目的：保留 Q13/Q14 压力测量，同时不再产生“重叠克隆”截图/违规噪音。
import { chromium } from 'playwright';import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';import { execSync } from 'node:child_process';import { join } from 'node:path';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const OUT=process.env.BIGCITY_OUT||'evidence/v227/bigcity';mkdirSync(OUT,{recursive:true});
const SRC=process.env.BCITY_SRC||process.cwd();const HEAD=(()=>{try{return execSync(`git -C "${SRC}" rev-parse --short HEAD`,{encoding:'utf8'}).trim();}catch(e){return null;}})();
const HTML=(()=>{try{return readFileSync(`${SRC}/visual-prototype/world.html`,'utf8');}catch(e){return '';}})();const JSVER=(HTML.match(/world\.js\?v=[^"']+/)||[])[0]||null;const CSSVER=(HTML.match(/world\.css\?v=[^"']+/)||[])[0]||null;
const SAVE=readFileSync(process.env.BIGCITY_SAVE||'evidence/v227/evidence/final-save.json','utf8');
const b=await chromium.connectOverCDP('http://127.0.0.1:9222');const p=b.contexts()[0].pages().slice(-1)[0];const errs=[],cerrs=[];p.on('pageerror',e=>errs.push(String(e)));p.on('console',m=>{if(m.type()==='error')cerrs.push(m.text().slice(0,200));});
const out={head:HEAD,versions:{js:JSVER,css:CSSVER,head:HEAD},when:new Date().toISOString(),source:'真实 10h 城 189 栋 + 城外环带克隆 811（120m 格、SAT 0 重叠）→ 1000',cases:{},errs,cerrs};
const log=(...a)=>console.log(...a);
const go=async(u)=>{await p.goto('http://127.0.0.1:47801'+u,{waitUntil:'domcontentloaded'});await p.waitForFunction(()=>window.__bcityBoot&&window.__bcityBoot.completed&&window.__bcityWorldView&&window.__bcityBuildings,null,{timeout:40000}).catch(()=>{});await sleep(1600);};
const clean=async()=>{await go('/visual-prototype/index.html?single=1');await p.evaluate(()=>{for(const k of Object.keys(localStorage)){if(/^bcity-(world|meta|backup)-jianghui-[23](-|$)/.test(k)||k==='bcity-guide-min'||k.startsWith('bcity-starter-celebrated')||k==='bcity-tutorial-done'||k==='bcity-tutorial-block-done'||k==='bcity-report'||k==='bcity-adv-tools'||k==='bcity-metro-cover')localStorage.removeItem(k);}});};
const measure=async(label)=>{const cv=await p.locator('#world').boundingBox();const cx=cv.x+cv.width/2,cy=cv.y+cv.height/2;const r={};const run=async(fn)=>{await p.evaluate(()=>{window.__raf=[];window.__lt=[];try{window.__lo&&window.__lo.disconnect();}catch(e){}try{window.__lo=new PerformanceObserver(l=>{for(const e of l.getEntries())window.__lt.push(Math.round(e.duration));}).observe({entryTypes:['longtask']});}catch(e){}const t0=performance.now();const rg=t=>{window.__raf.push(t-t0);if(t-t0<1500)requestAnimationFrame(rg);};requestAnimationFrame(rg);});await fn();await sleep(650);return await p.evaluate(()=>{const a=(window.__raf||[]).slice().sort((x,y)=>x-y);const d=[];for(let i=1;i<a.length;i++)d.push(a[i]-a[i-1]);d.sort((x,y)=>x-y);const q=f=>d.length?+d[Math.min(d.length-1,Math.floor(d.length*f))].toFixed(1):null;return{rafP50:q(.5),rafP95:q(.95),max:d[d.length-1]||null,over33:d.filter(x=>x>33).length,lt:(window.__lt||[]).filter(x=>x>=20),n:d.length};});};
  await p.locator('[data-tool="cursor"]').click();await sleep(200);
  r.pan=await run(async()=>{await p.mouse.move(cx,cy);await p.mouse.down();for(let i=1;i<=16;i++){await p.mouse.move(cx+i*8,cy+i*3);await sleep(24);}await p.mouse.up();});
  await p.locator('[data-tool="zone"]').click();await sleep(250);
  r.zoneHover=await run(async()=>{for(let i=0;i<40;i++){await p.mouse.move(cx-150+i*8,cy-80+(i%9)*14);await sleep(22);}});
  await p.locator('[data-tool="cursor"]').click();await sleep(150);
  await p.evaluate(()=>window.__bcityTerrain.setLayer('elev'));await sleep(500);
  r.elevPan=await run(async()=>{await p.mouse.move(cx,cy);await p.mouse.down();for(let i=1;i<=14;i++){await p.mouse.move(cx+i*6,cy+i*2);await sleep(24);}await p.mouse.up();});
  await p.evaluate(()=>window.__bcityTerrain.setLayer(''));await sleep(250);
  r.checks=await p.evaluate(()=>{const times=[];for(let i=0;i<4;i++){const t=performance.now();const c=window.__bcityBuildings.checks();times.push(+(performance.now()-t).toFixed(1));if(i===0)window.__ckv=Object.fromEntries(Object.entries(c.checks||{}).filter(([k,v])=>Array.isArray(v)&&v.length).map(([k,v])=>[k,v.length]));}const sc=window.__bcityBuildings.overlapScan(1.5);return{times,cold:times[0],warm:times.slice(1),viol:window.__ckv||{},overlapScan:sc.pairs.length};});
  r.bld=await p.evaluate(()=>window.__bcityBuildings.all().length);r.zones=await p.evaluate(()=>window.__bcityWorldView.landCells().length);r.memory=await p.evaluate(()=>performance.memory?performance.memory.usedJSHeapSize:null);
  out.cases[label]=r;log(label,JSON.stringify(r).slice(0,800));return r;
};
try{
  await clean();
  await go('/visual-prototype/world.html?preset=jianghui&slot=2&single=1&hi=1&notutorial=1');await p.evaluate(()=>window.__bcityTime.pause());
  await go('/visual-prototype/index.html?single=1');await p.evaluate((raw)=>localStorage.setItem('bcity-world-jianghui-2',raw),SAVE);
  await go('/visual-prototype/world.html?preset=jianghui&slot=2&single=1&hi=1&notutorial=1');await p.evaluate(()=>window.__bcityTime.pause());
  await p.evaluate(()=>window.__bcityRoadDebug.view(2940,2960,.22));await sleep(800);
  await measure('B189-real');
  await p.screenshot({path:join(OUT,'01-189-real.png')});
  const inj=await p.evaluate(()=>{
    const B=window.__bcityBuildings;const arr=B.all();const real=arr.slice();
    // 选可克隆原型：非地标、非公园，fpBounds 最大边 ≤ 104m
    const cands=real.filter(b=>!b.landmark&&b.type!=="park"&&b.footprint&&b.footprint.rects&&b.footprint.rects.length);
    const maxDim=b=>{const s=b.footprint;let m=0;for(const r of s.rects){const ra=(s.ang||0)+(r.a||0);const ex=Math.abs(Math.cos(ra))*r.w/2+Math.abs(Math.sin(ra))*r.h/2,ey=Math.abs(Math.sin(ra))*r.w/2+Math.abs(Math.cos(ra))*r.h/2;m=Math.max(m,ex*2,ey*2);}return m;};
    const elig=cands.filter(b=>maxDim(b)<=104);const placed=real.slice();const added=[];let idx=0,attempts=0;const SP=120;
    const cityPad=120,ringMin=30,ringMax=4970;
    const positions=[];for(let y=ringMin;y<=ringMax;y+=SP)for(let x=ringMin;x<=ringMax;x+=SP){if(x>1400-cityPad&&x<4500+cityPad&&y>1400-cityPad&&y<4500+cityPad)continue;positions.push([x,y]);}
    for(const [tx,ty] of positions){if(arr.length>=1000)break;attempts++;
      // 选一个合适原型（bbox 中心对齐目标点）
      const src=elig[idx%elig.length];const c=JSON.parse(JSON.stringify(src));
      c.id='syn'+(++idx);c.synthetic=true;c.cell='syn';c.zoneId='syn';
      // 把 footprint 平移到目标中心（保持内部 rect 布局/角度）
      c.footprint.x=tx;c.footprint.y=ty;
      const bb=window.fpBounds(c.footprint);if(bb.x0<20||bb.x1>4980||bb.y0<20||bb.y1>4980)continue;
      if(window.footprintOverlap(c.footprint,placed,1.5))continue;
      arr.push(c);placed.push(c);added.push(c);idx++;
    }
    const sc=B.overlapScan(1.5);const ck=B.checks();
    return{real:real.length,total:arr.length,added:added.length,eligible:elig.length,positions:positions.length,overlapScan:sc.pairs.length,checksOverlap:(ck.checks.overlap||[]).length,viol:Object.fromEntries(Object.entries(ck.checks||{}).filter(([k,v])=>Array.isArray(v)&&v.length).map(([k,v])=>[k,v.length]))};
  });
  out.inject=inj;log('injected',JSON.stringify(inj));
  await sleep(700);await p.screenshot({path:join(OUT,'02-1000-clean-clones.png')});
  await measure('B1000-clean');
  out.ok=out.cases['B189-real'].checks.overlapScan===0&&out.cases['B1000-clean'].checks.overlapScan===0&&inj.total===1000&&inj.overlapScan===0&&errs.length===0;
  writeFileSync(join(OUT,'perf.json'),JSON.stringify(out,null,1));log('DONE ok',out.ok,'errs',errs.length,'cerrs',cerrs.length);
  await clean();
}catch(e){out.error=String(e&&e.stack||e);out.errs=errs;out.cerrs=cerrs;writeFileSync(join(OUT,'perf.json'),JSON.stringify(out,null,1));console.error('BIGCITY_ERR',String(e&&e.stack||e));}
await b.close();
