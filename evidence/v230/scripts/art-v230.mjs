#!/usr/bin/env node
// v230 美术验收截图：新街区城（F-19 after final-save）住宅林荫小路 / 商业铺装+大商业体+写字楼 / 混合街区；01 v2 不变。
import { chromium } from 'playwright';import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';import { execSync } from 'node:child_process';import { join } from 'node:path';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const EV=process.env.BCITY_EV||'evidence/v230';const OUT=process.env.ART_OUT||join(EV,'art/after-v230');mkdirSync(OUT,{recursive:true});
const SRC=process.env.BCITY_SRC||process.cwd();const HEAD=(()=>{try{return execSync(`git -C "${SRC}" rev-parse --short HEAD`,{encoding:'utf8'}).trim();}catch(e){return null;}})();
const HTML=readFileSync(`${SRC}/visual-prototype/world.html`,'utf8');const JSVER=(HTML.match(/world\.js\?v=[^"']+/)||[])[0]||null;const CSSVER=(HTML.match(/world\.css\?v=[^"']+/)||[])[0]||null;
const b=await chromium.connectOverCDP('http://127.0.0.1:9222');const p=b.contexts()[0].pages().slice(-1)[0];const errs=[];p.on('pageerror',e=>errs.push(String(e)));
const go=async(u)=>{await p.goto('http://127.0.0.1:47801'+u,{waitUntil:'domcontentloaded'});await p.waitForFunction(()=>window.__bcityBoot&&window.__bcityBoot.completed&&window.__bcityWorldView&&window.__bcityBuildings,null,{timeout:40000}).catch(()=>{});await sleep(1600);};
const out={head:HEAD,versions:{js:JSVER,css:CSSVER,head:HEAD},when:new Date().toISOString(),shots:[],facts:{},errs};
try{
  const raw=readFileSync(join(EV,'after/final-save.json'),'utf8');
  await go('/visual-prototype/index.html?single=1');await p.evaluate((raw)=>{for(const k of Object.keys(localStorage)){if(/^bcity-(world|meta|backup)-jianghui-[23](-|$)/.test(k))localStorage.removeItem(k);}localStorage.setItem('bcity-world-jianghui-2',raw);},raw);
  await go('/visual-prototype/world.html?preset=jianghui&slot=2&single=1&hi=1&notutorial=1');await p.evaluate(()=>window.__bcityTime.pause());await sleep(700);
  for(const [name,x,y,s,label] of [['01-住宅-林荫小路',1980,1700,1.15,'住宅街区：林荫内部小路（尽端回车头，非方格环）'],['02-商业区-铺装大商业体写字楼',2940,1980,1.15,'商业区：铺装广场+大商业体+玻璃写字楼+长条店+后勤道'],['03-混合街区-小路商业公园',3900,3150,1.15,'混合街区：住宅小路/商业铺装/公园小径'],['04-商业近景-商场写字楼',1980,3900,1.6,'商业近景：大型商业体（天窗/主力店/入口雨棚）与写字楼（玻璃方塔）'],['05-住宅近景-小路',2940,3900,1.6,'住宅近景：林荫小路/尽端回车头/树']]){
    await p.evaluate(([x,y,s])=>window.__bcityRoadDebug.view(x,y,s),[x,y,s]);await sleep(1100);await p.screenshot({path:join(OUT,name+'.png')});out.shots.push(name+'.png');
  }
  out.facts.fabric=await p.evaluate(()=>window.__bcityFabricStats||null);
  out.facts.buildings=await p.evaluate(()=>{const B=window.__bcityBuildings.all();const by={};for(const x of B){const k=x.type+(x.role?'/'+x.role:'');(by[k]=by[k]||[]).push(x.footprint);}const out={};for(const [k,v] of Object.entries(by))out[k]={n:v.length,avgW:+(v.reduce((a,f)=>a+f.w,0)/v.length).toFixed(1),avgH:+(v.reduce((a,f)=>a+f.h,0)/v.length).toFixed(1),maxW:+Math.max(...v.map(f=>f.w)).toFixed(1),maxH:+Math.max(...v.map(f=>f.h)).toFixed(1)};return out;});
  out.facts.checks=await p.evaluate(()=>{const c=window.__bcityBuildings.checks();return{ok:c.ok,viol:Object.fromEntries(Object.entries(c.checks||{}).filter(([k,v])=>Array.isArray(v)&&v.length).map(([k,v])=>[k,v.length])),overlap:window.__bcityBuildings.overlapScan(1.5).pairs.length,n:window.__bcityBuildings.all().length};});
  // 01 v2：应保持原样（无内部方格环；414/43/155/22；checks ok）
  await go('/visual-prototype/world.html?preset=jianghui&slot=1&single=1&hi=1&notutorial=1');await p.evaluate(()=>window.__bcityTime.pause());await sleep(800);
  await p.evaluate(()=>window.__bcityRoadDebug.view(560,3600,1.15));await sleep(1200);await p.screenshot({path:join(OUT,'06-01-v2-不变.png')});out.shots.push('06-01-v2-不变.png');
  out.facts.one=await p.evaluate(()=>{const raw=JSON.parse(localStorage.getItem('bcity-world-jianghui-1')||'{}');return{land:raw.land?.length,roads:raw.roads?.length,bld:raw.buildings?.length,checks:window.__bcityBuildings.checks().ok,lanes:window.__bcityFabricStats?.lanes,trees:window.__bcityFabricStats?.trees,locked:window.__bcitySave.officialLocked()};});
  out.oks={
    bigMall: (out.facts.buildings['com/mall']?.avgW||0)>=80 && (out.facts.buildings['com/complex']?.avgW||0)>=90,
    officeTower: (out.facts.buildings['com/office']?.avgW||0)>=28 && Math.abs((out.facts.buildings['com/office']?.avgW||0)-(out.facts.buildings['com/office']?.avgH||0))<=8,
    biggerThanRes: (out.facts.buildings['com/mall']?.avgW||0) > (out.facts.buildings['res']?.avgW||0)*2.5,
    lanesBlock: (out.facts.fabric?.lanes||0)>=20,
    lanes01Off: out.facts.one.lanes===0,
    oneUnchanged: out.facts.one.land===414&&out.facts.one.roads===43&&out.facts.one.bld===155&&out.facts.one.checks===true,
    clean: out.facts.checks.ok===true&&out.facts.checks.overlap===0&&Object.keys(out.facts.checks.viol||{}).length===0&&errs.length===0,
  };
  out.ok=Object.values(out.oks).every(Boolean);
  writeFileSync(join(EV,'art/manifest.json'),JSON.stringify(out,null,1));
  console.log('ART',JSON.stringify({ok:out.ok,oks:out.oks,buildings:out.facts.buildings,fabric:{lanes:out.facts.fabric?.lanes,trees:out.facts.fabric?.trees,plazas:out.facts.fabric?.plazas,lots:out.facts.fabric?.lots,infill:out.facts.fabric?.infill},one:out.facts.one,errs:errs.length}).slice(0,1700));
  await go('/visual-prototype/index.html?single=1');await p.evaluate(()=>{for(const k of Object.keys(localStorage)){if(/^bcity-(world|meta|backup)-jianghui-[23](-|$)/.test(k))localStorage.removeItem(k);}});
}catch(e){out.error=String(e&&e.stack||e);writeFileSync(join(EV,'art/manifest.json'),JSON.stringify(out,null,1));console.error('ART_ERR',String(e&&e.stack||e));}
await b.close();process.exit(out.ok?0:1);
