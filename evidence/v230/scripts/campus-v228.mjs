#!/usr/bin/env node
// v230 学校/医院独立校园地块证据：
// 新档街区 → 住宅长楼 → 在街区内放学校：自动选 2×2 空地(240m) 切为学校区（res -4、街区标签含学校）、设施居中、不压楼；
// 续放 160 tick → 长 2 栋校园楼（campus）+ 场地；再放医院 → 2 栋医院校园楼；checks/overlap 0；撤销恢复 res 与设施。
import { chromium } from 'playwright';import { writeFileSync, mkdirSync, readdirSync } from 'node:fs';import { execSync } from 'node:child_process';import { join } from 'node:path';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const OUT=process.env.CAMPUS_OUT||'evidence/v230/campus';mkdirSync(OUT,{recursive:true});
const SRC=process.env.BCITY_SRC||process.cwd();const HEAD=(()=>{try{return execSync(`git -C "${SRC}" rev-parse --short HEAD`,{encoding:'utf8'}).trim();}catch(e){return null;}})();
const HTML=(await import('node:fs')).readFileSync(`${SRC}/visual-prototype/world.html`,'utf8');const JSVER=(HTML.match(/world\.js\?v=[^"']+/)||[])[0]||null;const CSSVER=(HTML.match(/world\.css\?v=[^"']+/)||[])[0]||null;
const b=await chromium.connectOverCDP('http://127.0.0.1:9222');const p=b.contexts()[0].pages().slice(-1)[0];const errs=[],cerrs=[];p.on('pageerror',e=>errs.push(String(e)));p.on('console',m=>{if(m.type()==='error')cerrs.push(m.text().slice(0,160));});
const out={head:HEAD,versions:{js:JSVER,css:CSSVER,head:HEAD},when:new Date().toISOString(),cases:{},oks:{},shots:[],errs,cerrs};
const go=async(u)=>{await p.goto('http://127.0.0.1:47801'+u,{waitUntil:'domcontentloaded'});await p.waitForFunction(()=>window.__bcityBoot&&window.__bcityBoot.completed&&window.__bcityWorldView&&window.__bcityBlocks,null,{timeout:40000}).catch(()=>{});await sleep(1500);};
const clean=async()=>{await go('/visual-prototype/index.html?single=1');await p.evaluate(()=>{for(const k of Object.keys(localStorage)){if(/^bcity-(world|meta|backup)-jianghui-[23](-|$)/.test(k)||k==='bcity-guide-min'||k.startsWith('bcity-starter-celebrated')||k==='bcity-tutorial-done'||k==='bcity-tutorial-block-done'||k==='bcity-report'||k==='bcity-adv-tools'||k==='bcity-metro-cover')localStorage.removeItem(k);}});};
const sp=async()=>{const c=await p.evaluate(()=>window.__bcityWorldView.camera());return(x,y)=>({x:(x-c.x)*c.scale+c.W/2,y:(y-c.y)*c.scale+c.H/2});};
const adv=async(n)=>{for(let done=0;done<n;){const k=Math.min(40,n-done);await p.evaluate((k)=>{for(let i=0;i<k;i++)window.__bcityTime.step();},k);done+=k;await sleep(20);}await sleep(250);};
const snap=async(tag)=>p.evaluate((tag)=>{const B=window.__bcityBuildings,arr=B.all(),ck=B.checks(),bl=window.__bcityBlocks.blocks();const raw=JSON.parse(localStorage.getItem('bcity-world-jianghui-2')||'{}');const zc={};for(const [k,v] of (raw.land||[])){const t=v.zoneType||v.use||v.type;zc[t]=(zc[t]||0)+1;}const camps=arr.filter(x=>x.campus).map(x=>({id:x.id,type:x.type,role:x.campusRole,cell:x.cell,x:Math.round(x.footprint.x),y:Math.round(x.footprint.y),field:!!x.campusField}));return{tag,bld:arr.length,byType:arr.reduce((m,x)=>{const k=x.type+(x.campus?'/campus':'');m[k]=(m[k]||0)+1;return m;},{}),campusBuildings:camps,checks:ck.ok,viol:Object.fromEntries(Object.entries(ck.checks||{}).filter(([k,v])=>Array.isArray(v)&&v.length).map(([k,v])=>[k,v.length])),overlap:B.overlapScan(1.5).pairs.length,zones:zc,blocks:bl.map(x=>({label:x.label,cells:x.cells.length,res:x.res,com:x.com,park:x.park,comms:x.comms,hb:x.hasBuildings})),amenities:window.__bcityWorldView.facilities().map(a=>({t:a.type,x:Math.round(a.x),y:Math.round(a.y),name:a.name})),tick:window.__bcityTime.tick};},tag);
try{
  await clean();await go('/visual-prototype/world.html?preset=jianghui&slot=2&single=1&hi=1&notutorial=1');await p.evaluate(()=>window.__bcityTime.pause());await p.evaluate(()=>window.__bcityRoadDebug.view(3000,3000,.45));await sleep(900);let S=await sp();
  // 一个 840m 街区（与 v224 longrun 同款画法）
  await p.locator('[data-tool="road"]').click();await sleep(250);
  const drag=async(a,b2)=>{const A=S(a[0],a[1]),B=S(b2[0],b2[1]);await p.mouse.move(A.x,A.y);await sleep(50);await p.mouse.down();await sleep(40);for(let k=1;k<=7;k++){await p.mouse.move(A.x+(B.x-A.x)*k/7,A.y+(B.y-A.y)*k/7);await sleep(18);}await sleep(50);await p.mouse.up();await sleep(600);};
  for(const [a,c] of [[[2520,2460],[3420,2460]],[[2400,2400],[2460,2400]],[[2400,2400],[2400,3360]],[[2460,3400],[3420,3400]],[[3400,2400],[3400,3360]]])await drag(a,c);
  await sleep(700);await p.evaluate(()=>window.__bcityTime.pause());S=await sp();
  let q=S(2900,2900);await p.locator('[data-tool="zone"]').click();await sleep(250);await p.mouse.move(q.x,q.y);await sleep(350);await p.mouse.click(q.x,q.y);await sleep(650);await p.locator('#blockBubble.on [data-btype="res"]').click();await sleep(1000);await p.evaluate(()=>window.__bcityTime.pause());await adv(160);
  out.cases.grown=await snap('grown');out.shots.push('01-住宅街区-长楼.png');await p.screenshot({path:join(OUT,'01-住宅街区-长楼.png')});
  // 放学校（点击街区中心，自动选 2×2 空地）
  q=S(2900,2900);await p.locator('.use[data-amenity="school"]').click();await sleep(300);await p.mouse.move(q.x,q.y);await sleep(450);await p.mouse.click(q.x,q.y);await sleep(1300);await p.evaluate(()=>window.__bcityTime.pause());
  out.cases.schoolPlaced=await snap('schoolPlaced');out.cases.schoolToast=await p.evaluate(()=>document.getElementById('toast')?.textContent||'');
  const sc=out.cases.schoolPlaced.amenities.find(a=>a.t==='school');out.cases.schoolCell={x:sc?.x,y:sc?.y};
  // 校园地块四格是否为 school + 地块内无 res 楼：用 __bcityPrepAPI? 直接 landCells 检查
  out.cases.schoolPlot=await p.evaluate(({x,y})=>{const raw=JSON.parse(localStorage.getItem('bcity-world-jianghui-2')||'{}');const lm=new Map((raw.land||[]).map(([k,v])=>[k,v]));const i0=Math.floor((x-120)/120),j0=Math.floor((y-120)/120);const cells=[];for(let u=0;u<2;u++)for(let v=0;v<2;v++){const k=(i0+u)+','+(j0+v);const c=lm.get(k)||null;cells.push({k,zt:c?(c.zoneType||c.use):null});}const B=window.__bcityBuildings.all();const inPlot=B.filter(b=>b.footprint.x>=x-120&&b.footprint.x<=x+120&&b.footprint.y>=y-120&&b.footprint.y<=y+120).map(b=>b.type);return{cells,inPlot};},{x:sc.x,y:sc.y});
  out.shots.push('02-学校独立校园地块.png');await p.screenshot({path:join(OUT,'02-学校独立校园地块.png')});
  await adv(160);out.cases.schoolGrown=await snap('schoolGrown');
  // 放医院（另选空地）
  q=S(2700,3150);await p.locator('.use[data-amenity="hospital"]').click();await sleep(300);await p.mouse.move(q.x,q.y);await sleep(450);await p.mouse.click(q.x,q.y);await sleep(1300);await p.evaluate(()=>window.__bcityTime.pause());
  out.cases.hospitalPlaced=await snap('hospitalPlaced');out.cases.hospitalToast=await p.evaluate(()=>document.getElementById('toast')?.textContent||'');
  await adv(160);out.cases.hospitalGrown=await snap('hospitalGrown');
  await p.evaluate(()=>window.__bcityRoadDebug.view(2900,2950,.95));await sleep(1000);await p.screenshot({path:join(OUT,'03-学校医院独立校园-近景.png')});out.shots.push('03-学校医院独立校园-近景.png');
  // 撤销医院（最近一笔）→ 医院区恢复原用地、医院设施移除、医院校园楼移除
  await p.keyboard.press('Control+z');await sleep(1000);await p.evaluate(()=>window.__bcityTime.pause());out.cases.afterUndoHospital=await snap('afterUndoHospital');
  out.oks={schoolPlotSeparate:out.cases.schoolPlot.cells.every(c=>c.zt==='school')&&out.cases.schoolPlot.inPlot.filter(t=>t==='res').length===0, schoolCarved:out.cases.schoolPlaced.zones.school===4&&(out.cases.grown.zones.school||0)===0, blockLabel:/含学校/.test(out.cases.schoolPlaced.blocks[0]?.label||''), schoolCampusGrown:out.cases.schoolGrown.byType['school/campus']===2&&out.cases.schoolGrown.campusBuildings.some(c=>c.field), hospitalCampusGrown:out.cases.hospitalGrown.byType['hospital/campus']===2, noOverlapEverywhere:[out.cases.grown,out.cases.schoolPlaced,out.cases.schoolGrown,out.cases.hospitalPlaced,out.cases.hospitalGrown,out.cases.afterUndoHospital].every(c=>c.overlap===0&&c.checks===true&&Object.keys(c.viol||{}).length===0), undoRestores:(out.cases.afterUndoHospital.zones.hospital||0)===0&&out.cases.afterUndoHospital.amenities.every(a=>a.t!=='hospital')&&out.cases.afterUndoHospital.byType['hospital/campus']===undefined, noErrs:errs.length===0&&cerrs.length===0};
  out.ok=Object.values(out.oks).every(Boolean);
  writeFileSync(join(OUT,'manifest.json'),JSON.stringify(out,null,1));
  console.log('CAMPUS',JSON.stringify({ok:out.ok,oks:out.oks,toast:out.cases.schoolToast,plot:out.cases.schoolPlot,afterSchool:out.cases.schoolPlaced.blocks,afterGrow:{byType:out.cases.hospitalGrown.byType,campus:out.cases.hospitalGrown.campusBuildings},undo:out.cases.afterUndoHospital.blocks,errs:errs.length,cerrs:cerrs.length}).slice(0,1900));
  await clean();
}catch(e){out.error=String(e&&e.stack||e);writeFileSync(join(OUT,'manifest.json'),JSON.stringify(out,null,1));console.error('CAMPUS_ERR',String(e&&e.stack||e));}
await b.close();process.exit(out.ok?0:1);
