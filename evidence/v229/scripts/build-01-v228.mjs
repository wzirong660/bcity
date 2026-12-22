#!/usr/bin/env node
// v229 01 展示档清理（可复现）：
// 校医院独立校园：云台小学 4 格 res→school (9,20..10,21)、江汇医院 4 格 res→hospital (6,28..7,29)，0 栋建筑被移除；
// 道路去重：删内圈环路 4 / 平行短街 40,41 / 与 Express 贴行的 26；15 缩到 -720..640；42 起点回到 11 端点(640,2560)；
// 35/36/37 匝道重画（起步道 34 缩到 1740..2200，36 接 2500,2500）；2 号支路离开 1 号环切点；roadNames 重映射。
import { chromium } from 'playwright';import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';import { execSync } from 'node:child_process';import { join } from 'node:path';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const OUT=process.env.BUILD01_OUT||'evidence/v229/01-v2';mkdirSync(OUT,{recursive:true});
const SRC=process.env.BCITY_SRC||process.cwd();const HEAD=(()=>{try{return execSync(`git -C "${SRC}" rev-parse --short HEAD`,{encoding:'utf8'}).trim();}catch(e){return null;}})();
const HTML=readFileSync(`${SRC}/visual-prototype/world.html`,'utf8');const JSVER=(HTML.match(/world\.js\?v=[^"']+/)||[])[0]||null;const CSSVER=(HTML.match(/world\.css\?v=[^"']+/)||[])[0]||null;
const OLD=process.env.OLD01_RAW||'evidence/v227/restart/restart-v227-baseline-raw.json';
const src=JSON.parse(readFileSync(OLD,'utf8'));const d=JSON.parse(JSON.stringify(src));const R=d.roads;
// ---- roads ----
R[36].pts=[{x:2200,y:2040},{x:2225,y:2075},{x:2255,y:2120},{x:2290,y:2170},{x:2330,y:2230},{x:2380,y:2300},{x:2435,y:2390},{x:2480,y:2455},{x:2500,y:2500}];
R[37].pts=[{x:2200,y:2960},{x:2175,y:2925},{x:2145,y:2880},{x:2110,y:2830},{x:2070,y:2770},{x:2020,y:2700},{x:1965,y:2610},{x:1915,y:2540},{x:1880,y:2500}];
R[15].pts=[{x:-720,y:3500},{x:640,y:3500}];
R[42].pts=[{x:640,y:2560},...R[42].pts.slice(2)];
R[2].pts=[{x:-2203,y:4128},...R[2].pts.slice(2)];
R[34].pts=[{x:1740,y:2500},{x:2200,y:2500}];
const removed=[4,26,40,41].sort((a,b)=>b-a);for(const i of removed)R.splice(i,1);
const newIdx=o=>o-removed.filter(x=>x<o).length;
d.roadNames=(d.roadNames||[]).map(x=>{const y=JSON.parse(JSON.stringify(x));if(y.road!=null)y.road=newIdx(y.road);return y;});
// ---- land / campus ----
const land=new Map(d.land);
const mk=(old,typ,zid)=>({type:typ,use:typ,level:1,density:1,depth:1,zoneId:zid,zoneType:typ,color:typ==='school'?'#d6a84b':'#c94d4d',landValue:old?.landValue||0,population:0,jobs:0,service:{school:0,hospital:0},terrain:old?.terrain||{}});
for(const k of ['9,20','9,21','10,20','10,21'])land.set(k,mk(land.get(k),'school','z29'));
for(const k of ['6,28','6,29','7,28','7,29'])land.set(k,mk(land.get(k),'hospital','z30'));
d.land=[...land.entries()];
for(const a of d.amenities||[]){if(a.name==='云台小学'){a.x=1200;a.y=2520;}else if(a.name==='江汇医院'){a.x=840;a.y=3480;}}
// ---- road overlap scan (parallel/close interior runs; excludes junctions) ----
function segsOf(r){const p=r.pts||[];const o=[];for(let i=1;i<p.length;i++)o.push([p[i-1].x,p[i-1].y,p[i].x,p[i].y]);return o;}
function closeRun(s1,s2,tolPerp=14,tolAng=0.36,minRun=12){
  const [ax,ay,bx,by]=s1,[cx,cy,dx,dy]=s2;const ux=bx-ax,uy=by-ay,L1=Math.hypot(ux,uy),vx=dx-cx,vy=dy-cy,L2=Math.hypot(vx,vy);if(L1<1||L2<1)return 0;
  const ux1=ux/L1,uy1=uy/L1,vx1=vx/L2,vy1=vy/L2;const ang=Math.acos(Math.min(1,Math.abs(ux1*vx1+uy1*vy1)));if(ang>tolAng)return 0;
  const n=Math.max(1,Math.floor(L2/3));let run=0,best=0;
  for(let k=0;k<=n;k++){const t=k/n,px=cx+(dx-cx)*t,py=cy+(dy-cy)*t;const pr=(px-ax)*ux1+(py-ay)*uy1;const inside=pr>=6&&pr<=L1-6;let dd=1e9;if(inside){const qx=ax+ux1*pr,qy=ay+uy1*pr;dd=Math.hypot(px-qx,py-qy);}if(inside&&dd<=tolPerp){run+=L2/n;best=Math.max(best,run);}else run=0;}
  return best;
}
function roadOverlaps(){const hits=[];for(let i=0;i<R.length;i++)for(let j=i+1;j<R.length;j++){let best=0;for(const s1 of segsOf(R[i]))for(const s2 of segsOf(R[j]))best=Math.max(best,closeRun(s1,s2));if(best>=12)hits.push({a:i,b:j,run:+best.toFixed(1),al:R[i].level,bl:R[j].level});}return hits;}
const overlapScan=roadOverlaps();
const out={head:HEAD,versions:{js:JSVER,css:CSSVER,head:HEAD},when:new Date().toISOString(),oldRaw:OLD,roadCount:{before:src.roads.length,after:R.length},removedRoads:removed,roadOverlaps:overlapScan,campus:{school:{cells:['9,20','9,21','10,20','10,21'],center:[1200,2520]},hospital:{cells:['6,28','6,29','7,28','7,29'],center:[840,3480]}},errs:[]};
const b=await chromium.connectOverCDP('http://127.0.0.1:9222');const p=b.contexts()[0].pages().slice(-1)[0];const errs=[],cerrs=[];p.on('pageerror',e=>errs.push(String(e)));p.on('console',m=>{if(m.type()==='error')cerrs.push(m.text().slice(0,160));});
const go=async(u)=>{await p.goto('http://127.0.0.1:47801'+u,{waitUntil:'domcontentloaded'});await p.waitForFunction(()=>window.__bcityBoot&&window.__bcityBoot.completed&&window.__bcityWorldView&&window.__bcityBuildings,null,{timeout:40000}).catch(()=>{});await sleep(1600);};
try{
  await go('/visual-prototype/index.html?single=1');await p.evaluate(()=>{for(const k of Object.keys(localStorage)){if(/^bcity-(world|meta|backup)-jianghui-3(-|$)/.test(k))localStorage.removeItem(k);}});
  await p.evaluate((raw)=>{localStorage.setItem('bcity-world-jianghui-3',raw);localStorage.removeItem('bcity-meta-jianghui-3');},JSON.stringify(d));
  await go('/visual-prototype/world.html?preset=jianghui&slot=3&single=1&hi=1&notutorial=1');await p.evaluate(()=>window.__bcityTime.pause());await sleep(700);
  const verify=()=>p.evaluate(()=>{const B=window.__bcityBuildings,ck=B.checks(),arr=B.all(),lb=window.__bcityLabels||{drawn:0,boxes:[]},sim=window.__bcitySimState||{},st=sim.summary?.stats||{};let ov=0;const bs=lb.boxes||[];for(let i=0;i<bs.length;i++)for(let j=i+1;j<bs.length;j++){const A=bs[i],C=bs[j];if(A.x<C.x+C.w&&A.x+A.w>C.x&&A.y<C.y+C.h&&A.y+A.h>C.y)ov++;}const gw=window.__bcityRoadDebug.state();const land=window.__bcityWorldView.landCells();const zc={};for(const v of land){const t=v.zoneType||v.use||v.type;zc[t]=(zc[t]||0)+1;}return{land:land.length,bld:arr.length,byType:arr.reduce((m,b)=>{const k=b.type+(b.campus?'/campus':'');m[k]=(m[k]||0)+1;return m;},{}),checks:ck.ok,viol:Object.fromEntries(Object.entries(ck.checks||{}).filter(([k,v])=>Array.isArray(v)&&v.length).map(([k,v])=>[k,v.length])),overlapScan:B.overlapScan(1.5).pairs.length,labels:lb.drawn,labelOverlaps:ov,roads:gw.roads.length,graph:gw.graph,zoneCounts:zc,amenities:window.__bcityWorldView.facilities().map(a=>({t:a.type,x:Math.round(a.x),y:Math.round(a.y),name:a.name})),sim:{source:sim.source,error:sim.error,pop:st.population,jobs:st.jobs,traffic:st.traffic,fiscal:st.fiscal,svc:st.serviceCoverage},journal:window.__bcityJournal.verify().ok,zoneMode:window.__bcityWorldView.zoneMode(),tick:window.__bcityTime.tick,growth:window.__bcityBuildings.growth.state()};});
  out.verify=await verify();
  await p.evaluate(()=>window.saveWorld());await sleep(800);
  await go('/visual-prototype/index.html?single=1');
  const rawNew=await p.evaluate(()=>localStorage.getItem('bcity-world-jianghui-3')||'');
  writeFileSync(join(OUT,'raw.json'),rawNew);
  await p.evaluate((raw)=>{localStorage.removeItem('bcity-world-jianghui-3');localStorage.removeItem('bcity-meta-jianghui-3');for(const k of Object.keys(localStorage)){if(/^bcity-backup-jianghui-3(-|$)/.test(k))localStorage.removeItem(k);}if(raw==='__APPLY__')return;});
  // reload as slot2 / verify persistence
  await p.evaluate((raw)=>{localStorage.setItem('bcity-world-jianghui-2',raw);localStorage.removeItem('bcity-meta-jianghui-2');},rawNew);
  await go('/visual-prototype/world.html?preset=jianghui&slot=2&single=1&hi=1&notutorial=1');await p.evaluate(()=>window.__bcityTime.pause());await sleep(600);
  out.reload=await verify();
  await p.evaluate(()=>{for(const k of Object.keys(localStorage)){if(/^bcity-(world|meta|backup)-jianghui-[23](-|$)/.test(k))localStorage.removeItem(k);}});
  out.ok=out.verify.checks&&out.verify.overlapScan===0&&out.verify.labelOverlaps===0&&out.verify.roads===43&&out.verify.bld===155&&out.verify.labels===22&&out.verify.journal&&out.roadOverlaps.length===0&&out.reload.checks&&out.reload.bld===155&&out.reload.roads===43&&out.reload.overlapScan===0&&out.reload.journal&&errs.length===0&&cerrs.length===0;
  out.errs=errs;out.cerrs=cerrs;
  writeFileSync(join(OUT,'manifest.json'),JSON.stringify(out,null,1));
  console.log('01V2',JSON.stringify({ok:out.ok,roads:out.roadCount,overlaps:out.roadOverlaps,bld:out.verify.bld,checks:out.verify.checks,labels:out.verify.labels,sim:out.verify.sim,graph:out.verify.graph,reload:{bld:out.reload.bld,roads:out.reload.roads,checks:out.reload.checks,journal:out.reload.journal},errs:errs.length,cerrs:cerrs.length}).slice(0,2000));
}catch(e){out.error=String(e&&e.stack||e);out.errs=errs;out.cerrs=cerrs;writeFileSync(join(OUT,'manifest.json'),JSON.stringify(out,null,1));console.error('BUILD01_ERR',String(e&&e.stack||e));}
await b.close();process.exit(out.ok?0:1);
