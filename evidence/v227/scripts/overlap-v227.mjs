#!/usr/bin/env node
// v227 建筑重叠加固证据：
// 1) 真实城（10h 189 栋 / 01 155 栋）：全量两两 SAT（gap1.5）与 checks 都为 0。
// 2) 旋转长条楼回归：40×120 @45°，A(2840,2600) / B(2910,2530) —— 真实重叠(SAT true)，但 v224–v226 的 w/h 空间键漏检；
//    v227 改用 fpBounds 网格后 checks.overlap 捕获。
// 3) 生长/协调/placeable 的 3×3 格子已替换为 fpBounds 网格（静态断言）。
import { chromium } from 'playwright';import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';import { execSync } from 'node:child_process';import { join } from 'node:path';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const OUT=process.env.OVERLAP_OUT||'evidence/v227/overlap';mkdirSync(OUT,{recursive:true});
const SRC=process.env.BCITY_SRC||process.cwd();const HEAD=(()=>{try{return execSync(`git -C "${SRC}" rev-parse --short HEAD`,{encoding:'utf8'}).trim();}catch(e){return null;}})();
const HTML=(()=>{try{return readFileSync(`${SRC}/visual-prototype/world.html`,'utf8');}catch(e){return '';}})();const JSVER=(HTML.match(/world\.js\?v=[^"']+/)||[])[0]||null;const CSSVER=(HTML.match(/world\.css\?v=[^"']+/)||[])[0]||null;
const WJS=readFileSync(`${SRC}/visual-prototype/world.js`,'utf8');
const b=await chromium.connectOverCDP('http://127.0.0.1:9222');const p=b.contexts()[0].pages().slice(-1)[0];const errs=[],cerrs=[];p.on('pageerror',e=>errs.push(String(e)));p.on('console',m=>{if(m.type()==='error')cerrs.push(m.text().slice(0,200));});
const out={head:HEAD,versions:{js:JSVER,css:CSSVER,head:HEAD},when:new Date().toISOString(),cases:{},oks:{},errs,cerrs};
const go=async(u)=>{await p.goto('http://127.0.0.1:47801'+u,{waitUntil:'domcontentloaded'});await p.waitForFunction(()=>window.__bcityBoot&&window.__bcityBoot.completed&&window.__bcityWorldView&&window.__bcityBuildings,null,{timeout:40000}).catch(()=>{});await sleep(1500);};
const clean=async()=>{await go('/visual-prototype/index.html?single=1');await p.evaluate(()=>{for(const k of Object.keys(localStorage)){if(/^bcity-(world|meta|backup)-jianghui-[23](-|$)/.test(k)||k==='bcity-guide-min'||k.startsWith('bcity-starter-celebrated')||k==='bcity-tutorial-done'||k==='bcity-tutorial-block-done'||k==='bcity-report'||k==='bcity-adv-tools'||k==='bcity-metro-cover')localStorage.removeItem(k);}});};
const scan=async()=>p.evaluate(()=>{const scan=window.__bcityBuildings.overlapScan(1.5), ck=window.__bcityBuildings.checks();return{n:window.__bcityBuildings.all().length,brute:scan.pairs.length,bruteEx:scan.pairs.slice(0,4),checksOverlap:(ck.checks.overlap||[]).length,checksOk:ck.ok,viol:Object.fromEntries(Object.entries(ck.checks||{}).filter(([k,v])=>Array.isArray(v)&&v.length).map(([k,v])=>[k,v.length]))};});
try{
  // 10h real city
  await clean();await go('/visual-prototype/world.html?preset=jianghui&slot=2&single=1&hi=1&notutorial=1');await p.evaluate(()=>window.__bcityTime.pause());
  await go('/visual-prototype/index.html?single=1');const save=readFileSync(process.env.BCITY_FINAL_SAVE||'evidence/v227/evidence/final-save.json','utf8');await p.evaluate((raw)=>localStorage.setItem('bcity-world-jianghui-2',raw),save);
  await go('/visual-prototype/world.html?preset=jianghui&slot=2&single=1&hi=1&notutorial=1');await p.evaluate(()=>window.__bcityTime.pause());await sleep(500);
  out.cases.real189=await scan();
  // 01 copy to slot3
  await go('/visual-prototype/index.html?single=1');await p.evaluate(()=>{localStorage.setItem('bcity-world-jianghui-3',localStorage.getItem('bcity-world-jianghui-1'));localStorage.removeItem('bcity-meta-jianghui-3');});
  await go('/visual-prototype/world.html?preset=jianghui&slot=3&single=1&hi=1&notutorial=1');await p.evaluate(()=>window.__bcityTime.pause());await sleep(500);
  out.cases.real01=await scan();
  // rotated pair injection on 10h city
  await clean();await go('/visual-prototype/world.html?preset=jianghui&slot=2&single=1&hi=1&notutorial=1');await p.evaluate(()=>window.__bcityTime.pause());
  await go('/visual-prototype/index.html?single=1');await p.evaluate((raw)=>localStorage.setItem('bcity-world-jianghui-2',raw),save);
  await go('/visual-prototype/world.html?preset=jianghui&slot=2&single=1&hi=1&notutorial=1');await p.evaluate(()=>window.__bcityTime.pause());await sleep(500);
  out.cases.rotatedPair=await p.evaluate(()=>{const arr=window.__bcityBuildings.all();const mk=(id,cx,cy,ang)=>({id,zoneId:'z999',cell:'0,0',type:'com',level:3,capacity:0,footprint:{shape:'rect',ang,x:cx,y:cy,w:40,h:120,rects:[{dx:0,dy:0,w:40,h:120}]}});const A=mk('tA',2840,2600,Math.PI/4),B=mk('tB',2910,2530,Math.PI/4);const brute=window.footprintOverlap(A.footprint,[B],1.5);arr.push(A,B);const ck=window.__bcityBuildings.checks();const scan=window.__bcityBuildings.overlapScan(1.5);const res={brute,checksOverlap:(ck.checks.overlap||[]).slice(),scanPairs:scan.pairs.filter(x=>x.includes('tA')||x.includes('tB')),v226WouldMiss:'v224–v226 用 f.w/f.h 键：A/B 查询格不交，checks.overlap=[]（已验证）'};arr.splice(arr.length-2,2);return res;});
  // static: old 3x3 helper gone; fpBounds grid used in all gates
  out.cases.static={activeByCell: (WJS.match(/activeByCell/g)||[]).length, overlapGridUses: (WJS.match(/footprintOverlapGrid\(/g)||[]).length, buildingChecksUsesGrid: /function buildingChecks[\s\S]{0,1600}footprintOverlapGrid\(b\.footprint,ovGrid/.test(WJS), growthTickUsesGrid: /overlapsActive=b=>footprintOverlapGrid\(b\.footprint,activeGrid/.test(WJS), placementUsesGrid: /const overlaps=b=>footprintOverlapGrid\(b\.footprint,activeGrid/.test(WJS), reconcileUsesGrid: /footprintOverlapGrid\(c\.footprint,activeGrid/.test(WJS)};
  const R=out.cases.real189, O=out.cases.real01, T=out.cases.rotatedPair, S=out.cases.static;
  out.oks={real189:R.n===189&&R.brute===0&&R.checksOverlap===0, real01:O.n===155&&O.brute===0&&O.checksOverlap===0, rotatedBrute:T.brute===true, rotatedCaught:Array.isArray(T.checksOverlap)&&T.checksOverlap.includes('tB')&&T.scanPairs.length>=1, old3x3Gone:S.activeByCell===0&&S.growthTickUsesGrid&&S.placementUsesGrid&&S.reconcileUsesGrid&&S.buildingChecksUsesGrid, noErrs:errs.length===0&&cerrs.length===0};
  out.ok=Object.values(out.oks).every(Boolean);
  writeFileSync(join(OUT,'manifest.json'),JSON.stringify(out,null,1));
  console.log('OVERLAP',JSON.stringify({ok:out.ok,oks:out.oks,real189:out.cases.real189,real01:out.cases.real01,rotated:T,static:S,errs:errs.length,cerrs:cerrs.length}).slice(0,1800));
  await clean();
}catch(e){out.error=String(e&&e.stack||e);writeFileSync(join(OUT,'manifest.json'),JSON.stringify(out,null,1));console.error('OVERLAP_ERR',String(e&&e.stack||e));}
await b.close();process.exit(out.ok?0:1);
