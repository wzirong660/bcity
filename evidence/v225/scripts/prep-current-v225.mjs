#!/usr/bin/env node
// E16-current（Q16）：现行整地流程（v206+ 自动成块；无确认按钮）——点一下=240m 标准块；拖框松手自动对齐/修边成块；Esc 取消；Ctrl+Z 撤销；0 pageerror。
import { chromium } from 'playwright';import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';import { execSync } from 'node:child_process';import { join } from 'node:path';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const OUT=process.env.E16_OUT||'evidence/v225/art/e16-prep-current';mkdirSync(OUT,{recursive:true});
const SRC=process.env.BCITY_SRC||process.cwd();const HEAD=(()=>{try{return execSync(`git -C "${SRC}" rev-parse --short HEAD`,{encoding:'utf8'}).trim();}catch(e){return null;}})();
const HTML=(()=>{try{return readFileSync(`${SRC}/visual-prototype/world.html`,'utf8');}catch(e){return '';}})();const JSVER=(HTML.match(/world\.js\?v=[^"']+/)||[])[0]||null;const CSSVER=(HTML.match(/world\.css\?v=[^"']+/)||[])[0]||null;
const b=await chromium.connectOverCDP('http://127.0.0.1:9222');const p=b.contexts()[0].pages().slice(-1)[0];const errs=[],cerrs=[];p.on('pageerror',e=>errs.push(String(e)));p.on('console',m=>{if(m.type()==='error')cerrs.push(m.text().slice(0,200));});
const out={head:HEAD,versions:{js:JSVER,css:CSSVER,head:HEAD},when:new Date().toISOString(),cases:{},shots:[],errs,cerrs};
const go=async(u)=>{await p.goto('http://127.0.0.1:47801'+u,{waitUntil:'domcontentloaded'});await p.waitForFunction(()=>window.__bcityBoot&&window.__bcityBoot.completed&&window.__bcityWorldView&&window.__bcityPrepAPI,null,{timeout:40000}).catch(()=>{});await sleep(1500);};
const clean=async()=>{await go('/visual-prototype/index.html?single=1');await p.evaluate(()=>{for(const k of Object.keys(localStorage)){if(/^bcity-(world|meta|backup)-jianghui-[23](-|$)/.test(k)||k==='bcity-guide-min'||k.startsWith('bcity-starter-celebrated')||k==='bcity-tutorial-done'||k==='bcity-tutorial-block-done'||k==='bcity-report'||k==='bcity-adv-tools'||k==='bcity-metro-cover')localStorage.removeItem(k);}});};
const sp=async()=>{const c=await p.evaluate(()=>window.__bcityWorldView.camera());return(x,y)=>({x:(x-c.x)*c.scale+c.W/2,y:(y-c.y)*c.scale+c.H/2});};
const st=()=>p.evaluate(()=>({tool:document.querySelector('.tool.on')?.dataset.tool||'',prep:window.__bcityPrepAPI.state().prep,prepN:window.__bcityPrepAPI.state().prep.length,prepBox:window.__bcityPrepAPI.state().prepBox??null,toast:document.getElementById('toast')?.textContent||'',confirmEl:!!document.getElementById('prepConfirm'),confirmRules:[...document.styleSheets].flatMap(s=>{try{return [...s.cssRules].map(r=>r.selectorText||'');}catch(e){return[];}}).filter(x=>/prep-confirm/.test(x)).length}));
try{
  await clean();await go('/visual-prototype/world.html?preset=jianghui&slot=2&single=1&hi=1&notutorial=1&block=0');await p.evaluate(()=>window.__bcityRoadDebug.view(2600,2600,.55));await sleep(900);let S=await sp();
  await p.locator('[data-tool="prepare"]').click();await sleep(300);await p.locator('#prepBar [data-prep="3"]').click();await sleep(250);
  const c0=await st();
  // 1) 点一下 = 240m 标准块（松手即自动成块；无确认按钮）
  let A=S(2700,2700);await p.mouse.move(A.x,A.y);await sleep(120);await p.mouse.down();await sleep(80);await p.mouse.up();await sleep(900);
  const c1=await st();await p.screenshot({path:join(OUT,'01-点击自动成块.png')});
  // 2) 拖框 → 松手自动成块
  A=S(2950,2800);const B=S(3200,3020);await p.mouse.move(A.x,A.y);await sleep(100);await p.mouse.down();await sleep(80);for(let k=1;k<=6;k++){await p.mouse.move(A.x+(B.x-A.x)*k/6,A.y+(B.y-A.y)*k/6,{steps:2});await sleep(40);}await sleep(120);await p.mouse.up();await sleep(1000);
  const c2=await st();await p.screenshot({path:join(OUT,'02-拖框自动成块.png')});
  // 3) 拖框中 Esc：不落块、留在整地工具、无确认按钮
  A=S(2450,2750);const C=S(2650,2950);await p.mouse.move(A.x,A.y);await sleep(100);await p.mouse.down();await sleep(80);await p.mouse.move(A.x+70,A.y+50,{steps:5});await sleep(120);await p.keyboard.press('Escape');await sleep(320);
  const c3=await p.evaluate(()=>({tool:document.querySelector('.tool.on')?.dataset.tool||'',toast:document.getElementById('toast')?.textContent||'',prepBox:window.__bcityPrepAPI.state().prepBox??null,prepN:window.__bcityPrepAPI.state().prep.length,confirmEl:!!document.getElementById('prepConfirm')}));await p.mouse.up();await sleep(350);
  const c4=await st();await p.screenshot({path:join(OUT,'03-Esc取消.png')});
  // 4) Ctrl+Z 撤销最近一笔整地
  await p.keyboard.press('Control+z');await sleep(700);const c5=await st();await p.screenshot({path:join(OUT,'04-撤销整地.png')});
  const oks={clickAuto:c1.prepN===c0.prepN+1&&!c1.confirmEl&&c1.confirmRules===0, dragAuto:c2.prepN>=c1.prepN+1, escCancel:c3.tool==='prepare'&&/已取消整地 · 留在整地工具/.test(c3.toast)&&c3.prepBox===null&&c4.prepN===c2.prepN&&!c3.confirmEl, undo:c5.prepN===c2.prepN-1, noConfirm:!c0.confirmEl&&c0.confirmRules===0&&!c1.confirmEl&&!c2.confirmEl, noErrs:errs.length===0&&cerrs.length===0};
  out.cases={c0,c1,c2,c3,c4,c5,oks};
  out.ok=Object.values(oks).every(Boolean);out.shots=(await import('node:fs')).readdirSync(OUT).filter(f=>f.endsWith('.png')).sort();
  writeFileSync(join(OUT,'manifest.json'),JSON.stringify(out,null,1));console.log('E16-CURRENT',JSON.stringify({ok:out.ok,oks,prepN:[c0.prepN,c1.prepN,c2.prepN,c4.prepN,c5.prepN],errs:errs.length,cerrs:cerrs.length}));
  await clean();
}catch(e){out.error=String(e&&e.stack||e);writeFileSync(join(OUT,'manifest.json'),JSON.stringify(out,null,1));console.error('E16_ERR',String(e&&e.stack||e));}
await b.close();process.exit(out.ok?0:1);
