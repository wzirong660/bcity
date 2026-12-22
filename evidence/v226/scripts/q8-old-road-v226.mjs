#!/usr/bin/env node
// Q8（v226）：旧档弯道（raw 阶梯控制点、无 curve 标记）命中/吸附统一走平滑线；raw 不迁移。
// 1) 注入旧式弯道（8 raw 控制点，平滑线与 raw 最大偏差 ~34m）；在平滑点上点选道路 → 打开道路气泡（v225 raw 命中会漏）。
// 2) 从平滑点上拖出新路 → 起点吸附到平滑点；旧路 raw 只插入 1 个接驳节点，原控制点保持不变。
import { chromium } from 'playwright';import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';import { execSync } from 'node:child_process';import { join } from 'node:path';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const OUT=process.env.Q8_OUT||'evidence/v226/q8';mkdirSync(OUT,{recursive:true});
const SRC=process.env.BCITY_SRC||process.cwd();const HEAD=(()=>{try{return execSync(`git -C "${SRC}" rev-parse --short HEAD`,{encoding:'utf8'}).trim();}catch(e){return null;}})();
const HTML=(()=>{try{return readFileSync(`${SRC}/visual-prototype/world.html`,'utf8');}catch(e){return '';}})();const JSVER=(HTML.match(/world\.js\?v=[^"']+/)||[])[0]||null;const CSSVER=(HTML.match(/world\.css\?v=[^"']+/)||[])[0]||null;
const b=await chromium.connectOverCDP('http://127.0.0.1:9222');const p=b.contexts()[0].pages().slice(-1)[0];const errs=[],cerrs=[];p.on('pageerror',e=>errs.push(String(e)));p.on('console',m=>{if(m.type()==='error')cerrs.push(m.text().slice(0,200));});
const out={head:HEAD,versions:{js:JSVER,css:CSSVER,head:HEAD},when:new Date().toISOString(),oldRoad:null,cases:{},shots:[],errs,cerrs};
const go=async(u)=>{await p.goto('http://127.0.0.1:47801'+u,{waitUntil:'domcontentloaded'});await p.waitForFunction(()=>window.__bcityBoot&&window.__bcityBoot.completed&&window.__bcityWorldView&&window.__bcityRoadDebug,null,{timeout:40000}).catch(()=>{});await sleep(1500);};
const clean=async()=>{await go('/visual-prototype/index.html?single=1');await p.evaluate(()=>{for(const k of Object.keys(localStorage)){if(/^bcity-(world|meta|backup)-jianghui-[23](-|$)/.test(k)||k==='bcity-guide-min'||k.startsWith('bcity-starter-celebrated')||k==='bcity-tutorial-done'||k==='bcity-tutorial-block-done'||k==='bcity-report'||k==='bcity-adv-tools'||k==='bcity-metro-cover')localStorage.removeItem(k);}});};
const sp=async()=>{const c=await p.evaluate(()=>window.__bcityWorldView.camera());return(x,y)=>({x:(x-c.x)*c.scale+c.W/2,y:(y-c.y)*c.scale+c.H/2});};
const OLD=Array.from({length:7},()=>false);
const oldRoad={pts:[{x:2200,y:2500},{x:2300,y:2500},{x:2300,y:2600},{x:2400,y:2600},{x:2400,y:2700},{x:2500,y:2700},{x:2500,y:2800},{x:2600,y:2800}],level:'street',br:OLD};
const dseg=(p,a,b)=>{const dx=b.x-a.x,dy=b.y-a.y,L=dx*dx+dy*dy||1;const t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/L));return Math.hypot(p.x-(a.x+dx*t),p.y-(a.y+dy*t));};
const minRaw=(p,raw)=>{let d=1e9;for(let i=1;i<raw.length;i++)d=Math.min(d,dseg(p,raw[i-1],raw[i]));return d;};
try{
  await clean();await go('/visual-prototype/world.html?preset=jianghui&slot=2&single=1&hi=1&notutorial=1');await p.evaluate(()=>window.__bcityTime.pause());await p.evaluate(()=>window.saveWorld());await sleep(400);
  // 从入口页注入旧档弯道（world 页 beforeunload 会覆盖，必须先离开 world）
  await go('/visual-prototype/index.html?single=1');
  await p.evaluate((rd)=>{const raw=JSON.parse(localStorage.getItem('bcity-world-jianghui-2')||'{}');raw.roads=[rd];localStorage.setItem('bcity-world-jianghui-2',JSON.stringify(raw));},oldRoad);
  await go('/visual-prototype/world.html?preset=jianghui&slot=2&single=1&hi=1&notutorial=1');await p.evaluate(()=>window.__bcityTime.pause());await p.evaluate(()=>window.__bcityRoadDebug.view(2400,2650,1.2));await sleep(900);
  const S=await sp();
  const pre=await p.evaluate(()=>{const raw=window.__bcityRoadDebug.raw(0),sm=window.__bcityRoadDebug.smooth(0);return{raw,sm,saved:JSON.parse(localStorage.getItem('bcity-world-jianghui-2')||'{}').roads?.[0]||null};});
  // 在平滑线取“离 raw 最远”的点（raw 命中会漏、平滑命中 d≈0）
  let best=null;for(const pt of pre.sm){const d=minRaw(pt,pre.raw);if(!best||d>best.rawDist)best={x:pt.x,y:pt.y,rawDist:+d.toFixed(1)};}
  const hit=await p.evaluate(({x,y})=>window.__bcityRoadDebug.hit(x,y),best);
  const hitFar=await p.evaluate(({x,y})=>window.__bcityRoadDebug.hit(x,y+60),{x:best.x,y:best.y});
  out.oldRoad={raw:pre.raw,smooth:pre.sm,savedKeys:Object.keys(pre.saved||{}),hasCurve:pre.saved&&Object.prototype.hasOwnProperty.call(pre.saved,'curve')};
  out.cases.best=best;out.cases.hit=hit;out.cases.hitFar=hitFar;
  await p.screenshot({path:join(OUT,'01-旧档弯道-平滑线.png')});
  // 1) 在平滑点上点选旧路 → 道路气泡
  await p.locator('[data-tool="road"]').click();await sleep(250);
  const A=S(best.x,best.y);await p.mouse.move(A.x,A.y);await sleep(300);await p.mouse.click(A.x,A.y);await sleep(650);
  const bub=await p.evaluate(()=>({on:!!document.querySelector('#roadBubble.on'),text:(document.querySelector('#roadBubble.on')?.innerText||'').replace(/\s+/g,' ').slice(0,90),toast:document.getElementById('toast')?.textContent||''}));
  out.cases.bubble=bub;await p.screenshot({path:join(OUT,'02-平滑点选中旧路.png')});
  await p.keyboard.press('Escape');await sleep(350);
  // 2) 从平滑点拖出新路 → 起点吸附平滑点；旧 raw 仅插入 1 点
  const rawBefore=await p.evaluate(()=>window.__bcityRoadDebug.raw(0));
  const A2=S(best.x,best.y);const B2=S(best.x+280,best.y-180);
  await p.mouse.move(A2.x,A2.y);await sleep(180);await p.mouse.down();await sleep(100);for(let k=1;k<=8;k++){await p.mouse.move(A2.x+(B2.x-A2.x)*k/8,A2.y+(B2.y-A2.y)*k/8,{steps:2});await sleep(35);}await sleep(140);await p.mouse.up();await sleep(1200);
  await p.evaluate(()=>window.__bcityTime.pause());
  const post=await p.evaluate(()=>({state:window.__bcityRoadDebug.state(),raw0:window.__bcityRoadDebug.raw(0),raw1:window.__bcityRoadDebug.raw(1),hit:window.__bcityRoadDebug.hit(0,0)}));
  const newStart=post.raw1&&post.raw1[0];
  const startDist=newStart?Math.hypot(newStart.x-best.x,newStart.y-best.y):null;
  const origKept=rawBefore.every((q,i)=>post.raw0.some(r=>Math.hypot(r.x-q.x,r.y-q.y)<0.01));
  const added=post.raw0.length-rawBefore.length;
  out.cases.snap={newStart,startDist:startDist==null?null:+startDist.toFixed(2),oldRawBefore:rawBefore.length,oldRawAfter:post.raw0.length,added,origKept,roads:post.state.roads?.length};
  await p.screenshot({path:join(OUT,'03-新路吸附平滑点.png')});
  const oks={
    oldIsRaw:out.oldRoad.raw.length===8&&out.oldRoad.hasCurve===false,
    smoothDeviation:best.rawDist>=25,
    smoothHit:hit&&hit.road===0&&hit.d<0.5,
    rawWouldMiss:hitFar&&hitFar.d>=25,
    bubbleAtSmooth:!!bub.on&&/主街|道路|升级|接路/.test(bub.text||''),
    snapStart:newStart&&startDist!=null&&startDist<=2.0,
    rawNotMigrated:added<=1&&origKept,
    twoRoads:post.state.roads?.length===2,
    noErrs:errs.length===0&&cerrs.length===0
  };
  out.oks=oks;out.ok=Object.values(oks).every(Boolean);out.shots=(await import('node:fs')).readdirSync(OUT).filter(f=>f.endsWith('.png')).sort();
  writeFileSync(join(OUT,'manifest.json'),JSON.stringify(out,null,1));
  console.log('Q8',JSON.stringify({ok:out.ok,oks,best,hit,bubble:bub,startDist:startDist==null?null:+startDist.toFixed(2),added,origKept,errs:errs.length,cerrs:cerrs.length}));
  await clean();
}catch(e){out.error=String(e&&e.stack||e);writeFileSync(join(OUT,'manifest.json'),JSON.stringify(out,null,1));console.error('Q8_ERR',String(e&&e.stack||e));}
await b.close();process.exit(out.ok?0:1);
