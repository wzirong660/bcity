#!/usr/bin/env node
// v230 美术改版后 F-19 长局回归（基于 v224 longrun；10h 里程碑 + 波次日志 + 重载一致性 + 中途重载续长）
// 原 v224 说明：：真实 UI 修 3×3 路网 → 设 9 个街区（6 住宅 / 2 商业 / 1 复合体）→ 学校+医院 → 升级大道
// → 快进 1800 tick（10h=150 年）+ 360 tick（+30 年）；每里程碑采 pop/jobs/fiscal/candidates/placeable/存档字节/journal/内存；1800 处做性能采样。
import { chromium } from 'playwright';import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';import { join } from 'node:path';import { execSync } from 'node:child_process';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const OUT=process.env.LONGRUN_OUT||'evidence/v230/after';mkdirSync(OUT,{recursive:true});
const SRC=process.env.BCITY_SRC||process.cwd();const HEAD=(()=>{try{return execSync(`git -C "${SRC}" rev-parse --short HEAD`,{encoding:'utf8'}).trim();}catch(e){return null;}})();const HTML=(()=>{try{return readFileSync(`${SRC}/visual-prototype/world.html`,'utf8');}catch(e){return '';}})();const JSVER=(HTML.match(/world\.js\?v=[^"']+/)||[])[0]||null;const CSSVER=(HTML.match(/world\.css\?v=[^"']+/)||[])[0]||null;
const b=await chromium.connectOverCDP('http://127.0.0.1:9222');const p=b.contexts()[0].pages().slice(-1)[0];const errs=[];p.on('pageerror',e=>errs.push(String(e)));
const log=async(...a)=>{const l=`[${new Date().toISOString().slice(11,19)}] ${a.join(' ')}`;console.log(l);};
const R={head:HEAD,versions:{js:JSVER,css:CSSVER,head:HEAD},startedAt:new Date().toISOString(),build:{roads:[],blocks:[],facilities:[],upgrades:[]},milestones:[],perf:null,errs};
const clean=async()=>{await p.goto('http://127.0.0.1:47801/visual-prototype/index.html?single=1',{waitUntil:'domcontentloaded'});await p.evaluate(()=>{for(const k of Object.keys(localStorage)){if(/^bcity-(world|meta|backup)-jianghui-[23](-|$)/.test(k)||k==='bcity-guide-min'||k.startsWith('bcity-starter-celebrated')||k==='bcity-tutorial-done'||k==='bcity-tutorial-block-done'||k==='bcity-report'||k==='bcity-adv-tools'||k==='bcity-metro-cover'||k==='rivercity-world-jianghui')localStorage.removeItem(k);}});};
const sp=async()=>{const c=await p.evaluate(()=>window.__bcityWorldView.camera());return(x,y)=>({x:(c.x===undefined?0:(x-c.x)*c.scale+c.W/2),y:(y-c.y)*c.scale+c.H/2});};
const metrics=async()=>p.evaluate(()=>{const B=window.__bcityBuildings,st=B.growth.state(),diag=B.growth.diag(),bs=B.stats(),sim=window.__bcitySimState||{},s=sim.summary?.stats||{},info=window.__bcityJournal.info(),raw=localStorage.getItem('bcity-world-jianghui-2')||'';const f=s.fiscal||{};const life=window.__bcityLifecycle;const checks=B.checks();const viol={};for(const [k,v] of Object.entries(checks.checks||{}))if(Array.isArray(v)&&v.length)viol[k]=v.length;return{tick:window.__bcityTime.tick,bld:bs.count,cap:bs.capacity,pop:Math.round(Number(s.population)||0),jobs:Math.round(Number(s.jobs)||0),builtCells:s.builtCells,builtRatio:s.builtRatioAvg,fiscal:{revenue:f.revenue,cost:f.cost,balance:f.balance},traffic:s.traffic?{avg:s.traffic.avgCongestion,max:s.traffic.maxCongestion,roadKm:s.traffic.roadKm}:null,candidates:st?.candidates??0,active:st?.active??0,placeable:diag?.placeable??null,valid:diag?.valid??null,blocked:diag?.blocked??0,pickedTotal:st?.pickedTotal??0,wave:st?.wave??0,nextWaveTick:st?.nextWaveTick??null,waveAdded:st?.waveAdded??0,target:st?.target??0,baseFull:st?.baseFull??0,waveMax:st?.waveMax??0,waveInterval:st?.waveInterval??0,waveLog:st?.waveLog||[],byZone:diag?.byZone||null,checks:checks.ok,viol,simSource:sim.source,simError:sim.error||null,zones:window.__bcityWorldView.landCells().length,blocks:window.__bcityBlocks.blocks().map(b=>({label:b.label,cells:b.cells.length,res:b.res,com:b.com,park:b.park,hb:b.hasBuildings,comms:b.comms})),comms:(window.__bcityCommunities?.list?.()||[]).map(c=>({name:c.name,cells:c.cells.length})),tier:document.getElementById('tierName')?.textContent,life:life?{phase:life.phase().name,hour:life.hour()}:null,journal:{entries:info.entries,reset:info.reset},saveBytes:raw.length,memory:performance.memory?performance.memory.usedJSHeapSize:null,toast:document.getElementById('toast')?.textContent||''};});
const saveState=async()=>{const t0=Date.now();const ok=await p.evaluate(()=>window.saveWorld());const ms=Date.now()-t0;return{ok,ms,bytes:await p.evaluate(()=>localStorage.getItem('bcity-world-jianghui-2')?.length||0)};};
try{
  await clean();
  await p.goto('http://127.0.0.1:47801/visual-prototype/world.html?preset=jianghui&slot=2&single=1&hi=1&notutorial=1',{waitUntil:'domcontentloaded'});
  await p.waitForFunction(()=>window.__bcityBoot&&window.__bcityBoot.completed&&window.__bcityWorldView&&window.__bcityBlocks,null,{timeout:40000}).catch(()=>{});await sleep(1600);
  await p.evaluate(()=>window.__bcityTime.pause());
  await p.evaluate(()=>window.__bcityRoadDebug.view(2940,2960,.25));await sleep(1000);let S=await sp();
  // ---- 1) 3×3 road grid via real UI drags ----
  await p.locator('[data-tool="road"]').click();await sleep(250);
  const drag=async(a,b2,wait=620)=>{const A=S(a[0],a[1]),B=S(b2[0],b2[1]);await p.mouse.move(A.x,A.y);await sleep(50);await p.mouse.down();await sleep(40);for(let k=1;k<=7;k++){await p.mouse.move(A.x+(B.x-A.x)*k/7,A.y+(B.y-A.y)*k/7);await sleep(18);}await sleep(50);await p.mouse.up();await sleep(wait);};
  const roadDefs=[[[2520,2460],[4380,2460]],[[1500,2460],[2460,2460]],[[2520,1500],[4380,1500]],[[1500,1500],[2460,1500]],[[2520,3420],[4380,3420]],[[1500,3420],[2460,3420]],[[2520,4380],[4380,4380]],[[1500,4380],[2460,4380]],[[1500,1540],[1500,4340]],[[2460,1540],[2460,4340]],[[3420,1540],[3420,4340]],[[4380,1540],[4380,4340]]];
  for(const [a,c] of roadDefs){await drag(a,c);R.build.roads.push([a,c]);}
  await sleep(900);
  let roadsInfo=await p.evaluate(()=>({roads:roads.length,blocks:window.__bcityBlocks.blocks().map(b=>({cx:Math.round(b.cx),cy:Math.round(b.cy),cells:b.cells.length,conn:b.connected}))}));
  await log('roads/blocks after grid:',JSON.stringify(roadsInfo));
  if(roadsInfo.blocks.length<9)throw new Error('expected 9 blocks, got '+roadsInfo.blocks.length+' / roads '+roadsInfo.roads);
  await p.screenshot({path:join(OUT,'01-roads-9blocks.png')});
  // ---- 2) designate 9 blocks ----
  const plan=[['res',1980,1980],['com',2940,1980],['res',3900,1980],['res',1980,2940],['res',2940,2940],['mixed',3900,2940],['com',1980,3900],['res',2940,3900],['res',3900,3900]];
  await p.locator('[data-tool="zone"]').click();await sleep(300);
  for(const [type,cx,cy] of plan){
    const q=S(cx,cy);await p.mouse.move(q.x,q.y);await sleep(420);await p.mouse.click(q.x,q.y);await sleep(520);
    const has=await p.locator('#blockBubble.on [data-btype="'+type+'"]').count();if(!has)throw new Error('bubble type missing '+type+' @ '+cx+','+cy+' text='+await p.evaluate(()=>document.getElementById('blockBubble')?.innerText?.slice(0,80)));
    await p.locator('#blockBubble.on [data-btype="'+type+'"]').click();await sleep(1100);
    await p.evaluate(()=>window.__bcityTime.pause());await sleep(250);
    R.build.blocks.push({type,cx,cy});
  }
  await sleep(500);
  let blk=await p.evaluate(()=>window.__bcityBlocks.blocks().map(b=>({label:b.label,res:b.res,com:b.com,park:b.park,comms:b.comms,conn:b.connected})));
  await log('blocks designated:',JSON.stringify(blk));
  // ---- 3) school + hospital (real facility buttons + map click) ----
  for(const [kind,x,y] of [['school',2100,1630],['hospital',4000,1630]]){
    await p.locator('.use[data-amenity="'+kind+'"]').click();await sleep(260);
    const q=S(x,y);await p.mouse.move(q.x,q.y);await sleep(380);await p.mouse.click(q.x,q.y);await sleep(1200);
    const n=await p.evaluate(()=>window.__bcityWorldView.facilities().filter(f=>f.type==='hospital'||f.type==='school').length);
    R.build.facilities.push({kind,x,y,total:await p.evaluate(()=>window.__bcityWorldView.facilities().length)});
    await p.evaluate(()=>window.__bcityTime.pause());await sleep(150);
  }
  // ---- 4) upgrade two roads to avenue ----
  await p.locator('[data-tool="road"]').click();await sleep(250);
  for(const [x,y] of [[3200,2460],[3200,3420]]){
    const q=S(x,y);await p.mouse.move(q.x,q.y);await sleep(220);await p.mouse.click(q.x,q.y);await sleep(520);
    const up=await p.locator('#roadBubble.on [data-up="avenue"]').count();
    if(up){await p.locator('#roadBubble.on [data-up="avenue"]').click();await sleep(700);R.build.upgrades.push([x,y,'avenue']);}else{await p.keyboard.press('Escape');await sleep(200);}
    await p.evaluate(()=>window.__bcityTime.pause());
  }
  await p.locator('[data-tool="cursor"]').click();await sleep(300);
  await p.evaluate(()=>window.__bcityTime.pause());
  const buildTick=await p.evaluate(()=>window.__bcityTime.tick);
  R.build.finishedTick=buildTick;
  R.build.facilitiesFinal=await p.evaluate(()=>window.__bcityWorldView.facilities().map(f=>({type:f.type,x:Math.round(f.x),y:Math.round(f.y)})));
  R.build.roadsFinal=await p.evaluate(()=>window.__bcityWorldView.roads().map(r=>({level:r.level,x0:Math.round(r.pts[0].x),y0:Math.round(r.pts[0].y),x1:Math.round(r.pts[r.pts.length-1].x),y1:Math.round(r.pts[r.pts.length-1].y)})));
  await p.screenshot({path:join(OUT,'02-designed.png')});
  await log('build done @tick',buildTick,'facilities',JSON.stringify(R.build.facilitiesFinal));
  // ---- 5) fast-forward milestones ----
  const milestones=[180,360,720,1080,1260,1440,1620,1800,2160];
  const snap=async(tag)=>{await sleep(180);const m=await metrics();const sv=await saveState();m.save=sv;m.tag=tag;R.milestones.push(m);await log('tick',m.tick,'bld',m.bld,'pop',m.pop,'jobs',m.jobs,'bal',m.fiscal.balance,'cand',m.candidates,'active',m.active,'placeable',m.placeable,'tier',m.tier,'bytes',m.saveBytes,'j',m.journal.entries,'mem',m.memory?Math.round(m.memory/1048576)+'MB':null);return m;};
  await snap('build-end');
  for(const target of milestones){
    let cur=await p.evaluate(()=>window.__bcityTime.tick);
    while(cur<target){
      const n=Math.min(40,target-cur);
      await p.evaluate((n)=>{for(let i=0;i<n;i++)window.__bcityTime.step();},n);
      await sleep(25);cur=await p.evaluate(()=>window.__bcityTime.tick);
    }
    const tag=target===1800?'h10-1800':(target===2160?'h12-2160':('t'+target));
    if(target===720||target===1080||target===1260||target===1440||target===1620)await p.screenshot({path:join(OUT,'milestone-'+target+'.png')});
    if(target===1800){await p.screenshot({path:join(OUT,'03-h10-1800.png')});await snap('h10-1800');await runPerf();}
    else if(target===2160){await p.screenshot({path:join(OUT,'04-h12-2160.png')});await snap('h12-2160');}
    else await snap(tag);
    if(target===720){const mr=await p.evaluate(()=>localStorage.getItem('bcity-world-jianghui-2')||'{}');writeFileSync(join(OUT,'mid-save-720.json'),mr);const mm=R.milestones[R.milestones.length-1];R.midReload={tick:720,bld:mm.bld,pop:mm.pop,jobs:mm.jobs,bytes:mr.length,wave:mm.wave};}
  }
  // report open screenshot at 2160
  try{await p.locator('#reportToggle').click();await sleep(700);await p.screenshot({path:join(OUT,'05-report-2160.png')});}catch(e){}
  // final save file
  const raw=await p.evaluate(()=>localStorage.getItem('bcity-world-jianghui-2')||'{}');writeFileSync(join(OUT,'final-save.json'),raw);
  // ---- reload tests（F-19：重载后 建筑/人口/目标容量/波次保留；中途重载后继续生长）----
  const stateM=async(tag)=>p.evaluate((tag)=>{const B=window.__bcityBuildings,st=B.growth.state(),ck=B.checks(),sim=window.__bcitySimState||{},s=sim.summary?.stats||{};return{tag,tick:window.__bcityTime.tick,bld:B.all().length,pop:Math.round(s.population||0),jobs:Math.round(s.jobs||0),fiscal:s.fiscal,checks:ck.ok,viol:Object.fromEntries(Object.entries(ck.checks||{}).filter(([k,v])=>Array.isArray(v)&&v.length).map(([k,v])=>[k,v.length])),overlap:B.overlapScan(1.5).pairs.length,journal:window.__bcityJournal.verify().ok,st:{cand:st?.candidates,active:st?.active,wave:st?.wave,target:st?.target,baseFull:st?.baseFull,nextWave:st?.nextWaveTick,waveAdded:st?.waveAdded,reconcile:st?.reconcile}};},tag);
  const loadSlot=async()=>{await p.goto('http://127.0.0.1:47801/visual-prototype/world.html?preset=jianghui&slot=2&single=1&hi=1&notutorial=1',{waitUntil:'domcontentloaded'});await p.waitForFunction(()=>window.__bcityBoot&&window.__bcityBoot.completed&&window.__bcityWorldView&&window.__bcityBuildings,null,{timeout:40000}).catch(()=>{});await p.evaluate(()=>window.__bcityTime.pause());await sleep(900);};
  await loadSlot();R.reloadFinal=await stateM('final-reload');
  // 中途重载：用 tick720 存档 → 载入 → 快进 400 tick（应继续补种长楼）
  const midRaw=readFileSync(join(OUT,'mid-save-720.json'),'utf8');
  await p.goto('http://127.0.0.1:47801/visual-prototype/index.html?single=1',{waitUntil:'domcontentloaded'});
  await p.evaluate((raw)=>{localStorage.setItem('bcity-world-jianghui-2',raw);},midRaw);
  await loadSlot();const mr0=await stateM('mid-reload');await p.evaluate((n)=>{for(let i=0;i<n;i++)window.__bcityTime.step();},400);await sleep(500);await p.evaluate(()=>window.__bcityTime.pause());const mr1=await stateM('mid-reload+400');R.midReloadState={before:mr0,after:mr1};
  R.finishedAt=new Date().toISOString();R.finalSaveBytes=raw.length;R.errs=errs;
  writeFileSync(join(OUT,'result.json'),JSON.stringify(R,null,1));
  // ---- F-19 manifest（before v228 vs after v229）----
  try{
    const before=JSON.parse(readFileSync(process.env.BCITY_F19_BEFORE||'evidence/v230/before/result.json','utf8'));
    const pick=(r)=>Object.fromEntries(r.milestones.map(m=>[m.tick,m]));
    const b=pick(before),a=pick(R);
    const afterGrowthTicks=[180,360,720,1080,1260,1440,1620,1800,2160];
    const beforeStatic=afterGrowthTicks.every(t=>b[t].bld===b[180].bld&&b[t].pop===b[180].pop&&b[t].jobs===b[180].jobs);
    const afterGrow=afterGrowthTicks.slice(1).every(t=>a[t].bld>a[180].bld&&a[t].pop>a[180].pop&&a[t].jobs>a[180].jobs);
    const afterStrict=afterGrowthTicks.slice(2).every((t,i,arr)=>i===0||a[t].bld>a[arr[i-1]].bld||a[t].pop>a[arr[i-1]].pop);
    const allChecks=[...R.milestones,{checks:true,viol:{}}].every(m=>m.checks===true&&Object.keys(m.viol||{}).length===0);
    const waveLog=R.milestones[R.milestones.length-1].waveLog||[];
    const finalM=R.milestones[R.milestones.length-1];
    const perf=R.perf||{};
    const perfOk=!!(perf.pan&&perf.zoneHover&&perf.elevPan&&perf.pan.rafP95<=12&&perf.zoneHover.rafP95<=12&&perf.elevPan.rafP95<=12&&(perf.pan.lt||[]).length===0&&(perf.zoneHover.lt||[]).length===0&&(perf.elevPan.lt||[]).length===0);
    const rf=R.reloadFinal||{},m0=R.midReloadState?.before||{},m1=R.midReloadState?.after||{};
    const checks={
      before_static_v228:beforeStatic,
      after_growth_continues_10h:afterGrow&&afterStrict,
      after_bld:   `${b[180].bld}→${a[180].bld}→${a[2160].bld}`,
      after_pop:   `${b[180].pop}→${a[180].pop}→${a[2160].pop}`,
      after_jobs:  `${b[180].jobs}→${a[180].jobs}→${a[2160].jobs}`,
      after_fiscal:`${b[180].fiscal.balance}→${a[180].fiscal.balance}→${a[2160].fiscal.balance}`,
      waves:waveLog.length,waveAdded:finalM.waveAdded,candidates:finalM.candidates,target:finalM.target,baseFull:finalM.baseFull,waveMax:finalM.waveMax,waveInterval:finalM.waveInterval,
      allChecks_ok:allChecks,
      perf_ok:perfOk,perf:{pan:perf.pan?.rafP95,zoneHover:perf.zoneHover?.rafP95,elevPan:perf.elevPan?.rafP95,panLt:perf.pan?.lt?.length,zoneLt:perf.zoneHover?.lt?.length,elevLt:perf.elevPan?.lt?.length},
      // 重载按“当前 built”重放 tick（既有 sim 口径），builtRatio<1 时人口/就业可与连续快进略有差异；楼栋/目标/波次/校验严格
      final_reload_ok:rf.bld===finalM.bld&&Math.abs(rf.pop-finalM.pop)<=Math.max(400,Math.round(finalM.pop*.025))&&Math.abs(rf.jobs-finalM.jobs)<=Math.max(200,Math.round(finalM.jobs*.025))&&rf.checks===true&&rf.overlap===0&&rf.journal===true&&rf.st?.target===finalM.target&&rf.st?.wave===finalM.wave,
      final_reload:{bld:rf.bld,pop:rf.pop,jobs:rf.jobs,wave:rf.st?.wave,target:rf.st?.target,checks:rf.checks,journal:rf.journal},
      mid_reload_ok:m0.tick===720&&m0.bld===R.midReload.bld&&m0.checks===true&&m0.st?.target===finalM.target&&m0.st?.wave===R.midReload.wave&&m1.tick===1120&&m1.bld>m0.bld&&m1.checks===true&&m1.overlap===0&&m1.journal===true,
      mid_reload:{before:{tick:m0.tick,bld:m0.bld,pop:m0.pop,target:m0.st?.target,wave:m0.st?.wave},after:{tick:m1.tick,bld:m1.bld,pop:m1.pop,target:m1.st?.target,wave:m1.st?.wave,waveAdded:m1.st?.waveAdded}},
      errs:errs.length,
    };
    const ok=checks.before_static_v228&&checks.after_growth_continues_10h&&checks.allChecks_ok&&checks.perf_ok&&checks.final_reload_ok&&checks.mid_reload_ok&&errs.length===0;
    const manifest={head:HEAD,versions:{js:JSVER,css:CSSVER,head:HEAD},when:new Date().toISOString(),ok,checks,before:{versions:before.versions,head:before.head,milestones:before.milestones.map(m=>({tick:m.tick,bld:m.bld,pop:m.pop,jobs:m.jobs,bal:m.fiscal.balance,cand:m.candidates,active:m.active,placeable:m.placeable}))},after:R.milestones.map(m=>({tick:m.tick,bld:m.bld,pop:m.pop,jobs:m.jobs,bal:m.fiscal.balance,cand:m.candidates,active:m.active,placeable:m.placeable,wave:m.wave,waveAdded:m.waveAdded,target:m.target})),waveLog,perf:checks.perf,finalReload:rf,midReload:checks.mid_reload,errs};
    writeFileSync(join(OUT,'..','manifest.json'),JSON.stringify(manifest,null,1));
    await log('F19_MANIFEST',JSON.stringify({ok,checks:{before:checks.before_static_v228,grow:checks.after_growth_continues_10h,bld:checks.after_bld,pop:checks.after_pop,jobs:checks.after_jobs,bal:checks.after_fiscal,waves:checks.waves,perf:checks.perf_ok,reload:checks.final_reload_ok,mid:checks.mid_reload_ok,errs:errs.length}}));
  }catch(e){await log('F19_MANIFEST_ERR',String(e&&e.message||e));}
  await log('DONE; milestones',R.milestones.length,'errs',errs.length,'saveBytes',raw.length);
  await p.evaluate(()=>{for(const k of Object.keys(localStorage)){if(/^bcity-(world|meta|backup)-jianghui-[23](-|$)/.test(k)||k==='bcity-guide-min'||k.startsWith('bcity-starter-celebrated')||k==='bcity-tutorial-done'||k==='bcity-tutorial-block-done'||k==='bcity-report'||k==='bcity-adv-tools'||k==='bcity-metro-cover')localStorage.removeItem(k);}});
}catch(e){R.error=String(e&&e.stack||e);R.errs=errs;writeFileSync(join(OUT,'result.json'),JSON.stringify(R,null,1));console.error('LONGRUN_ERR',String(e&&e.stack||e));try{await p.screenshot({path:join(OUT,'error.png')});}catch(_){}}
await b.close();

async function runPerf(){
  await log('perf sampling @1800...');
  const chk=await p.evaluate(()=>{const times=[];for(let i=0;i<5;i++){const t=performance.now();window.__bcityBuildings.checks();times.push(+(performance.now()-t).toFixed(1));}return{times,min:Math.min(...times),max:Math.max(...times)};});
  // 01 场景：与 01 同样的长任务/rAF 采样（平移/悬停/地形层）
  const measure=async(label,fn)=>{await p.evaluate(()=>{window.__raf=[];window.__lt=[];try{window.__lo&&window.__lo.disconnect();}catch(e){}try{window.__lo=new PerformanceObserver(l=>{for(const e of l.getEntries())window.__lt.push(Math.round(e.duration));}).observe({entryTypes:['longtask']});}catch(e){}const t0=performance.now();const rg=t=>{window.__raf.push(t-t0);if(t-t0<1700)requestAnimationFrame(rg);};requestAnimationFrame(rg);});await fn();await sleep(900);return await p.evaluate(()=>{const a=(window.__raf||[]).slice().sort((x,y)=>x-y);const d=[];for(let i=1;i<a.length;i++)d.push(a[i]-a[i-1]);d.sort((x,y)=>x-y);const q=f=>d.length?+d[Math.min(d.length-1,Math.floor(d.length*f))].toFixed(1):null;return{rafP50:q(.5),rafP95:q(.95),max:d[d.length-1]||null,over33:d.filter(x=>x>33).length,lt:(window.__lt||[]).filter(x=>x>=20),n:d.length};});};
  const cv=await p.locator('#world').boundingBox();const cx=cv.x+cv.width/2,cy=cv.y+cv.height/2;
  const perf={};
  await p.locator('[data-tool="cursor"]').click();await sleep(200);
  perf.pan=await measure('pan',async()=>{await p.mouse.move(cx,cy);await p.mouse.down();for(let i=1;i<=20;i++){await p.mouse.move(cx+i*8,cy+i*3);await sleep(25);}await p.mouse.up();});
  await p.locator('[data-tool="zone"]').click();await sleep(200);
  perf.zoneHover=await measure('zoneHover',async()=>{for(let i=0;i<45;i++){await p.mouse.move(cx-160+i*7,cy-90+(i%9)*14);await sleep(22);}});
  await p.locator('[data-tool="cursor"]').click();await sleep(150);
  await p.evaluate(()=>window.__bcityTerrain.setLayer('elev'));await sleep(600);
  perf.elevPan=await measure('elevPan',async()=>{await p.mouse.move(cx,cy);await p.mouse.down();for(let i=1;i<=16;i++){await p.mouse.move(cx+i*6,cy+i*2);await sleep(25);}await p.mouse.up();});
  await p.evaluate(()=>window.__bcityTerrain.setLayer(''));await sleep(300);
  perf.checks=chk;perf.bld=await p.evaluate(()=>window.__bcityBuildings.stats().count);R.perf=perf;writeFileSync(join(OUT,'result.json'),JSON.stringify(R,null,1));await log('perf',JSON.stringify(perf));
}
