const { app, BrowserWindow, session, Menu, shell, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const { URL } = require('url');

const SMOKE = process.env.BCITY_SMOKE === '1';
const WEB_DIR = app.isPackaged ? path.join(process.resourcesPath, 'web') : path.join(__dirname, 'web');
const DEM_DIR = app.isPackaged ? path.join(process.resourcesPath, 'dem') : path.join(__dirname, 'dem');
const SEED = JSON.parse(fs.readFileSync(path.join(__dirname, 'seed.json'), 'utf8'));
const MIME = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8', '.png':'image/png', '.jpg':'image/jpeg', '.json':'application/json', '.svg':'image/svg+xml', '.woff2':'font/woff2' };

let server = null, port = 0;

/* ============================================================
   saveux：存档防误覆盖 / 备份 / 导入导出保留 name·author·note
   - 示例城市不再直接 loadURL('/first?reset=1')：先 dialog 确认，默认写入空槽 03（保留 01），
     选“备份并覆盖存档 01”时先自动备份旧 01；两种选择写盘前都备份目标槽。
   - 备份同时写 userData/backups/*.json 与 localStorage（bcity-backup-* + 索引 bcity-backups），
     saves 页的「本机自动备份」可直接恢复/导出。
   - 元数据旁路：bcity-meta-jianghui-<slot>（与 saves.html 同名约定），因为 world.js 重写存档时
     只写已知字段，会丢掉 name/author/note；saves 页读取时优先 JSON、回退旁路。
   ============================================================ */
const DEFAULT_CITY = '江湾';
function pad2(n) { return String(n).padStart(2, '0'); }
function tsLabel(d = new Date()) { return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}${pad2(d.getSeconds())}`; }
function safeFileName(s, fallback = DEFAULT_CITY) {
  const t = String(s == null ? '' : s).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 40);
  return t || fallback;
}
function slotKeys(slot) { return slot === '1' ? ['bcity-world-jianghui-1', 'rivercity-world-jianghui'] : [`bcity-world-jianghui-${slot}`]; }
function metaKey(slot) { return `bcity-meta-jianghui-${slot}`; }
function cityNameFrom(parsed, meta, fallback = DEFAULT_CITY) {
  if (parsed && typeof parsed === 'object' && typeof parsed.name === 'string' && parsed.name.trim()) return parsed.name.trim().slice(0, 30);
  if (meta && typeof meta === 'object' && typeof meta.name === 'string' && meta.name.trim()) return meta.name.trim().slice(0, 30);
  return fallback;
}
function jsonForScript(obj) { return JSON.stringify(obj).replace(/</g, '\\u003c'); }

async function readSlotState(win, slot) {
  slot = /^[123]$/.test(String(slot)) ? String(slot) : '1';
  const keys = slotKeys(slot);
  const mk = metaKey(slot);
  const js = `(function(){try{
    var keys=${JSON.stringify(keys)}; var raw=null;
    for(var i=0;i<keys.length;i++){ var v=localStorage.getItem(keys[i]); if(v!==null && v!==''){ raw=v; break; } }
    var meta=null; try{ meta=JSON.parse(localStorage.getItem(${JSON.stringify(mk)})||'null'); }catch(e){}
    if(meta && typeof meta!=='object') meta=null;
    var n=0; try{ var pre=${JSON.stringify('bcity-backup-jianghui-' + slot + '-')}; for(var j=0;j<localStorage.length;j++){ var k=localStorage.key(j); if(k && k.indexOf(pre)===0) n++; } }catch(e){}
    return {raw:raw, meta:meta, backupCount:n};
  }catch(e){ return {raw:null, meta:null, backupCount:0, error:String(e&&e.message||e)}; }})()`;
  const r = await win.webContents.executeJavaScript(js, true).catch(() => null);
  const raw = r && typeof r.raw === 'string' ? r.raw : null;
  let parsed = null;
  if (raw) { try { parsed = JSON.parse(raw); } catch (e) { parsed = null; } }
  const meta = r && r.meta && typeof r.meta === 'object' ? r.meta : null;
  return { raw, parsed, meta, backupCount: (r && r.backupCount) || 0 };
}

/** 备份槽位：userData/backups 文件 + localStorage（bcity-backup-* + bcity-backups 索引）。无内容时 backedUp=false。 */
async function backupSlot(win, slot, reason = '覆盖前自动备份') {
  slot = /^[123]$/.test(String(slot)) ? String(slot) : '1';
  const state = await readSlotState(win, slot);
  if (!state.raw) return { ok: true, backedUp: false, key: null, reason };
  let out = state.raw;
  const name = cityNameFrom(state.parsed, state.meta);
  if (state.parsed && typeof state.parsed === 'object' && state.meta) {
    const merged = { ...state.parsed };
    for (const k of ['name', 'author', 'note']) {
      if (!merged[k] && typeof state.meta[k] === 'string' && state.meta[k].trim()) merged[k] = state.meta[k].trim();
    }
    out = JSON.stringify(merged);
  }
  const ts = Date.now();
  const stamp = tsLabel(new Date(ts));
  const dir = path.join(app.getPath('userData'), 'backups');
  let key = `bcity-backup-jianghui-${slot}-${stamp}`;
  let seq = 1;
  while (fs.existsSync(path.join(dir, key + '.json'))) { key = `bcity-backup-jianghui-${slot}-${stamp}-${++seq}`; }
  let file = null, fileOk = false, lsOk = false;
  try {
    fs.mkdirSync(dir, { recursive: true });
    file = path.join(dir, key + '.json');
    fs.writeFileSync(file, out);
    fileOk = true;
  } catch (e) { console.log('BACKUP_FILE_ERR', String(e && e.message || e)); file = null; }
  try {
    const info = { key, ts, slot: Number(slot), name, savedAt: (state.parsed && Number(state.parsed.savedAt)) || null, bytes: out.length, preset: 'jianghui', reason, file: fileOk ? file : null };
    const js = `(function(){try{
      var key=${JSON.stringify(key)}, raw=${JSON.stringify(out)}, info=${JSON.stringify(info)};
      var idxKey='bcity-backups';
      var idx=[]; try{ idx=JSON.parse(localStorage.getItem(idxKey)||'[]'); }catch(e){}
      if(!Array.isArray(idx)) idx=[];
      idx=idx.filter(function(x){ return x && x.key!==key; });
      var lsOk=false, candidates=idx.slice(), dropped=[];
      for(var attempt=0; attempt<12; attempt++){
        try{ localStorage.setItem(key, raw); lsOk=true; break; }catch(e){
          var oldest=candidates.pop(); if(!oldest) break;
          try{ localStorage.removeItem(oldest.key); }catch(e2){}
          dropped.push(oldest.key);
        }
      }
      if(lsOk){
        if(dropped.length) idx=idx.filter(function(x){ return x && dropped.indexOf(x.key)<0; });
        idx.unshift(info); idx=idx.slice(0,10);
        try{ localStorage.setItem(idxKey, JSON.stringify(idx)); }catch(e){}
        try{
          var keep={}; for(var j=0;j<idx.length;j++) keep[idx[j].key]=1;
          var ks=Object.keys(localStorage);
          for(var i=0;i<ks.length;i++){ var k=ks[i]; if(k.indexOf('bcity-backup-jianghui-')===0 && !keep[k]) localStorage.removeItem(k); }
        }catch(e){}
      }
      return lsOk;
    }catch(e){ return false; }})()`;
    lsOk = await win.webContents.executeJavaScript(js, true).catch(() => false);
  } catch (e) { lsOk = false; }
  return { ok: fileOk || lsOk, backedUp: true, key, file: fileOk ? file : null, localStorage: !!lsOk, name, bytes: out.length };
}

async function flash(win, text, ms = 3200) {
  try {
    const js = `(function(){try{var t=document.getElementById('__bcity-flash');if(!t){t=document.createElement('div');t.id='__bcity-flash';t.style.cssText='position:fixed;left:50%;bottom:28px;transform:translateX(-50%);background:#172018;color:#f6fbf4;padding:10px 16px;border-radius:999px;font:12px/1.5 "PingFang SC",system-ui,sans-serif;z-index:2147483647;box-shadow:0 10px 30px rgba(0,0,0,.28);max-width:80vw;text-align:center;pointer-events:none;opacity:0;transition:opacity .18s';document.body.appendChild(t);}t.textContent=${JSON.stringify(String(text))};t.style.opacity='1';clearTimeout(t.__h);t.__h=setTimeout(function(){t.style.opacity='0';setTimeout(function(){t.remove&&t.remove();},240);},${Math.max(600, Number(ms) || 3200)});}catch(e){}})()`;
    await win.webContents.executeJavaScript(js, true);
    return true;
  } catch (e) { return false; }
}
function scheduleFlash(win, text, delay = 1600) {
  setTimeout(() => { flash(win, text).catch(() => {}); }, Math.max(0, Number(delay) || 0));
}

/** 示例城市：先确认，默认写空槽 03 保留 01；明确选“覆盖 01”才覆盖，且两种选择都先备份目标槽。 */
let sampleBusy = false;
async function loadSampleCity(win) {
  if (sampleBusy) return { ok: false, reason: 'busy' };
  sampleBusy = true;
  try {
    const [s1, s3] = await Promise.all([readSlotState(win, '1'), readSlotState(win, '3')]);
    const name1 = cityNameFrom(s1.parsed, s1.meta);
    const name3 = cityNameFrom(s3.parsed, s3.meta);
    const named1 = !!(s1.raw && ((s1.parsed && typeof s1.parsed.name === 'string' && s1.parsed.name.trim()) || (s1.meta && typeof s1.meta.name === 'string' && s1.meta.name.trim())));
    const empty3 = !s3.raw;
    const btn01 = s1.raw ? '备份并覆盖存档 01' : '写入存档 01';
    const btn03 = empty3 ? '写入空槽 03（保留存档 01）' : '写入存档 03（保留 01，先备份 03）';
    const lines = [];
    lines.push(s1.raw ? `存档 01 当前是「${name1}」${named1 ? '' : '（未命名，默认名）'}。` : '存档 01 当前是空槽。');
    lines.push('');
    lines.push(`• 「${btn03}」：存档 01 保持不变${empty3 ? '' : `；原存档 03「${name3}」会先自动备份到本机`}。`);
    lines.push(s1.raw ? `• 「${btn01}」：先把「${name1}」自动备份到本机，再载入示例城市。` : `• 「${btn01}」：直接载入示例城市到存档 01。`);
    lines.push('');
    lines.push('示例城市会替换所选槽位的内容；建议先导出（「文件 → 导出存档」）保留当前城市。');
    const res = await dialog.showMessageBox(win, {
      type: 'question',
      title: '载入示例城市',
      message: '载入示例城市会替换一个存档位，确认继续？',
      detail: lines.join('\n'),
      buttons: [btn03, btn01, '取消'],
      defaultId: 0,
      cancelId: 2,
      noLink: true,
    });
    if (!res || res.response === 2 || res.response < 0) return { ok: false, canceled: true };
    const slot = res.response === 0 ? '3' : '1';
    const backup = await backupSlot(win, slot, slot === '3' ? '示例城市写入槽03' : '示例城市覆盖槽01');
    const url = `http://127.0.0.1:${port}/first?slot=${slot}&reset=1`;
    win.loadURL(url).catch(() => {});
    scheduleFlash(win, backup.backedUp ? `已载入示例城市到存档 0${slot}；旧档已备份（${backup.key}）` : `已载入示例城市到存档 0${slot}`, 1800);
    return { ok: true, slot, backup, url };
  } finally {
    sampleBusy = false;
  }
}

function safeJoin(root, rel) {
  // v224（审查 Q38）：normalize+前缀之外，再用 realpath 防符号链接逃逸；不存在的文件仍返回规范路径（调用方 404）。
  const p = path.normalize(path.join(root, rel));
  const nr = path.normalize(root + path.sep);
  if (!p.startsWith(nr)) return null;
  let rr = path.normalize(root);
  try { rr = fs.realpathSync(root); } catch (e) {}
  try {
    const real = fs.realpathSync(p);
    const rrSep = rr.endsWith(path.sep) ? rr : rr + path.sep;
    return (real === rr || real.startsWith(rrSep)) ? real : null;
  } catch (e) { return p; }
}

function startServer() {
  return new Promise((resolve, reject) => {
    server = http.createServer((req, res) => {
      try {
        const u = new URL(req.url, 'http://127.0.0.1');
        if (u.pathname === '/') { res.writeHead(302, { Location: '/entry' }); res.end(); return; }
        if (u.pathname === '/entry') {
          // 仅当槽 01 完全没有存档（含旧 rivercity 键）时写入示例城；已有存档绝不覆盖
          const save = jsonForScript(SEED);
          res.writeHead(200, {'Content-Type':'text/html; charset=utf-8'});
          res.end(`<!doctype html><meta charset="utf-8"><title>Bcity</title><script>\ntry{ if(!localStorage.getItem('bcity-world-jianghui-1') && !localStorage.getItem('rivercity-world-jianghui')){ localStorage.setItem('bcity-world-jianghui-1', ${JSON.stringify(save)}); localStorage.removeItem('bcity-meta-jianghui-1'); } }catch(e){}\nlocation.replace('/visual-prototype/index.html?single=1&hi=1');\n</script>`);
          return;
        }
        if (u.pathname === '/health') { res.writeHead(200, {'Content-Type':'application/json'}); res.end(JSON.stringify({ok:true, dem:DEM_DIR})); return; }
        if (u.pathname === '/first') {
          // 显式重置入口：?reset=1 才覆盖；?slot=3 可把示例城写进槽 03（菜单默认路径）。
          // v223（审查 Q38）：reset 仅允许导航请求（菜单 loadURL / 脚本 page.goto）；页面内 fetch/XHR 发起的跨站 GET 一律 403。
          if (/[?&]reset=1/.test(u.search) && req.headers['sec-fetch-mode'] && req.headers['sec-fetch-mode'] !== 'navigate') {
            res.writeHead(403, {'Content-Type':'text/plain; charset=utf-8'}); res.end('reset requires navigation'); return;
          }
          // 脚本/测试仍可通过导航调用 /first?reset=1；菜单在调用前已做确认 + 备份。
          const slotRaw = u.searchParams.get('slot');
          const slot = /^[123]$/.test(slotRaw || '') ? slotRaw : '1';
          const key = `bcity-world-jianghui-${slot}`;
          const save = jsonForScript(SEED);
          const reset = /[?&]reset=1/.test(u.search) ? 'true' : 'false';
          const legacyClean = slot === '1' ? "localStorage.removeItem('rivercity-world-jianghui');" : '';
          res.writeHead(200, {'Content-Type':'text/html; charset=utf-8'});
          res.end(`<!doctype html><meta charset="utf-8"><title>Bcity</title><script>
try{
  var key='${key}';
  var exists=!!localStorage.getItem(key)${slot === '1' ? " || !!localStorage.getItem('rivercity-world-jianghui')" : ''};
  if(${reset} || !exists){
    localStorage.setItem(key, ${JSON.stringify(save)});
    ${legacyClean}
    localStorage.removeItem('bcity-meta-jianghui-${slot}');
  }
}catch(e){}
location.replace('/visual-prototype/world.html?preset=jianghui&slot=${slot}&scale=0.32&cx=980&cy=-220&boot=1&single=1&hi=1');
</script>`);
          return;
        }
        let file;
        if (u.pathname.startsWith('/dem/')) {
          const rel = decodeURIComponent(u.pathname.slice('/dem/'.length));
          file = safeJoin(DEM_DIR, rel);
          console.log('DEM_SERVE', rel, file, file && fs.existsSync(file));
        } else if (u.pathname.startsWith('/visual-prototype/')) {
          file = safeJoin(WEB_DIR, decodeURIComponent(u.pathname.slice('/visual-prototype/'.length)));
        } else {
          file = safeJoin(WEB_DIR, decodeURIComponent(u.pathname.replace(/^\/+/, '')));
        }
        if (!file || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
        const ext = path.extname(file).toLowerCase();
        // v226（Q8 证据暴露）：离线 DEM 被 S3→本地 /dem 重定向，<img crossorigin=anonymous> 需要本地也带 CORS；仅 /dem 放行，API 仍无 ACAO。
        const hdr = { 'Content-Type': MIME[ext] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': ext === '.png' ? 'public, max-age=86400' : 'no-cache' };
        if (u.pathname.startsWith('/dem/')) hdr['Access-Control-Allow-Origin'] = '*';
        res.writeHead(200, hdr);
        fs.createReadStream(file).pipe(res);
      } catch (e) { res.writeHead(500); res.end(String(e && e.message || e)); }
    });
    // M3.20 修复「重启丢存档」：固定端口 → localStorage 同源；端口被占时回退随机端口
    const PREF = Number(process.env.BCITY_PORT || 47801);
    const tryListen = (p) => new Promise((res, rej) => {
      const onErr = (e) => { server.removeListener('listening', onOk); rej(e); };
      const onOk = () => { server.removeListener('error', onErr); port = server.address().port; res(port); };
      server.once('error', onErr); server.once('listening', onOk);
      server.listen(p, '127.0.0.1');
    });
    // v223（审查 Q38）：固定端口是 localStorage 同源/存档可读的前提；端口被占用时报错退出，绝不静默换 origin。
    tryListen(PREF).then(resolve).catch(reject);
  });
}

function installDemCache(ses) {
  ses.webRequest.onBeforeRequest({ urls: ['https://elevation-tiles-prod.s3.amazonaws.com/terrarium/*', 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/*'] }, (details, cb) => {
    const m = /terrarium\/(\d+)\/(\d+)\/(\d+)\.png/.exec(details.url);
    if (m) {
      const f = path.join(DEM_DIR, m[1], m[2], m[3] + '.png');
      if (fs.existsSync(f)) { console.log('DEM_HIT', m[1], m[2], m[3]); cb({ redirectURL: `http://127.0.0.1:${port}/dem/${m[1]}/${m[2]}/${m[3]}.png` }); return; } else { console.log('DEM_MISS', m[1], m[2], m[3]); }
    }
    cb({});
  });
}

function currentSlot(win) {
  try { const u = new URL(win.webContents.getURL()); const s = u.searchParams.get('slot'); return /^[123]$/.test(s || '') ? s : '1'; } catch (e) { return '1'; }
}
async function importSave(win) {
  const res = await dialog.showOpenDialog(win, { title: '导入 Bcity 存档', properties: ['openFile'], filters: [{ name: 'Bcity Save', extensions: ['json'] }] });
  if (res.canceled || !res.filePaths[0]) return { ok: false, canceled: true };
  let raw, parsed;
  try {
    raw = fs.readFileSync(res.filePaths[0], 'utf8').replace(/^\uFEFF/, '');
    parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('不是有效的存档对象');
  } catch (e) {
    dialog.showErrorBox('导入失败', String(e && e.message || e));
    return { ok: false, error: String(e && e.message || e) };
  }
  const slot = currentSlot(win);
  const state = await readSlotState(win, slot);
  if (state.raw) {
    const name = cityNameFrom(state.parsed, state.meta);
    const ans = await dialog.showMessageBox(win, {
      type: 'warning',
      title: '导入存档',
      message: `导入将覆盖存档 0${slot} 的「${name}」`,
      detail: '导入前会自动把旧存档备份到本机（bcity-backup-*），也保留在「选择存档 → 本机自动备份」中。\n被导入的文件不会被修改。继续？',
      buttons: ['备份并导入', '取消'],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    });
    if (!ans || ans.response !== 0) return { ok: false, canceled: true };
    const b = await backupSlot(win, slot, '导入覆盖前自动备份');
    if (!b.ok) { dialog.showErrorBox('导入失败', '自动备份旧存档失败，已取消导入。'); return { ok: false, error: 'backup-failed' }; }
  }
  // 保留导入文件里的 name/author/note；没有则清掉旧旁路，避免旧城名残留
  const meta = {};
  for (const k of ['name', 'author', 'note']) if (typeof parsed[k] === 'string' && parsed[k].trim()) meta[k] = parsed[k].trim().slice(0, k === 'note' ? 120 : (k === 'author' ? 24 : 30));
  const key = `bcity-world-jianghui-${slot}`;
  const mk = metaKey(slot);
  const legacyClean = slot === '1' ? "localStorage.removeItem('rivercity-world-jianghui');" : '';
  const metaExpr = Object.keys(meta).length
    ? `localStorage.setItem(${JSON.stringify(mk)}, ${JSON.stringify(JSON.stringify({ ...meta, rich: !!(parsed.time || parsed.buildings), at: Date.now() }))});`
    : `localStorage.removeItem(${JSON.stringify(mk)});`;
  const js = `(function(){try{ localStorage.setItem(${JSON.stringify(key)}, ${JSON.stringify(raw)}); ${legacyClean} ${metaExpr} return true; }catch(e){ return false; }})()`;
  const wrote = await win.webContents.executeJavaScript(js, true).catch(() => false);
  if (!wrote) { dialog.showErrorBox('导入失败', '写入本地存档失败（存储空间不足）。'); return { ok: false, error: 'write-failed' }; }
  const url = `http://127.0.0.1:${port}/visual-prototype/world.html?preset=jianghui&slot=${slot}&scale=0.32&cx=980&cy=-220&single=1&hi=1`;
  win.loadURL(url).catch(() => {});
  scheduleFlash(win, `已导入存档 0${slot}${meta.name ? `「${meta.name}」` : '（未命名，使用默认名）'}`, 1600);
  return { ok: true, slot, city: meta.name || DEFAULT_CITY, url };
}
async function exportSave(win) {
  const slot = currentSlot(win);
  const state = await readSlotState(win, slot);
  if (!state.raw) { await dialog.showMessageBox(win, { message: '当前存档位 0' + slot + ' 没有可导出的存档', detail: '请先进入城市或新建城市。' }); return { ok: false, reason: 'empty' }; }
  let out = state.raw;
  if (state.parsed && typeof state.parsed === 'object') {
    const merged = { ...state.parsed };
    for (const k of ['name', 'author', 'note']) {
      if (!merged[k] && state.meta && typeof state.meta[k] === 'string' && state.meta[k].trim()) merged[k] = state.meta[k].trim();
    }
    out = JSON.stringify(merged);
  }
  const city = cityNameFrom(state.parsed, state.meta);
  const defaultPath = `bcity-save-${String(slot).padStart(2, '0')}-${safeFileName(city)}.json`;
  const res = await dialog.showSaveDialog(win, { title: '导出 Bcity 存档', defaultPath, filters: [{ name: 'Bcity Save', extensions: ['json'] }] });
  if (res.canceled || !res.filePath) return { ok: false, canceled: true };
  try { fs.writeFileSync(res.filePath, out); }
  catch (e) { dialog.showErrorBox('导出失败', String(e && e.message || e)); return { ok: false, error: String(e && e.message || e) }; }
  flash(win, `已导出存档 0${slot}「${city}」→ ${path.basename(res.filePath)}`);
  return { ok: true, file: res.filePath, city, bytes: out.length };
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function safeCapture(win) { try { return await win.webContents.capturePage(); } catch (e) { console.log('SMOKE_CAP_ERR', String(e && e.message || e)); return null; } }
async function waitForUrl(win, part, ms = 6000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (win.webContents.getURL().includes(part)) return true; await sleep(120); } return false; }

function fileMenu(win) {
  const base = () => `http://127.0.0.1:${port}`;
  return {
    label: '文件',
    submenu: [
      // 不再直接 /first?reset=1：先 dialog 确认；默认写空槽 03 保留 01，旧档自动备份
      { label: '示例城市…', accelerator: 'CmdOrCtrl+1', click: () => { loadSampleCity(win).catch(e => console.error('SAMPLE_ERR', e)); } },
      { type: 'separator' },
      { label: '开始界面', accelerator: 'CmdOrCtrl+0', click: () => { win.loadURL(`${base()}/visual-prototype/index.html?single=1&hi=1`).catch(() => {}); } },
      { label: '选择存档', click: () => { win.loadURL(`${base()}/visual-prototype/saves.html?preset=jianghui&single=1&hi=1`).catch(() => {}); } },
      { type: 'separator' },
      { label: '导入存档…', accelerator: 'CmdOrCtrl+O', click: () => { importSave(win).catch(e => console.error('IMPORT_ERR', e)); } },
      { label: '导出存档…', accelerator: 'CmdOrCtrl+S', click: () => { exportSave(win).catch(e => console.error('EXPORT_ERR', e)); } },
      { type: 'separator' },
      { role: 'close' },
    ],
  };
}
function buildMenu(win) {
  return Menu.buildFromTemplate([
    { label: 'Bcity', submenu: [ { role: 'about' }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' } ] },
    fileMenu(win),
    { label: '编辑', submenu: [ { role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' } ] },
    { label: '视图', submenu: [ { role: 'reload' }, { role: 'forceReload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' } ] },
    { label: '帮助', submenu: [ { label: '项目说明', click: () => win.loadURL(`http://127.0.0.1:${port}/visual-prototype/README.md`) } ] }
  ]);
}

async function createWindow() {
  const ses = session.fromPartition('persist:bcity');
  installDemCache(ses);
  const win = new BrowserWindow({
    width: 1600, height: 980, minWidth: 1200, minHeight: 760,
    backgroundColor: '#F7F0DC', title: 'Bcity · 江汇',
    show: false,
    webPreferences: { partition: 'persist:bcity', contextIsolation: true, nodeIntegration: false, sandbox: true, devTools: (process.env.BCITY_ALLOW_DEVTOOLS === '1' || !app.isPackaged), backgroundThrottling: false }
  });
  Menu.setApplicationMenu(buildMenu(win));
  // v224（审查 Q37）：外部链接只放行项目仓库；页面导航只允许本地同源；其它一律拒绝。
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\/github\.com\/wzirong660\/bcity(?:[/?#]|$)/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (ev, url) => {
    try {
      const u = new URL(url);
      const local = (u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost') && Number(u.port || 80) === Number(port));
      if (!local) ev.preventDefault();
    } catch (e) { ev.preventDefault(); }
  });
  win.once('ready-to-show', () => { win.show(); });
  win.webContents.on('did-finish-load', () => {
    win.webContents.insertCSS('#preset{display:none!important} body{-webkit-user-select:none;user-select:none}').catch(()=>{});
    win.webContents.executeJavaScript(`document.getElementById('preset')?.style.setProperty('display','none','important');`, true).catch(()=>{});
  });
  const base = `http://127.0.0.1:${port}`;
  await win.loadURL(`${base}/entry`);
  if (SMOKE) {
    try {
      await sleep(900);
      const entry = await win.webContents.executeJavaScript(`({title:document.title,cta:document.getElementById('enter')?.getAttribute('href'),ctaText:document.getElementById('enter')?.textContent,lead:document.getElementById('lead')?.textContent})`, true);
      const eimg = await safeCapture(win);
      const eout = path.join(app.getPath('temp'), 'bcity-electron-entry.png');
      if (eimg) fs.writeFileSync(eout, eimg.toPNG());
      // 开始界面 → 地图（单图江汇）
      await win.webContents.executeJavaScript(`document.getElementById('enter')?.click()`, true).catch(() => {});
      const atMaps = await waitForUrl(win, 'maps.html');
      await sleep(700);
      const maps = await win.webContents.executeJavaScript(`({title:document.title,cards:document.querySelectorAll('.map-card').length,lead:document.getElementById('lead')?.textContent})`, true);
      const mimg = await safeCapture(win);
      const mout = path.join(app.getPath('temp'), 'bcity-electron-maps.png');
      if (mimg) fs.writeFileSync(mout, mimg.toPNG());
      // 地图 → 存档
      await win.webContents.executeJavaScript(`document.querySelector('.map-card')?.click()`, true).catch(() => {});
      const atSaves = await waitForUrl(win, 'saves.html');
      await sleep(700);
      const saves = await win.webContents.executeJavaScript(`({title:document.title,slots:document.querySelectorAll('.slot').length,back:document.getElementById('backMap')?.getAttribute('href'),buttons:[...document.querySelectorAll('.slot .btn.primary')].map(b=>b.textContent)})`, true);
      const simg = await safeCapture(win);
      const sout = path.join(app.getPath('temp'), 'bcity-electron-saves.png');
      if (simg) fs.writeFileSync(sout, simg.toPNG());
      // 存档 → 城市（新建/进入）
      await win.webContents.executeJavaScript(`document.querySelector('#slots .slot .btn.primary')?.click()`, true).catch(() => {});
      const atWorld = await waitForUrl(win, 'world.html');
      await win.webContents.executeJavaScript(`new Promise((res)=>{const t=setInterval(()=>{if(window.__bcityBoot&&window.__bcityBoot.completed){clearInterval(t);res(true)}},200);setTimeout(()=>{clearInterval(t);res(false)},25000)})`, true);
      await sleep(1200);
      const metrics = await win.webContents.executeJavaScript(`({boot:window.__bcityBoot?{totalMs:window.__bcityBoot.totalMs,firstFrameMs:window.__bcityBoot.firstFrameMs,degraded:window.__bcityBoot.degraded,warnings:window.__bcityBoot.warnings,steps:window.__bcityBoot.steps}:null, cam:window.__bcityWorldView?.camera?.(), perf:window.__bcityPerf, demCache:window.__bcityPerf?.demCache, errs:window.__errs||[]})`, true);
      const img = await safeCapture(win);
      const out = path.join(app.getPath('temp'), 'bcity-electron-smoke.png');
      if (img) fs.writeFileSync(out, img.toPNG());
      // Zoom smoke: 5 wheel steps, capture 2km-ish view
      const zoomStart = Date.now();
      for (let i = 0; i < 5; i++) {
        win.webContents.sendInputEvent({ type: 'mouseWheel', x: 800, y: 450, deltaX: 0, deltaY: -120, canScroll: true });
        await sleep(140);
      }
      await sleep(800);
      const zimg = await safeCapture(win);
      const zout = path.join(app.getPath('temp'), 'bcity-electron-zoom.png');
      if (zimg) fs.writeFileSync(zout, zimg.toPNG());
      const zoom = await win.webContents.executeJavaScript(`({cam:window.__bcityWorldView?.camera?.(),perf:window.__bcityPerf,demCache:window.__bcityPerf?.demCache,backVisible:!!document.getElementById('back')&&getComputedStyle(document.getElementById('back')).display!=='none',presetVisible:!!document.getElementById('preset')&&getComputedStyle(document.getElementById('preset')).display!=='none',url:location.href})`, true);
      console.log('SMOKE', JSON.stringify({entry, maps, saves, atMaps, atSaves, atWorld, metrics, zoom, zoomMs:Date.now()-zoomStart, screenshots: {entry:eout, maps:mout, saves:sout, world:out, zoom:zout}}));
    } catch (e) { console.log('SMOKE_ERR', String(e && e.stack || e)); }
    app.quit();
  }

}

app.whenReady().then(async () => {
  app.setName('Bcity');
  try { await startServer(); installDemCache(session.defaultSession); await createWindow(); }
  catch (e) {
    console.error('BCITY_APP_ERR', e);
    try {
      const busy = e && (e.code === 'EADDRINUSE' || /EADDRINUSE|address already in use/i.test(String(e.message || e)));
      dialog.showErrorBox('Bcity 启动失败', busy
        ? '本地端口 47801 已被占用。\n\n为保持存档同源（localStorage 与端口绑定），Bcity 不会改用随机端口，否则会表现为“重启后丢档”。\n\n请先关闭占用 47801 的程序（或另一个 Bcity 进程），再重新打开。'
        : 'Bcity 启动失败：' + String(e && e.message || e));
    } catch (_) {}
    app.quit();
  }
});
// macOS：关窗不退出，本地服务必须保持；否则从 Dock/桌面重开时窗口会连不上端口
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') { if (server) { try { server.close(); } catch {} server = null; } app.quit(); }
});
app.on('before-quit', () => { if (server) { try { server.close(); } catch {} server = null; } });
app.on('activate', async () => {
  const wins = BrowserWindow.getAllWindows();
  if (wins.length) {
    const w = wins[0];
    if (w.isMinimized()) w.restore();
    w.show(); w.focus();
    return;
  }
  try {
    if (!server) await startServer();
    await createWindow();
  } catch (e) { console.error('BCITY_ACTIVATE_ERR', e); }
});

// 仅测试用（BCITY_MAIN_TEST=1）：让 tools/capture/qa/saveux-main-mock.mjs 在 Node 里 mock electron 验证菜单/备份逻辑；
// 正常启动不导出、无副作用。
if (process.env.BCITY_MAIN_TEST === '1') {
  module.exports.__test = {
    fileMenu, buildMenu, loadSampleCity, importSave, exportSave, backupSlot, readSlotState,
    cityNameFrom, safeFileName, currentSlot, flash, scheduleFlash, slotKeys, metaKey, DEFAULT_CITY,
    startServer, safeJoin,
  };
}
