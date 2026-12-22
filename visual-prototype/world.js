const cv=document.getElementById("world"),ctx=cv.getContext("2d");
const pv=document.getElementById("preview"),pctx=pv?pv.getContext("2d"):null;
const TILE=5000,HALF=100000;
const OFFSET={jianghui:0,rand1:9000,rand2:17000,rand3:26000,rand4:34000,rand5:43000};
const PRESETS={
  jianghui:"江汇 · 山城",rand1:"两江 · 山城",rand2:"江湾 · 丘陵",
  rand3:"水网 · 平原",rand4:"湖城 · 丘陵",rand5:"江岸 · 台地"
};
let demZ=13;
// A：临摹底图（宜昌参考图按 5km 对齐起步块；仅视觉层，不参与规则）
let traceOn=false;
let traceImg=null,traceReady=false;
function traceMode(){try{return qs.get("trace")==="concept"?"concept":(qs.has("trace")?"yichang":"");}catch(e){return "";}}
function initTrace(){if(traceImg)return;traceImg=new Image();traceImg.onload=()=>{traceReady=true;requestRender();};traceImg.src=traceMode()==="concept"?'assets/concept-target.png':'assets/target-yichang-5km.png';}

const PRESET_CENTER={
  jianghui:{lat:30.70,lon:111.29},rand1:{lat:29.56,lon:106.58},
  rand2:{lat:30.58,lon:114.29},rand3:{lat:31.23,lon:121.49},
  rand4:{lat:30.24,lon:120.14},rand5:{lat:32.06,lon:118.80}
};
let center=PRESET_CENTER.jianghui;
const demCache=new Map(),demBlur=new Map(),demLoading=new Set();let demDirty=false;
const DEM_CACHE_MAX=384; // 每张 256KB 灰度 + 约 64KB 模糊图，合计约 120MB（放大缓存，减少回载）
const demZLevels=new Set();let demFallback=[];
function lonLat(wx,wy){return{lat:center.lat+wy/111320,lon:center.lon+wx/(111320*Math.cos(center.lat*Math.PI/180))};}
function invLonLat(lat,lon){const c=Math.cos(center.lat*Math.PI/180);return{x:(lon-center.lon)*111320*c,y:(lat-center.lat)*111320};}
function demIdxAt(z,wx,wy){
  const ll=lonLat(wx,wy),n=2**z;
  const x=(ll.lon+180)/360*n;
  const rad=ll.lat*Math.PI/180;
  const y=(1-Math.log(Math.tan(rad)+1/Math.cos(rad))/Math.PI)/2*n;
  const tx=Math.floor(x),ty=Math.floor(y);
  return{tx,ty,px:Math.floor((x-tx)*256),py:Math.floor((y-ty)*256),fx:(x-tx)*256,fy:(y-ty)*256};
}
function demIdx(wx,wy){return demIdxAt(demZ,wx,wy);}
function demStep(){return Math.max(24,156543*Math.cos(center.lat*Math.PI/180)/2**demZ);}
const loadingEl=document.getElementById("loading");
// A6：进游戏前预热页。pointer-events:none 让测试/键盘不被启动页卡住，仅操作按钮可点。
const bootEl=document.getElementById("boot"),bootFill=document.getElementById("bootFill"),bootMsg=document.getElementById("bootMsg"),bootActions=document.getElementById("bootActions"),bootRetry=document.getElementById("bootRetry"),bootSkip=document.getElementById("bootSkip"),bootChip=document.getElementById("bootRetryChip");
const BOOT_STEP_ORDER=["terrain","water","save","buildings","frame"];
const boot={started:false,startedAt:0,completed:false,completedAt:0,totalMs:null,firstFrameMs:null,warmFrameMs:null,degraded:false,timeout:false,warnings:[],steps:{},water:null,dem:null,terrain:null};
window.__bcityBoot=boot;
function bootStepEl(name){return bootEl?bootEl.querySelector(`[data-step="${name}"]`):null;}
function bootStep(name,state,detail=""){
  const el=bootStepEl(name);if(!el)return;
  el.classList.remove("active","done","fail");if(state)el.classList.add(state);
  const em=el.querySelector("em");if(em)em.textContent=state==="done"?"完成":state==="fail"?"失败":state==="active"?"进行中":"等待";
  boot.steps[name]={state,detail,at:performance.now()};
  if(detail&&bootMsg)bootMsg.textContent=detail;
  const done=BOOT_STEP_ORDER.filter(k=>boot.steps[k]&&boot.steps[k].state==="done").length;
  const active=BOOT_STEP_ORDER.some(k=>boot.steps[k]&&boot.steps[k].state==="active")?1:0;
  if(bootFill)bootFill.style.width=Math.min(100,Math.round((done+active*.35)/BOOT_STEP_ORDER.length*100))+"%";
}
function bootWarn(msg){if(!msg||boot.warnings.includes(msg))return;boot.warnings.push(msg);if(bootMsg)bootMsg.textContent=msg;}
function bootShowActions(){if(bootActions)bootActions.hidden=false;}
let bootGrowthWait=false,bootSimWait=false;
function bootFinish(degraded=false,reason=""){
  if(boot.completed)return;
  if(!bootGrowthWait&&!degraded&&GROWTH&&growthState&&!growthState.candidates.length){
    let nz=0;try{nz=zoneStats().count;}catch(e){}
    if(nz>0){
      bootGrowthWait=true;const bt0=performance.now();
      const step=()=>{
        try{
          if(!growthState){bootFinish(degraded,reason);return;}
          let ready=true;
          for(const [k,v] of land){if(!v||!v.zoneId)continue;const p=k.split(","),i=+p[0],j=+p[1];const t=terrainAt((i+.5)*LAND_CELL,(j+.5)*LAND_CELL);if(!t||t.elev===null){ready=false;break;}}
          if(!ready&&performance.now()-bt0<1600){setTimeout(step,70);return;}
          if(ready){try{refreshGrowthCandidates(growthStateKey());growthLocked=true;buildingStatsCache=null;}catch(e){}}
        }catch(e){}
        bootFinish(degraded,reason);
      };
      setTimeout(step,0);return;
    }
  }
  // v197：首次 sim 刷新藏进预热（避免进入后一次 150–400ms 的 sim 重建长任务）
  if(!bootSimWait&&!degraded&&!qs.has("nosim")){
    const ss=window.__bcitySimState;
    const simReady=!!(ss&&ss.source==="sim");
    const simFallback=!!(ss&&ss.source!=="sim"&&ss.error);
    const adapterOn=!!(window.__bcitySimAdapter&&window.__bcitySimAdapter.refresh);
    if(adapterOn&&!simReady&&!simFallback){
      bootSimWait=true;const bt0=performance.now();
      const stepSim=()=>{
        const s2=window.__bcitySimState;
        if((s2&&s2.source==="sim")||(s2&&s2.error)||performance.now()-bt0>1800){bootFinish(degraded,reason);return;}
        setTimeout(stepSim,50);
      };
      setTimeout(stepSim,0);return;
    }
  }
  try{if(typeof journalSync==="function")journalSync();}catch(e){}
  boot.completed=true;boot.completedAt=performance.now();boot.totalMs=+(boot.completedAt-boot.startedAt).toFixed(1);boot.degraded=!!degraded;
  if(boot.timer)clearTimeout(boot.timer);
  if(reason)bootWarn(reason);
  if(bootFill)bootFill.style.width="100%";
  if(bootActions)bootActions.hidden=true;
  if(bootMsg)bootMsg.textContent=degraded?(reason||"已降级进入"):"准备完成";
  document.body.classList.add("booted");
  try{PERF.avg=0;PERF.fps=0;PERF.slow=0;PERF.last=0;PERF.lastT=0;}catch(e){} // 预热帧不计入稳定帧统计
  if(degraded&&bootChip)bootChip.hidden=false;
  if(bootEl){bootEl.classList.add("done");setTimeout(()=>{bootEl.classList.add("hidden");},340);}
  if(degraded)toast("预热未完全完成，已用兜底地形进入");
  try{scheduleGrowthRefreshForDem();}catch(e){}
  // 进入后立即按当前相机重画一次，避免预热与淡入之间出现空白
  requestRender();
}
bootRetry&&(bootRetry.onclick=()=>location.reload());
bootSkip&&(bootSkip.onclick=()=>bootFinish(true,"用户选择降级进入"));
bootChip&&(bootChip.onclick=()=>location.reload());
const nextFrame=()=>new Promise(r=>{let done=false;const t=setTimeout(()=>{if(!done){done=true;r();}},40);requestAnimationFrame(()=>{if(!done){done=true;clearTimeout(t);r();}});}); // 窗口被遮挡/后台时 rAF 可能停：40ms 兜底，避免 boot 卡到 8s 降级
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

function loadDem(z,tx,ty){
  const key=z+","+tx+","+ty;if(demCache.has(key)||demLoading.has(key))return;
  demLoading.add(key);
  const im=new Image();im.crossOrigin="anonymous";
  im.onload=()=>{try{const c=document.createElement("canvas");c.width=c.height=256;const x=c.getContext("2d");x.drawImage(im,0,0);const d=x.getImageData(0,0,256,256).data;demCache.set(key,d);demBlur.set(key,buildBlur(d));demZLevels.add(z);refreshFallback();}catch(e){}demLoading.delete(key);demZLevels.add(z);refreshFallback();demCacheTrim();invalidateDemTile(z,tx,ty);markDem();scheduleGrowthRefreshForDem();try{if(window.__bcitySimAdapter&&window.__bcitySimAdapter.scheduleRefresh)window.__bcitySimAdapter.scheduleRefresh();}catch(e){}};
  im.onerror=()=>{demLoading.delete(key);markDem();};
  im.decoding="async";
  im.src=`https://elevation-tiles-prod.s3.amazonaws.com/terrarium/${z}/${tx}/${ty}.png`;
}
function demTileBox(z,tx,ty){
  const n=2**z;
  const lon0=tx/n*360-180,lon1=(tx+1)/n*360-180;
  const latOf=y=>Math.atan(Math.sinh(Math.PI*(1-2*y/n)))*180/Math.PI;
  const a=invLonLat(latOf(ty),lon0),b=invLonLat(latOf(ty+1),lon1);
  return{x0:Math.min(a.x,b.x),x1:Math.max(a.x,b.x),y0:Math.min(a.y,b.y),y1:Math.max(a.y,b.y)};
}
function invalidateDemTile(z,tx,ty){
  if(z!==demZ)return;
  const b=demTileBox(z,tx,ty);
  for(const k of [...cache.keys()]){
    const p=k.split(",");if(p.length<4||+p[3]!==z)continue;
    const x0=+p[0]*TILE,x1=x0+TILE,y0=+p[1]*TILE,y1=y0+TILE;
    if(x1<b.x0||x0>b.x1||y1<b.y0||y0>b.y1)continue;
    cache.delete(k);
  }
}
function demTileVisible(z,tx,ty){
  if(z!==demZ||!W||!H)return false;
  const hw=W/(2*cam.scale)*1.2,hh=H/(2*cam.scale)*1.2;
  const a=demIdxAt(z,cam.x-hw,cam.y-hh),b=demIdxAt(z,cam.x+hw,cam.y+hh);
  return tx>=Math.min(a.tx,b.tx)&&tx<=Math.max(a.tx,b.tx)&&ty>=Math.min(a.ty,b.ty)&&ty<=Math.max(a.ty,b.ty);
}
// demCache 上限：按加载顺序淘汰，当前视野同级瓦片不淘汰；demBlur/demZLevels 同步收缩
function demCacheTrim(){
  if(demCache.size<=DEM_CACHE_MAX)return;
  for(const key of demCache.keys()){
    if(demCache.size<=DEM_CACHE_MAX)break;
    const p=key.split(","),z=+p[0],tx=+p[1],ty=+p[2];
    if(demTileVisible(z,tx,ty))continue;
    demCache.delete(key);demBlur.delete(key);
  }
  demZLevels.clear();
  for(const key of demCache.keys())demZLevels.add(+key.split(",")[0]);
  refreshFallback();
}
let loadState={total:0,loaded:0,missing:0},loadFailTimer=0,loadOverlaySince=0;
function refreshLoadState(){
  if(!W)return;
  const hw=W/2/cam.scale,hh=H/2/cam.scale;
  const x0=cam.x-hw*1.2,x1=cam.x+hw*1.2,y0=cam.y-hh*1.2,y1=cam.y+hh*1.2;
  const a=demIdxAt(demZ,x0,y0),b=demIdxAt(demZ,x1,y1);
  const tx0=Math.min(a.tx,b.tx),tx1=Math.max(a.tx,b.tx),ty0=Math.min(a.ty,b.ty),ty1=Math.max(a.ty,b.ty);
  let total=0,loaded=0;
  for(let ty=ty0;ty<=ty1;ty++)for(let tx=tx0;tx<=tx1;tx++){
    total++;
    const k=demZ+","+tx+","+ty;
    if(demCache.has(k))loaded++;else loadDem(demZ,tx,ty);
  }
  loadState={total,loaded,missing:total-loaded};
  updateLoadingUI();
}
function updateLoadingUI(){
  if(!loadingEl)return;
  const span=loadingEl.querySelector("span");
  if(loadState.missing>0){
    if(!loadState.loaded&&!loadState.missing)return;
    // v203：200km 总览（视野 >18km）不弹阻塞式加载条，地形后台补热；近景最多挡 3.5s，之后自动让路
    const viewKm=W/cam.scale/1000;
    if(viewKm>18){loadOverlaySince=0;loadingEl.classList.remove("on");return;}
    if(!loadOverlaySince)loadOverlaySince=performance.now();
    if(performance.now()-loadOverlaySince>3500){loadingEl.classList.remove("on");return;}
    loadingEl.classList.add("on");
    if(span)span.textContent=`正在加载真实地形 ${loadState.loaded}/${loadState.total}`;
    if(demLoading.size===0&&!loadFailTimer){
      loadFailTimer=setTimeout(()=>{loadFailTimer=0;if(span)span.textContent="部分地形加载失败，已用兜底地形";setTimeout(()=>{if(span)span.textContent="正在加载真实地形";loadingEl.classList.remove("on");},2200);},400);
    }
  }else{
    clearTimeout(loadFailTimer);loadFailTimer=0;loadOverlaySince=0;
    loadingEl.classList.remove("on");
  }
}
function markDem(){if(demDirty)return;demDirty=true;setTimeout(()=>{demDirty=false;requestRender();if(SAMPLE)scheduleSample();},120);}
function buildBlur(d){
  const out={};
  for(const size of [64,32,16]){
    const n=256/size,arr=new Float32Array(size*size);
    for(let by=0;by<size;by++)for(let bx=0;bx<size;bx++){
      let sum=0;
      for(let y=by*n;y<by*n+n;y++)for(let x=bx*n;x<bx*n+n;x++){
        const i=(y*256+x)*4;
        sum+=d[i]*256+d[i+1]+d[i+2]/256-32768;
      }
      arr[by*size+bx]=sum/(n*n);
    }
    out[size]=arr;
  }
  return out;
}
function demBlurAt(wx,wy,size){
  const d=demIdxAt(demZ,wx,wy),blur=demBlur.get(demZ+","+d.tx+","+d.ty);
  if(!blur)return null;
  const k=256/size;
  const bx=Math.min(size-1,Math.floor(d.px/k)),by=Math.min(size-1,Math.floor(d.py/k));
  return blur[size][by*size+bx];
}
function demRead(d,data){
  const i=(d.py*256+d.px)*4;
  return data[i]*256+data[i+1]+data[i+2]/256-32768;
}
function refreshFallback(){
  demFallback=[...demZLevels].filter(z=>z!==demZ).sort((a,b)=>Math.abs(a-demZ)-Math.abs(b-demZ));
}
function demAt(wx,wy){
  const d=demIdx(wx,wy),data=demCache.get(demZ+","+d.tx+","+d.ty);
  if(data)return demRead(d,data);
  loadDem(demZ,d.tx,d.ty);
  // 当前级别还没到：先用最近一级已加载的 DEM 顶替，避免整片灰白
  for(const z of demFallback){
    const d2=demIdxAt(z,wx,wy),data2=demCache.get(z+","+d2.tx+","+d2.ty);
    if(data2)return demRead(d2,data2);
  }
  // 视觉 DEM 慢时用 120m 地形因子兜底；demAt 只服务视觉底图/临摹/导出，规则判定请用 terrainAt（固定 z11/120m）。
  const tdem=terrainDemAt(wx,wy);
  if(tdem!==null)return tdem;
  return null;
}
const qs=new URLSearchParams(location.search);
const DBG_API=qs.get("debug")==="1"; // v223（审查 Q35/Q39）：写型调试钩子/临摹底图仅 ?debug=1（或 ?trace=1）启用
const TRACE_ALLOWED=DBG_API||qs.has("trace");
const HI_DEM=qs.has("hi"); // App 本地缓存更全：高倍切 z15；Web 默认仍 z14，避免外部 DEM 抖动
const BASE_ON=!qs.has("nobase"); // 预烘焙底图优先；?nobase=1 回退动态 tile（A/B 用）
const LABELS_ON=!qs.has("labels")||qs.get("labels")!=="0"; // E13：路名/区名/POI 标签；?labels=0 关闭
// 命名层（A 挂牌/命名）：路名/桥名/地铁站名显示开关；默认开，?roadnames=0 或 ?names=0 可关，面板内可切换
let namesOn=(()=>{try{if(qs.has("roadnames"))return qs.get("roadnames")!=="0";if(qs.has("names"))return qs.get("names")!=="0";return localStorage.getItem("bcity-names-on")!=="0";}catch(e){return true;}})();
const THEME_RAW=qs.get("theme")||"concept";
// M3.20：主题收敛（审查#5）：concept 默认 / apple 彩色区域 / paper M3；modern/emoji 已退休（回退 concept）
const THEME=(THEME_RAW==="apple"||THEME_RAW==="paper")?THEME_RAW:"concept";
const CONCEPT=THEME==="concept"; // 最终目标概念风
const ROADART=(qs.has("roadart")?qs.get("roadart")!=="0":true)&&CONCEPT; // v200 道路美术 P0；?roadart=0 回退旧白路
const APPLE=THEME==="apple"||CONCEPT; // 统一建筑/无底框标签/内部路 复用苹果结构
const MODERN=THEME!=="paper"; // 现代底图/路色（concept/apple）
const EMOJI=false; // 已退休（旧 Emoji 分支仅存档，不再可达）
const FABRIC=qs.has("fabric")?qs.get("fabric")!=="0":(THEME!=="paper"); // 默认 paper 关肌理；modern/emoji 默认开；?fabric=1/0 可强制
// Emoji 色板：蓝/黄/粉/绿/白，共 5 色；阴影统一一个深蓝灰 tone
const EMOJI_PAL={res:["#b9c5dd","#b9c5dd","#b9c5dd","#c5cfe3","#c5cfe3","#efe3b6","#efe3b6","#cfd8e8","#c9e0cb","#e8cdcb"],com:["#b6c3dc","#b6c3dc","#b6c3dc","#efe3b6","#efe3b6","#cfd8e8","#c9e0cb"],school:["#c9e0cb","#d8e8c8","#efe3b6"],hospital:["#e8cdcb","#e3c4c2"],park:["#c9e0cb"]};
// Maki POI 图标（Mapbox Maki，CC0 1.0；单路径 15×15 SVG，源：github.com/mapbox/maki）
const MAKI={
 school:"M5.542 3.647 3.106 3l.443-1.63a.505.505 0 0 1 .618-.352l1.46.392a.5.5 0 0 1 .355.613l-.44 1.624Zm-4.52 7.356a.496.496 0 0 1-.005-.276l1.819-6.726 2.435.647-1.819 6.726a.499.499 0 0 1-.143.237l-1.457 1.347a.152.152 0 0 1-.247-.066l-.583-1.889ZM10 5c-2.25 0-3-.75-3-3 2.25 0 3 .75 3 3Zm-1.4 7.984c-1.37.21-3.126-1.706-3.52-3.8L5.969 5.9c.399-.35.903-.533 1.419-.533a2.71 2.71 0 0 1 1.564.489.964.964 0 0 0 1.089-.01 2.438 2.438 0 0 1 1.46-.479c.77 0 1.643.489 2.05 1.201 1.536 2.696-1.194 6.709-3.144 6.417a.867.867 0 0 1-.255-.093 1.427 1.427 0 0 0-1.302 0 .866.866 0 0 1-.25.092Z",
 hospital:"M7,1C6.4,1,6,1.4,6,2v4H2C1.4,6,1,6.4,1,7v1&#xA;&#x9;c0,0.6,0.4,1,1,1h4v4c0,0.6,0.4,1,1,1h1c0.6,0,1-0.4,1-1V9h4c0.6,0,1-0.4,1-1V7c0-0.6-0.4-1-1-1H9V2c0-0.6-0.4-1-1-1H7z",
 park:"M14,5.75c0.0113-0.6863-0.3798-1.3159-1-1.61C12.9475,3.4906,12.4014,2.9926,11.75,3&#xA;&#x9;c-0.0988,0.0079-0.1962,0.0281-0.29,0.06c-0.0607-0.66-0.6449-1.1458-1.3048-1.0851C9.8965,1.9987,9.6526,2.1058,9.46,2.28l0,0&#xA;&#x9;c0-0.6904-0.5596-1.25-1.25-1.25S6.96,1.5896,6.96,2.28C6.96,2.28,7,2.3,7,2.33C6.4886,1.8913,5.7184,1.9503,5.2797,2.4618&#xA;&#x9;C5.1316,2.6345,5.0347,2.8451,5,3.07C4.8417,3.0195,4.6761,2.9959,4.51,3C3.6816,2.9931,3.0044,3.659,2.9975,4.4874&#xA;&#x9;C2.9958,4.6872,3.0341,4.8852,3.11,5.07C2.3175,5.2915,1.8546,6.1136,2.0761,6.9061C2.2163,7.4078,2.6083,7.7998,3.11,7.94&#xA;&#x9;c0.2533,0.7829,1.0934,1.2123,1.8763,0.959C5.5216,8.7258,5.9137,8.2659,6,7.71C6.183,7.8691,6.4093,7.9701,6.65,8v5L5,14h5l-1.6-1&#xA;&#x9;v-2c0.7381-0.8915,1.6915-1.5799,2.77-2c0.8012,0.1879,1.603-0.3092,1.7909-1.1103C12.9893,7.7686,13.0025,7.6444,13,7.52&#xA;&#x9;c0.0029-0.0533,0.0029-0.1067,0-0.16C13.6202,7.0659,14.0113,6.4363,14,5.75z M8.4,10.26V6.82C8.6703,7.3007,9.1785,7.5987,9.73,7.6&#xA;&#x9;h0.28c0.0156,0.4391,0.2242,0.849,0.57,1.12C9.7643,9.094,9.0251,9.6162,8.4,10.26z",
 "rail-metro":"M5.5,0c0,0-0.75,0-1,1L3,6.5V10c0,1,1,1,1,1h7c0,0,1,0,1-1V6.5L10.5,1c-0.2727-1-1-1-1-1H5.5z M6.5,1.5h2&#xA;&#x9;c0,0,0.5357,0,0.75,1L10,6c0.2146,1.0017-1,1-1,1H6c0,0-1.2146,0.0017-1-1l0.75-3.5C5.9643,1.5,6.5,1.5,6.5,1.5z M5,8&#xA;&#x9;c0.5523,0,1,0.4477,1,1s-0.4477,1-1,1S4,9.5523,4,9S4.4477,8,5,8z M6.75,8h1.5C8.3885,8,8.5,8.1115,8.5,8.25S8.3885,8.5,8.25,8.5&#xA;&#x9;h-1.5C6.6115,8.5,6.5,8.3885,6.5,8.25S6.6115,8,6.75,8z M10,8c0.5523,0,1,0.4477,1,1s-0.4477,1-1,1S9,9.5523,9,9S9.4477,8,10,8z&#xA;&#x9; M4.125,12L3,15h1.5l0.375-1h5.25l0.375,1H12l-1.125-3h-1.5l0.375,1h-4.5l0.375-1H4.125z",
 "town-hall":"M13,4H9l0-3L7.5,0L6,1v3H2L1,5v1h13V5L13,4z M7.5,1.5c0.4,0,0.7,0.3,0.7,0.8S7.9,3,7.5,3S6.7,2.7,6.7,2.2&#xA;&#x9;C6.7,1.8,7.1,1.5,7.5,1.5z M13,7H2v4l-1,1.5V14h13v-1.5L13,11V7z M5,12.5H4V8h1V12.5z M8,12.5H7V8h1V12.5z M11,12.5h-1V8h1V12.5z",
 shop:"m13.33 5h-1.83l-.39-2.33c-.1601-.7182-.7017-1.2905-1.41-1.49-.3493-.1124-.7131-.173-1.08-.18h-2.24c-.3669.007-.7307.0676-1.08.18-.7083.1995-1.2499.7718-1.41 1.49l-.39 2.33h-1.83c-.2761-.0017-.5013.2208-.503.497-.0003.0519.0074.1035.023.153l1.88 6.3c.1964.6246.7753 1.0496 1.43 1.05h6c.651-.0047 1.2247-.4289 1.42-1.05l1.88-6.3c.0829-.2634-.0635-.5441-.3269-.627-.0463-.0146-.0945-.0223-.1431-.023zm-8.81 0 .36-2.17c.0807-.3625.3736-.6395.74-.7.2463-.0776.5019-.1213.76-.13h2.24c.2614.0078.5205.0515.77.13.3664.0605.6593.3375.74.7l.35 2.17h-6z",
 attraction:"M6,2C5.446,2,5.2478,2.5045,5,3L4.5,4h-2C1.669,4,1,4.669,1,5.5v5C1,11.331,1.669,12,2.5,12h10&#xA;&#x9;c0.831,0,1.5-0.669,1.5-1.5v-5C14,4.669,13.331,4,12.5,4h-2L10,3C9.75,2.5,9.554,2,9,2H6z M2.5,5C2.7761,5,3,5.2239,3,5.5&#xA;&#x9;S2.7761,6,2.5,6S2,5.7761,2,5.5S2.2239,5,2.5,5z M7.5,5c1.6569,0,3,1.3431,3,3s-1.3431,3-3,3s-3-1.3431-3-3S5.8431,5,7.5,5z&#xA;&#x9; M7.5,6.5C6.6716,6.5,6,7.1716,6,8l0,0c0,0.8284,0.6716,1.5,1.5,1.5l0,0C8.3284,9.5,9,8.8284,9,8l0,0C9,7.1716,8.3284,6.5,7.5,6.5&#xA;&#x9;L7.5,6.5z",
 garden:"M13,8c0,3.31-2.19,6-5.5,6S2,11.31,2,8c2.2643,0.0191,4.2694,1.4667,5,3.61V7H4.5C3.6716,7,3,6.3284,3,5.5v-3&#xA;&#x9;C3,2.2239,3.2239,2,3.5,2c0.1574,0,0.3056,0.0741,0.4,0.2l1.53,2l1.65-3c0.1498-0.232,0.4593-0.2985,0.6913-0.1487&#xA;&#x9;C7.8308,1.0898,7.8815,1.1404,7.92,1.2l1.65,3l1.53-2c0.1657-0.2209,0.4791-0.2657,0.7-0.1C11.9259,2.1944,12,2.3426,12,2.5v3&#xA;&#x9;C12,6.3284,11.3284,7,10.5,7H8v4.61C8.7306,9.4667,10.7357,8.0191,13,8z",
 bus:"M2 3C2 1.9 2.9 1 4 1H11C12.1 1 13 1.9 13 3V11C13 12 12 12 12 12V13C12 13.55 11.55 14 11 14C10.45 14 10 13.55 10 13V12H5V13C5 13.55 4.55 14 4 14C3.45 14 3 13.55 3 13V12C2 12 2 11 2 11V3ZM3.5 4C3.22 4 3 4.22 3 4.5V7.5C3 7.78 3.22 8 3.5 8H11.5C11.78 8 12 7.78 12 7.5V4.5C12 4.22 11.78 4 11.5 4H3.5ZM4 9C3.45 9 3 9.45 3 10C3 10.55 3.45 11 4 11C4.55 11 5 10.55 5 10C5 9.45 4.55 9 4 9ZM11 9C10.45 9 10 9.45 10 10C10 10.55 10.45 11 11 11C11.55 11 12 10.55 12 10C12 9.45 11.55 9 11 9ZM4 2.5C4 2.78 4.22 3 4.5 3H10.5C10.78 3 11 2.78 11 2.5C11 2.22 10.78 2 10.5 2H4.5C4.22 2 4 2.22 4 2.5Z",
 parking:"M4 2V13H6V9H8.5C10.433 9 12 7.433 12 5.5C12 3.567 10.433 2 8.5 2H4ZM6 7V4H8.5C9.32843 4 10 4.67157 10 5.5C10 6.32843 9.32843 7 8.5 7H6Z"
};
const MAKI_BADGE={school:"#7f9a86",hospital:"#b48a8a",park:"#7f9a7a",center:"#3f5a48","rail-metro":"#a87878",shop:"#a89870",attraction:"#88809a",garden:"#7f9a7a",bus:"#7f93aa",parking:"#8a97a8"};
const makiPathCache={};
function makiPath(name){const d=MAKI[name];if(!d)return null;return makiPathCache[name]||(makiPathCache[name]=new Path2D(d));}

let BAKE_LAND=false; // 离线烘焙时强制只出陆地（水交给矢量层）
traceOn=qs.has("trace");if(traceOn)initTrace();
function demZFor(viewKm){
  if(viewKm>110)return 10;if(viewKm>55)return 11;if(viewKm>18)return 12;if(viewKm>6)return 13;
  if(!HI_DEM)return 14;
  return viewKm>2.2?14:15; // Terrarium 最高 z15；App 本地缓存 z15 更细
}
const BOOT_ON=qs.has("boot")?qs.get("boot")!=="0":(!qs.has("notutorial")&&!navigator.webdriver); // 自动截图默认跳过；A6/人工验收用 ?boot=1 强制
let preset=PRESETS[qs.get("preset")]?qs.get("preset"):"jianghui";center=PRESET_CENTER[preset]||PRESET_CENTER.jianghui;
let slot=qs.get("slot")||"1";
const OFFICIAL_LOCK=(preset==="jianghui"&&String(slot)==="1"&&qs.get("unlock")!=="1"); // v223（审查 Q12）：01 展示档默认代码级只读；?unlock=1 供迁移/验收显式解锁
if(!/^[123]$/.test(slot))slot="1";
const NODEM=qs.has("nodem"); // 调试：?nodem=1 强制走兜底地形，便于人工验收（默认行为不变）
const ZONES=!qs.has("legacy")&&qs.get("zones")!=="0"; // E12/M1：默认 zone-first（区界+淡填，真实地形做底）；?legacy=1 回旧用地大色块
const CLEAN=qs.has("clean"); // A5：地图海报/验收截图模式（收起编辑控件；旧 clean 可能不带建筑，海报用 poster）
const CARD=qs.has("card"); // M3.3：城市名片（在 poster 上叠标题/统计/图例/图环）
const POSTER=qs.has("poster")||CARD; // M3.1：海报模式：HUD/UGB/起步圈全收，保留建筑与标签
if(CLEAN||POSTER)document.body.classList.add("clean");
const SAMPLE=qs.get("roadsample")||"";
const C7DEMO=qs.has("c7"),C4DEMO=qs.has("c4"),UGBDEMO=qs.has("ugb"),ROADAPIDEMO=qs.has("roadsapi");
const DEMO=qs.has("roadregion")||qs.has("landsample")||C7DEMO||C4DEMO||UGBDEMO||ROADAPIDEMO; // 调试：?roadsample=<kind> 三城路网样张，只读、不写存档
const SAVE_VERSION=2; // v197：save v2 = 原字段 + schema + journal(base/entries) + stateHash + sim 摘要；无 version 的旧档按 0 处理
function saveKey(){return "bcity-world-"+preset+"-"+slot;}
let W=0,H=0,DPR=1,panning=false,panStart=null,lowQ=false,farCityBox=null,cityMarkerPress=null,amenityPress=null,amenityHover=null,amenityPulse=null,lastCityViewAt=0,lastZoomLimitToast=0;
let cam={x:2500,y:2500,scale:.18};
let minScale=.03,renderQueued=false,DBG=null,FIRST=0;
const BUILD="v28";
const PERF={last:0,avg:0,fps:0,slow:0,lastT:0};
function requestRender(){if(renderQueued)return;renderQueued=true;requestAnimationFrame(()=>{renderQueued=false;render();});}
// A8：预览层独立调度；移动鼠标只重画 overlay，不动地形/建筑/区
let previewQueued=false,previewFrames=0,baseFrames=0;
function requestPreview(){if(previewQueued)return;previewQueued=true;requestAnimationFrame(()=>{previewQueued=false;drawPreview();});}
let tool="cursor",landUse="res",drawing=false,path=[],mx=-1,my=-1;
// M3.7：立交工具状态
let r1Template="2",r1Rot=0,r1Hover=null;
// E12 画区/密度
let zoneType="res",zoneDensity=2,zoneErase=false,zoneCommMode=false;
let zoneMode="grid"; // v222：grid=旧画格；block=新档默认「道路围街区→点街区设区」（01/旧档保持 grid）
function blockModeOn(){return zoneMode==="block";}
// P0-3：矩形/成片画区（拖矩形一次整地+画区；保留原笔刷）
let zoneRectMode=false,zoneRectDrag=null;
// P1-1：范围开关（UGB/已整地/临路 150m 可建带；默认关，不遮图；?ugb=1 等价开启）
let rangeOn=qs.has("ugb")||qs.has("range");
const ZONE_BRUSH_PX=[52,84,130,110];
let zoneBrushSize=1; // E20：小/中/大/自动
let zoneBadCells=[],zoneBadUntil=0;
function zoneBrushRadius(){return Math.min(620,Math.max(140,(ZONE_BRUSH_PX[zoneBrushSize]||84)/cam.scale));}
const ZONE_NAMES={res:"住宅区",com:"商业区",park:"公园区",school:"学校区",hospital:"医院区"};
const ZONE_DENSITY_NAMES=["低","中","高"];
const ZONE_FILL={res:"#e98a4b",com:"#2e86ab",park:"#8fb86a",school:"#d6a84b",hospital:"#c94d4d"};
const ZONE_ALPHA={1:.05,2:.09,3:.13};
// E21 区界 B（ZONE_OUTLINE_DECISION.md）：合并同向边 + 7px 屏幕圆角；alpha≤.28；水/路处断开。
const ZONE_OUTLINE_R=7;                                  // 圆角半径（屏幕 px，按 zoom 恒定）
const ZONE_OUTLINE_ALPHA={solid:.22,dashed:.28};         // 接路实线 / 未接路虚线
const ZONE_OUTLINE_HALO=12,ZONE_OUTLINE_HALO_ALPHA=.045; // A5-M2 的 12px 衬底保留
const ZONE_OUTLINE_MIN_SCALE=.06;                        // 与旧区界门限一致（5km/2km 都在范围内）
let zoneOutlineEnabled=qs.get("zoneoutline")!=="off";    // ?zoneoutline=off 仅供证据 A/B（默认开）
const ZONE_ORGANIC=qs.get("zone")!=="cells"&&qs.get("zoneoutline")!=="cells"; // M3.1：默认建筑贴合有机区；?zone=cells 回退旧 E21 方格（证据用）
let zoneOutlineCache=null,zoneOutlineWaterRev=0;
let zoneSeq=0,zoneCache=null,zoneStatsCache=null;
let roadLevel="street",snapGrid=false,roadSnap=false; // A5：60m 网格默认关；道路默认自由曲线，roadSnap 才吸附
// E11 数据呈现：图层开关 + 最近一次 sim 快照（sim-adapter.js 通过 bcity:sim 事件推送）
let dataLayer="",simState=null,simCells=null;

// D3：时间控制。默认暂停；tick 只由这里的手动/累加器推进，D2 公式仍归 sim-core。
const TIME_SPEEDS=[0.5,1,2,4];
const time={
  tick:0,
  playing:false,
  speed:1,
  msPerTick:1200,
  acc:0,
  last:0,
  hidden:false,
  disabled:qs.has("nosim"),
};
let timeLoopStarted=false;
function timeYear(){return Math.floor(time.tick/12)+1;}
function timeMonth(){return (time.tick%12)+1;}
// ===== FIX-LIFE（10h 生命周期，只读展示；不改 tick/时间语义/存档结构）=====
// 设计节奏：1 tick = 1 月；1 设计小时 = 15 年 = 180 tick；10h ≈ 150 年 = 1800 tick。
// 它是“目标节奏”的只读显示，不是墙钟计时器，也不等于「当前等级」（城市等级由 cityTier 按建成内容判定）。
const TICKS_PER_DESIGN_HOUR=180;
const LIFECYCLE_SIM_TICK=1800;
const LIFECYCLE_PHASES=[
  {key:"start",name:"起步",from:0,to:180,hours:"0–1h"},
  {key:"build",name:"成城",from:180,to:720,hours:"1–4h"},
  {key:"metro",name:"都市",from:720,to:1260,hours:"4–7h"},
  {key:"mature",name:"成熟",from:1260,to:1800,hours:"7–10h"},
  {key:"sim",name:"模拟/改革期",from:1800,to:Infinity,hours:"10h+"}
];
function lifecyclePhase(tick){
  const t=Math.max(0,Math.floor(Number(tick)||0));
  let idx=LIFECYCLE_PHASES.length-1;
  for(let i=0;i<LIFECYCLE_PHASES.length;i++){const p=LIFECYCLE_PHASES[i];if(t>=p.from&&t<p.to){idx=i;break;}}
  const p=LIFECYCLE_PHASES[idx];
  // 小时向下取 0.1h（tick 1799 → 9.9h 仍是「成熟」，避免显示 10.0h/10h；1800 → 10.0h+）
  return {key:p.key,name:p.name,index:idx,from:p.from,to:p.to,hours:p.hours,tick:t,hour:Math.floor(t/TICKS_PER_DESIGN_HOUR*10)/10,year:Math.floor(t/12)+1,inSim:t>=LIFECYCLE_SIM_TICK};
}
function lifecyclePhaseText(tick){
  const ph=lifecyclePhase(tick);
  return ph.inSim?("模拟/改革期 · 设计 "+ph.hour.toFixed(1)+"h+ · 第 "+ph.year+" 年"):(ph.name+" · 设计 "+ph.hour.toFixed(1)+"h / 10h · 第 "+ph.year+" 年");
}
function timeSourceLabel(){
  if(time.disabled)return "模拟未启用";
  const sim=simState&&simState.source==="sim"?simState:null;
  if(!sim){
    const err=window.__bcitySimState&&window.__bcitySimState.error;
    return err?"实时估算（模拟未启用）":"实时估算";
  }
  const t=sim.tick==null?time.tick:sim.tick;
  return "sim 快照 · tick "+t+" · "+(time.playing?time.speed+"x":"暂停");
}
function updateTimeUI(){
  const label=document.getElementById("timeLabel");
  const year=document.getElementById("sYear");
  const play=document.getElementById("timePlay");
  const speeds=document.querySelectorAll("#timeSpeeds [data-speed]");
  const yearText=time.disabled?"—":"第 "+timeYear()+" 年 · "+timeMonth()+" 月";
  if(year)year.textContent=yearText;
  if(label)label.textContent=time.disabled?"时间 — · 模拟未启用":yearText+" · tick "+time.tick;
  if(play){
    play.textContent=time.playing?"❚❚":"▶";
    play.title=time.disabled?"模拟未启用":(time.playing?"暂停（Space）":"继续（Space）");
    play.setAttribute("aria-label",play.title);
    play.disabled=time.disabled;
  }
  speeds.forEach((b)=>{
    const v=Number(b.dataset.speed);
    b.classList.toggle("on",v===time.speed);
    b.disabled=time.disabled;
  });
  const src=document.getElementById("dataSrc");
  if(src)src.textContent="数据源："+timeSourceLabel();
  // FIX-LIFE：设计节奏行（报告「设计节奏」；不改 #timeLabel 文本/格式）
  const lifeEl=document.getElementById("rLife");
  if(lifeEl)lifeEl.textContent=time.disabled?"—":lifecyclePhaseText(time.tick);
  if(typeof updateLayerUI==="function")updateLayerUI(simState&&simState.source==="sim"?simState:null);
  if(typeof updateGrowthTag==="function")updateGrowthTag();
}
function advanceTimeTick(n=1){
  if(time.disabled)return;
  const prevTick=time.tick;
  time.tick=Math.max(0,time.tick+(Number(n)||1));
  if(typeof growthTick==="function")growthTick(time.tick);
  updateTimeUI();
  const adapter=window.__bcitySimAdapter;
  if(adapter&&adapter.advanceTo)adapter.advanceTo(time.tick);
  // FIX-LIFE：每 tick 推进后采样本/年表/跨 1800 提示（同步路径：时间播放、__bcityTime.step()、__bcityTime.step 批量）
  try{if(typeof lifecycleAfterTimeTick==="function")lifecycleAfterTimeTick(prevTick);}catch(e){}
}
function timePlay(){
  if(time.disabled){toast("模拟未启用");return;}
  time.playing=true;
  time.acc=0;
  time.last=performance.now();
  updateTimeUI();
}
function timePause(){
  time.playing=false;
  time.acc=0;
  updateTimeUI();
}
function timeToggle(){if(time.playing)timePause();else timePlay();}
function timeStep(){
  if(time.disabled)return;
  time.playing=false;
  time.acc=0;
  advanceTimeTick(1);
  updateTimeUI();
}
function timeSetSpeed(v){
  const n=Number(v);
  if(!TIME_SPEEDS.includes(n)||time.disabled)return;
  time.speed=n;
  time.acc=0;
  updateTimeUI();
}
function timeFrame(now){
  if(time.hidden){
    time.last=now;
    requestAnimationFrame(timeFrame);
    return;
  }
  if(!time.last)time.last=now;
  const dt=Math.max(0,Math.min(250,now-time.last));
  time.last=now;
  if(time.playing&&!time.disabled){
    const interval=time.msPerTick/time.speed;
    time.acc+=dt;
    if(time.acc>=interval){
      // 每帧最多推进 1 tick；丢弃多余时间，避免后台回来补几十 tick。
      time.acc=0;
      advanceTimeTick(1);
    }
  }
  requestAnimationFrame(timeFrame);
}
function initTime(){
  const play=document.getElementById("timePlay");
  if(play)play.onclick=timeToggle;
  document.querySelectorAll("#timeSpeeds [data-speed]").forEach((b)=>{
    b.onclick=()=>timeSetSpeed(b.dataset.speed);
  });
  time.hidden=!!document.hidden;
  document.addEventListener("visibilitychange",()=>{
    time.hidden=document.hidden;
    time.acc=0;
    time.last=performance.now();
    if(!time.hidden)updateTimeUI();
  });
  window.__bcityTime={
    get tick(){return time.tick;},
    get playing(){return time.playing;},
    get speed(){return time.speed;},
    get disabled(){return time.disabled;},
    play:timePlay,
    pause:timePause,
    step:timeStep,
    setSpeed:timeSetSpeed,
    toggle:timeToggle,
  };
  // FIX-LIFE：只读生命周期 API（供 G1–G10 / 专测断言；写入一律走真实 UI/时间控制）
  window.__bcityLifecycle={
    phase:()=>lifecyclePhase(time.tick),
    phaseOf:lifecyclePhase,
    text:()=>lifecyclePhaseText(time.tick),
    hour:()=>+(time.tick/TICKS_PER_DESIGN_HOUR).toFixed(1),
    phases:()=>LIFECYCLE_PHASES.map(p=>({...p})),
    simTick:LIFECYCLE_SIM_TICK,
    trend:()=>lifecycleTrend.map(s=>({...s})),
    brief:()=>lifecycleBrief(),
    chronicle:()=>chronicle.map(e=>({...e})),
    chronicleFrom:()=>chronicleFrom,
  };
  updateTimeUI();
  if(!timeLoopStarted){timeLoopStarted=true;time.last=performance.now();requestAnimationFrame(timeFrame);}
}
const LV_COLORS=["#f2e7cc","#e4cc9e","#d2a972","#b5824d","#8c5e36"];
const LV_BANDS=["0–20","20–40","40–60","60–80","80–100"];
const SVC_COLORS=["#cf6a5a","#df9a6b","#e8c177","#c6d08d","#8bb98a"];
const SVC_LABELS=["无覆盖","<25%","25–50%","50–75%","≥75%"];
const PAPER="#fbf7ea",INK="#172018";
function mixHex(hex,to,f){
  const a=String(hex).replace("#",""),b=String(to).replace("#","");
  const m=(i)=>Math.round(parseInt(a.substr(i,2),16)+(parseInt(b.substr(i,2),16)-parseInt(a.substr(i,2),16))*f).toString(16).padStart(2,"0");
  return "#"+m(0)+m(2)+m(4);
}
const lvBin=v=>Math.max(0,Math.min(4,Math.floor((Number(v)||0)/20)));
function popTier(pop){
  if(!(pop>0))return 0;
  const t=simState&&simState.summary&&simState.summary.popTiers;
  if(!t||t[0]==null)return 1;
  return pop<=t[0]?1:pop<=t[1]?2:3;
}
const ROAD_W={express:60,avenue:50,street:28,lane:17};
// B5 两档水（ART_PALETTE_LOCK）：water-main #7FAFC4 / water-shallow #A8C8D6
const WATER_MAIN=[127,175,196];
const WATER_SHALLOW=[168,200,214];
const WATER_CELL_M=200000/2048;      // 一张 2048² 遮罩覆盖 200km，一格≈97.7m
// A5 地图视觉基线：底图不再用 7 级高程硬色带，改为“锁定色 + 纸色”的低对比地形
// 说明：v3 目标的水/绿比锁定 hex 更淡；这里用 PAPER 混色靠近目标，不改数据/玩法
const rgbHex=h=>[parseInt(h.slice(1,3),16),parseInt(h.slice(3,5),16),parseInt(h.slice(5,7),16)];
const MAP_TERRAIN=[
  [85,  rgbHex("#f8f1de")], // 低地：纸族（5km 约 30%+）
  [115, rgbHex("#b7d19a")], // 浅丘：绿族
  [140, rgbHex("#b7d19a")], // 丘陵：绿族深档（与纸族 ΔL≥12）
  [200, rgbHex("#a6c486")],
  [1e9, rgbHex("#98b87b")]
];
const MAP_TERRAIN_MODERN=[
  [85,  rgbHex("#f3efe4")], // 参考图低地：米白
  [115, rgbHex("#dbe7d2")], // 浅丘：淡绿
  [140, rgbHex("#d4e1ca")],
  [200, rgbHex("#c9dabf")],
  [1e9, rgbHex("#bdd1b2")]
];
const WATER_MAIN_MAP=rgbHex(mixHex("#7fafc4","#fbf7ea",.45));
const WATER_SHALLOW_MAP=rgbHex(mixHex("#a8c8d6","#fbf7ea",.45));
// B 水岸收口（2026-12-13）：按 ART_BIBLE 基准图（宜昌 5km）做「矢量平填水」
// 5km/20km 用轮廓矢量（清晰 1px 硬边）；50/200km 仍用栅格 LOD（省开销）
const WATER_VEC_MIN_SCALE=0.05;         // ≥20km 视野启用矢量水岸
const WATER_VEC_SHALLOW=[168,200,214];  // #A8C8D6（目标图浅水/主河床）
const WATER_VEC_DEEP=[139,184,207];     // #8BB8CF（目标图深槽/主江心）
const WATER_VEC_TOL=30;                 // 轮廓简化容差（米）
let waterVec=null,waterVecDeep=null,waterVecRings=0;
const smoothstep=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t);};
// ---- B8 地形影响层（只读数据；不改整地/道路/用地规则）----
// 因子网格 120m：5/20/200km 共用同一份数据，不随缩放重生成
// J2：除水、海拔>700m、坡度>50% 的明显山体外，陆地一律可整
const TERRAIN_CELL=120, TERRAIN_SLOPE_MAX=0.50, TERRAIN_ELEV_MAX=700, TERRAIN_CACHE_MAX=80000;
// 数据层用固定 DEM 级（z11≈66m/px，配套 120m 网格），与画面 DEM LOD 解耦 → 5/20/200km 同点一致
const TERRAIN_DEMZ=11, TERRAIN_DEM_MAX=256;
const terrainDem=new Map(), terrainDemLoading=new Set();
let terrainVer=0, waterDistLand=null;
let fabricCache=null,fabricKey="",fabricDeferUntil=0,fabricTimer=0; // 肌理缓存：编辑时延后重建
let growthStaleTimer=0; // 编辑停手后空闲刷新候选（避免拖拽/落笔时卡）
const terrainCache=new Map();
let _tIx=1e9,_tIy=1e9,_tV=-1,_tVal=null; // terrainAt 最近一次查询（建筑角点常落在同一 120m 格）
const TERRAIN_LAYERS=["elev","slope","water","flood","shade","contour"];
const TERRAIN_LAYER_NAME={elev:"高程",slope:"坡度",water:"水距",flood:"洪泛",shade:"山影",contour:"等高线"};
let terrainLayer=(qs.get("terrain")||"").toLowerCase();
if(!TERRAIN_LAYERS.includes(terrainLayer))terrainLayer="";
const ROAD_NAME={express:"快速路",avenue:"大道",street:"主街",lane:"支路"};
const GRID=60;
const prep=[],prepCells=new Set(),land=new Map(),roads=[],metro=[],amenities=[];
let amenityType="school";
const visited=new Set();
let presetImg=null,presetMask=null;
// C8 分级 C 方案（ROAD_HIERARCHY.md §5）：只改渲染，ROAD_W 不动
// 显示宽 24/18/10/5px @1600px/5km → 世界米 75/56.25/31.25/15.625
const ROAD_VIS={express:75,avenue:56.25,street:31.25,lane:15.625};
const ROAD_COEF={express:1.25,avenue:1.125,street:1.111,lane:1.0};
// A5 返修：5km 道路收成细线（目标图白路约 3–7px），主/次/支仍可读；casing 同步变细
const ROAD_CASE_PX={express:2.6,avenue:2.0,street:1.2,lane:.7};
const ROAD_W_CAP={express:7.8,avenue:5.4,street:3.1,lane:1.9}; // modern/emoji 用：路收细，避免压过建筑
const PAPER_W_CAP={express:10,avenue:8,street:5.8,lane:3.2}; // M3 目标 paper：白路更宽（v157）
const ROAD_CASE_COLOR={express:"#b7b1a1",avenue:"#c9c3b2",street:"#d8d2c3",lane:"#e4dfd3"};
const ROAD_COLOR="#fffef8",ROAD_MID="rgba(201,195,178,.6)";
// M3.4：现代地图路色（快速路琥珀、大道奶黄、主街白、支路浅米；casing 深一档）
// 参考图：蓝灰高速/匝道、灰蓝大道、白主街、浅米支路
const MODERN_ROAD={express:["#929fb5","#76839a"],avenue:["#b6c1d1","#909caf"],street:["#fcfbf7","#d3d8df"],lane:["#f8f7f2","#dfe2e6"]};
const MODERN_ZONE_FILL={res:"#f0f2f7",com:"#f7f1e3",park:"#e6efdd",school:"#f8f3e3",hospital:"#f8eeee"};
// M3.16 浅色苹果地图：区域色（住宅红/商业紫/学校棕/公园绿/医院浅灰；水蓝沿用）；建筑统一浅色
const APPLE_ZONE_FILL={res:"#e8c6bb",com:"#d6c7e4",park:"#c9dcc0",school:"#e3d3bd",hospital:"#e4e2dd"};
const APPLE_BUILD="#fbfaf6";
// v216：概念风也要把住宅/商业分开——住宅暖沙、商业冷蓝；公园绿、学校/医院淡暖；同一套低饱和，不抢楼/路。
const CONCEPT_ZONE_FILL={res:"#f3e0cf",com:"#dce6f0",park:"#dfe6d1",school:"#eee7d2",hospital:"#f1e2e2"};
const ZONE_EDGE={res:"rgba(150,104,68,.38)",com:"rgba(72,106,134,.40)",park:"rgba(86,112,72,.34)",school:"rgba(120,110,70,.34)",hospital:"rgba(140,84,96,.36)"};
if(APPLE)Object.assign(MODERN_ZONE_FILL,APPLE_ZONE_FILL);
if(CONCEPT){Object.assign(APPLE_ZONE_FILL,CONCEPT_ZONE_FILL);Object.assign(MODERN_ZONE_FILL,CONCEPT_ZONE_FILL);}
const MODERN_BUILD={res:["#a9c9e8","#e6e3da","#f3e2a0"],com:["#8fb8dc","#a9c9e8","#c9d9ea"],school:["#a9d6b6","#c2e2c8","#d8eed8"],hospital:["#f2c6cf","#f6d6dc","#fae6ea"],park:["#b9d9b6","#cfe6c8","#e2f0dc"]};
// v216：概念风建筑不再“全白一色”——住宅暖象牙+陶土屋顶/描边，商业冷白+蓝灰屋顶/描边；学校绿、医院玫红。
const CONCEPT_BUILD={
  res:{base:"#fdf7ef",bases:["#fdf7ef","#fbf3e9","#fff9f2"],roof:"#efd0b2",roofs:["#efd0b2","#e7c4a2","#f3dcc3","#dfb995"],roof2:"#f9e8d6",roof2s:["#f9e8d6","#f5dcc4","#fcefe2"],accent:"#c98359",accents:["#c98359","#b9764d","#d39a72"],line:"rgba(145,104,76,.62)"},
  com:{base:"#f4f8fc",bases:["#f4f8fc","#eef5fb","#f8fbfd"],roof:"#d2e2ef",roofs:["#d2e2ef","#c1d7e8","#ddebf6","#b7cfe3"],roof2:"#e6f0f8",roof2s:["#e6f0f8","#d8e7f2","#eef5fb"],accent:"#6f96b5",accents:["#6f96b5","#5d87a9","#87a9c2"],line:"rgba(82,110,136,.62)"},
  school:{base:"#f7f9f1",bases:["#f7f9f1","#f4f7ec"],roof:"#e8efdb",roofs:["#e8efdb","#e2ebd1"],roof2:"#f2f6e9",roof2s:["#f2f6e9"],accent:"#7f9d5f",accents:["#7f9d5f","#6f8f50"],line:"rgba(100,120,80,.60)"},
  hospital:{base:"#fbf5f5",bases:["#fbf5f5","#f9f1f1"],roof:"#f4e2e4",roofs:["#f4e2e4","#f0d8da"],roof2:"#fbf0f1",roof2s:["#fbf0f1"],accent:"#b56a7a",accents:["#b56a7a","#a35c6d"],line:"rgba(150,95,110,.60)"},
  park:{base:"#b9d9b6",roof:"#b9d9b6",roof2:"#cfe6c8",accent:"#7f9d5f",line:"rgba(100,120,80,.55)"}
};
const ROAD_ORDER={lane:0,street:1,avenue:2,express:3};
const ROAD_MEDIAN={express:"#b7c7a2",avenue:"#d5cebd"};
function roadRibbonSpec(level,wpx){
  if(level==="express"&&wpx>=8)return {dual:true,laneW:Math.max(2.2,wpx*.40),off:wpx*.29,medianW:Math.max(1.4,wpx*.15)};
  return {dual:false,laneW:wpx,off:0,medianW:(level==="avenue"&&wpx>=10)?Math.max(1.2,wpx*.10):0};
}
// 宽度模式：symbol=B（全级符号）；hybrid=C（5km 符号，scale>=0.8 用真实宽）；默认不改
const WIDTHMODE=(qs.get("widthmode")==="hybrid")?"hybrid":"symbol";
function roadWidthPx(level,scale){
  const real=ROAD_W[level]||ROAD_W.street;
  const coef=(WIDTHMODE==="hybrid"&&scale>=0.8)?1:(ROAD_COEF[level]||1);
  const minW=MODERN?(level==="express"?2.6:level==="avenue"?2.0:1.0):(level==="express"?2.6:level==="avenue"?2.0:1.1);
  const base=real*coef*scale;
  if(scale>0.9)return Math.max(minW,base);
  // A5：按屏幕像素封顶，避免 5km/2km 出现白带；越远越细
  const k=Math.max(.55,Math.min(1.6,scale/.32));
  const capM=MODERN?(level==="express"?1.12:level==="avenue"?1.0:1):1;
  const cap=(MODERN?ROAD_W_CAP:PAPER_W_CAP)[level]||4.2;
  const w=Math.max(minW,Math.min(base,cap*capM*k));
  // v202：2km 保持“退后”的比例；1km 特写按概念样张放大（≤1.65×），便于看车道/路缘
  return (ROADART&&scale>0.5)?w*v200ScaleGrow(scale):w;
}
function v200ScaleGrow(scale){return scale<=0.5?1:1+Math.min(1,(Math.min(scale,0.9)-0.5)/0.4)*0.65;}
const ROAD_CASE_SIDE={express:1.4,avenue:1.0,street:.6,lane:.45};
const PAPER_CASE_SIDE={express:2.0,avenue:1.5,street:1.0,lane:.5}; // C8 总宽差 +4/+3/+2/+1
if(APPLE){ // 苹果/概念：同色相明度分级
  if(CONCEPT){ if(ROADART){Object.assign(ROAD_W_CAP,{express:8.0,avenue:7.35,street:4.2,lane:2.5});Object.assign(ROAD_CASE_SIDE,{express:.7,avenue:.6,street:.45,lane:.32});Object.assign(MODERN_ROAD,{express:["#8490A1","#5F6B7B"],avenue:["#CFC3AD","#8A7F6B"],street:["#DFD7C7","#AFA48F"],lane:["#ECE6D9","#CAC1AE"]});} else {Object.assign(ROAD_W_CAP,{express:8.6,avenue:7.0,street:4.8,lane:2.8});Object.assign(ROAD_CASE_SIDE,{express:2.0,avenue:1.5,street:1.0,lane:.5});Object.assign(MODERN_ROAD,{express:["#fffef9","#c9c2b2"],avenue:["#fdfcf7","#d3cdbd"],street:["#fbf9f3","#ddd7c8"],lane:["#f7f4ec","#e7e2d5"]});} }
  else{Object.assign(ROAD_W_CAP,{express:10,avenue:8,street:5.8,lane:3.2});Object.assign(ROAD_CASE_SIDE,{express:2.0,avenue:1.5,street:1.0,lane:.5});Object.assign(MODERN_ROAD,{express:["#fffefb","#cfc9bc"],avenue:["#fbfaf5","#d8d2c5"],street:["#f4f1ea","#e0dbd0"],lane:["#ece8e0","#e6e1d8"]});}
}
function roadCasePx(level,scale){
  // A5-M2：按“每侧”收口；Canvas lineWidth 是两侧总宽，所以 ×2
  const k=Math.max(.4,Math.min(1.4,scale/.32));
  const side=(MODERN?ROAD_CASE_SIDE:PAPER_CASE_SIDE)[level]||1;
  const c=Math.max(.6,side*2*k);
  return (ROADART&&scale>0.5)?c*(1+(v200ScaleGrow(scale)-1)*0.55):c;
}
let juncCache=null;
const ROAD_LOD_MIN={express:-1,avenue:0.014,street:0.045,lane:0.045};
function roadLodAlpha(lvl){
  const th=ROAD_LOD_MIN[lvl];if(th===undefined||th<0)return 1;
  return Math.max(0,Math.min(1,(cam.scale-th)/(th*0.7)));
}
const roadSegCache=new Map();
let roadSmoothCache=new WeakMap(); // v223（审查 Q7）：invalidateRoads 时整体失效，改点/吸附/撤销立即反映到旧路渲染
const ROAD_CTRL_STEP=GRID*2; // 道路控制点间距：吸附到网格，但不必每 60m 一个
// C13b/C13d：控制点 → 曲线；等级越高越直（先简化，再低张力）
function simplifyCtrl(pts,tol){
  if(!pts||pts.length<3||!tol)return (pts||[]).map(q=>({x:q.x,y:q.y}));
  const keep=new Array(pts.length).fill(false);keep[0]=keep[pts.length-1]=true;
  const stack=[[0,pts.length-1]];
  const d2=(p,a,b)=>{const dx=b.x-a.x,dy=b.y-a.y,L=dx*dx+dy*dy;if(!L)return Math.hypot(p.x-a.x,p.y-a.y);let t=((p.x-a.x)*dx+(p.y-a.y)*dy)/L;t=Math.max(0,Math.min(1,t));return Math.hypot(p.x-(a.x+dx*t),p.y-(a.y+dy*t));};
  while(stack.length){
    const [a,b]=stack.pop();let max=-1,idx=-1;
    for(let i=a+1;i<b;i++){const dd=d2(pts[i],pts[a],pts[b]);if(dd>max){max=dd;idx=i;}}
    if(max>tol&&idx>a){keep[idx]=true;stack.push([a,idx],[idx,b]);}
  }
  return pts.filter((_,i)=>keep[i]).map(q=>({x:q.x,y:q.y}));
}
function roadCurvePts(ctrl,step=45,level="street"){
  // v221：新画道路一律“近似直线”——只保留少数拐点，段间走直线，拐角用圆弧收口；不再用样条穿过手抖轨迹
  const pts=(ctrl||[]).map(q=>({x:q.x,y:q.y}));
  if(pts.length<3)return pts;
  const tol=level==="express"?160:level==="avenue"?110:level==="street"?62:50;
  const arr=simplifyCtrl(pts,tol);
  if(arr.length<3)return arr;
  const R={express:110,avenue:82,street:54,lane:40}[level]||54;
  const out=[{x:arr[0].x,y:arr[0].y}];
  for(let i=1;i<arr.length-1;i++){
    const A=arr[i-1],B=arr[i],C=arr[i+1];
    const v1x=B.x-A.x,v1y=B.y-A.y,l1=Math.hypot(v1x,v1y)||1;
    const v2x=C.x-B.x,v2y=C.y-B.y,l2=Math.hypot(v2x,v2y)||1;
    const cos=(v1x*v2x+v1y*v2y)/(l1*l2);
    if(cos>0.996){out.push({x:B.x,y:B.y});continue;} // 几乎直线：直接过点，不制造小弯
    const r=Math.min(R,l1*0.42,l2*0.42);
    const p1={x:B.x-v1x/l1*r,y:B.y-v1y/l1*r},p2={x:B.x+v2x/l2*r,y:B.y+v2y/l2*r};
    out.push(p1);
    const n=Math.max(2,Math.ceil(r/Math.max(8,Math.min(18,step*.4))));
    for(let k=1;k<n;k++){const t=k/n,mt=1-t;out.push({x:mt*mt*p1.x+2*mt*t*B.x+t*t*p2.x,y:mt*mt*p1.y+2*mt*t*B.y+t*t*p2.y});}
    out.push(p2);
  }
  out.push({x:arr[arr.length-1].x,y:arr[arr.length-1].y});
  return out;
}
// 旧存档道路的兼容平滑；新道路 curve=true 直接用曲线点
function roadSmoothPts(r){
  if(r.curve)return r.pts;
  if(roadSmoothCache.has(r))return roadSmoothCache.get(r);
  let pts=r.pts;
  if(pts.length<3||(r.br&&r.br.some(Boolean))){roadSmoothCache.set(r,pts);return pts;}
  // 去重（<30m），避免网格台阶点堆叠
  const clean=[pts[0]];
  for(let i=1;i<pts.length;i++)if(Math.hypot(pts[i].x-clean[clean.length-1].x,pts[i].y-clean[clean.length-1].y)>=30)clean.push(pts[i]);
  if(clean.length<3){roadSmoothCache.set(r,clean);return clean;}
  pts=clean;
  // 自适应平滑：点越密（网格台阶越多）轮数越多；首尾不动
  const passes=Math.max(2,Math.min(8,Math.round(pts.length/3)));
  for(let it=0;it<passes;it++){
    const out=[pts[0]];
    for(let i=1;i<pts.length-1;i++)out.push({x:(pts[i-1].x+2*pts[i].x+pts[i+1].x)/4,y:(pts[i-1].y+2*pts[i].y+pts[i+1].y)/4});
    out.push(pts[pts.length-1]);pts=out;
  }
  roadSmoothCache.set(r,pts);return pts;
}
function roadSegsFor(r){
  const step=cam.scale<0.02?4:cam.scale<0.05?2:1;
  let e=roadSegCache.get(r);
  if(e&&e.step===step)return e.segs;
  const pts=roadSmoothPts(r),segs=[];
  for(let i=step;i<pts.length;i+=step)segs.push({a:pts[i-step],b:pts[i],br:(r.br&&r.br[i-step])||false});
  const last=pts[pts.length-1];
  if(!segs.length||segs[segs.length-1].b!==last)segs.push({a:segs.length?segs[segs.length-1].b:pts[0],b:last,br:false});
  roadSegCache.set(r,{step,segs});
  return segs;
}
const roadBBCache=new Map();
function roadBB(r){
  let b=roadBBCache.get(r);
  if(b)return b;
  let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
  for(const p of r.pts){if(p.x<x0)x0=p.x;if(p.x>x1)x1=p.x;if(p.y<y0)y0=p.y;if(p.y>y1)y1=p.y;}
  b={x0,x1,y0,y1};roadBBCache.set(r,b);return b;
}
function drawRoadRegion(view){
  const a=cam.scale<=0.02?1:Math.max(0,(0.05-cam.scale)/0.03);
  if(a<=0.01)return;
  const buckets=new Map();
  for(const r of roads){
    if(r.level!=="express"&&r.level!=="avenue")continue;
    for(const s of roadSegsFor(r)){
      const k=Math.round(s.a.x/20000)+","+Math.round(s.a.y/20000);
      let arr=buckets.get(k);if(!arr)buckets.set(k,arr=[]);
      arr.push(s.a.x,s.a.y);
    }
  }
  ctx.save();ctx.globalAlpha=a*0.55;
  ctx.strokeStyle="rgba(110,100,85,.55)";ctx.lineWidth=1;ctx.setLineDash([6,7]);
  for(const arr of buckets.values()){
    if(arr.length<8)continue;
    const pts=[];for(let i=0;i<arr.length;i+=2)pts.push({x:arr[i],y:arr[i+1]});
    const hull=convexHull(pts);if(hull.length<3)continue;
    let cx=0,cy=0;for(const p of hull){cx+=p.x;cy+=p.y;}cx/=hull.length;cy/=hull.length;
    const ex=hull.map(p=>({x:cx+(p.x-cx)*1.15,y:cy+(p.y-cy)*1.15}));
    ctx.beginPath();ex.forEach((p,i)=>{const q=w2s(p.x,p.y);i?ctx.lineTo(q.x,q.y):ctx.moveTo(q.x,q.y);});ctx.closePath();ctx.stroke();
    const c=w2s(cx,cy);ctx.fillStyle="rgba(95,85,70,.75)";ctx.beginPath();ctx.arc(c.x,c.y,3.2,0,Math.PI*2);ctx.fill();
  }
  ctx.setLineDash([]);ctx.restore();
}
function convexHull(pts){
  const p=pts.slice().sort((a,b)=>a.x-b.x||a.y-b.y);
  const cr=(o,a,b)=>(a.x-o.x)*(b.y-o.y)-(a.y-o.y)*(b.x-o.x);
  const lo=[];for(const q of p){while(lo.length>=2&&cr(lo[lo.length-2],lo[lo.length-1],q)<=0)lo.pop();lo.push(q);}
  const up=[];for(let i=p.length-1;i>=0;i--){const q=p[i];while(up.length>=2&&cr(up[up.length-2],up[up.length-1],q)<=0)up.pop();up.push(q);}
  lo.pop();up.pop();return lo.concat(up);
}
let roadRevision=0,landRevision=0;
let roadIndexCache=null;
let growthLocked=false; // F1S：读档恢复 growth 后锁定 active，避免 DEM/派生 key 变化把它重置；用户编辑时解锁
function invalidateRoads(){roadRevision++;roadIndexCache=null;blockCache=null;fabricDeferUntil=performance.now()+180;juncCache=null;roadSegCache.clear();roadSmoothCache=new WeakMap();roadBBCache.clear();roadGraph=null;zoneCache=null;zoneStatsCache=null;zoneOutlineCache=null;try{scheduleGrowthStaleRefresh();}catch(e){}}
function roadJunctions(){
  if(juncCache)return juncCache;
  const m=new Map();
  const put=(x,y,lvl,t)=>{
    const w=ROAD_VIS[lvl]||ROAD_VIS.street;
    const k=(Math.round(x*2)/2)+","+(Math.round(y*2)/2);
    const e=m.get(k);
    if(e){e.n++;if(w>e.w){e.w=w;e.lvl=lvl;}if(t)e.t=true;}
    else m.set(k,{x,y,w,lvl,n:1,t:!!t});
  };
  for(const r of roads)for(const q of r.pts)put(q.x,q.y,r.level,false);
  for(const r of roads){
    if(r.pts.length<2)continue;
    const w=ROAD_VIS[r.level]||ROAD_VIS.street;
    for(const q of [r.pts[0],r.pts[r.pts.length-1]])for(const o of roads){
      if(o===r||o.pts.length<2)continue;
      const ow=ROAD_VIS[o.level]||ROAD_VIS.street;
      for(let i=1;i<o.pts.length;i++){
        const a=o.pts[i-1],b=o.pts[i],dx=b.x-a.x,dy=b.y-a.y,L=dx*dx+dy*dy;
        if(L<1)continue;
        const t=((q.x-a.x)*dx+(q.y-a.y)*dy)/L;
        if(t<=0||t>=1)continue;
        const px=a.x+dx*t,py=a.y+dy*t;
        if(Math.hypot(q.x-px,q.y-py)>w/2)continue;
        put(px,py,w>=ow?r.level:o.level,true);
      }
    }
  }
  const out=[];for(const e of m.values())if(e.n>=2||e.t)out.push(e);
  return juncCache=out;
}
const PREP_FILL="#efe6ce",PREP_EDGE="#d8cbaa";
const PREP_PX=[28,44,66],PREP_MAX_R=4000; // v206：笔刷缩小（5km 半径≈93/147/220m），更可控
let prepSize=3; // 默认自动整地：画一笔→矩形；小/中/大笔刷仍可切换
function prepRadiusWorld(){
  const px=PREP_PX[prepSize]||84;
  return Math.min(PREP_MAX_R,Math.max(150,px/cam.scale));
}
function prepAreaKm2(){
  let a=0;
  for(const c of prep){
    if(c.cx!==undefined)a+=c.w*c.h;
    else if(c.cell)a+=c.w*c.h;
    else a+=Math.PI*c.r*c.r;
  }
  return a/1e6;
}
let prepAngle=0,prepDrag=null;
const normAng=a=>{let d=((a*180/Math.PI)%180+180)%180;if(d>=90)d-=180;return d*Math.PI/180;};
function nearestRoadAngle(x,y){
  let best=null,bd=800;
  for(const r of roads){
    for(let i=1;i<r.pts.length;i++){
      const a=r.pts[i-1],b=r.pts[i],dx=b.x-a.x,dy=b.y-a.y,L=Math.hypot(dx,dy);
      if(L<1)continue;
      const t=Math.max(0,Math.min(1,((x-a.x)*dx+(y-a.y)*dy)/(L*L)));
      const d=Math.hypot(x-(a.x+dx*t),y-(a.y+dy*t));
      if(d<bd){bd=d;best=normAng(Math.atan2(dy,dx));}
    }
  }
  return best;
}
function terrainAngle(x,y){
  const d=100,e0=demAt(x,y);
  if(e0===null)return null;
  const ex1=demAt(x+d,y),ex0=demAt(x-d,y),ey1=demAt(x,y+d),ey0=demAt(x,y-d);
  if(ex1===null||ex0===null||ey1===null||ey0===null)return null;
  const gx=(ex1-ex0)/(2*d),gy=(ey1-ey0)/(2*d);
  if(Math.hypot(gx,gy)<0.01)return null;
  return normAng(Math.atan2(gx,-gy));
}
function nearestAlignRoadPose(x,y){
  let best=null,bd=120;
  for(const r of roads){
    if(!r.pts||r.pts.length<2||r.ramp||r.level==="express")continue;
    for(let i=1;i<r.pts.length;i++){
      const a=r.pts[i-1],b=r.pts[i],dx=b.x-a.x,dy=b.y-a.y,L=dx*dx+dy*dy;
      if(L<1)continue;
      const t=Math.max(0,Math.min(1,((x-a.x)*dx+(y-a.y)*dy)/L));
      const d=Math.hypot(x-(a.x+dx*t),y-(a.y+dy*t));
      if(d<bd){bd=d;best=normAng(Math.atan2(dy,dx));}
    }
  }
  return best;
}
function prepOkPt(x,y){
  if(!canBuild(x,y))return false;
  if(isPrepared(x,y)||canPrep(x,y))return true;
  for(const [dx,dy] of [[120,0],[-120,0],[0,120],[0,-120]])if(isPrepared(x+dx,y+dy))return true;
  return false;
}
function insidePrepBlock(c,x,y){
  if(c.cx!==undefined){
    const dx=x-c.cx,dy=y-c.cy,ca=Math.cos(c.ang),sa=Math.sin(c.ang),u=dx*ca+dy*sa,v=-dx*sa+dy*ca;
    return Math.abs(u)<=c.w/2&&Math.abs(v)<=c.h/2;
  }
  if(c.cell)return x>=c.x&&x<=c.x+c.w&&y>=c.y&&y<=c.y+c.h;
  return Math.hypot(c.x-x,c.y-y)<=c.r;
}
function prepBlockAt(x,y){
  for(let i=prep.length-1;i>=0;i--)if(insidePrepBlock(prep[i],x,y))return i;
  return -1;
}
function prepBlockHasContents(c){
  const pad=60;
  let rad;
  if(c.cx!==undefined)rad=Math.hypot(c.w,c.h)/2;
  else if(c.cell)rad=Math.hypot(c.w,c.h)/2;
  else rad=c.r;
  const bx=c.cx!==undefined?c.cx:(c.cell?c.x+c.w/2:c.x),by=c.cy!==undefined?c.cy:(c.cell?c.y+c.h/2:c.y);
  const inBox=(x,y)=>Math.abs(x-bx)<=rad+pad&&Math.abs(y-by)<=rad+pad;
  for(const a of amenities)if(inBox(a.x,a.y)&&insidePrepBlock(c,a.x,a.y))return true;
  for(const m of metro)for(const q of m.pts||[])if(inBox(q.x,q.y)&&insidePrepBlock(c,q.x,q.y))return true;
  for(const r of roads)for(const q of r.pts||[])if(inBox(q.x,q.y)&&insidePrepBlock(c,q.x,q.y))return true;
  for(const k of land.keys()){
    const [i,j]=k.split(",").map(Number),x=(i+.5)*LAND_CELL,y=(j+.5)*LAND_CELL;
    if(inBox(x,y)&&insidePrepBlock(c,x,y))return true;
  }
  return false;
}
function snapPrepBox(cx,cy,w,h,ang){
  const ca=Math.cos(ang),sa=Math.sin(ang);
  const u0=cx*ca+cy*sa,v0=-cx*sa+cy*ca;
  let uMin=Math.round((u0-w/2)/60)*60,uMax=Math.round((u0+w/2)/60)*60;
  let vMin=Math.round((v0-h/2)/60)*60,vMax=Math.round((v0+h/2)/60)*60;
  if(uMax-uMin<60)uMax=uMin+60;if(vMax-vMin<60)vMax=vMin+60;
  const uc=(uMin+uMax)/2,vc=(vMin+vMax)/2;
  return {cx:uc*ca-vc*sa,cy:uc*sa+vc*ca,w:uMax-uMin,h:vMax-vMin,ang};
}
function largestValidSubrect(nx,ny,valid){
  const h=new Array(nx).fill(0);let best={area:0,i0:0,i1:0,j0:0,j1:0};
  for(let j=0;j<ny;j++){
    for(let i=0;i<nx;i++)h[i]=valid[j*nx+i]?h[i]+1:0;
    const st=[];
    for(let i=0;i<=nx;i++){
      const cur=i<nx?h[i]:0;
      while(st.length&&h[st[st.length-1]]>=cur){
        const hi=st.pop(),hh=h[hi],left=st.length?st[st.length-1]+1:0,right=i-1,area=hh*(right-left+1);
        if(area>best.area)best={area,i0:left,i1:right,j0:j-hh+1,j1:j};
      }
      st.push(i);
    }
  }
  return best;
}
function computePrepBox(bx){
  const {x0,y0,x1,y1}=bx;
  let cx,cy,w,h,click=false;
  if(!bx.moved){click=true;cx=x0;cy=y0;w=PREP_CLICK_SIZE;h=PREP_CLICK_SIZE;}
  else{
    const dx=Math.abs(x1-x0),dy=Math.abs(y1-y0);
    if(dx<60&&dy<60){click=true;cx=x0;cy=y0;w=PREP_CLICK_SIZE;h=PREP_CLICK_SIZE;}
    else{w=Math.min(PREP_BOX_MAX,Math.max(120,Math.round(dx/60)*60));h=Math.min(PREP_BOX_MAX,Math.max(120,Math.round(dy/60)*60));cx=(x0+x1)/2;cy=(y0+y1)/2;}
  }
  const roadAng=nearestAlignRoadPose(cx,cy);
  let ang=roadAng!==null?roadAng:0;
  if(Math.abs(Math.sin(ang))<0.04||Math.abs(Math.cos(ang))<0.04)ang=0;
  const sb=snapPrepBox(cx,cy,w,h,ang);
  cx=sb.cx;cy=sb.cy;w=sb.w;h=sb.h;ang=sb.ang;
  const nx=Math.max(1,Math.round(w/60)),ny=Math.max(1,Math.round(h/60));
  const ca=Math.cos(ang),sa=Math.sin(ang);
  const valid=new Array(nx*ny);let anyNew=false;
  for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){
    const u=(i+.5-nx/2)*60,v=(j+.5-ny/2)*60,px=cx+u*ca-v*sa,py=cy+u*sa+v*ca;
    if(!isPrepared(px,py))anyNew=true;
    valid[j*nx+i]=prepOkPt(px,py);
  }
  if(!anyNew)return {ok:false,click,aligned:roadAng!==null,existing:true,reason:"这里已经整好了 · 点一下这块地可画成区；要拆去「拆除」点一下",raw:{cx,cy,w,h,ang}};
  const br=largestValidSubrect(nx,ny,valid);
  if(br.area<1)return {ok:false,click,aligned:roadAng!==null,reason:"这里不能整地："+(prepWhy(cx,cy)||"水面/陡坡不可整"),raw:{cx,cy,w,h,ang}};
  let i0=br.i0,i1=br.i1,j0=br.j0,j1=br.j1;
  let clipped=(i1-i0+1<nx)||(j1-j0+1<ny);
  // 7.8 km² 预算：超出时按 60m 格自动缩小（保留在有效子块内）
  const remain=Math.max(0,7.8-prepAreaKm2());
  const c0=i1-i0+1,r0=j1-j0+1;let cw=c0,ch=r0,budgetClip=false;
  while(cw*ch*0.0036>remain+1e-9&&(cw>1||ch>1)){if(cw>=ch)cw--;else ch--;budgetClip=true;}
  if(cw<1||ch<1||cw*ch*0.0036>remain+1e-9)return {ok:false,click,aligned:roadAng!==null,reason:"城市范围已满（还剩 "+remain.toFixed(2)+" km²）",raw:{cx,cy,w,h,ang}};
  if(cw<c0||ch<r0){i0=i0+Math.floor((c0-cw)/2);j0=j0+Math.floor((r0-ch)/2);i1=i0+cw-1;j1=j0+ch-1;}
  const ww=(i1-i0+1)*60,hh=(j1-j0+1)*60;
  const uc=((i0+i1+1)/2-nx/2)*60,vc=((j0+j1+1)/2-ny/2)*60;
  const ccx=cx+uc*ca-vc*sa,ccy=cy+uc*sa+vc*ca;
  const item={cx:ccx,cy:ccy,w:ww,h:hh,ang};
  const cells=cellsRect(ccx,ccy,ww,hh,ang);
  const chk=ugbValidateOp(cells,{x:ccx,y:ccy},"prep");
  if(!chk.ok)return {ok:false,click,aligned:roadAng!==null,reason:chk.why,raw:{cx,cy,w,h,ang}};
  return {ok:true,click,aligned:roadAng!==null,clipped:clipped&&!budgetClip,budgetClip,item,cells,useCells:chk.clip||cells,areaKm2:ww*hh/1e6,remainingKm2:Math.max(0,remain-ww*hh/1e6),chk};
}
function commitPrepBoxAuto(pv){
  const item=pv.item;
  prep.push(item);recPrepAdd(item);ugbAbsorb(pv.useCells,{x:item.cx,y:item.cy});
  commitEdit("整地");saveWorld();
  const bits=["已整地 "+pv.areaKm2.toFixed(2)+" km²"];
  if(pv.click)bits.push(PREP_CLICK_SIZE+"m 标准块");
  if(pv.aligned)bits.push("已对齐道路");
  if(pv.budgetClip)bits.push("已按预算缩小");
  else if(pv.clipped)bits.push("已自动修边");
  const msg=bits.join(" · ");
  toast(msg+" · 下一步：画区/放设施（Ctrl+Z 可撤销）");showReason("整地",msg+" · 下一步：画区或放设施");
}
let prepBox=null,prepBoxLast=null,lastPrepClick=null,demolishConfirm=null;
const PREP_BOX_MAX=1200,PREP_BOX_STEP=60,PREP_CLICK_SIZE=240;
function tryAddBlock(sx,sy,half){
  const g=GRID,n=Math.max(1,Math.round(half/g));
  const add=[];
  for(let i=-n;i<n;i++)for(let j=-n;j<n;j++){
    const rx=sx+i*g,ry=sy+j*g,k=rx+","+ry;
    if(prepCells.has(k))continue;
    if(!canPrep(rx+g/2,ry+g/2))return false;
    for(const [dx,dy] of [[0,0],[g-1,0],[0,g-1],[g-1,g-1]])if(!canBuild(rx+dx,ry+dy))return false;
    add.push({x:rx,y:ry,w:g,h:g,cell:1});
  }
  if(!add.length)return true;
  if(prepAreaKm2()+add.length*g*g/1e6>7.8)return false;
  for(const c of add){prepCells.add(c.x+","+c.y);prep.push(c);}
  return true;
}
function addPrepBlock(sx,sy,r){
  let half=Math.max(GRID,Math.round(r/GRID)*GRID);
  for(;half>=GRID;half-=GRID){
    if(tryAddBlock(sx,sy,half))return half;
  }
  return 0;
}
let waterMask=null,waterW=0,waterH=0,waterDist=null;
let waterDistWorker=null;
function waterDistViaWorker(alpha,w,h){
  return new Promise((resolve,reject)=>{
    try{
      if(!waterDistWorker){
        waterDistWorker=new Worker("water-dist-worker.js");
        waterDistWorker.onmessage=(e)=>{
          const d=e.data||{};
          if(d.error){reject(new Error(d.error));return;}
          resolve({dw:d.dw,dl:d.dl});
        };
        waterDistWorker.onerror=(e)=>{reject(new Error(e.message||"worker error"));};
      }
      waterDistWorker.postMessage({mask:alpha,w,h},[alpha.buffer]);
    }catch(e){reject(e);}
  });
}
function loadWater(){
  return new Promise((resolve)=>{
    const im=new Image();
    im.onload=()=>{try{
      const c=document.createElement("canvas");c.width=im.width;c.height=im.height;
      const x=c.getContext("2d");x.drawImage(im,0,0);
      waterMask=x.getImageData(0,0,c.width,c.height).data;waterW=c.width;waterH=c.height;
      const finishDist=(dw,dl)=>{
        waterDist=dw;waterDistLand=dl;terrainClear();cache.clear();zoneOutlineWaterRev++;zoneOutlineCache=null;requestRender();
        // A-P0：水系矢量是视觉增强，不能在启动预热关键路径里抢主线程；淡入 5s 后再补
        if(BASE_ON){
          // 预烘焙底图只含地形：水岸矢量要在首帧前就位（底图模式不再等 12s）
          try{buildWaterVector();}catch(e){}
        }else{
          const vecLater=()=>{
            if(BOOT_ON&&!boot.completed){setTimeout(vecLater,120);return;}
            setTimeout(()=>{try{buildWaterVector();}catch(e){}},12000);
          };
          setTimeout(vecLater,0);
        }
        if(SAMPLE)buildSample(SAMPLE);if(qs.get("roadtest"))buildRoadtest();
        resolve({ok:true});
      };
      // A-P0：2048² 双距离场移到 Worker；主线程只拷贝 alpha，不再卡 8s
      const alpha=new Uint8Array(waterW*waterH);
      for(let i=0;i<alpha.length;i++)alpha[i]=waterMask[i*4];
      // 启动快路径：优先读离线预计算水距场（SSD/本地 HTTP，约 32MB）；缺失时回退 Worker
      const loadPreDist=async()=>{
        const [a,b]=await Promise.all([fetch(`water/${preset}-dw-q8.bin`),fetch(`water/${preset}-dl-q8.bin`)]);
        if(!a.ok||!b.ok)throw new Error("no predist");
        const [ba,bb]=await Promise.all([a.arrayBuffer(),b.arrayBuffer()]);
        const qw=new Uint8Array(ba),ql=new Uint8Array(bb);
        if(qw.length!==waterW*waterH||ql.length!==waterW*waterH)throw new Error("bad predist size");
        // Q8：距离场量化到 0.25 格（≈24m），32MB→8MB，启动读取更快
        const dw=new Float32Array(waterW*waterH),dl=new Float32Array(waterW*waterH);
        for(let i=0;i<dw.length;i++){dw[i]=qw[i]/4;dl[i]=ql[i]/4;}
        return {dw,dl};
      };
      loadPreDist().then(({dw,dl})=>finishDist(dw,dl)).catch(()=>{
        waterDistViaWorker(alpha,waterW,waterH).then(({dw,dl})=>finishDist(dw,dl)).catch(()=>{
          try{buildWaterDist();finishDist(waterDist,waterDistLand);}catch(e){resolve({ok:false,error:String(e&&e.message||e)});}
        });
      });
    }catch(e){resolve({ok:false,error:String(e&&e.message||e)});}};
    im.onerror=()=>resolve({ok:false,error:"image error"});
    im.src="water/"+preset+".png?v=2";
  });
}
// A6：预热只在当前视窗 + 1 圈邻域，不做 200km 全图
function bootDemZ(){
  return demZFor(W/cam.scale/1000);
}
async function preheatTerrainDem(timeout=5000,ring=1){
  const hw=W/2/cam.scale,hh=H/2/cam.scale,x0=cam.x-hw*1.2,x1=cam.x+hw*1.2,y0=cam.y-hh*1.2,y1=cam.y+hh*1.2;
  const a=demIdxAt(TERRAIN_DEMZ,x0,y0),b=demIdxAt(TERRAIN_DEMZ,x1,y1);
  const tx0=Math.min(a.tx,b.tx)-ring,tx1=Math.max(a.tx,b.tx)+ring,ty0=Math.min(a.ty,b.ty)-ring,ty1=Math.max(a.ty,b.ty)+ring;
  const keys=[];
  for(let ty=ty0;ty<=ty1;ty++)for(let tx=tx0;tx<=tx1;tx++){
    const k=tx+","+ty;keys.push(k);if(!terrainDem.has(k))loadTerrainDem(tx,ty);
  }
  const end=performance.now()+timeout;
  while(performance.now()<end){
    if(keys.every(k=>terrainDem.has(k)))break;
    if(!terrainDemLoading.size&&performance.now()>end-timeout+180)break;
    await sleep(60);
  }
  const missing=keys.filter(k=>!terrainDem.has(k));
  return {ok:missing.length===0,total:keys.length,loaded:keys.length-missing.length,missing};
}
async function preheatDem(z,timeout=5000,ring=1){
  // 视觉 DEM 只预热真正可见范围；邻域交给 tile 预热，减少 S3 请求数
  const hw=W/2/cam.scale,hh=H/2/cam.scale,x0=cam.x-hw,x1=cam.x+hw,y0=cam.y-hh,y1=cam.y+hh;
  const a=demIdxAt(z,x0,y0),b=demIdxAt(z,x1,y1);
  const vtx0=Math.min(a.tx,b.tx),vtx1=Math.max(a.tx,b.tx),vty0=Math.min(a.ty,b.ty),vty1=Math.max(a.ty,b.ty);
  const tx0=vtx0-ring,tx1=vtx1+ring,ty0=vty0-ring,ty1=vty1+ring;
  const keys=[],visibleKeys=new Set();
  for(let ty=ty0;ty<=ty1;ty++)for(let tx=tx0;tx<=tx1;tx++){
    const k=z+","+tx+","+ty;keys.push(k);
    if(tx>=vtx0&&tx<=vtx1&&ty>=vty0&&ty<=vty1)visibleKeys.add(k);
    if(!demCache.has(k))loadDem(z,tx,ty);
  }
  const end=performance.now()+timeout;
  while(performance.now()<end){
    if(keys.every(k=>demCache.has(k)))break;
    if(!demLoading.size&&performance.now()>end-timeout+180)break;
    await sleep(60);
  }
  const missing=keys.filter(k=>!demCache.has(k));
  let visibleMissing=missing.filter(k=>visibleKeys.has(k));
  // 视觉 DEM 没齐时，若 120m 地形因子已就绪，用 terrainDemAt 低清兜底（demAt 也会回退），
  // 保证启动不被 S3 慢请求卡死；瓦片到达后 cache/terrain 自动刷新。
  let terrainFallback=false;
  if(visibleMissing.length){
    const tm=terrainDemAt((x0+x1)/2,(y0+y1)/2);
    if(tm!==null){visibleMissing=[];terrainFallback=true;}
  }
  return {ok:visibleMissing.length===0,total:keys.length,loaded:keys.length-missing.length,missing,visibleTotal:visibleKeys.size,visibleMissing,terrainFallback,z};
}
// 预烘焙底图（世界 5km 瓦片，2048px）：base/w{tx}_{ty}.png，包含地形+水色；缺图回退动态 tile()
const baseTiles=new Map(),baseLoading=new Map(),baseMissing=new Set(),BASE_LRU=8;
// 已烘焙的世界 5km 瓦片白名单（仅这 4 张；不存在的不发请求，避免 404/console error）
const BASE_KEYS=new Set(["-1,-1","-1,0","0,-1","0,0","-1,1","0,1"]); // v203：补南侧两块（01 城市 y 至 ~5.6km），5–10km 视野不再落动态瓦片
function baseKey(tx,ty){return tx+","+ty;}
function loadBaseTile(tx,ty){
  const k=baseKey(tx,ty);
  if(!BASE_ON||!BASE_KEYS.has(k))return Promise.resolve(false);
  if(baseTiles.has(k))return Promise.resolve(true);
  if(baseMissing.has(k))return Promise.resolve(false);
  if(baseLoading.has(k))return baseLoading.get(k);
  const p=new Promise(res=>{
    const im=new Image();
    im.onload=()=>{baseTiles.set(k,im);while(baseTiles.size>BASE_LRU)baseTiles.delete(baseTiles.keys().next().value);baseLoading.delete(k);res(true);requestRender();};
    im.onerror=()=>{baseMissing.add(k);baseLoading.delete(k);res(false);};
    im.src=`${(MODERN&&!CONCEPT)?"base-modern":"base"}/w${tx}_${ty}.png`;
  });
  baseLoading.set(k,p);return p;
}
function baseTileFor(tx,ty){
  if(!BASE_ON)return null;
  const k=baseKey(tx,ty),im=baseTiles.get(k);
  if(im){baseTiles.delete(k);baseTiles.set(k,im);return im;}
  if(!baseMissing.has(k))loadBaseTile(tx,ty);
  return null;
}
async function preheatTiles(){
  const hw=W/2/cam.scale,hh=H/2/cam.scale;
  const vx0=Math.max(-20,Math.floor((cam.x-hw)/TILE)),vx1=Math.min(19,Math.floor((cam.x+hw)/TILE));
  const vy0=Math.max(-20,Math.floor((cam.y-hh)/TILE)),vy1=Math.min(19,Math.floor((cam.y+hh)/TILE));
  const res=Math.max(32,Math.min(1024,2**Math.round(Math.log2(Math.max(1,TILE*cam.scale*.5)))));
  const visible=[];for(let ty=vy0;ty<=vy1;ty++)for(let tx=vx0;tx<=vx1;tx++)visible.push([tx,ty,res]);
  // 1 层邻域：低一档分辨率预热，保证 8s 内可进入；当前视窗仍是全清
  const ringRes=Math.max(32,Math.round(res/4)); // 邻域低清预热（轻量；重档留给首次拖动生成）
  const ring=[];
  if(!BASE_ON)for(let ty=Math.max(-20,vy0-1);ty<=Math.min(19,vy1+1);ty++)for(let tx=Math.max(-20,vx0-1);tx<=Math.min(19,vx1+1);tx++){
    if(tx>=vx0&&tx<=vx1&&ty>=vy0&&ty<=vy1)continue;
    ring.push([tx,ty,ringRes]);
  }
  let baseHits=0;
  for(let i=0;i<visible.length;i++){
    const [tx,ty,r]=visible[i];
    if(BASE_ON){
      if(await loadBaseTile(tx,ty))baseHits++;
      // base 模式：当前视窗只等已烘焙底图；未烘焙的邻域不在这里临时生成（拖动时再回退动态）
    }else tile(tx,ty,r);
    bootStep("terrain","active",`准备地形 · 当前视窗 ${i+1}/${visible.length}`);
    await nextFrame();
  }
  // 邻域低清在淡入后逐瓦片补热；当前视窗已全清，不把邻域算进 8s 关键路径
  const out={ok:true,total:visible.length+ring.length,visible:visible.length,ring:ring.length,res,ringRes,ringDone:0,ringDeferred:true,baseHits};
  if(ring.length){
    const run=(async()=>{
      for(let i=0;i<ring.length;i++){
        const [tx,ty,r]=ring[i];
        if(BASE_ON){if(await loadBaseTile(tx,ty))baseHits++;}
        else tile(tx,ty,r);
        out.ringDone=i+1;await nextFrame();
      }
    })();
    // 邻域低清最多等 900ms；超时则淡入后继续补热，不把 8s 关键路径拖死
    await Promise.race([run,sleep(900)]);
    out.ringDeferred=out.ringDone<ring.length;
  }
  return out;
}
async function bootStart(){
  if(boot.started)return;boot.started=true;boot.startedAt=performance.now();
  boot.timer=setTimeout(()=>{if(!boot.completed){bootShowActions();bootWarn("预热超过 8 秒，可重试或降级进入");bootFinish(true,"预热超过 8 秒");}},8000);
  bootStep("save","done","存档已读取");
  bootStep("terrain","active","准备地形…");
  let degraded=false;
  try{
    // A6：地形/视觉 DEM/水系并行；串行 4.5s+4.5s 必然撞 8s 超时。
    bootStep("terrain","active","准备地形…");
    const tLimit=4000;
    const tBoot=performance.now();
    const tT=performance.now();const pTerr=(NODEM?Promise.resolve({ok:false,skipped:true,reason:"nodem"}):preheatTerrainDem(tLimit,0)).then(r=>({...r,_ms:performance.now()-tT}));
    const pDem=NODEM?Promise.resolve({ok:false,skipped:true}):(BASE_ON?Promise.resolve({ok:true,skipped:true,reason:'base'}):preheatDem(bootDemZ(),tLimit,0));
    const tW=performance.now();const pWat=Promise.race([loadWater(),new Promise(r=>setTimeout(()=>r({ok:false,timeout:true}),tLimit))]).then(r=>({...r,_ms:performance.now()-tW}));
    const [terr,dem,w]=await Promise.all([pTerr,pDem,pWat]);
    boot.timing={terrMs:+(terr._ms||0).toFixed(0),waterMs:+(w._ms||0).toFixed(0),bootWaitMs:+(performance.now()-tBoot).toFixed(0)};
    boot.terrain=terr;boot.dem=dem;boot.water=w;
    if(NODEM){bootWarn("调试：使用兜底地形");degraded=true;}
    if(!terr.ok&&!NODEM){bootWarn("部分地形高程未就绪，已用兜底");bootShowActions();degraded=true;}
    if(!dem.ok&&!NODEM){bootWarn("当前视窗 DEM 未就绪，已用兜底");bootShowActions();degraded=true;}
    else if(dem.terrainFallback)bootWarn("当前视窗用低清地形兜底，DEM 稍后补热");
    else if(dem.visibleMissing&&dem.visibleMissing.length===0&&dem.missing&&dem.missing.length)bootWarn("邻域 DEM 稍后补热（不影响当前视窗）");
    bootStep("terrain",terr.ok&&dem.ok?"done":"fail",terr.ok&&dem.ok?"地形/当前视窗完成":"地形降级");
    bootStep("water",w.ok?"done":"fail",w.ok?"水系完成":"水系降级");
    if(!w.ok){bootWarn("水系加载失败，已用无水遮罩降级");bootShowActions();degraded=true;}
    boot.tiles=await preheatTiles();
    bootStep("terrain",terr.ok&&dem.ok?"done":"fail",terr.ok&&dem.ok?"地形/邻域瓦片完成":"地形降级");
    bootStep("buildings","active","准备建筑…");
    await nextFrame();
    const buildings=getBuildings();buildingStats();
    bootStep("buildings","done",`建筑 ${buildings.length} 栋`);
    bootStep("frame","active","渲染首帧…");
    await nextFrame();
    let t=performance.now();render();boot.warmFrameMs=+(performance.now()-t).toFixed(1);
    await nextFrame();
    t=performance.now();render();boot.firstFrameMs=+(performance.now()-t).toFixed(1);
    if(boot.firstFrameMs>300){bootWarn("首帧超过 300ms，已继续进入");}
    bootStep("frame","done",`首帧 ${boot.firstFrameMs}ms`);
    bootFinish(degraded);
  }catch(err){
    bootWarn("预热失败："+String(err&&err.message||err));
    bootStep("frame","fail","预热失败");
    bootShowActions();
    if(!boot.completed)setTimeout(()=>bootFinish(true,"预热失败，已降级进入"),1200);
  }
}
// B5：同一张 200km 遮罩的距离场（到岸距离，单位=遮罩格）。加载时算一次，采样不随缩放重算。
function chamferField(isSource, w, h){
  const n=w*h,d=new Float32Array(n),INF=1e6,D=Math.SQRT2;
  for(let i=0;i<n;i++)d[i]=isSource(i)?0:INF;
  for(let y=0;y<h;y++){const row=y*w;for(let x=0;x<w;x++){const i=row+x;if(d[i]===0)continue;let v=d[i];
    if(x>0)v=Math.min(v,d[i-1]+1);
    if(y>0)v=Math.min(v,d[i-w]+1);
    if(x>0&&y>0)v=Math.min(v,d[i-w-1]+D);
    if(x<w-1&&y>0)v=Math.min(v,d[i-w+1]+D);
    d[i]=v;}}
  for(let y=h-1;y>=0;y--){const row=y*w;for(let x=w-1;x>=0;x--){const i=row+x;if(d[i]===0)continue;let v=d[i];
    if(x<w-1)v=Math.min(v,d[i+1]+1);
    if(y<h-1)v=Math.min(v,d[i+w]+1);
    if(x<w-1&&y<h-1)v=Math.min(v,d[i+w+1]+D);
    if(x>0&&y<h-1)v=Math.min(v,d[i+w-1]+D);
    d[i]=v;}}
  for(let i=0;i<n;i++)if(d[i]>64)d[i]=64;
  return d;
}
function buildWaterDist(){
  const w=waterW,h=waterH,n=w*h,mask=waterMask,INF=1e6,D=Math.SQRT2;
  // A-P0：合并两张距离场的扫描；去掉 4M 次 isSource 回调，冷启动少一截
  const dw=new Float32Array(n),dl=new Float32Array(n);
  for(let i=0;i<n;i++){
    if(mask[i*4]<=127){dw[i]=0;dl[i]=INF;}
    else{dw[i]=INF;dl[i]=0;}
  }
  for(let y=0;y<h;y++){
    const row=y*w;
    for(let x=0;x<w;x++){
      const i=row+x;let vw=dw[i],vl=dl[i];
      if(x>0){const aw=dw[i-1]+1,al=dl[i-1]+1;if(aw<vw)vw=aw;if(al<vl)vl=al;}
      if(y>0){const aw=dw[i-w]+1,al=dl[i-w]+1;if(aw<vw)vw=aw;if(al<vl)vl=al;}
      if(x>0&&y>0){const aw=dw[i-w-1]+D,al=dl[i-w-1]+D;if(aw<vw)vw=aw;if(al<vl)vl=al;}
      if(x<w-1&&y>0){const aw=dw[i-w+1]+D,al=dl[i-w+1]+D;if(aw<vw)vw=aw;if(al<vl)vl=al;}
      dw[i]=vw;dl[i]=vl;
    }
  }
  for(let y=h-1;y>=0;y--){
    const row=y*w;
    for(let x=w-1;x>=0;x--){
      const i=row+x;let vw=dw[i],vl=dl[i];
      if(x<w-1){const aw=dw[i+1]+1,al=dl[i+1]+1;if(aw<vw)vw=aw;if(al<vl)vl=al;}
      if(y<h-1){const aw=dw[i+w]+1,al=dl[i+w]+1;if(aw<vw)vw=aw;if(al<vl)vl=al;}
      if(x<w-1&&y<h-1){const aw=dw[i+w+1]+D,al=dl[i+w+1]+D;if(aw<vw)vw=aw;if(al<vl)vl=al;}
      if(x>0&&y<h-1){const aw=dw[i+w-1]+D,al=dl[i+w-1]+D;if(aw<vw)vw=aw;if(al<vl)vl=al;}
      dw[i]=vw;dl[i]=vl;
    }
  }
  for(let i=0;i<n;i++){if(dw[i]>64)dw[i]=64;if(dl[i]>64)dl[i]=64;}
  waterDist=dw;waterDistLand=dl;
  terrainClear();
}
function waterMaskVal(wx,wy){
  if(!waterMask)return 0;
  const u=(wx+HALF)/(2*HALF)*(waterW-1),v=(HALF-wy)/(2*HALF)*(waterH-1);
  if(u<0||v<0||u>waterW-1||v>waterH-1)return 0;
  const x0=Math.floor(u),y0=Math.floor(v),x1=Math.min(waterW-1,x0+1),y1=Math.min(waterH-1,y0+1);
  const fx=u-x0,fy=v-y0,i0=(y0*waterW+x0)*4,i1=(y0*waterW+x1)*4,i2=(y1*waterW+x0)*4,i3=(y1*waterW+x1)*4;
  const val=(waterMask[i0]*(1-fx)+waterMask[i1]*fx)*(1-fy)+(waterMask[i2]*(1-fx)+waterMask[i3]*fx)*fy;
  return val/255;
}
function waterDistAt(wx,wy){
  if(!waterDist)return 0;
  const u=(wx+HALF)/(2*HALF)*(waterW-1),v=(HALF-wy)/(2*HALF)*(waterH-1);
  if(u<0||v<0||u>waterW-1||v>waterH-1)return 0;
  const x0=Math.floor(u),y0=Math.floor(v),x1=Math.min(waterW-1,x0+1),y1=Math.min(waterH-1,y0+1);
  const fx=u-x0,fy=v-y0,i0=y0*waterW+x0,i1=y0*waterW+x1,i2=y1*waterW+x0,i3=y1*waterW+x1;
  return (waterDist[i0]*(1-fx)+waterDist[i1]*fx)*(1-fy)+(waterDist[i2]*(1-fx)+waterDist[i3]*fx)*fy;
}
// 远处 LOD：用邻域最大离岸距离判“水体本身够不够宽”，避免把宽河岸边一起淡掉
function waterDistMaxAt(wx,wy,r){
  let m=waterDistAt(wx,wy);
  if(r>0)m=Math.max(m,waterDistAt(wx+r,wy),waterDistAt(wx-r,wy),waterDistAt(wx,wy+r),waterDistAt(wx,wy-r));
  return m;
}
// 远处一像素覆盖多格遮罩：4 点超采样估覆盖率，去 1px 盐粒
function waterCoverageAt(wx,wy,half,ns){
  if(ns<=1)return waterMaskVal(wx,wy);
  const a=waterMaskVal(wx-half,wy-half),b=waterMaskVal(wx+half,wy-half),c=waterMaskVal(wx-half,wy+half),d=waterMaskVal(wx+half,wy+half);
  // 平均保抗锯齿，最大保水宽（不被河缘当半水吃掉）；细水由 wVis 按尺度淡出
  return ((a+b+c+d)/4+Math.max(a,b,c,d))/2;
}
function waterMaskAt(wx,wy){return waterMaskVal(wx,wy)*255>127;} // 与旧阈值逐位一致，行为不变
function waterAt(wx,wy,spread){
  if(!waterMask)return false;
  if(!spread)return waterMaskAt(wx,wy);
  return waterMaskAt(wx,wy)||waterMaskAt(wx+spread,wy)||waterMaskAt(wx-spread,wy)||waterMaskAt(wx,wy+spread)||waterMaskAt(wx,wy-spread);
}

// ================= 矢量水岸（B 收口 2026-12-13） =================
// 基准 ART_BIBLE target-yichang-5km.png：水=平填矢量面、1px 硬边、浅水 #A8C8D6 + 深槽 #8BB8CF。
// 从 2048² 遮罩提取等值线(marching squares)→RDP→Chaikin→世界坐标环；5/20km 矢量平填，50/200km 用栅格 LOD。
function waterVecExtract(isWaterFn){
  const Wm=waterW,Hm=waterH,PW=Wm+2,PH=Hm+2;
  const P=new Uint8Array(PW*PH);
  for(let y=0;y<Hm;y++){const src=y*Wm,row=(y+1)*PW+1;for(let x=0;x<Wm;x++)P[row+x]=isWaterFn(src+x)?1:0;}
  const HX=Wm+1,VY=Hm+1;
  const hid=(i,j)=>j*HX+i, vidOff=HX*VY, vid=(i,j)=>vidOff+j*HX+i;
  const adj=new Map();
  const link=(a,b)=>{let A=adj.get(a);if(!A)adj.set(a,A=[]);A.push(b);let B=adj.get(b);if(!B)adj.set(b,B=[]);B.push(a);};
  for(let j=0;j<VY;j++)for(let i=0;i<HX;i++){
    const tl=P[j*PW+i],tr=P[j*PW+i+1],br=P[(j+1)*PW+i+1],bl=P[(j+1)*PW+i];
    const k=tl|(tr<<1)|(br<<2)|(bl<<3);
    if(k===0||k===15)continue;
    const top=hid(i,j),right=vid(i+1,j),bottom=hid(i,j+1),left=vid(i,j);
    switch(k){
      case 1:case 14:link(top,left);break;
      case 2:case 13:link(top,right);break;
      case 3:case 12:link(left,right);break;
      case 4:case 11:link(right,bottom);break;
      case 6:case 9:link(top,bottom);break;
      case 7:case 8:link(left,bottom);break;
      case 5:link(left,bottom);link(top,right);break;
      case 10:link(top,left);link(right,bottom);break;
    }
  }
  const CW=2*HALF/Wm,CH=2*HALF/Hm;
  const posOf=id=>{
    if(id<vidOff){const j=Math.floor(id/HX),i=id-j*HX;return[-HALF+i*CW,HALF-(j-0.5)*CH];}
    const q=id-vidOff,j=Math.floor(q/HX),i=q-j*HX;return[-HALF+(i-0.5)*CW,HALF-j*CH];
  };
  const rings=[],seen=new Set();
  for(const start of adj.keys()){
    if(seen.has(start))continue;
    let prev=-1,cur=start;const pts=[];
    for(let guard=0;guard<3000000;guard++){
      const nb=adj.get(cur);if(!nb)break;
      seen.add(cur);
      const q=posOf(cur);pts.push(q[0],q[1]);
      let next=nb[0]===prev?nb[1]:nb[0];
      if(next===start)break;
      prev=cur;cur=next;
    }
    if(pts.length>=8)rings.push(pts);
    if(rings.length>40000)break;
  }
  return rings;
}
function waterVecRDP(pts,tol){
  const n=pts.length/2;if(n<=3)return pts;
  const keep=new Uint8Array(n);keep[0]=1;keep[n-1]=1;
  const stack=[[0,n-1]];
  while(stack.length){
    const [a,b]=stack.pop();
    const ax=pts[a*2],ay=pts[a*2+1],bx=pts[b*2],by=pts[b*2+1];
    let best=-1,bd=tol*tol;const dx=bx-ax,dy=by-ay,L2=dx*dx+dy*dy;
    for(let i=a+1;i<b;i++){
      const px=pts[i*2],py=pts[i*2+1];
      let t=L2?((px-ax)*dx+(py-ay)*dy)/L2:0;t=t<0?0:t>1?1:t;
      const qx=ax+dx*t,qy=ay+dy*t,d2=(px-qx)*(px-qx)+(py-qy)*(py-qy);
      if(d2>bd){bd=d2;best=i;}
    }
    if(best>0){keep[best]=1;stack.push([a,best],[best,b]);}
  }
  const out=[];for(let i=0;i<n;i++)if(keep[i])out.push(pts[i*2],pts[i*2+1]);
  return out.length>=8?out:pts;
}
function waterVecChaikin(pts,iters){
  let p=pts;
  for(let it=0;it<iters;it++){
    const n=p.length/2,out=[];
    for(let i=0;i<n;i++){const x0=p[i*2],y0=p[i*2+1],x1=p[((i+1)%n)*2],y1=p[((i+1)%n)*2+1];
      out.push(x0*.75+x1*.25,y0*.75+y1*.25,x0*.25+x1*.75,y0*.25+y1*.75);}
    p=out;
  }
  return p;
}
function waterVecPack(raw,tol,chaikin){
  const out=[];
  for(const pts of raw){
    let p=waterVecChaikin(waterVecRDP(pts,tol),chaikin);
    const n=p.length/2;if(n<4)continue;
    let x0=1e18,y0=1e18,x1=-1e18,y1=-1e18,area=0;
    for(let i=0;i<n;i++){const x=p[i*2],y=p[i*2+1];if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;
      const j=(i+1)%n;area+=x*p[j*2+1]-p[j*2]*y;}
    if(Math.abs(area/2)<20000)continue;
    out.push({pts:Float32Array.from(p),bbox:[x0,y0,x1,y1]});
  }
  return out;
}
function buildWaterVector(){
  if(!waterMask||waterW<8)return;
  const t0=performance.now();
  const water=waterVecExtract(i=>waterMask[i*4]>127);
  const shallow=waterVecPack(water,WATER_VEC_TOL,3); // 基准图：大水面单色；Chaikin×3 去多边形折角
  waterVec=shallow;waterVecDeep=null;waterVecRings=shallow.length;
  cache.clear();requestRender();
  window.__bcityWaterVec={rings:waterVecRings,shallow:shallow.length,ms:+(performance.now()-t0).toFixed(1)};
}
function drawWaterVecRings(rings,color){
  const hw=W/2/cam.scale,hh=H/2/cam.scale,x0=cam.x-hw,x1=cam.x+hw,y0=cam.y-hh,y1=cam.y+hh;
  ctx.beginPath();let any=false;
  for(const r of rings){const b=r.bbox;if(b[2]<x0||b[0]>x1||b[3]<y0||b[1]>y1)continue;
    const p=r.pts,n=p.length/2;ctx.moveTo(p[0],p[1]);
    for(let i=1;i<n;i++)ctx.lineTo(p[i*2],p[i*2+1]);ctx.closePath();any=true;}
  if(!any)return false;
  ctx.fillStyle=color;ctx.fill('evenodd');return true;
}
function drawWaterRipples(){
  if(!MODERN||!waterMask||lowQ||cam.scale<0.2)return;
  const hw=W/2/cam.scale,hh=H/2/cam.scale,x0=cam.x-hw,x1=cam.x+hw,y0=cam.y-hh,y1=cam.y+hh;
  ctx.save();ctx.strokeStyle="rgba(255,255,255,.42)";ctx.lineCap="round";ctx.lineWidth=cam.scale>=.5?1.6:1.2;
  let n=0;
  for(let gy=Math.ceil(y0/260)*260;gy<=y1&&n<90;gy+=260)for(let gx=Math.ceil(x0/260)*260;gx<=x1&&n<90;gx+=260){
    const h=bHash(Math.round(gx/10)+"|w"+Math.round(gy/10));if((h%5)!==0)continue;
    if(!waterAt(gx,gy)||waterDistAt(gx,gy)<4)continue;
    const p=w2s(gx+((h>>>4)%60)-30,gy+((h>>>9)%60)-30);const L=cam.scale>=.5?9:6;
    ctx.beginPath();ctx.moveTo(p.x-L,p.y);ctx.quadraticCurveTo(p.x-L*.4,p.y-2.2,p.x,p.y);ctx.quadraticCurveTo(p.x+L*.4,p.y+2.2,p.x+L,p.y);ctx.stroke();
    ctx.beginPath();ctx.moveTo(p.x-L*.5,p.y+5);ctx.quadraticCurveTo(p.x,p.y+3,p.x+L*.6,p.y+5);ctx.stroke();
    n++;
  }
  ctx.restore();
}
function drawWaterVector(){
  if(!waterVec||cam.scale<WATER_VEC_MIN_SCALE)return;
  ctx.save();
  ctx.translate(W/2,H/2);ctx.scale(cam.scale,cam.scale);ctx.translate(-cam.x,-cam.y);
  const hw=W/2/cam.scale,hh=H/2/cam.scale,x0=cam.x-hw,x1=cam.x+hw,y0=cam.y-hh,y1=cam.y+hh;
  ctx.beginPath();let any=false;
  for(const r of waterVec){const b=r.bbox;if(b[2]<x0||b[0]>x1||b[3]<y0||b[1]>y1)continue;
    const p=r.pts,n=p.length/2;ctx.moveTo(p[0],p[1]);
    for(let i=1;i<n;i++)ctx.lineTo(p[i*2],p[i*2+1]);ctx.closePath();any=true;}
  if(any){
    // 基准图文法：水岸外侧 ~2px 米色岸线（base），再填水；内侧叠一圈浅水带（M3.1 水色收口）
    ctx.strokeStyle=CONCEPT?'rgb(246,243,233)':(MODERN?'rgb(246,243,233)':'rgb(247,240,220)');ctx.lineWidth=4/cam.scale;ctx.lineJoin='round';
    ctx.stroke();
    ctx.fillStyle=CONCEPT?'rgb(155,190,206)':(MODERN?'rgb(142,212,239)':'rgb(168,200,214)');ctx.fill('evenodd');
    // 浅水带：裁到水面内，沿边界描 14px 浅色；5km/2km 可见，远缩放自动变细
    ctx.save();ctx.clip('evenodd');
    ctx.strokeStyle=CONCEPT?'rgba(200,218,225,.35)':(MODERN?'rgba(198,234,246,.82)':'rgba(198,224,231,.72)');ctx.lineWidth=Math.max(3,Math.min(16,14*Math.max(.5,cam.scale/.32)))/cam.scale;ctx.lineJoin='round';
    ctx.stroke();ctx.restore();
  }
  ctx.restore();
}

// ================= B8 地形影响层（只读） =================
// 设计：docs/TERRAIN_RULES.md；数据源 = DEM + B5 水系遮罩距离场；120m 因子网格缓存。
function waterDistLandAt(wx,wy){
  if(!waterDistLand)return 0;
  const u=(wx+HALF)/(2*HALF)*(waterW-1),v=(HALF-wy)/(2*HALF)*(waterH-1);
  if(u<0||v<0||u>waterW-1||v>waterH-1)return 0;
  const x0=Math.floor(u),y0=Math.floor(v),x1=Math.min(waterW-1,x0+1),y1=Math.min(waterH-1,y0+1);
  const fx=u-x0,fy=v-y0,i0=y0*waterW+x0,i1=y0*waterW+x1,i2=y1*waterW+x0,i3=y1*waterW+x1;
  return (waterDistLand[i0]*(1-fx)+waterDistLand[i1]*fx)*(1-fy)+(waterDistLand[i2]*(1-fx)+waterDistLand[i3]*fx)*fy;
}
function waterDistMeters(wx,wy){
  if(!waterMask)return 0;
  return (waterMaskVal(wx,wy)>0.5 ? waterDistAt(wx,wy) : waterDistLandAt(wx,wy)) * WATER_CELL_M;
}
function terrainClear(){terrainCache.clear();terrainVer++;_tIx=1e9;}
function terrainInvalidateBox(z,tx,ty){
  const b=demTileBox(z,tx,ty);
  for(const k of [...terrainCache.keys()]){
    const p=k.split(","),ix=+p[0],iy=+p[1];
    const cx=-HALF+(ix+.5)*TERRAIN_CELL,cy=-HALF+(iy+.5)*TERRAIN_CELL;
    if(cx>=b.x0&&cx<=b.x1&&cy>=b.y0&&cy<=b.y1)terrainCache.delete(k);
  }
  _tIx=1e9;
}
function loadTerrainDem(tx,ty){
  const key=tx+","+ty;
  if(terrainDem.has(key)||terrainDemLoading.has(key))return;
  terrainDemLoading.add(key);
  const im=new Image();im.crossOrigin="anonymous";
  im.onload=()=>{try{
    const c=document.createElement("canvas");c.width=c.height=256;const x=c.getContext("2d");x.drawImage(im,0,0);
    const d=x.getImageData(0,0,256,256).data,out=new Float32Array(128*128);
    for(let j=0;j<128;j++)for(let i=0;i<128;i++){
      let sum=0;
      for(let bb=0;bb<2;bb++)for(let aa=0;aa<2;aa++){
        const k=((j*2+bb)*256+(i*2+aa))*4;
        sum+=d[k]*256+d[k+1]+d[k+2]/256-32768;
      }
      out[j*128+i]=sum/4;
    }
    terrainDem.set(key,out);
    if(terrainDem.size>TERRAIN_DEM_MAX)terrainDem.delete(terrainDem.keys().next().value);
    terrainInvalidateBox(TERRAIN_DEMZ,tx,ty);requestRender();
  }catch(e){} terrainDemLoading.delete(key);};
  im.onerror=()=>terrainDemLoading.delete(key);
  im.src=`https://elevation-tiles-prod.s3.amazonaws.com/terrarium/${TERRAIN_DEMZ}/${tx}/${ty}.png`;
}
// 固定 z11 高程（降采样到 128²，一像素≈132m）；未到位返回 null 并在后台加载
function terrainDemAt(wx,wy){
  const d=demIdxAt(TERRAIN_DEMZ,wx,wy),key=d.tx+","+d.ty,data=terrainDem.get(key);
  if(!data){loadTerrainDem(d.tx,d.ty);return null;}
  const u=d.fx/2,v=d.fy/2;
  const x0=Math.min(126,Math.floor(u)),y0=Math.min(126,Math.floor(v));
  const fx=u-x0,fy=v-y0,i0=y0*128+x0,i1=i0+1,i2=i0+128,i3=i2+1;
  return (data[i0]*(1-fx)+data[i1]*fx)*(1-fy)+(data[i2]*(1-fx)+data[i3]*fx)*fy;
}
function terrainCompute(cx,cy){
  const elev=terrainDemAt(cx,cy);
  let slope=null;
  if(elev!==null){
    const ex=terrainDemAt(cx+TERRAIN_CELL,cy),wxv=terrainDemAt(cx-TERRAIN_CELL,cy),ny=terrainDemAt(cx,cy+TERRAIN_CELL),sy=terrainDemAt(cx,cy-TERRAIN_CELL);
    if(ex!==null&&wxv!==null&&ny!==null&&sy!==null){
      slope=Math.hypot((ex-wxv)/(2*TERRAIN_CELL),(ny-sy)/(2*TERRAIN_CELL));
    }
  }
  const isWater=waterAt(cx,cy);
  const wd=waterDistMeters(cx,cy);
  const elevKnown=elev!==null;
  const elevR=elevKnown?elev:0;
  // 洪泛：低洼 + 近水；无 DEM 时不臆测（记 0）
  const low=Math.max(0,Math.min(1,(elevR-5)/45));
  const near=Math.max(0,Math.min(1,wd/600));
  const floodRisk=elevKnown?+((1-low)*(1-near)).toFixed(3):0;
  const buildable=!!(elevKnown&&!isWater&&elev>=1&&elev<=TERRAIN_ELEV_MAX&&slope!==null&&slope<=TERRAIN_SLOPE_MAX);
  // 景观：水岸(0–500m) 或 山脊(坡陡)；两者取高
  const waterScenic=Math.max(0,1-wd/500);
  const ridge=slope===null?0:Math.max(0,Math.min(1,(slope-0.15)/0.25));
  const scenic=+Math.max(waterScenic,ridge*0.9).toFixed(3);
  return {elev,slope,waterDist:+wd.toFixed(1),floodRisk,buildable,scenic};
}
function terrainAt(x,y){
  const ix=Math.floor((x+HALF)/TERRAIN_CELL),iy=Math.floor((y+HALF)/TERRAIN_CELL);
  if(ix===_tIx&&iy===_tIy&&_tV===terrainVer)return _tVal;
  const k=ix+","+iy,hit=terrainCache.get(k);
  if(hit&&hit.v===terrainVer){_tIx=ix;_tIy=iy;_tV=terrainVer;_tVal=hit.t;return hit.t;}
  const cx=-HALF+(ix+.5)*TERRAIN_CELL,cy=-HALF+(iy+.5)*TERRAIN_CELL;
  const t=terrainCompute(cx,cy);
  if(terrainCache.size>=TERRAIN_CACHE_MAX)terrainCache.delete(terrainCache.keys().next().value);
  terrainCache.set(k,{v:terrainVer,t});
  _tIx=ix;_tIy=iy;_tV=terrainVer;_tVal=t;
  return t;
}
// 软约束（给 C9 密度 / D2 地价 / D6 生长用；MVP 系数，可在 TERRAIN_RULES.md 校准）
function terrainBias(x,y){
  const t=terrainAt(x,y);
  if(t.elev===null)return {density:0,prepCost:9,roadFriction:9,landValue:0,flood:0,scenic:t.scenic};
  const s=t.slope===null?0:t.slope;
  const density=Math.max(.15,1-2.6*s-.55*t.floodRisk);
  const prepCost=1+Math.min(4,s*14);
  const roadFriction=1+Math.min(3,s*10);
  const landValue=Math.max(0,(1-.75*t.floodRisk)*(1-.6*s)+.35*t.scenic);
  return {density:+density.toFixed(3),prepCost:+prepCost.toFixed(2),roadFriction:+roadFriction.toFixed(2),landValue:+landValue.toFixed(3),flood:t.floodRisk,scenic:t.scenic};
}
function syncTerrainBtn(){
  const tb=document.getElementById("terrainLayerBtn");if(!tb)return;
  tb.textContent=terrainLayer?TERRAIN_LAYER_NAME[terrainLayer]:"地形";
  tb.classList.toggle("on",!!terrainLayer);
  tb.title="地形图层："+(terrainLayer?TERRAIN_LAYER_NAME[terrainLayer]:"关")+"（真实高程 DEM；点击或按 T 切下一层）";
}
function cycleTerrainLayer(){
  const i=TERRAIN_LAYERS.indexOf(terrainLayer);
  const n=i<0?0:(i+1)%(TERRAIN_LAYERS.length+1);
  terrainLayer=n>=TERRAIN_LAYERS.length?"":TERRAIN_LAYERS[n];
  syncTerrainBtn();
  toast("地形图层："+(terrainLayer?TERRAIN_LAYER_NAME[terrainLayer]+"（再按 T 切下一层）":"关"));
  try{updateLayerUI(simState&&simState.source==="sim"?simState:null);}catch(e){}
  requestRender();
}
{const tb=document.getElementById("terrainLayerBtn");if(tb)tb.onclick=()=>cycleTerrainLayer();syncTerrainBtn();}
let terrOverlay=null;
// v221：地形图层改用与底图同源的 z13 真实 DEM（约 16m/像素，远景自动模糊），不再用 132m 的规则降采样 → 山脊/沟谷不再糊成大片色块
function terrainViewBlur(){const view=W/Math.max(cam.scale,1e-6);return view>16000?64:view>9000?32:view>6000?16:0;}
function terrainVisualElev(wx,wy){
  if(NODEM)return null;
  const b=terrainViewBlur();
  if(b){const v=demBlurAt(wx,wy,b);if(v!==null)return v;}
  return demAt(wx,wy);
}
function terrainVisualSlope(wx,wy){
  const e=terrainVisualElev(wx,wy);if(e===null)return null;
  const d=60;
  const ex=terrainVisualElev(wx+d,wy),wxv=terrainVisualElev(wx-d,wy),ny=terrainVisualElev(wx,wy+d),sy=terrainVisualElev(wx,wy-d);
  if(ex===null||wxv===null||ny===null||sy===null)return null;
  return Math.hypot((ex-wxv)/(2*d),(ny-sy)/(2*d));
}
function terrainVisualFlood(ev,wd){
  if(ev===null)return 0;
  const low=Math.max(0,Math.min(1,(ev-5)/45)),near=Math.max(0,Math.min(1,wd/600));
  return (1-low)*(1-near);
}
// 图层是“视觉 LOD”：用同一份 z11 DEM/水遮罩的连续采样，平滑可读；数据层 terrainAt 仍是 120m 网格
let terrImg=null,terrElevGrid=null; // v224：复用 overlay 的 ImageData/高程网格（terrOverlay 在原声明处）
function renderTerrainLayer(){
  // v224（审查 Q14）：复用 ImageData + 高程/晕渲共用一张 320×180 高程网格（每 px 1 次视觉 DEM 采样，替代 elev 的 5 次/px）。
  if(!terrainLayer||!waterMask)return;
  const OW=320,OH=180;
  if(!terrOverlay){terrOverlay=document.createElement("canvas");terrOverlay.width=OW;terrOverlay.height=OH;}
  const c2=terrOverlay.getContext("2d");
  if(!terrImg)terrImg=c2.createImageData(OW,OH);
  const img=terrImg;
  const hw=W/2/cam.scale,hh=H/2/cam.scale;
  const x0=cam.x-hw,y0=cam.y-hh,sx=(2*hw)/OW,sy=(2*hh)/OH;
  const gridLayer=(terrainLayer==="elev"||terrainLayer==="contour"||terrainLayer==="shade");
  if(gridLayer){
    if(!terrElevGrid)terrElevGrid=new Float32Array(OW*OH);
    for(let py=0;py<OH;py++)for(let px=0;px<OW;px++){
      const e=terrainVisualElev(x0+(px+.5)*sx,y0+(py+.5)*sy);
      terrElevGrid[py*OW+px]=e===null?NaN:e;
    }
  }
  const stepPx=Math.max(1,Math.round(60/sx)),stepPy=Math.max(1,Math.round(60/sy));
  const gAt=(px,py)=>terrElevGrid[Math.max(0,Math.min(OH-1,py))*OW+Math.max(0,Math.min(OW-1,px))];
  for(let py=0;py<OH;py++)for(let px=0;px<OW;px++){
    const wx=x0+(px+.5)*sx,wy=y0+(py+.5)*sy;
    let r=0,g=0,b=0,a=0;
    if(terrainLayer==="elev"||terrainLayer==="contour"){
      const e=terrElevGrid[py*OW+px];
      if(Number.isFinite(e)){
        if(waterAt(wx,wy)){r=127;g=175;b=196;a=212;}
        else{
          if(e<30){r=243;g=236;b=208;}
          else if(e<80){r=230;g=227;b=192;}
          else if(e<160){r=207;g=224;b=168;}
          else if(e<280){r=179;g=205;b=139;}
          else if(e<450){r=147;g=181;b=115;}
          else if(e<700){r=122;g=154;b=95;}
          else {r=102;g=128;b=79;}
          a=228;
          if(terrainLayer==="elev"){
            // 真实坡向晕渲（西北光）：用网格邻格差分（≈60m 步长），不再每 px 重采 4 次 DEM
            const ex=gAt(px+stepPx,py),wxv=gAt(px-stepPx,py),ny=gAt(px,py+stepPy),syv=gAt(px,py-stepPy);
            if(Number.isFinite(ex)&&Number.isFinite(wxv)&&Number.isFinite(ny)&&Number.isFinite(syv)){
              const gx=(ex-wxv)/(2*sx*stepPx),gy=(ny-syv)/(2*sy*stepPy);
              const sh=Math.max(.78,Math.min(1.16,.96+1.9*(-gx-gy)));
              r=Math.min(255,r*sh)|0;g=Math.min(255,g*sh)|0;b=Math.min(255,b*sh)|0;
            }
          }
        }
      }
    }else if(terrainLayer==="slope"){
      const s2=terrainVisualSlope(wx,wy);
      if(s2!==null&&!waterAt(wx,wy)){ if(s2<=.02){r=246;g=242;b=228;a=150;} else if(s2<=.08){r=246;g=226;b=160;a=200;} else if(s2<=.20){r=239;g=191;b=106;a=210;} else if(s2<=.35){r=229;g=154;b=82;a=215;} else if(s2<=.50){r=208;g=111;b=74;a=222;} else {r=168;g=79;b=58;a=232;} }
    }else if(terrainLayer==="water"){
      const d=waterDistMeters(wx,wy);
      if(waterAt(wx,wy)){r=127;g=175;b=196;a=200;}
      else if(d<120){r=127;g=175;b=196;a=200;}
      else if(d<360){r=168;g=200;b=214;a=190;}
      else if(d<800){r=214;g=230;b=236;a=150;}
      else if(d<1500){r=238;g=245;b=247;a=110;}
    }else if(terrainLayer==="flood"){
      const f=terrainVisualFlood(terrainVisualElev(wx,wy),waterDistMeters(wx,wy));
      if(f>.15){ if(f<.35){r=246;g=226;b=150;a=180;} else if(f<.55){r=240;g=185;b=100;a=200;} else if(f<.75){r=224;g=126;b=80;a=210;} else {r=190;g=80;b=62;a=225;} }
    }else if(terrainLayer==="shade"){
      const e=terrElevGrid[py*OW+px];
      if(Number.isFinite(e)&&!waterAt(wx,wy)){
        const ex=gAt(px+stepPx,py),wxv=gAt(px-stepPx,py),ny=gAt(px,py+stepPy),syv=gAt(px,py-stepPy);
        if(Number.isFinite(ex)&&Number.isFinite(wxv)&&Number.isFinite(ny)&&Number.isFinite(syv)){
          const gx=(ex-wxv)/(2*sx*stepPx),gy=(ny-syv)/(2*sy*stepPy);
          const sh=Math.max(.18,Math.min(.95,.52+2.4*(-gx-gy)));
          r=(sh*255)|0;g=(sh*250)|0;b=(sh*236)|0;a=205;
        }
      }
    }
    const i=(py*OW+px)*4;img.data[i]=r;img.data[i+1]=g;img.data[i+2]=b;img.data[i+3]=a;
  }
  if(terrainLayer==="contour"){
    for(let py=0;py<OH;py++)for(let px=0;px<OW;px++){
      const e=terrElevGrid[py*OW+px];if(!isFinite(e))continue;
      const L=px>0?terrElevGrid[py*OW+px-1]:e,U=py>0?terrElevGrid[(py-1)*OW+px]:e;
      const band=Math.floor(e/50);
      if((isFinite(L)&&Math.floor(L/50)!==band)||(isFinite(U)&&Math.floor(U/50)!==band)){
        const i=(py*OW+px)*4;img.data[i]=124;img.data[i+1]=111;img.data[i+2]=94;img.data[i+3]=150;
      }
    }
  }
  c2.putImageData(img,0,0);
  ctx.save();ctx.globalAlpha=terrainLayer==="shade"?.9:.85;ctx.imageSmoothingEnabled=true;
  ctx.drawImage(terrOverlay,0,0,W,H);ctx.restore();
}
window.__bcityTerrain={
  at:(x,y)=>terrainAt(x,y),
  water:(x,y)=>!!waterAt(x,y),
  bias:(x,y)=>terrainBias(x,y),
  layers:TERRAIN_LAYERS.slice(),
  layer:()=>terrainLayer,
  visualElev:(x,y)=>terrainVisualElev(x,y),
  ruleElev:(x,y)=>terrainDemAt(x,y),
  viewBlur:()=>terrainViewBlur(),
  setLayer:(n)=>{if(n===""||TERRAIN_LAYERS.includes(n)){terrainLayer=n||"";syncTerrainBtn();try{updateLayerUI(simState&&simState.source==="sim"?simState:null);}catch(e){}requestRender();return true;}return false;},
  version:()=>terrainVer,
  probe:(pts)=>pts.map(p=>{const t=terrainAt(p.x,p.y);return{x:p.x,y:p.y,elev:t.elev,slope:t.slope,waterDist:t.waterDist,floodRisk:t.floodRisk,buildable:t.buildable,scenic:t.scenic,bias:terrainBias(p.x,p.y)};}),
  canPrep:(x,y)=>canPrep(x,y),
  canBuild:(x,y)=>canBuild(x,y),
  canRoad:(x,y)=>canRoad(x,y),
  roadSegment:(ax,ay,bx,by)=>roadSegmentOk({x:ax,y:ay},{x:bx,y:by})
};

function toast(m){const t=document.getElementById("toast");if(!t)return;t.textContent=m;t.classList.add("on");clearTimeout(toast._);toast._=setTimeout(()=>t.classList.remove("on"),1800);}
function applyCanvasSize(){
  const dpr=DPR; // 拖动/缩放不再降 canvas 分辨率：避免每次起停重分配画布与整屏变糊
  cv.width=Math.round(W*dpr);cv.height=Math.round(H*dpr);
  cv.style.width=W+"px";cv.style.height=H+"px";
  ctx.setTransform(dpr,0,0,dpr,0,0);
  if(pv){pv.width=Math.round(W*dpr);pv.height=Math.round(H*dpr);pv.style.width=W+"px";pv.style.height=H+"px";pctx.setTransform(dpr,0,0,dpr,0,0);}
}
function setLowQuality(on){
  if(lowQ===on)return;
  lowQ=on;applyCanvasSize();requestRender();
}
let lowQTimer=0;
function lowQKick(ms=260){
  clearTimeout(lowQTimer);
  if(!lowQ)setLowQuality(true);
  lowQTimer=setTimeout(()=>{ if(!panning&&!drawing)setLowQuality(false); },ms);
}
function resize(){
  if(typeof closeCtxBubbles==="function")closeCtxBubbles();
  DPR=Math.min(devicePixelRatio||1,2);W=innerWidth;H=innerHeight;
  minScale=W/(2*HALF)*.995; // v203：全预设放开到 200km 世界（原 v195 为防预烘焙底图外糊边把江汇镜头限制在 10km）
  if(cam.scale<minScale)cam.scale=minScale;
  applyCanvasSize();requestRender();
}
function perfSample(ms,ts){
  PERF.last=ms;
  PERF.avg=PERF.avg?PERF.avg*.9+ms*.1:ms;
  if(ms>34)PERF.slow++;
  if(PERF.lastT){
    const dt=ts-PERF.lastT;
    if(dt>250){PERF.fps=0;PERF.lastT=ts;return;} // 空闲间隔不算帧率（按需渲染）
    if(dt>0)PERF.fps=PERF.fps?PERF.fps*.9+1000/dt*.1:1000/dt;
  }
  PERF.lastT=ts;
}
function endPan(){
  panning=false;
  setLowQuality(false);
  if(tool==="cursor")cv.style.cursor="grab";
}
addEventListener("resize",resize);
function hash(x,y){let n=Math.imul(x,374761393)+Math.imul(y,668265263);n=Math.imul(n^(n>>>13),1274126177);return ((n^(n>>>16))>>>0)/4294967296;}
function sm(t){return t*t*(3-2*t);}
function vn(x,y){const xi=Math.floor(x),yi=Math.floor(y),tx=sm(x-xi),ty=sm(y-yi);const a=hash(xi,yi),b=hash(xi+1,yi),c=hash(xi,yi+1),d=hash(xi+1,yi+1);return (a*(1-tx)+b*tx)*(1-ty)+(c*(1-tx)+d*tx)*ty;}
function fbm(x,y,o=4){let a=.5,f=1,s=0,n=0;for(let i=0;i<o;i++){s+=a*vn(x*f,y*f);n+=a;a*=.5;f*=2;}return s/n;}
function sample(wx,wy){
  const ox=OFFSET[preset]||0;
  const wx0=wx+ox,wy0=wy+ox*.37;
  const warpX=wx0+1800*(fbm(wx0/7000+4.2,wy0/7000+1.7,3)-.5);
  const warpY=wy0+1800*(fbm(wx0/7000+7.7,wy0/7000+8.1,3)-.5);
  const nx=warpX/10500,ny=warpY/10500;
  let h=.30+.18*fbm(nx,ny,5)+.12*fbm(nx*4.2+2,ny*4.2+6,4)+.08*fbm(nx*13+9,ny*13+3,3);
  const r1=1-Math.abs(2*fbm(nx*2.1+3.1,ny*2.1+7.7,5)-1);
  const r2=1-Math.abs(2*fbm(nx*6.3+8.2,ny*6.3+1.4,4)-1);
  h+=.34*Math.pow(r1,3)+.10*Math.pow(r2,5);
  const riverY=Math.sin(wx0/7200*Math.PI*2)*1350+Math.sin(wx0/2300)*280+Math.sin(wx0/840)*90;
  const d=Math.abs(wy0-riverY);
  const width=220+120*fbm(wx0/4200+2,wy0/4200,2);
  if(d<width)return{h:.05,water:true,sand:false,mountain:false,forest:false};
  if(d<width+180)return{h:.16,water:false,sand:true,mountain:false,forest:false};
  const lake=fbm(nx*2.5+11,ny*2.5+5,3);
  if(lake<.20&&h<.56)return{h:.09,water:true,sand:false,mountain:false,forest:false};
  if(h>.64)return{h,water:false,sand:false,mountain:true,forest:false};
  const forest=fbm(nx*5.5+7,ny*5.5+3,4)>.59 && h<.60;
  return{h,water:false,sand:false,mountain:false,forest};
}
const cache=new Map(),CACHE_MAX=3600,CACHE_BYTES_MAX=384*1024*1024; // 瓦片画布缓存：数量+字节双上限（384MB），避免长探索涨到 GB
function trimTileCache(){let n=0;for(const c of cache.values())n+=c.width*c.height*4;while(cache.size>1&&(cache.size>CACHE_MAX||n>CACHE_BYTES_MAX)){const k=cache.keys().next().value,c=cache.get(k);n-=c.width*c.height*4;cache.delete(k);}}
function presetTile(res){
  const key="preset,"+res;if(cache.has(key))return cache.get(key);
  const c=document.createElement("canvas");c.width=c.height=res;const x=c.getContext("2d");
  if(presetImg)x.drawImage(presetImg,0,0,res,res);
  x.globalCompositeOperation="destination-in";
  const g=x.createRadialGradient(res/2,res/2,res*.26,res/2,res/2,res*.50);
  g.addColorStop(0,"rgba(255,255,255,1)");g.addColorStop(.52,"rgba(255,255,255,.90)");g.addColorStop(1,"rgba(255,255,255,0)");
  x.fillStyle=g;x.fillRect(0,0,res,res);
  cache.set(key,c);return c;
}
function tile(tx,ty,res){
  const wMin=Math.min(1.6,1.25/(cam.scale*WATER_CELL_M)); // 屏幕≈2.5px 以下的水按尺度淡出
  const useVec=(!!waterVec||BAKE_LAND)&&cam.scale>=WATER_VEC_MIN_SCALE; // 5km/20km：水交给矢量层，瓦片只画陆地
  const key=tx+","+ty+","+res+","+demZ+",w"+Math.round(wMin*20)+",v"+(useVec?1:0);if(cache.has(key))return cache.get(key);
  const c=document.createElement("canvas");c.width=c.height=res;const x=c.getContext("2d"),id=x.createImageData(res,res);
  const step=demStep(),ns=res<=128?2:1,wHalf=TILE/res*.5;
  for(let py=0;py<res;py++)for(let px=0;px<res;px++){
    const wx=tx*TILE+(px+.5)/res*TILE,wy=ty*TILE+(py+.5)/res*TILE;
    let col;const blur=res<=32?64:res<=64?32:res<=128?16:0;
    // B 水岸收口：5km/20km 水由矢量层画（硬边），瓦片只画陆地 → 不扰动、不混合岸
    const wv=useVec?0:waterCoverageAt(wx,wy,wHalf,ns);
    const wd=wv>0.02?waterDistAt(wx,wy):0;
    const wdMax=wMin>0.3?waterDistMaxAt(wx,wy,wMin*WATER_CELL_M):wd; // 远景看邻域，宽河岸不淡
    const wVis=wv>0.02?smoothstep(wMin,wMin+0.45,wdMax):0; // 细水按尺度淡出，不画 1px 盐粒
    // A5：浅水→主水连续过渡（目标图里没有硬色带）
    let wcR=WATER_MAIN_MAP[0],wcG=WATER_MAIN_MAP[1],wcB=WATER_MAIN_MAP[2];
    if(wv>0.02){
      // A5 5km 用单一主水色（浅水带会把岸线糊成 40px 光晕）；远景保留两档
      const tw=cam.scale>=0.10?1:smoothstep(0.35,2.0,wd);
      wcR=Math.round(WATER_SHALLOW_MAP[0]+(WATER_MAIN_MAP[0]-WATER_SHALLOW_MAP[0])*tw);
      wcG=Math.round(WATER_SHALLOW_MAP[1]+(WATER_MAIN_MAP[1]-WATER_SHALLOW_MAP[1])*tw);
      wcB=Math.round(WATER_SHALLOW_MAP[2]+(WATER_MAIN_MAP[2]-WATER_SHALLOW_MAP[2])*tw);
    }
    if(wv>0.985&&wVis>0.985){
      // 水面：不依赖 DEM，数据层直达
      col=[wcR,wcG,wcB];
    }else{
      let elev=NODEM?null:(blur?demBlurAt(wx,wy,blur):null);
      if(elev===null&&!NODEM)elev=demAt(wx,wy);
      if(elev!==null){
        // 高分辨率不再额外采样 ±step 算坡向：每像素 3 次 DEM → 1 次，瓦片生成约 3× 快；坡向只在低清/模糊档保留
        let slope=0;
        if(blur){
          const ex=demBlurAt(wx+step,wy,blur)??demAt(wx+step,wy);
          const ey=demBlurAt(wx,wy+step,blur)??demAt(wx,wy+step);
          slope=(ex!==null?Math.abs(ex-elev):0)+(ey!==null?Math.abs(ey-elev):0);
        }
        // A5：低对比地形，避免 5km 出现 7 级色带大色块；段数减少、色差压到纸色附近
        const terrPal=MODERN?MAP_TERRAIN_MODERN:MAP_TERRAIN;
        let ci=0;while(ci<terrPal.length-1&&elev>=terrPal[ci][0])ci++;
        col=terrPal[ci][1];
        // 只在极陡处压 3%，不做二值山影/斑块
        if(slope>step*3&&elev>200)col=[col[0]*.97|0,col[1]*.97|0,col[2]*.97|0];
      }else{
        // DEM 未到位：中性兜底，只做浅色起伏，不画假河/假湖/假林地。
        // 起伏用独立噪声，不复用 sample() 的假河/假湖分支（sample() 只供 canBuild/canRoad 判定）。
        const ox=OFFSET[preset]||0,fu=wx+ox,fv=wy+ox*.37;
        let f=.62*vn(fu/14000+3.3,fv/14000+6.1)+.38*vn(fu/5200+11.4,fv/5200+5.2);
        if(!blur)f=.30*f+.70*vn(fu/2200+4.7,fv/2200+8.3); // 近景加细节；远景只留大尺度，避免 200km 整屏发花
        const g=Math.round(241-46*Math.max(0,Math.min(1,(f-.02)/.84)));
        col=[g+4,g+3,g-6];
      }
      // 岸线：覆盖率平滑（去 30px 台阶）+ 尺度 LOD（细水淡出），不新增河道
      if(wv>0.02&&wVis>0){
        // 近景软过渡去台阶；远景收窄窗口，保主江实宽（远处台阶已 <2px）
        const aa=ns>1?0.06:0.04; // A5：软过渡但保持岸线清晰，不糊成雾
        const a=smoothstep(0.5-aa,0.5+aa,wv)*wVis;
        if(a>0.002){
          col=[Math.round(col[0]+(wcR-col[0])*a),Math.round(col[1]+(wcG-col[1])*a),Math.round(col[2]+(wcB-col[2])*a)];
        }
      }
    }
    const i=(py*res+px)*4;id.data[i]=col[0];id.data[i+1]=col[1];id.data[i+2]=col[2];id.data[i+3]=255;
  }
  x.putImageData(id,0,0);
  cache.set(key,c);
  trimTileCache();
  return c;
}
function w2s(x,y){return{x:(x-cam.x)*cam.scale+W/2,y:(y-cam.y)*cam.scale+H/2};}
function s2w(x,y){return{x:(x-W/2)/cam.scale+cam.x,y:(y-H/2)/cam.scale+cam.y};}
function clampCamera(){
  // v203：镜头放开到 200km 世界（[-100km,100km]²）；10km 内仍优先用预烘焙底图，之外走动态地形瓦片
  const MH=HALF;
  const hw=W/2/cam.scale,hh=H/2/cam.scale;
  cam.x=hw>=MH?0:Math.max(-MH+hw,Math.min(MH-hw,cam.x));
  cam.y=hh>=MH?0:Math.max(-MH+hh,Math.min(MH-hh,cam.y));
}
function inPreset(x,y){return false;}
function canPrep(x,y){
  // v223（审查 Q0）：整地规则只读固定 z11/120m 的规则地形 terrainAt；不再读随相机缩放变化的视觉 DEM（demAt）。
  if(!canBuild(x,y))return false;
  const tt=terrainAt(x,y);
  if(tt.elev===null)return NODEM; // 规则 DEM 未加载不可臆测；?nodem 调试除外
  if(!tt.buildable)return false; // 水/海拔>700m/坡度>50%
  const d=TERRAIN_CELL;
  for(const [dx,dy] of [[d,0],[-d,0],[0,d],[0,-d]]){
    if(waterAt(x+dx,y+dy))return false;
    const q=terrainAt(x+dx,y+dy);
    if(q.elev===null)return NODEM;
    if(q.elev<1)return false;
    if(Math.abs(q.elev-tt.elev)/d>TERRAIN_SLOPE_MAX)return false;
  }
  return true;
}
function prepWhy(x,y){
  // v223（审查 Q0）：与 canPrep 同源，只用规则地形 terrainAt（固定 z11/120m）+ 矢量水面；不再读视觉 demAt。
  if(waterAt(x,y))return "水域";
  const tt=terrainAt(x,y);
  if(tt.elev===null)return "DEM 未加载";
  if(tt.elev<1)return "水域";
  if(tt.elev>TERRAIN_ELEV_MAX)return "山体（海拔 >700m）";
  if(tt.slope!==null&&tt.slope>TERRAIN_SLOPE_MAX)return "山体（坡度 >50%）";
  if(!tt.buildable)return "山体/水域不可建";
  const d=TERRAIN_CELL;
  for(const [dx,dy] of [[d,0],[-d,0],[0,d],[0,-d]]){
    if(waterAt(x+dx,y+dy))return "水域（附近水面）";
    const q=terrainAt(x+dx,y+dy);
    if(q.elev===null)return "DEM 未加载";
    if(q.elev<1)return "水域（附近水面）";
    if(Math.abs(q.elev-tt.elev)/d>TERRAIN_SLOPE_MAX)return "山体（坡度 >50%）";
  }
  return "";
}
function canBuild(x,y){
  // v223（审查 Q0）：可建性只读规则地形 terrainAt（z11/120m）；规则 DEM 未就绪时才回退程序地形 sample。
  if(waterAt(x,y))return false;
  const tt=terrainAt(x,y);
  if(tt.elev!==null)return tt.buildable;
  const s=sample(x,y);return !s.water&&!s.mountain;
}
function canRoad(x,y){
  if(inPreset(x,y)){
    const px=Math.max(0,Math.min(511,Math.round(x/5000*511))),py=Math.max(0,Math.min(511,Math.round(y/5000*511)));
    return presetMask.water[py*512+px]===0;
  }
  const s=sample(x,y);return !s.mountain;
}
function isPrepared(x,y){
  return prep.some(c=>{
    if(c.cx!==undefined){
      const dx=x-c.cx,dy=y-c.cy,ca=Math.cos(c.ang),sa=Math.sin(c.ang);
      const u=dx*ca+dy*sa,v=-dx*sa+dy*ca;
      return Math.abs(u)<=c.w/2&&Math.abs(v)<=c.h/2;
    }
    if(c.cell)return x>=c.x&&x<=c.x+c.w&&y>=c.y&&y<=c.y+c.h;
    return Math.hypot(c.x-x,c.y-y)<c.r;
  });
}
function snapRoad(x,y){
  // v204：吸附只由「吸附」开关决定（网格只负责显示网格）；不再要求同时开网格
  if(!roadSnap)return{x,y};
  return{x:Math.round(x/GRID)*GRID,y:Math.round(y/GRID)*GRID};
}
// v204：接路吸附容差按“路面半宽 + 2m”算（点击大道边缘也能接到中心线）；5km 主街≈13m、大道≈18m
function roadSnapTol(road){
  const wpx=roadWidthPx((road&&road.level)||"street",cam.scale||1);
  return Math.max(6,(wpx*0.5+2)/Math.max(cam.scale||1,1e-6));
}
// ===== v205 傻瓜修路：拖一条线 → 自动变直/对齐/接路/圆角 =====
const ROAD_AUTO_GRID=60,ROAD_RANK={lane:1,street:2,avenue:3,express:4};
let roadRaw=[],roadClick=null,roadDown=null,roadSuppressClickUntil=0,roadBubble=null,prepBubble=null,amenityBubble=null,blockBubble=null,bubbleDismissAt=0;
let blockHover=null,blockPress=null; // v222 街区
let advToolsOn=false; // v215：进阶规划师工具（默认关；开启后气泡多降级/拆掉重画/拆设施；存本地偏好，不写存档）
function rdpSimplify(pts,tol){
  if(!pts||pts.length<=2)return pts?pts.slice():[];
  const keep=new Array(pts.length).fill(false);keep[0]=keep[pts.length-1]=true;
  const stack=[[0,pts.length-1]];
  while(stack.length){
    const [i0,i1]=stack.pop();let maxD=0,idx=-1;
    const a=pts[i0],b=pts[i1],dx=b.x-a.x,dy=b.y-a.y,L=Math.hypot(dx,dy)||1;
    for(let i=i0+1;i<i1;i++){const q=pts[i];const d=Math.abs((q.x-a.x)*dy-(q.y-a.y)*dx)/L;if(d>maxD){maxD=d;idx=i;}}
    if(maxD>tol&&idx>=0){keep[idx]=true;stack.push([i0,idx]);stack.push([idx,i1]);}
  }
  return pts.filter((_,i)=>keep[i]);
}
function nearestPointOnRoad(x,y,road){
  // v226（审查 Q8）：命中/垂足按平滑线（旧档 raw 不改；只读视觉一致）
  let best=null;const spts=roadSmoothPts(road);
  for(let k=1;k<spts.length;k++){
    const a=spts[k-1],b=spts[k],dx=b.x-a.x,dy=b.y-a.y,L=dx*dx+dy*dy||1;
    const t=Math.max(0,Math.min(1,((x-a.x)*dx+(y-a.y)*dy)/L));
    const px=a.x+dx*t,py=a.y+dy*t,d=Math.hypot(x-px,y-py);
    if(!best||d<best.d)best={x:px,y:py,d};
  }
  return best;
}
function roadMagnet(wx,wy){
  const near=nearestRoadSpot(wx,wy);
  const mag=14/Math.max(cam.scale||1,1e-6);
  if(near&&near.d<=Math.max(roadSnapTol(near.road),mag))return{x:near.x,y:near.y,hit:true,road:near.road,d:near.d};
  return{x:Math.round(wx/ROAD_AUTO_GRID)*ROAD_AUTO_GRID,y:Math.round(wy/ROAD_AUTO_GRID)*ROAD_AUTO_GRID,hit:false,road:null,d:near?near.d:Infinity};
}
function roadStartRoad(st){
  const sr=nearestRoadSpot(st.x,st.y);
  if(!sr)return null;
  return sr.d<=Math.max(roadSnapTol(sr.road),14/Math.max(cam.scale||1,1e-6))?sr.road:null;
}
function roadAlignEnd(a,endRaw,endMag,startRoad){
  if(endMag&&endMag.hit&&endMag.road){
    // 靠近已有路：终点自动落到“过起点的垂足”→ 自动做干净的垂直 T；起点已在目标路上时取最近点（随后判重叠）
    const foot=nearestPointOnRoad(a.x,a.y,endMag.road);
    if(foot&&Math.hypot(foot.x-a.x,foot.y-a.y)>2)return{x:foot.x,y:foot.y,hit:true,road:endMag.road};
    return{x:endMag.x,y:endMag.y,hit:true,road:endMag.road};
  }
  const ang=Math.atan2(endRaw.y-a.y,endRaw.x-a.x),L=Math.hypot(endRaw.x-a.x,endRaw.y-a.y);
  const cands=[0,Math.PI/4,Math.PI/2,3*Math.PI/4];
  if(startRoad){
    let ba=null,bd=1e9;const sp=roadSmoothPts(startRoad);
    for(let k=1;k<sp.length;k++){
      const p=sp[k-1],q=sp[k];
      const d=segPointDist(a.x,a.y,p.x,p.y,q.x,q.y);
      if(d<bd){bd=d;ba=Math.atan2(q.y-p.y,q.x-p.x);}
    }
    if(ba!=null){cands.push(ba,ba+Math.PI/2);}
  }
  let bestC=null,bestD=1e9;
  for(const c of cands)for(const cc of [c,c+Math.PI]){
    const d=Math.abs(Math.atan2(Math.sin(ang-cc),Math.cos(ang-cc)));
    if(d<bestD){bestD=d;bestC=cc;}
  }
  if(bestD<=14*Math.PI/180){
    const ux=Math.cos(bestC),uy=Math.sin(bestC);
    if(Math.abs(uy)<0.12){const sg=Math.sign(ux)||1;const nx=Math.round((a.x+sg*Math.abs(endRaw.x-a.x))/ROAD_AUTO_GRID)*ROAD_AUTO_GRID;return{x:nx,y:a.y};}
    if(Math.abs(ux)<0.12){const sg=Math.sign(uy)||1;const ny=Math.round((a.y+sg*Math.abs(endRaw.y-a.y))/ROAD_AUTO_GRID)*ROAD_AUTO_GRID;return{x:a.x,y:ny};}
    const Ls=Math.max(ROAD_AUTO_GRID,Math.round(L/ROAD_AUTO_GRID)*ROAD_AUTO_GRID);
    return{x:a.x+ux*Ls,y:a.y+uy*Ls};
  }
  return{x:Math.round(endRaw.x/ROAD_AUTO_GRID)*ROAD_AUTO_GRID,y:Math.round(endRaw.y/ROAD_AUTO_GRID)*ROAD_AUTO_GRID};
}
function roadAutoAnchors(raw){
  if(!raw||!raw.length)return path.slice();
  const w0=raw[0];
  let st=roadMagnet(w0.x,w0.y);
  const forcedSeed=roads.length===0&&Math.hypot(w0.x-SEED.x,w0.y-SEED.y)>400;
  if(forcedSeed){st={x:SEED.x,y:SEED.y,hit:false,road:null};}
  const endRaw=raw[raw.length-1];
  const em=roadMagnet(endRaw.x,endRaw.y);
  const sr=roadStartRoad(st);
  // 首条路被拉到起点时：直接从起点连到终点（不再把原先拖拽轨迹绕成弯）
  const body=forcedSeed?[endRaw]:raw.slice(1);
  const rel=[{x:st.x,y:st.y},...body];
  // v221：近似直线优先——手抖/小弧线直接拉成两点直线；只有明显拐弯才保留拐点（最多 4 个）
  const tolW=Math.min(160,Math.max(14,22/Math.max(cam.scale||1,0.05)));
  let anchors=rdpSimplify(rel,tolW);
  if(anchors.length>4)anchors=[anchors[0],anchors[1],anchors[anchors.length-2],anchors[anchors.length-1]];
  // 近直线 → 强制两点直线（阈值约 24px 屏幕偏差）
  let maxDev=0;const a0=st,a1=endRaw,L=Math.hypot(a1.x-a0.x,a1.y-a0.y)||1;
  if(!forcedSeed)for(let i=1;i<raw.length-1;i++){const q=raw[i];const d=Math.abs((q.x-a0.x)*(a1.y-a0.y)-(q.y-a0.y)*(a1.x-a0.x))/L;if(d>maxDev)maxDev=d;}
  const straight=forcedSeed||anchors.length<=2||maxDev<Math.min(220,Math.max(16,24/Math.max(cam.scale||1,0.05)));
  if(straight){
    const e=roadAlignEnd(st,endRaw,em,sr);
    return [st,{x:e.x,y:e.y}];
  }
  // 曲线 / 折线：只对齐末段；拐弯交给 roadCurvePts 自动圆角
  const e=roadAlignEnd(anchors[anchors.length-2],anchors[anchors.length-1],em,sr);
  anchors[anchors.length-1]={x:e.x,y:e.y};
  // L 形（3 锚点且两段接近水平/垂直）→ 拐角对到轴交点，形成干净圆角
  if(anchors.length===3){
    const A=anchors[0],B=anchors[1],C=anchors[2];
    const a1=Math.atan2(B.y-A.y,B.x-A.x),a2=Math.atan2(C.y-B.y,C.x-B.x);
    const nearH=v=>Math.abs(Math.sin(v))<0.26,nearV=v=>Math.abs(Math.cos(v))<0.26;
    if((nearH(a1)&&nearV(a2))||(nearV(a1)&&nearH(a2)))anchors[1]=nearH(a1)?{x:C.x,y:A.y}:{x:A.x,y:C.y};
  }
  return anchors;
}
function roadOverlapFor(anchors){
  const curve=roadCurvePts(anchors,36,roadLevel);
  for(let i=1;i<curve.length;i++){const h=findRoadHit(curve[i-1],curve[i]);if(h&&h.overlap)return true;}
  return false;
}
function roadLenAnchors(anchors){
  const curve=roadCurvePts(anchors,36,roadLevel);let L=0;for(let i=1;i<curve.length;i++)L+=Math.hypot(curve[i].x-curve[i-1].x,curve[i].y-curve[i-1].y);return L;
}

// ===== v209 道路补完：点击-点击修路、选高级路型点已有路升级 =====
function roadClickStart(raw){
  let st=roadMagnet(raw.x,raw.y),startRaw={x:raw.x,y:raw.y};
  if(roads.length===0&&Math.hypot(st.x-SEED.x,st.y-SEED.y)>400){st={x:SEED.x,y:SEED.y,hit:false,road:null};startRaw={x:SEED.x,y:SEED.y};toast("首条路从起点开始");}
  roadClick={raw:startRaw,st,t:performance.now()};
  path=[st];requestPreview();
  showReason("道路","已选起点 · 再点终点完成（Esc 取消 / 拖动也可修路）");
  toast("已选起点 · 再点终点完成（Esc 取消）");
  refreshToolCursor();
}
function commitRoadFromRaw(rawPts){
  const anchors=roadAutoAnchors(rawPts);
  const curve=roadCurvePts(anchors,36,roadLevel);
  let len=0;for(let i=1;i<curve.length;i++)len+=Math.hypot(curve[i].x-curve[i-1].x,curve[i].y-curve[i-1].y);
  let overlap=false;for(let i=1;i<curve.length;i++){const h=findRoadHit(curve[i-1],curve[i]);if(h&&h.overlap){overlap=true;break;}}
  if(overlap){
    toast("与已有道路重叠：不重复画，只保留原路");showReason("道路","与已有道路重叠：不重复画，只保留原路");
    return null;
  }
  if(anchors.length>1&&len>=25){
    const rd=commitRoadPath(anchors,roadLevel,[]);
    if(rd){
      recRoadAdd(rd);recRoadSnaps(rd);refreshRoadConnectionFeedback();
      const g=getRoadGraph();const idx=roads.indexOf(rd);const conn=g.segments.some(x=>x.road===idx&&x.connected);
      commitEdit("道路");saveWorld();
      const msg="已修 "+(ROAD_NAME[rd.level]||"主街")+" · "+(len/1000).toFixed(2)+" km"+(conn?" · 已接入路网":" · 未接路网");
      roadSuppressClickUntil=performance.now()+420; // 双击终点收工：紧接着的第二击不再起新起点
      toast(msg);showReason("道路",msg);refreshToolCursor();
      return rd;
    }
  }
  showReason("道路","太短了：拖长一点再松手");toast("太短了：拖长一点再松手");refreshToolCursor();
  return null;
}
function upgradeRoad(road,newLevel,opts){
  if(!road)return false;
  const allowDown=!!(opts&&opts.allowDown);
  const curName=ROAD_NAME[road.level]||road.level,newName=ROAD_NAME[newLevel]||newLevel;
  if(road.ramp||road.elev){toast("立交匝道/高架不参与"+(allowDown?"改等级":"升级"));showReason("道路","立交匝道/高架不参与"+(allowDown?"改等级":"升级"));return false;}
  if(road.level===newLevel){toast("已是"+newName);return false;}
  const rk=ROAD_RANK[road.level]||0,nk=ROAD_RANK[newLevel]||0;
  if(nk<=rk){
    if(!allowDown){toast("已是"+curName+" · 不能降级（选更高级路型再点可升级）");showReason("道路","升级：选更高级路型（快速路/大道/主街/支路）再点已有路；不能降级");return false;}
    if(nk===rk){toast("已是"+newName);return false;}
  }
  if(!allowDown&&(newLevel==="express"||newLevel==="avenue")){
    const g=getRoadGraph(),idx=roads.indexOf(road),conn=g.segments.some(s=>s.road===idx&&s.connected);
    if(roads.length>1&&!conn){toast("这条路还没接上：先接一段路再升级为"+newName);showReason("道路","未接路网的道路不能升级为"+newName+"：先接一段路");return false;}
  }
  const old=road.level,down=nk<rk;
  editStarted();road.level=newLevel;recRoadLevel(road,old,newLevel);
  invalidateRoads();invalidateZones();recomputeService();
  commitEdit(down?"降级道路":"升级道路");saveWorld();requestRender();
  let len=0;const pts=road.pts||[];for(let i=1;i<pts.length;i++)len+=Math.hypot(pts[i].x-pts[i-1].x,pts[i].y-pts[i-1].y);
  const msg=down?("已降级为 "+newName+" · "+(len/1000).toFixed(2)+" km（更窄 · Ctrl+Z 可撤销）"):("已升级为 "+newName+" · "+(len/1000).toFixed(2)+" km（更宽 · Ctrl+Z 可撤销）");
  toast(msg);showReason("道路",msg);refreshToolCursor();
  return true;
}
// v215 进阶规划工具：拆掉重画（道路/空整地块）、拆设施（都可 Ctrl+Z）
function rerouteRoad(road){
  if(!road)return;
  const lv=road.level,lvName=ROAD_NAME[lv]||"道路";
  editStarted();recRoadDrop(road);const i=roads.indexOf(road);if(i>=0)roads.splice(i,1);
  invalidateRoads();invalidateZones();recomputeService();commitEdit("拆掉重画");saveWorld();
  const rb=document.querySelector('.tool[data-tool="road"]');if(rb)rb.click();
  roadLevel=lv;roadClick=null;roadRaw=[];roadDown=null;roadLatch=null;roadOverlapLatch=false;pendingRoadInserts=[];
  document.querySelectorAll('#roadBar [data-level]').forEach(x=>x.classList.toggle("on",x.dataset.level===lv));
  toast("已拆掉这条"+lvName+"，重新拖一条即可（Ctrl+Z 可撤销）");showReason("道路","拆掉重画：重新拖一条"+lvName+"（Ctrl+Z 可撤销）");requestRender();refreshToolCursor();
}
function redrawPrepBlock(c){
  if(!c)return;
  if(prepBlockHasContents(c)){toast("这块地上有道路/用地/设施：先去「拆除」清理");return;}
  editStarted();recPrepDrop(c);if(c.cell)prepCells.delete(c.x+","+c.y);const i=prep.indexOf(c);if(i>=0)prep.splice(i,1);
  invalidateZones();recomputeService();commitEdit("拆掉重画");saveWorld();
  const pb=document.querySelector('.tool[data-tool="prepare"]');if(pb)pb.click();
  toast("已拆掉这块整地，重新拖一个框即可（Ctrl+Z 可撤销）");showReason("整地","拆掉重画：重新拖一个框（Ctrl+Z 可撤销）");requestRender();refreshToolCursor();
}
function removeAmenityUndo(a){
  if(!a)return;
  editStarted();recAmenDrop(a);const i=amenities.indexOf(a);if(i>=0)amenities.splice(i,1);
  recomputeService();commitEdit("拆设施");saveWorld();requestRender();
  toast("已拆掉这所设施（Ctrl+Z 可撤销）");showReason("设施","已拆掉这所设施；Ctrl+Z 可撤销");
}
// ===== v211：下一步气泡（点已有路=升级/接路；整好地=一键画区）=====
function closeCtxBubbles(){
  roadBubble=null;prepBubble=null;amenityBubble=null;blockBubble=null;amenityHover=null;
  for(const id of ["roadBubble","prepBubble","amenityBubble","blockBubble"]){const el=document.getElementById(id);if(el){el.classList.remove("on");el.onclick=null;}}
}
function placeCtxBubble(el,cx,cy){
  const r=el.getBoundingClientRect();const bw=r.width||224,bh=r.height||96;
  let x=Math.round(cx-bw/2),y=Math.round(cy-bh-16);
  x=Math.max(10,Math.min(W-bw-10,x));
  if(y<58)y=Math.round(cy+20);
  y=Math.min(H-66-bh,Math.max(56,y));
  el.style.left=x+"px";el.style.top=y+"px";
}
function roadBrief(road){
  const g=getRoadGraph(),idx=roads.indexOf(road);let conn=g.segments.some(s=>s.road===idx&&s.connected);
  let len=0;const pts=road.pts||[];for(let i=1;i<pts.length;i++)len+=Math.hypot(pts[i].x-pts[i-1].x,pts[i].y-pts[i-1].y);
  return{conn,len};
}
function openRoadBubble(road,raw,cx,cy){
  if(!road)return;
  closeCtxBubbles();
  const el=document.getElementById("roadBubble");if(!el)return;
  const info=roadBrief(road),cur=ROAD_RANK[road.level]||0;
  const higher=Object.keys(ROAD_RANK).filter(k=>ROAD_RANK[k]>cur).sort((a,b)=>ROAD_RANK[a]-ROAD_RANK[b]);
  const lower=advToolsOn?Object.keys(ROAD_RANK).filter(k=>ROAD_RANK[k]<cur).sort((a,b)=>ROAD_RANK[b]-ROAD_RANK[a]):[];
  const ramp=!!(road.ramp||road.elev);
  const curName=ROAD_NAME[road.level]||facEsc(String(road.level)); // v223（审查 Q36）：存档字符串不得直接进 innerHTML
  const btns=higher.map(k=>{
    const blocked=ramp||(!info.conn&&(k==="avenue"||k==="express"));
    return `<button class="cb-btn${blocked?" disabled":""}" data-up="${k}"${blocked?" disabled":""}>升级为${ROAD_NAME[k]||k}</button>`;
  }).join("");
  let sub="";
  if(ramp)sub="立交匝道 / 高架不参与升级";
  else if(!higher.length)sub="已是最高级（最宽/最高等级）";
  else sub="点一下直接升级（更宽，不用先选路型）";
  const blockedNote=!ramp&&!info.conn&&higher.some(k=>k==="avenue"||k==="express")?"未接路网：先接一段路才能升级为大道/快速路":"";
  const downBtns=lower.map(k=>`<button class="cb-btn ghost" data-down="${k}">降级为${ROAD_NAME[k]||k}</button>`).join("");
  const advRow=advToolsOn?`<div class="cb-row">${downBtns}<button class="cb-btn ghost" data-reroute="1">拆掉重画</button></div>${lower.length||ramp?"":'<div class="cb-note">最少已是支路，只能拆掉重画</div>'}`:"";
  el.innerHTML=`<div class="cb-head"><b>${curName} · ${(info.len/1000).toFixed(2)} km · ${info.conn?"已接路网":"未接路网"}</b><button class="cb-x" data-close title="关闭">×</button></div>`+
    `<div class="cb-sub">${sub}</div>`+
    (btns?`<div class="cb-row">${btns}</div>`:"")+
    (blockedNote?`<div class="cb-note">${blockedNote}</div>`:"")+
    `<div class="cb-row"><button class="cb-btn ghost" data-branch="1">从这里接一条路</button></div>`+
    advRow;
  el.classList.add("on");roadBubble={road,raw,el};
  placeCtxBubble(el,cx,cy);
  el.onclick=(ev)=>{
    const t=ev.target.closest("button");if(!t)return;
    if(t.hasAttribute("data-close")){closeCtxBubbles();return;}
    if(t.hasAttribute("data-up")){
      const ok=upgradeRoad(road,t.getAttribute("data-up"));
      if(ok)closeCtxBubbles();
      return;
    }
    if(t.hasAttribute("data-branch")){closeCtxBubbles();roadClickStart(raw);requestRender();return;}
    if(t.hasAttribute("data-down")){const ok=upgradeRoad(road,t.getAttribute("data-down"),{allowDown:true});if(ok)closeCtxBubbles();return;}
    if(t.hasAttribute("data-reroute")){closeCtxBubbles();rerouteRoad(road);return;}
  };
  showReason("道路","点已有路：可直接升级（更宽）或从这里接路；拖一条线=修新路");
  requestPreview();
}
function prepBlockCenter(c){return c.cx!==undefined?{x:c.cx,y:c.cy}:(c.cell?{x:c.x+c.w/2,y:c.y+c.h/2}:{x:c.x,y:c.y});}
function prepZoneCandidateCells(c){
  const out=[],cen=prepBlockCenter(c);let rad;
  if(c.cx!==undefined)rad=Math.hypot(c.w,c.h)/2;else if(c.cell)rad=Math.hypot(c.w,c.h)/2;else rad=c.r;
  const i0=Math.floor((cen.x-rad)/LAND_CELL),i1=Math.floor((cen.x+rad)/LAND_CELL),j0=Math.floor((cen.y-rad)/LAND_CELL),j1=Math.floor((cen.y+rad)/LAND_CELL);
  for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
    const cx=(i+.5)*LAND_CELL,cy=(j+.5)*LAND_CELL;
    if(!insidePrepBlock(c,cx,cy))continue;
    if(zoneCellWhy(cx,cy))continue;
    const rd=connectedRoadDist(cx,cy);
    if(rd>150)continue;
    out.push({k:i+","+j,cx,cy,rd});
  }
  return out;
}
function openPrepBubble(c,cx,cy){
  if(!c)return;closeCtxBubbles();
  const el=document.getElementById("prepBubble");if(!el)return;
  const cells=prepZoneCandidateCells(c),hasRoad=cells.length>0,hasContent=prepBlockHasContents(c);
  if(hasContent){const r="这里有道路/用地/设施了 · 去「画区」可继续细画；要拆去「拆除」";toast(r);showReason("整地",r);return;}
  const zbtns=["res","com","park"].map(z=>`<button class="cb-btn${hasRoad?"":" disabled"}" data-zone="${z}"${hasRoad?"":" disabled"}>${ZONE_NAMES[z]}</button>`).join("");
  const note=hasRoad?`只画临路 ≤150m 的格 · 当前${ZONE_DENSITY_NAMES[zoneDensity-1]}密度（画区栏可改）`:`离已连通道路太远（需 ≤150m） · <button class="cb-link" data-goro="1">去修路</button>`;
  el.innerHTML=`<div class="cb-head"><b>这块地已整好 · 下一步画区</b><button class="cb-x" data-close title="关闭">×</button></div>`+
    `<div class="cb-row">${zbtns}</div><div class="cb-note">${note}</div>`+
    `<div class="cb-row"><button class="cb-btn ghost" data-close2="1">先不画</button><button class="cb-link" data-more="1">去画区工具细画</button>${advToolsOn?'<button class="cb-btn ghost" data-redraw="1">拆掉重画</button>':""}</div>`;
  el.classList.add("on");prepBubble={block:c,el};
  placeCtxBubble(el,cx,cy);
  el.onclick=(ev)=>{
    const t=ev.target.closest("button");if(!t)return;
    if(t.hasAttribute("data-close")||t.hasAttribute("data-close2")){closeCtxBubbles();return;}
    if(t.hasAttribute("data-goro")){closeCtxBubbles();const rb=document.querySelector('.tool[data-tool="road"]');if(rb)rb.click();toast("先修一条接上的路（≤150m），再回来点这块地画区");return;}
    if(t.hasAttribute("data-more")){closeCtxBubbles();const zb=document.querySelector('.tool[data-tool="zone"]');if(zb)zb.click();toast("画区：拖笔画或点「矩形」成片（自动整地）");return;}
    if(t.hasAttribute("data-redraw")){closeCtxBubbles();redrawPrepBlock(c);return;}
    if(t.hasAttribute("data-zone")){const ok=zonePrepBlock(c,t.getAttribute("data-zone"),zoneDensity);if(ok)closeCtxBubbles();return;}
  };
}
function zonePrepBlock(c,type,density){
  const cells=prepZoneCandidateCells(c);
  if(!cells.length){
    toast("画区不可画：这块地离已连通道路太远（需 ≤150m）");
    showReason("区","先修一条接上的路（≤150m），再回来点这块地画区");
    return false;
  }
  ugbBeginOp();editStarted();
  const first=ugb.length===0,set=ugbSet(),inUgb=k=>set.has(k)||cellAdjacentToSet(k,set);
  const cen=prepBlockCenter(c);let anchor={x:cen.x,y:cen.y};
  let roadNear=connectedRoadDist(cen.x,cen.y)<=UGB_NEW_PIECE_R;
  if(!roadNear){let best=null;for(const x of cells)if(!best||x.rd<best.rd)best=x;if(best&&best.rd<=UGB_NEW_PIECE_R){anchor={x:best.cx,y:best.cy};roadNear=true;}}
  const valid=[],invalid=[];
  for(const x of cells){
    if(first){if(Math.hypot(x.cx-SEED.x,x.cy-SEED.y)<=SEED_R+UGB_CELL)valid.push(x);else invalid.push({...x,why:"这里离起步点太远"});}
    else if(inUgb(x.k)||roadNear)valid.push(x);else invalid.push({...x,why:"超出可建范围"});
  }
  if(!valid.length){ugbEndOp();curEdit=null;const why=first?"这里离起步点太远":"先修一条接上的路（新片区要贴已连通道路/桥头 ≤120m）";toast("画区不可画："+why);showReason("区","画区不可画："+why);return false;}
  const keys=valid.map(x=>x.k);
  const chk=ugbValidateOp(keys,anchor,"land");
  if(!chk.ok){ugbEndOp();curEdit=null;toast("画区不可画："+chk.why);showReason("区","画区不可画："+chk.why);return false;}
  applyZonePaint(valid.map(x=>({k:x.k,cx:x.cx,cy:x.cy})),type,density);
  invalidateZones();ugbAbsorb(keys,anchor);recomputeService();
  commitEdit("画区");ugbEndOp();saveWorld();requestRender();
  const nm=ZONE_NAMES[type]||"区";
  toast("已画成 "+nm+" "+valid.length+" 格"+(invalid.length?"（裁掉 "+invalid.length+" 格）":"")+" · 下一步：按空格播放看新楼长出来（Ctrl+Z 撤销）");
  showReason("区","已画成 "+nm+"（"+ZONE_DENSITY_NAMES[density-1]+"密度）· 下一步：按空格播放，看新楼长出来");
  return true;
}
function maybeOpenPrepBubble(c,cx,cy){if(c&&!prepBlockHasContents(c))openPrepBubble(c,cx,cy);}
// ===== v213：普通玩家层（二）——设施落点预览/自动吸附、覆盖圈、点设施看覆盖容量 =====
// v228（用户反馈：学校/医院和住宅/商业用地重合）：设施必须占独立校园地块——2×2 格（240×240m，对齐 120m 格），
// 从原用地（住宅/商业/公园/未设区）整块切出为学校区/医院区；不压楼、不压路（贴路/街区内可进）；地块内原有建筑须为空。
function campusPlotFor(type,wx,wy,opts){
  if(!type||!FACILITY_DEF[type])return null;
  const maxR=(opts&&opts.maxR)||90;
  const fi=Math.floor(wx/LAND_CELL),fj=Math.floor(wy/LAND_CELL);
  const clickBlk=blockModeOn()?blockAtPoint(wx,wy):null;
  const blds=getBuildings();
  const bbs=[];for(const b of blds){const bb=fpBounds(b.footprint);bbs.push(bb);}
  const ugb=new Set();try{for(const p of ugb){for(const k of (p.cells||[]))ugb.add(k);}}catch(e){}
  let best=null;
  for(let di=-2;di<=2;di++)for(let dj=-2;dj<=2;dj++){
    const i=fi+di,j=fj+dj,x0=i*LAND_CELL,y0=j*LAND_CELL,x1=x0+2*LAND_CELL,y1=y0+2*LAND_CELL;
    const cx=x0+LAND_CELL,cy=y0+LAND_CELL;
    const dist=Math.hypot(cx-wx,cy-wy);if(dist>maxR)continue;
    // 含点击点或足够近：点击可落在 plot 内或 1 格内
    if(!(wx>=x0-140&&wx<=x1+140&&wy>=y0-140&&wy<=y1+140))continue;
    let ok=true,zs=[],prepAll=true,blkSame=true,insideUgb=true;
    for(let u=0;u<2&&ok;u++)for(let v=0;v<2;v++){
      const k=(i+u)+","+(j+v),px=(i+u+.5)*LAND_CELL,py=(j+v+.5)*LAND_CELL;
      const old=land.get(k);
      if(old){const zt=old.zoneType||old.use||old.type;if(zt==="school"||zt==="hospital"){ok=false;break;}zs.push(zt);}
      if(!isPrepared(px,py))prepAll=false;
      const t=terrainAt(px,py);
      if((t.elev===null&&!NODEM)||(t.elev!==null&&!t.buildable)||waterAt(px,py)){ok=false;break;}
      if(clickBlk){const b=blockAtPoint(px,py);if(!b||b.id!==clickBlk.id)blkSame=false;}
      if(ugb.size&&!ugb.has(cellKey(px,py)))insideUgb=false;
    }
    if(!ok||!prepAll||!insideUgb)continue;
    if(clickBlk&&!blkSame)continue;
    // 地块内不能有建筑（含外沿 2m）；也避开已有设施（同/异类）与既有学校/医院
    if(bbs.some(b=>b.x0<x1+2&&b.x1>x0-2&&b.y0<y1+2&&b.y1>y0-2))continue;
    if(amenities.some(a=>a&&a.x>=x0-40&&a.x<=x1+40&&a.y>=y0-40&&a.y<=y1+40))continue;
    // 入口：街区内可进（blockAccess）或地块边缘/角点/中心任一采样点距连通路 ≤60m（校园入口）
    let roadOk=false;
    try{
      if(clickBlk&&blockAccessAt(cx,cy))roadOk=true;
      if(!roadOk){
        const pts=[[cx,cy],[x0+25,y0+25],[x1-25,y0+25],[x0+25,y1-25],[x1-25,y1-25],[cx,y0+20],[cx,y1-20],[x0+20,cy],[x1-20,cy]];
        for(const q of pts){if(connectedRoadDist(q[0],q[1])<=60){roadOk=true;break;}}
      }
    }catch(e){}
    if(!roadOk)continue;
    const score=dist+(clickBlk?0:120)+(prepAll?0:60)+zs.length*8;
    if(!best||score<best.score)best={score,dist,cells:[],x0,y0,x1,y1,cx,cy,block:clickBlk};
  }
  if(!best)return null;
  for(let u=0;u<2;u++)for(let v=0;v<2;v++)best.cells.push((Math.floor(best.x0/LAND_CELL)+u)+","+(Math.floor(best.y0/LAND_CELL)+v));
  return best;
}
function facilityPreviewAt(type,wx,wy){
  if(!type||!FACILITY_DEF[type])return{ok:false,type,why:"未知设施类型"};
  // 先找近处（≤90m）校园地块；再放宽到 360m（自动吸附提示）
  let plot=campusPlotFor(type,wx,wy,{maxR:90}),snap=null;
  if(!plot){plot=campusPlotFor(type,wx,wy,{maxR:360});if(plot)snap={x:plot.cx,y:plot.cy,off:Math.round(Math.hypot(plot.cx-wx,plot.cy-wy))};}
  if(!plot){
    return{ok:false,type,x:wx,y:wy,why:"学校/医院需要一块独立的 240×240m 空地（2×2 格，不压楼、不压路、贴路或街区内）；先留空地/拆掉占位楼"};
  }
  let uc={ok:true};try{uc=ugbValidateOp(plot.cells.map(k=>cellKey((Math.floor(+k.split(",")[0])+.5)*LAND_CELL,(Math.floor(+k.split(",")[1])+.5)*LAND_CELL)),{x:plot.cx,y:plot.cy},"amenity");}catch(e){}
  if(!uc.ok)return{ok:false,type,x:wx,y:wy,why:uc.why||"超出可建范围"};
  return{ok:true,type,x:plot.cx,y:plot.cy,rawX:wx,rawY:wy,snap:!!snap,off:snap?snap.off:0,plot,chk:{ok:true}};
}
function amenityAtScreen(cx,cy){
  let best=null;
  for(const a of amenities){
    const p=w2s(a.x,a.y),rx=Math.max(20,215*cam.scale),ry=Math.max(20,155*cam.scale);
    const dx=Math.abs(cx-p.x),dy=Math.abs(cy-p.y);
    if(dx>rx||dy>ry)continue;
    const d=Math.hypot(dx/rx,dy/ry);
    if(!best||d<best.d)best={a,d};
  }
  return best?best.a:null;
}
function facEsc(v){return String(v==null?"":v).replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));}
function facilityRingColor(type){return type==="school"?"#d6a84b":"#c94d4d";}
function startAmenityPulseFx(){
  if(!amenityPulse||performance.now()>=amenityPulse.until)return;
  requestPreview();
  setTimeout(()=>{try{startAmenityPulseFx();}catch(e){}},80);
}
function openAmenityBubble(a,cx,cy){
  if(!a)return;closeCtxBubbles();
  const el=document.getElementById("amenityBubble");if(!el)return;
  const d=facilityDef(a.type),cn=FAC_CN[a.type]||"设施";
  const name=amenityDisplayName(a)||cn;
  const cap=Math.round(Number(a.capacity)||d.capacity),wt=Math.round(Number(a._weight)||0);
  const cells=a._raw&&a._raw.size?a._raw.size:0;
  const over=wt>cap;
  let body;
  if(wt<=0)body="附近还没有住宅/商业用地；先画一片区，让它服务到人。";
  else if(over)body="范围内 "+cells+" 格 · 需求约 <b>"+wt.toLocaleString("en-US")+" 人</b> · <span class='warn'>超出容量</span><br><span class='sub'>需求超过容量：效果打 7 折，建议再建一所</span>";
  else body="范围内 "+cells+" 格 · 需求约 <b>"+wt.toLocaleString("en-US")+" 人</b> · <span class='ok'>在容量内</span>";
  el.innerHTML=`<div class="cb-head"><b>${facEsc(name)} · ${cn}</b><button class="cb-x" data-close title="关闭">×</button></div>`+
    `<div class="cb-sub">覆盖半径 ${Math.round(a.radius||d.radius)} m · 容量 ${cap.toLocaleString("en-US")} 人</div>`+
    `<div class="cb-info">${body}</div>`+
    `<div class="cb-note">点地图别处或 Esc 关闭 · 圈内是它服务的范围</div>`+
    (advToolsOn?`<div class="cb-row"><button class="cb-btn ghost" data-remove="1">拆掉这所设施</button></div>`:"");
  el.classList.add("on");amenityBubble={a,el};
  placeCtxBubble(el,cx,cy);
  el.onclick=(ev)=>{const t=ev.target.closest("button");if(!t)return;if(t.hasAttribute("data-remove")){closeCtxBubbles();removeAmenityUndo(a);return;}closeCtxBubbles();};
}
function roadSegmentOk(a,b){
  const len=Math.hypot(b.x-a.x,b.y-a.y);
  if(len<1)return{ok:true,br:false};
  const steps=Math.max(2,Math.min(14,Math.ceil(len/30)));
  let br=false;
  for(let i=0;i<=steps;i++){
    const t=i/steps,x=a.x+(b.x-a.x)*t,y=a.y+(b.y-a.y)*t;
    if(waterAt(x,y))br=true;
    // v223（审查 Q0）：桥判定同样只读规则地形（z11/120m），不随相机缩放变化。
    const t2=terrainAt(x,y);
    if(t2.elev!==null&&t2.elev<1)br=true;
  }
  return{ok:true,br};
}
// C14：拓扑连接（端点吸附/插入节点）、桥两端校验、主干道禁止断头
function nearestRoadSpot(x,y,skip){
  // v226（审查 Q8）：命中/吸附走平滑线（旧档弯道点选与视觉一致）；插入节点仍映射回 raw 段索引（raw 不改/不迁移）。
  let best=null;
  for(const r of roads){
    if(r===skip||!r.pts||r.pts.length<2)continue;
    const sp=roadSmoothPts(r);
    for(let k=1;k<sp.length;k++){
      const a=sp[k-1],b=sp[k];
      const dx=b.x-a.x,dy=b.y-a.y,L=dx*dx+dy*dy;
      if(L<1)continue;
      let t=((x-a.x)*dx+(y-a.y)*dy)/L;t=Math.max(0,Math.min(1,t));
      const px=a.x+dx*t,py=a.y+dy*t,d=Math.hypot(x-px,y-py);
      if(!best||d<best.d){
        // 映射回 raw 最近的段（供 insertIntoRoad 在旧路控制点里插节点；raw 控制点本身不重写）
        let ri=1,rd=Infinity;
        for(let j=1;j<r.pts.length;j++){
          const ra=r.pts[j-1],rb=r.pts[j],rx=rb.x-ra.x,ry=rb.y-ra.y,rl=rx*rx+ry*ry||1;
          let u=Math.max(0,Math.min(1,((px-ra.x)*rx+(py-ra.y)*ry)/rl));
          const qx=ra.x+rx*u,qy=ra.y+ry*u,dd=Math.hypot(px-qx,py-qy);
          if(dd<rd){rd=dd;ri=j;}
        }
        best={x:px,y:py,d,road:r,i:ri,t};
      }
    }
  }
  return best;
}
function recomputeRoadBr(r){
  if(!r.br)return;
  const br=[];
  for(let k=1;k<r.pts.length;k++)br.push(!!roadSegmentOk(r.pts[k-1],r.pts[k]).br);
  r.br=br;
}
function insertIntoRoad(r,idx,pt){
  const a=r.pts[idx-1],b=r.pts[idx];
  if(Math.hypot(pt.x-a.x,pt.y-a.y)<0.5||Math.hypot(pt.x-b.x,pt.y-b.y)<0.5)return;
  r.pts.splice(idx,0,{x:pt.x,y:pt.y});
  recomputeRoadBr(r);
}
const roadSnapMeta=new WeakMap();
function snapRoadGeometry(pts){
  const tol=6;
  const undo=new Map();
  const remember=(road)=>{
    if(!undo.has(road))undo.set(road,{road,pts:road.pts.map(q=>({x:q.x,y:q.y})),br:road.br?road.br.slice():null});
  };
  for(const idx of [0,pts.length-1]){
    const p=pts[idx];
    const hit=nearestRoadSpot(p.x,p.y);
    if(hit&&hit.d<=Math.max(tol,roadSnapTol(hit.road))){
      remember(hit.road);
      pts[idx]={x:hit.x,y:hit.y};
      insertIntoRoad(hit.road,hit.i,{x:hit.x,y:hit.y});
    }
  }
  return [...undo.values()];
}
function endpointDegree(rd,p){
  let n=0;
  for(const r of roads){
    if(r===rd||!r.pts)continue;
    for(let k=0;k<r.pts.length;k++){
      if(Math.hypot(r.pts[k].x-p.x,r.pts[k].y-p.y)<0.8){n++;break;}
    }
  }
  return n;
}
function bridgeRuns(br){
  const runs=[];let s=-1;
  for(let i=0;i<=br.length;i++){
    if(i<br.length&&br[i]){if(s<0)s=i;}
    else if(s>=0){runs.push([s,i-1]);s=-1;}
  }
  return runs;
}
function bridgeFloating(rd,d0,d1){
  if(!rd.br||!rd.br.some(Boolean))return false;
  const acc=(i)=>i<0?d0:i>=rd.br.length?d1:null;
  for(const [a,b] of bridgeRuns(rd.br)){
    const left=a>0&&!rd.br[a-1]?true:acc(a-1)>0;
    const right=b<rd.br.length-1&&!rd.br[b+1]?true:acc(b+1)>0;
    if(!left||!right)return true;
  }
  return false;
}
let roadLatch=null,pendingRoadInserts=[],roadOverlapLatch=false,roadBad=[],roadBadUntil=0;
function roadSegHit(a,b,c,d){
  const rx=b.x-a.x,ry=b.y-a.y,sx=d.x-c.x,sy=d.y-c.y;
  const den=rx*sy-ry*sx;if(Math.abs(den)<1e-6)return null;
  const t=((c.x-a.x)*sy-(c.y-a.y)*sx)/den,u=((c.x-a.x)*ry-(c.y-a.y)*rx)/den;
  if(t<-1e-6||t>1+1e-6||u<-1e-6||u>1+1e-6)return null;
  return {x:a.x+rx*t,y:a.y+ry*t,t,u};
}
function spotOnRoad(r,x,y){
  let best=null;
  for(let i=1;i<r.pts.length;i++){
    const a=r.pts[i-1],b=r.pts[i],dx=b.x-a.x,dy=b.y-a.y,L=dx*dx+dy*dy;
    if(L<1)continue;
    let t=((x-a.x)*dx+(y-a.y)*dy)/L;t=Math.max(0,Math.min(1,t));
    const px=a.x+dx*t,py=a.y+dy*t,d=Math.hypot(x-px,y-py);
    if(!best||d<best.d)best={i,x:px,y:py,d};
  }
  return best;
}
function findRoadHit(a,b){
  // v226（Q8）：新路与旧路的相交/重叠也按旧路平滑线判断（旧档弯道不会因 raw 折线误判/漏判）
  let best=null;
  for(const r of roads){
    if(!r.pts||r.pts.length<2)continue;
    const sp=roadSmoothPts(r);
    for(let i=1;i<sp.length;i++){
      const p=sp[i-1],q=sp[i];
      const h=roadSegHit(a,b,p,q);
      if(h&&h.t>0.03){if(!best||h.t<best.t)best={x:h.x,y:h.y,t:h.t,road:r,overlap:false};}
      const db=segDist(b.x,b.y,p,q);
      if(db<2.2&&Math.hypot(b.x-a.x,b.y-a.y)>1){
        const a1=Math.atan2(b.y-a.y,b.x-a.x),a2=Math.atan2(q.y-p.y,q.x-p.x);
        // v204：重叠判定用无向夹角（反向沿已有路画也算重叠，避免重复路）
        // v205：终点贴着已有路且同向 → 直接判重叠（长直线段 collinear 时 roadSegHit 会当成 t 很小的“相交”，之前会漏判）
        const rawA=Math.abs(a1-a2)%Math.PI;const da=Math.min(rawA,Math.PI-rawA);
        if(da<0.18)return{x:b.x,y:b.y,t:1,road:r,overlap:true};
      }
    }
  }
  return best;
}
function drawRoadLatchHint(c=ctx){
  if(!roadLatch||CLEAN)return;
  const p=w2s(roadLatch.x,roadLatch.y);
  c.save();
  c.beginPath();c.arc(p.x,p.y,10.5,0,Math.PI*2);
  c.strokeStyle="#2f7f4a";c.lineWidth=1.8;c.setLineDash([3,3]);c.stroke();c.setLineDash([]);
  const text=roadLatch.overlap?"与已有道路重叠 · 松手不画":"将接入已有路 · 松手完成（继续拖可穿越）";
  c.font='12px "PingFang SC",system-ui,sans-serif';
  const tw=c.measureText(text).width,bx=Math.max(8,Math.min(W-tw-24,p.x-tw/2-9)),by=Math.max(8,p.y-48);
  c.fillStyle="rgba(255,253,247,.96)";c.strokeStyle="rgba(47,93,58,.22)";c.lineWidth=1;
  c.beginPath();c.roundRect?c.roundRect(bx,by,tw+18,24,6):c.rect(bx,by,tw+18,24);c.fill();c.stroke();
  c.fillStyle="#1c241c";c.fillText(text,bx+9,by+16);
  c.restore();
}
function commitRoadPath(pathPts,level,extraInserts){
  const curve=roadCurvePts(pathPts,45,level);
  const snapper=snapRoadGeometry(curve);
  const snapMap=new Map(snapper.map(u=>[u.road,u]));
  for(const ins of extraInserts||[]){
    const r=ins.road;if(!r||!r.pts)continue;
    if(!snapMap.has(r))snapMap.set(r,{road:r,pts:r.pts.map(q=>({x:q.x,y:q.y})),br:r.br?r.br.slice():null});
    const spot=spotOnRoad(r,ins.pt.x,ins.pt.y);
    if(spot)insertIntoRoad(r,spot.i,{x:spot.x,y:spot.y});
  }
  const snapperArr=[...snapMap.values()];
  const br=[];
  for(let i=1;i<curve.length;i++)br.push(!!roadSegmentOk(curve[i-1],curve[i]).br);
  const rd={pts:curve,level,br,curve:true};
  const lenBefore=roads.length; // v223（审查 Q6）：拒绝时回滚到本路入列前，避免 autoConnect 的 spur 被 pop 后留下幽灵路
  roads.push(rd);invalidateRoads();
  const idx=roads.length-1;
  let g=getRoadGraph();
  let segs=g.segments.filter(s=>s.road===idx);
  let conn=segs.some(s=>s.connected);
  if(!conn&&autoConnectRoad(rd)){g=getRoadGraph();segs=g.segments.filter(s=>s.road===idx);conn=segs.some(s=>s.connected);toast("已自动接入最近路");}
  const d0=endpointDegree(rd,curve[0]),d1=endpointDegree(rd,curve[curve.length-1]);
  let ok=true,why="";
  if(roads.length>1&&(level==="express"||level==="avenue")&&(!conn||(d0<1&&d1<1))){ok=false;why="这条路还没接上：先接一段路";}
  if(bridgeFloating(rd,d0,d1)){ok=false;why="桥必须两端接路，不能悬空（先画两岸接驳路）";}
  if(!ok){
    roads.length=lenBefore; // 同时移除 rd 与 autoConnect 追加的 spur（原 roads.pop() 只弹掉最后一条 spur）
    for(const u of snapperArr){u.road.pts=u.pts;if(u.br)u.road.br=u.br;}
    invalidateRoads();toast(why);showReason("道路",why);return null;
  }
  roadSnapMeta.set(rd,snapperArr.map(u=>({
    road:u.road,
    beforePts:u.pts,
    beforeBr:u.br,
    afterPts:u.road.pts.map(q=>({x:q.x,y:q.y})),
    afterBr:u.road.br?u.road.br.slice():null,
  })));
  return rd;
}
const COLORS={
  res:["#e98a4b","#f2b36b","#e26d5c","#d98e73"],
  com:["#2e86ab","#4f9da6","#356c8a","#7b5e7b"],
  park:["#a8c97f","#b8d49a","#9fc07a"]
};
// C9a：用地按连通片区成组；一个片区 1 个等级色，不再逐格随机
const LAND_COLORS={
  res:["#f2b36b","#e98a4b","#e26d5c"],
  com:["#7fb0ae","#4f9da6","#2e86ab"],
  park:["#b8d49a","#a8c97f","#8fb86a"]
};
const LAND_CELL=120;
const LANDSAMPLE=qs.get("landsample")||"";
const LAND_POP={1:280,2:480,3:1150},LAND_JOBS={1:120,2:300,3:900};
const cloneLand=v=>v?JSON.parse(JSON.stringify(v)):null;
let landDistrictSeq=0;
function landCellOk(cx,cy){
  const h=LAND_CELL/2-1;
  for(const [dx,dy] of [[0,0],[h,h],[-h,h],[h,-h],[-h,-h]]){
    if(waterAt(cx+dx,cy+dy)||!canBuild(cx+dx,cy+dy))return false;
  }
  const t=terrainAt(cx,cy);
  return t.elev!==null&&t.buildable;
}
// C7：派生路网图（不写存档）；节点=端点/路口，连通=接入种子连通网
const SEED={x:2500,y:2500},SEED_R=2000,ROAD_JOIN=6; // 默认起步块中心 [0,5000]²，和 resetView 一致
let roadGraph=null;
function segPointDist(px,py,ax,ay,bx,by){
  const dx=bx-ax,dy=by-ay,L=dx*dx+dy*dy;
  if(L<1e-9)return Math.hypot(px-ax,py-ay);
  let t=((px-ax)*dx+(py-ay)*dy)/L;t=Math.max(0,Math.min(1,t));
  return Math.hypot(px-(ax+dx*t),py-(ay+dy*t));
}
function segIntersect(a,b,c,d){
  const rx=b.x-a.x,ry=b.y-a.y,sx=d.x-c.x,sy=d.y-c.y;
  const den=rx*sy-ry*sx;if(Math.abs(den)<1e-9)return null;
  const t=((c.x-a.x)*sy-(c.y-a.y)*sx)/den,u=((c.x-a.x)*ry-(c.y-a.y)*rx)/den;
  if(t<-1e-6||t>1+1e-6||u<-1e-6||u>1+1e-6)return null;
  return {x:a.x+t*rx,y:a.y+t*ry};
}
function getRoadGraph(){
  if(roadGraph)return roadGraph;
  const rs=roads;
  const nodes=[],nodeMap=new Map();
  const keyOf=(x,y)=>Math.round(x*2)/2+","+Math.round(y*2)/2;
  const addNode=(x,y)=>{
    const k=keyOf(x,y);let n=nodeMap.get(k);
    if(!n){n={x:Math.round(x*2)/2,y:Math.round(y*2)/2,roads:new Set()};nodeMap.set(k,n);nodes.push(n);}
    return n;
  };
  const valid=[];
  for(let i=0;i<rs.length;i++){
    const r=rs[i];
    if(!r.pts||r.pts.length<2){valid.push(false);continue;}
    valid.push(true);
    addNode(r.pts[0].x,r.pts[0].y).roads.add(i);
    addNode(r.pts[r.pts.length-1].x,r.pts[r.pts.length-1].y).roads.add(i);
  }
  // 路口：线段相交（不同道路）
  for(let i=0;i<rs.length;i++){
    if(!valid[i])continue;
    const ri=rs[i];
    for(let j=i+1;j<rs.length;j++){
      if(!valid[j])continue;
      const rj=rs[j];
      if(!!ri.elev!==!!rj.elev)continue; // 高架/地面不互通：只有匝道端点/平交才连接
      let hitNode=null;
      for(let a=1;a<ri.pts.length&&!hitNode;a++)for(let b=1;b<rj.pts.length&&!hitNode;b++){
        const p=segIntersect(ri.pts[a-1],ri.pts[a],rj.pts[b-1],rj.pts[b]);
        if(p)hitNode=p;
      }
      if(hitNode){const n=addNode(hitNode.x,hitNode.y);n.roads.add(i);n.roads.add(j);}
    }
  }
  // 连通性：不动点/按连通分量（修复“先画西岸环线、后画桥接入，环线永远 conn=false”的单遍问题）
  // 规则保留：首条路须从种子 2km 内起笔；其余道路只要与“连到种子”的连通分量相连（共享路口/端点≤6m 邻接）就都算 connected。
  // 连通关系用下面的并查集（共享节点 + 端点 6m 邻接）求连通分量，再按“分量内是否有种子路”一次性判定。
  // 组件（并查集）：共享节点 + 端点 6m 邻接都合并
  const nearPairs=[];
  for(let i=0;i<rs.length;i++){
    if(!valid[i])continue;
    for(let j=i+1;j<rs.length;j++){
      if(!valid[j])continue;
      let near=false;
      for(const e of [rs[i].pts[0],rs[i].pts[rs[i].pts.length-1]]){
        for(let k=1;k<rs[j].pts.length;k++){
          if(segPointDist(e.x,e.y,rs[j].pts[k-1].x,rs[j].pts[k-1].y,rs[j].pts[k].x,rs[j].pts[k].y)<=ROAD_JOIN){near=true;break;}
        }
        if(near)break;
      }
      if(!near)for(const e of [rs[j].pts[0],rs[j].pts[rs[j].pts.length-1]]){
        for(let k=1;k<rs[i].pts.length;k++){
          if(segPointDist(e.x,e.y,rs[i].pts[k-1].x,rs[i].pts[k-1].y,rs[i].pts[k].x,rs[i].pts[k].y)<=ROAD_JOIN){near=true;break;}
        }
        if(near)break;
      }
      if(near)nearPairs.push([i,j]);
    }
  }
  const parent=rs.map((_,i)=>i);
  const find=i=>{while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i];}return i;};
  const union=(a,b)=>{a=find(a);b=find(b);if(a!==b)parent[b]=a;};
  for(const n of nodes){const arr=[...n.roads];for(let k=1;k<arr.length;k++)union(arr[0],arr[k]);}
  for(const [a,b] of nearPairs)union(a,b);
  // 连通性：不动点——先找“种子分量”（首条路从种子 2km 内起笔），分量内所有道路/路段都 connected
  const conn=new Array(rs.length).fill(false);
  const seedRoots=new Set();
  if(valid[0]){
    const r0=rs[0];
    if(Math.hypot(r0.pts[0].x-SEED.x,r0.pts[0].y-SEED.y)<=SEED_R)seedRoots.add(find(0));
  }
  for(let i=0;i<rs.length;i++)if(valid[i]&&seedRoots.has(find(i)))conn[i]=true;
  const compIds=new Map(),components=[],segments=[];
  for(let i=0;i<rs.length;i++){
    if(!valid[i])continue;
    const r=rs[i],root=find(i);
    let cid=compIds.get(root);
    if(!cid){cid="c"+compIds.size;compIds.set(root,cid);components.push({id:cid,roads:[],connectedToSeed:false});}
    const comp=components[compIds.size-1]&&components.find(c=>c.id===cid);
    comp.roads.push(i);if(conn[i])comp.connectedToSeed=true;
    for(let k=1;k<r.pts.length;k++){
      segments.push({road:i,level:r.level,connected:conn[i],componentId:cid,bridgeSegments:!!(r.br&&r.br[k-1]),a:r.pts[k-1],b:r.pts[k]});
    }
  }
  const rank={lane:1,street:2,avenue:3,express:4};
  const junctions=[];
  for(const n of nodes){
    let deg=0,lvl="lane";
    for(const sg of segments){
      const d=segPointDist(n.x,n.y,sg.a.x,sg.a.y,sg.b.x,sg.b.y);
      if(d>1.2)continue;
      const ea=Math.hypot(sg.a.x-n.x,sg.a.y-n.y)<1.2,eb=Math.hypot(sg.b.x-n.x,sg.b.y-n.y)<1.2;
      deg+=(ea||eb)?1:2;
      if((rank[sg.level]||1)>(rank[lvl]||1))lvl=sg.level;
    }
    if(deg>=3)junctions.push({x:n.x,y:n.y,degree:deg,level:lvl});
  }
  roadGraph={nodes:nodes.map(n=>({x:n.x,y:n.y,roads:[...n.roads]})),segments,components,junctions};
  window.__bcityRoadNetwork=roadGraph;
  return roadGraph;
}
function connectedRoadDist(x,y){
  const g=getRoadGraph();let best=Infinity;
  for(const s of g.segments){
    if(!s.connected)continue;
    const d=segPointDist(x,y,s.a.x,s.a.y,s.b.x,s.b.y);
    if(d<best)best=d;
  }
  return best;
}
function nearestConnectedRoadPoint(x,y){
  const g=getRoadGraph();let best=null;
  for(const s of g.segments){
    if(!s.connected)continue;
    const dx=s.b.x-s.a.x,dy=s.b.y-s.a.y,L=dx*dx+dy*dy||1;
    const t=Math.max(0,Math.min(1,((x-s.a.x)*dx+(y-s.a.y)*dy)/L));
    const px=s.a.x+t*dx,py=s.a.y+t*dy,d=Math.hypot(x-px,y-py);
    if(!best||d<best.d)best={d,x:px,y:py,level:s.level};
  }
  return best;
}
function autoConnectRoad(rd){
  const g=getRoadGraph();
  const ends=[rd.pts[0],rd.pts[rd.pts.length-1]];
  let best=null;
  for(const end of ends){
    const np=nearestConnectedRoadPoint(end.x,end.y);
    // v204：修 bug——原来和 best.end.d（undefined）比较，永远只接起点端；改为和 best.np.d 比，选更近的一端
    if(np&&np.d<=220&&(!best||np.d<best.np.d))best={end,np};
  }
  if(!best)return false;
  // 不跨水：采样直线，遇水就不自动接
  for(let t=0;t<=1;t+=0.1){
    const x=best.end.x+(best.np.x-best.end.x)*t,y=best.end.y+(best.np.y-best.end.y)*t;
    if(waterAt(x,y))return false;
  }
  const spLevel=rd.level==='express'?'avenue':(rd.level||'lane');
  const spur={pts:[{x:best.end.x,y:best.end.y},{x:best.np.x,y:best.np.y}],level:spLevel,br:[false],curve:false};
  roads.push(spur);invalidateRoads();
  return true;
}
function roadDistAt(x,y){
  const g=getRoadGraph();let best=1500;
  for(const s of g.segments){
    if(!s.connected)continue;
    const d=segPointDist(x,y,s.a.x,s.a.y,s.b.x,s.b.y);
    if(d<best)best=d;
    if(best<1)break;
  }
  return best;
}
// C9a ?landsample 兼容：debug 样张用 all roads；玩家路径仍用 C7 connectedRoadDist/roadDistAt
function anyRoadDistAt(x,y){
  let best=1500;
  for(const r of roads){
    const stp=Math.max(1,Math.floor(r.pts.length/10));
    for(let i=0;i<r.pts.length;i+=stp){
      const d=Math.hypot(r.pts[i].x-x,r.pts[i].y-y);
      if(d<best)best=d;
    }
  }
  return best;
}
function landFields(cx,cy,use){
  const t=terrainAt(cx,cy);
  const b=terrainBias(cx,cy);
  const flood=t.floodRisk||0,slope=(t.slope===null?0:(t.slope||0)),scenic=t.scenic||0,wd=t.waterDist;
  const rd=LANDSAMPLE?anyRoadDistAt(cx,cy):roadDistAt(cx,cy),cd=Math.hypot(cx,cy);
  const access=Math.max(0,Math.min(1,1-rd/1200));
  const centrality=Math.max(0,Math.min(1,1-cd/3200));
  const dens=b.density||0;
  let level=2;
  if(cd<1400&&rd<900&&dens>.3&&flood<.4&&slope<=.08)level=3;
  else if(cd>2000||rd>1000||dens<.4||flood>.5||slope>.08)level=1;
  if(slope>.09)level=1;
  if(use!=="park"&&flood>.45)level=1;
  if(use==="park"&&(flood>.35||wd<300||scenic>.5))level=Math.max(level,2);
  level=Math.max(1,Math.min(3,level));
  const lv=Math.round(100*(0.3+0.7*access)*(0.4+0.6*centrality)*(1-0.5*flood)*(0.6+0.4*scenic)*(0.7+0.3*dens));
  return {
    use,level,color:LAND_COLORS[use][level-1],
    landValue:Math.max(0,Math.min(100,lv)),
    population:use==="res"?LAND_POP[level]:0,
    jobs:use==="com"?LAND_JOBS[level]:0,
    service:{school:0,hospital:0},
    terrain:{elev:t.elev,slope:t.slope,waterDist:wd,floodRisk:flood,scenic}
  };
}
function collectLandDistrict(seed,use){
  const seen=new Set(),stack=seed.slice(),out=[];
  while(stack.length){
    const k=stack.pop();if(seen.has(k))continue;seen.add(k);
    const v=land.get(k);if(!v||v.type!==use)continue;
    out.push(k);
    const [i,j]=k.split(",").map(Number);
    stack.push((i+1)+","+j,(i-1)+","+j,i+","+(j+1),i+","+(j-1));
  }
  return out;
}
function applyLandDistrict(cells,use){
  if(!cells.length)return;
  let sx=0,sy=0;
  for(const k of cells){const [i,j]=k.split(",").map(Number);sx+=(i+.5)*LAND_CELL;sy+=(j+.5)*LAND_CELL;}
  const f=landFields(sx/cells.length,sy/cells.length,use);
  const did=++landDistrictSeq;
  for(const k of cells){
    const v=land.get(k)||{type:use};
    Object.assign(v,{type:use,use,level:f.level,color:f.color,landValue:f.landValue,population:f.population,jobs:f.jobs,service:f.service,terrain:f.terrain,d:did});
    land.set(k,v);
  }
}
function paintDistrictAt(x,y,use,rad){
  const touched=[];
  const i0=Math.floor((x-rad)/LAND_CELL),i1=Math.floor((x+rad)/LAND_CELL);
  const j0=Math.floor((y-rad)/LAND_CELL),j1=Math.floor((y+rad)/LAND_CELL);
  for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
    const cx=(i+.5)*LAND_CELL,cy=(j+.5)*LAND_CELL;
    if(Math.hypot(cx-x,cy-y)>rad)continue;
    if(!landCellOk(cx,cy))continue;
    const k=i+","+j;land.set(k,{type:use});touched.push(k);
  }
  if(touched.length)applyLandDistrict(collectLandDistrict(touched,use),use);
}
function buildLandSample(){
  const bx=cam.x||0,by=cam.y||0;
  if(terrainAt(bx,by).elev===null){
    buildLandSample.t=(buildLandSample.t||0)+1;
    if(buildLandSample.t<80)setTimeout(buildLandSample,600);
    return;
  }
  buildLandSample.t=0;
  const spots=[
    [-420,-360,"com",240],[380,-300,"com",220],[-260,420,"res",260],[520,520,"res",280],
    [-1050,-780,"res",300],[1080,-940,"res",300],[-1150,900,"res",320],[1200,1050,"res",320],
    [-2100,500,"res",300],[2200,-600,"res",300],[-600,2100,"park",300],[1600,2100,"park",280],
    [-1600,900,"res",260],[1900,1200,"res",260],[-900,-1500,"res",260],[1500,-1500,"park",260]
  ];
  const findOk=(x,y)=>{
    if(anyRoadDistAt(x,y)>1100)return null;
    if(waterAt(x,y)||!canBuild(x,y))return null;
    const t=terrainAt(x,y);
    if(t.elev===null||!t.buildable)return null;
    return {x,y,t};
  };
  for(const [dx,dy,use,rad] of spots){
    let hit=findOk(bx+dx,by+dy);
    if(!hit){
      for(let r=180;r<=720&&!hit;r+=120)for(let k=0;k<8&&!hit;k++){
        const a=k*Math.PI/4;hit=findOk(bx+dx+Math.cos(a)*r,by+dy+Math.sin(a)*r);
      }
    }
    if(!hit)continue;
    const u=(hit.t.floodRisk>.25||hit.t.waterDist<450)?"park":use;
    paintDistrictAt(hit.x,hit.y,u,rad);
  }
  window.__sampleReady=true;
  recomputeService();
  requestRender();
}
// C4：设施服务覆盖/容量（radius/capacity/cost/accessOk；service 写回用地格）
// v198：设施容量校准（F-15）——旧 1800/5000 在 3–5 万人城会出现「学校 4.6×、医院 2.6× 超容」且玩家需放十几所才不红；
// 校准为 school 9000 / hospital 30000（约为 5 万人城 2–3 校 / 1–2 院不超容）。旧档 1800/5000 在 ensureFacility 自动迁移。
const FACILITY_DEF={school:{radius:800,capacity:9000,cost:1},hospital:{radius:1500,capacity:30000,cost:3}};
const FAC_CN={school:"学校",hospital:"医院"};
const FACILITY_LEGACY_CAP={school:1800,hospital:5000};
let serviceView="";
let serviceStats={coverage:{school:0,hospital:0},count:{school:0,hospital:0},capacity:{school:0,hospital:0},demand:{school:0,hospital:0}};
function facilityDef(type){return FACILITY_DEF[type]||FACILITY_DEF.school;}
function ensureFacility(a){
  if(!a)return a;const d=facilityDef(a.type);
  if(a.radius===undefined)a.radius=d.radius;
  // 旧默认容量（1800/5000）迁移到 v198 校准值；显式自定义容量保留
  if(a.capacity===undefined||a.capacity===FACILITY_LEGACY_CAP[a.type])a.capacity=d.capacity;
  if(a.cost===undefined)a.cost=d.cost;
  if(a.accessOk===undefined)a.accessOk=true;
  return a;
}
function ensureAllFacilities(){for(const a of amenities)ensureFacility(a);}
function cellDemand(v,type){if(!v)return 0;const pop=v.population||0,jobs=v.jobs||0;return type==="school"?pop:pop+jobs*0.5;}
function recomputeService(){
  ensureAllFacilities();
  const coverage={school:0,hospital:0},count={school:0,hospital:0},capacity={school:0,hospital:0},demand={school:0,hospital:0};
  const facs={school:[],hospital:[]};
  for(const a of amenities){if(!facs[a.type])continue;facs[a.type].push(a);count[a.type]++;capacity[a.type]+=a.capacity||0;a._raw=new Map();a._weight=0;}
  const cells=[];
  for(const [k,v] of land){
    if(!v||!v.use)continue;
    const [i,j]=k.split(",").map(Number);
    cells.push({k,v,x:(i+.5)*LAND_CELL,y:(j+.5)*LAND_CELL});
  }
  for(const type of ["school","hospital"])for(const a of facs[type]){
    const rad=a.radius||800;
    for(const c of cells){
      const raw=Math.max(0,1-Math.hypot(c.x-a.x,c.y-a.y)/rad);
      if(raw<=0)continue;
      a._raw.set(c.k,raw);
      a._weight+=cellDemand(c.v,type)*raw;
    }
    a._factor=(a.capacity>0&&a._weight>a.capacity)?0.7:1;
  }
  for(const c of cells){
    const sv={school:0,hospital:0};
    for(const type of ["school","hospital"])for(const a of facs[type]){
      const raw=a._raw.get(c.k);if(!raw)continue;
      sv[type]=Math.max(sv[type],raw*a._factor);
    }
    c.v.service={school:+sv.school.toFixed(3),hospital:+sv.hospital.toFixed(3)};
  }
  for(const type of ["school","hospital"]){
    let dsum=0,wsum=0;
    for(const c of cells){
      const dem=cellDemand(c.v,type);if(!dem)continue;
      dsum+=dem;wsum+=dem*(c.v.service[type]||0);demand[type]+=dem;
    }
    coverage[type]=dsum?+(wsum/dsum).toFixed(3):0;
  }
  serviceStats={coverage,count,capacity,demand};
  return serviceStats;
}
function canPlaceFacility(type,x,y){
  if(!type||!FACILITY_DEF[type])return {ok:false,why:"未知设施类型"};
  if(!isPrepared(x,y))return {ok:false,why:"先整地，再放设施"};
  const t=terrainAt(x,y);
  if(t.elev===null&&!NODEM)return {ok:false,why:"地形数据未就绪（未知 DEM），不可建"};
  if(t.elev!==null&&!t.buildable)return {ok:false,why:"地形不可建（水域/陡坡）"};
  const rd=connectedRoadDist(x,y);
  if(rd>60&&!blockAccessAt(x,y))return {ok:false,why:`设施入口必须贴已连通道路（最近 ${Math.round(rd)}m，需 ≤60m）`};
  return {ok:true,rd:blockAccessAt(x,y)?Math.min(rd,60):rd};
}
// FIX-LIFE P1（F-06）：设施放置自动吸附（不改放置规则；仅“入口离路太远”类失败时，在 180m 内找最近合法临路落点）。
// 地形/水域/未整地/UGB 等失败保持原提示，不吸附。
function facilityEntranceFail(chk){return !!(chk&&!chk.ok&&/入口必须贴已连通道路/.test(String(chk.why||"")));}
function facilitySnapCandidates(type,x0,y0,maxD){
  const R=maxD+1,out=[],seen=new Set();
  const want=type==="school"?"school":type==="hospital"?"hospital":"";
  const add=(x,y,pri)=>{
    const d=Math.hypot(x-x0,y-y0);if(d>R)return;
    const k=Math.round(x/30)+","+Math.round(y/30);if(seen.has(k))return;seen.add(k);
    out.push({x,y,d,pri});
  };
  const near=Math.hypot;
  // 1) 已画区格（land）：同用途优先，其次其它已画区格
  for(const [k,v] of land){
    const [i,j]=k.split(",").map(Number);const cx=(i+.5)*LAND_CELL,cy=(j+.5)*LAND_CELL;
    if(near(cx-x0,cy-y0)>R)continue;
    const use=(v&&(v.zoneType||v.use||v.type))||"";
    add(cx,cy,(want&&use===want)?0:1);
  }
  // 2) 沿道路两侧 45m 的临路点（贴着路但不压路；需已整地/可建，逐点走 canPlaceFacility 校验）
  for(const r of roads){
    const pts=(r&&r.pts)||[];
    for(let i=1;i<pts.length;i++){
      const a=pts[i-1],b=pts[i];const len=Math.hypot(b.x-a.x,b.y-a.y);if(len<1)continue;
      const ux=(b.x-a.x)/len,uy=(b.y-a.y)/len,nx=-uy,ny=ux;
      for(let t=0;t<=len;t+=60){
        const px=a.x+ux*t,py=a.y+uy*t;
        if(Math.abs(px-x0)>R+60||Math.abs(py-y0)>R+60)continue;
        add(px+nx*45,py+ny*45,1);add(px-nx*45,py-ny*45,1);
      }
    }
  }
  // 3) 已整地（prep）：矩形/圆笔刷/格采样（60m 步长）+ 边缘/外沿采样（v213：刚整好的地块常离路 60m 边缘才合法，
  //    点地块中间时也能吸到临路边缘；规则不变，最终仍逐点走 canPlaceFacility：已整地+可建+临路≤60m）
  const step=60;
  for(const c of prep){
    if(c.cx!==undefined){
      const ca=Math.cos(c.ang||0),sa=Math.sin(c.ang||0);
      for(let u=-c.w/2+step/2;u<c.w/2;u+=step)for(let v=-c.h/2+step/2;v<c.h/2;v+=step)add(c.cx+u*ca-v*sa,c.cy+u*sa+v*ca,2);
      // 四条边（20m 步长，含边界）：紧贴道路的那条边常是唯一合法带
      const es=20;
      for(let u=-c.w/2;u<=c.w/2+0.01;u+=es){add(c.cx+u*ca-(-c.h/2)*sa,c.cy+u*sa+(-c.h/2)*ca,2);add(c.cx+u*ca-(c.h/2)*sa,c.cy+u*sa+(c.h/2)*ca,2);}
      for(let v=-c.h/2;v<=c.h/2+0.01;v+=es){add(c.cx+(-c.w/2)*ca-v*sa,c.cy+(-c.w/2)*sa+v*ca,2);add(c.cx+(c.w/2)*ca-v*sa,c.cy+(c.w/2)*sa+v*ca,2);}
    }else if(c.cell){
      for(let x=c.x+step;x<c.x+c.w;x+=LAND_CELL)for(let y=c.y+step;y<c.y+c.h;y+=LAND_CELL)add(x,y,2);
      const es=20;
      for(let x=c.x;x<=c.x+c.w+0.01;x+=es){add(x,c.y,2);add(x,c.y+c.h,2);}
      for(let y=c.y;y<=c.y+c.h+0.01;y+=es){add(c.x,y,2);add(c.x+c.w,y,2);}
    }else if(c.r){
      for(let dx=-c.r+step/2;dx<c.r;dx+=step)for(let dy=-c.r+step/2;dy<c.r;dy+=step){if(Math.hypot(dx,dy)<=c.r)add(c.x+dx,c.y+dy,2);}
      // 圆笔刷外沿（r-4，isPrepared 用 < r）：靠路一侧可吸附
      const rr=Math.max(20,c.r-4);
      for(let k=0;k<360;k+=12)add(c.x+Math.cos(k*Math.PI/180)*rr,c.y+Math.sin(k*Math.PI/180)*rr,2);
    }
  }
  out.sort((a,b)=>(a.pri-b.pri)||(a.d-b.d));
  return out;
}
function findFacilitySnap(type,x0,y0,maxD=180){
  let cands=[];try{cands=facilitySnapCandidates(type,x0,y0,maxD);}catch(e){return null;}
  if(!cands.length)return null;
  let tried=0;const valid=[];
  for(const c of cands){
    if(c.d<1)continue;
    if(tried++>600)break;
    if(amenities.some(a=>Math.hypot(a.x-c.x,a.y-c.y)<30))continue;
    const chk=canPlaceFacility(type,c.x,c.y);
    if(!chk.ok)continue;
    let uc={ok:true};try{uc=ugbValidateOp([cellKey(c.x,c.y)],{x:c.x,y:c.y},"amenity");}catch(e){uc={ok:true};}
    if(!uc.ok)continue;
    valid.push({x:c.x,y:c.y,d:c.d,rd:chk.rd,pri:c.pri});
  }
  if(!valid.length)return null;
  // 优先“贴路但不压路”（入口 25–60m）；没有则回退到任意合法点（含贴路中线）
  const prefer=valid.filter(v=>v.rd>=25&&v.rd<=60);
  const pick=(prefer.length?prefer:valid).slice().sort((a,b)=>(a.pri-b.pri)||(a.d-b.d))[0];
  return {x:pick.x,y:pick.y,d:pick.d};
}
function addFacility(type,x,y,opts){
  if(!type||!FACILITY_DEF[type])return {ok:false,why:"未知设施类型"};
  // v228：设施占独立校园地块（2×2=240m）；不再叠在住宅/商业用地上
  let plot=(opts&&opts.plot)||campusPlotFor(type,x,y,{maxR:(opts&&opts.maxR)||180});
  if(!plot){const why="学校/医院需要一块独立的 240×240m 空地（2×2 格，不压楼、不压路、贴路或街区内）；先留空地或拆掉占位楼";toast(why);return {ok:false,why};}
  const hadSnap=!!ugbOpSnapshot;if(!hadSnap)ugbBeginOp();
  const uc=ugbValidateOp(plot.cells.map(k=>cellKey((Math.floor(+k.split(",")[0])+.5)*LAND_CELL,(Math.floor(+k.split(",")[1])+.5)*LAND_CELL)),{x:plot.cx,y:plot.cy},"amenity");
  if(!uc.ok){toast(uc.why);if(!hadSnap)ugbEndOp();return {ok:false,why:uc.why};}
  const zid="z"+(++zoneSeq);
  for(const k of plot.cells){
    const [ci,cj]=k.split(",").map(Number),cx=(ci+.5)*LAND_CELL,cy=(cj+.5)*LAND_CELL;
    const old=land.get(k),before=cloneLand(old);
    const cell=zoneCellFor(cx,cy,type,1,zid,1);
    if((old&&old.blk)||plot.block)cell.blk=1;
    if(old&&old.mix)cell.mix=1;
    land.set(k,cell);recLand(k,before,cloneLand(cell));
  }
  const d=facilityDef(type);
  const a={type,x:plot.cx,y:plot.cy,radius:(opts&&opts.radius)||d.radius,capacity:(opts&&opts.capacity)||d.capacity,cost:d.cost,accessOk:true,plot:{x0:plot.x0,y0:plot.y0,x1:plot.x1,y1:plot.y1}};
  amenities.push(a);recAmenAdd(a);
  ugbAbsorb(plot.cells.map(k=>cellKey((Math.floor(+k.split(",")[0])+.5)*LAND_CELL,(Math.floor(+k.split(",")[1])+.5)*LAND_CELL)),{x:plot.cx,y:plot.cy});
  commitEdit("设施");
  invalidateZones();buildingCacheKey="";buildingStatsCache=null;
  if(growthState){growthState.stale=true;try{refreshGrowthCandidates(growthStateKey());growthState.stale=false;}catch(e){}}
  recomputeService();if(!hadSnap)ugbEndOp();saveWorld();requestRender();
  return {ok:true,facility:a,plot};
}
// C9b：多片 UGB（持久）+ H3 邻域快照/120m 扩展
const UGB_CELL=120;
let ugb=[],ugbSetCache=null,ugbSeq=0,ugbOpSnapshot=null;
const cellKey=(x,y)=>Math.floor(x/UGB_CELL)+","+Math.floor(y/UGB_CELL);
const cellCenterOf=k=>{const [i,j]=k.split(",").map(Number);return {x:(i+.5)*UGB_CELL,y:(j+.5)*UGB_CELL};};
const cloneUGB=()=>JSON.parse(JSON.stringify(ugb));
function ugbInvalidate(){ugbSetCache=null;}
function ugbSet(){if(!ugbSetCache){ugbSetCache=new Set();for(const p of ugb)for(const k of p.cells)ugbSetCache.add(k);}return ugbSetCache;}
function ugbStats(){const set=ugbSet();return {pieces:ugb.length,areaKm2:+(set.size*UGB_CELL*UGB_CELL/1e6).toFixed(2),cells:set.size};}
function ugbBeginOp(){if(!ugbOpSnapshot)ugbOpSnapshot={set:new Set(ugbSet()),first:ugb.length===0};}
function ugbEndOp(){ugbOpSnapshot=null;}
function ugbSnapSet(){return ugbOpSnapshot?ugbOpSnapshot.set:ugbSet();}
function cellAdjacentToSet(k,set){
  const [i,j]=k.split(",").map(Number);
  for(let di=-1;di<=1;di++)for(let dj=-1;dj<=1;dj++){
    if(!di&&!dj)continue;
    if(set.has((i+di)+","+(j+dj)))return true;
  }
  return false;
}
function cellsCircle(x,y,r){
  const out=[];
  const i0=Math.floor((x-r)/UGB_CELL),i1=Math.floor((x+r)/UGB_CELL);
  const j0=Math.floor((y-r)/UGB_CELL),j1=Math.floor((y+r)/UGB_CELL);
  for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
    const cx=(i+.5)*UGB_CELL,cy=(j+.5)*UGB_CELL;
    if(Math.hypot(cx-x,cy-y)<=r)out.push(i+","+j);
  }
  return out;
}
function cellsRect(cx,cy,w,h,ang){
  const out=[],ca=Math.cos(ang),sa=Math.sin(ang);
  const rad=Math.hypot(w,h)/2;
  const i0=Math.floor((cx-rad)/UGB_CELL),i1=Math.floor((cx+rad)/UGB_CELL);
  const j0=Math.floor((cy-rad)/UGB_CELL),j1=Math.floor((cy+rad)/UGB_CELL);
  for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
    const px=(i+.5)*UGB_CELL-cx,py=(j+.5)*UGB_CELL-cy;
    const u=px*ca+py*sa,v=-px*sa+py*ca;
    if(Math.abs(u)<=w/2&&Math.abs(v)<=h/2)out.push(i+","+j);
  }
  return out;
}
// 飞地/新片规则（P0）：与已有 UGB 不接壤时，anchor 位于已连通道路（含桥头/桥面端点）≤120m 可开新片；
// 仍要求接路网、受地形/临路≤150m/7.8km² 预算约束，避免全图乱铺。
const UGB_NEW_PIECE_R=120;
function ugbValidateOp(cells,anchor,kind){
  const set=ugbSnapSet();
  const first=ugbOpSnapshot?ugbOpSnapshot.first:(ugb.length===0);
  const cd=connectedRoadDist(anchor.x,anchor.y);
  if(first){
    if(Math.hypot(anchor.x-SEED.x,anchor.y-SEED.y)>SEED_R)return {ok:false,why:"这里离起步点太远"};
    for(const k of cells){const c=cellCenterOf(k);if(Math.hypot(c.x-SEED.x,c.y-SEED.y)>SEED_R+UGB_CELL)return {ok:false,why:"这里离起步点太远"};}
    return {ok:true,first:true};
  }
  const inUgb=k=>set.has(k)||cellAdjacentToSet(k,set);
  const allowed=cells.filter(inUgb);
  const ak=cellKey(anchor.x,anchor.y);
  const adj=set.has(ak)||cellAdjacentToSet(ak,set);
  const roadNear=cd<=UGB_NEW_PIECE_R; // 桥头/桥面端点同样在 connectedRoadDist 里
  if(kind==="prep"){
    if(allowed.length)return {ok:true,clip:allowed,autoClip:allowed.length<cells.length};
    if(roadNear)return {ok:true,newPiece:true};
    return {ok:false,why:"先修一条接上的路（新片区要贴已连通道路/桥头 ≤120m）"};
  }
  if(!allowed.length){
    // 飞地/新片：与已有 UGB 不接壤，但 anchor 贴着已连通道路（含桥头/桥面端点）≤120m → 开新片
    if(roadNear)return {ok:true,newPiece:true};
    if(kind==="amenity"||adj)return {ok:false,why:"先整地、先修一条接上的路（新片区要贴已连通道路/桥头 ≤120m）"};
    return {ok:false,why:"这里还接不上城市：往已整地/道路方向画一点，或先修一条接上的路（新片区贴路 ≤120m）"};
  }
  if(allowed.length<cells.length){
    // 贴已连通道路时允许从已有 UGB 沿路向外成片扩展；否则保持 120m 自动修边
    if(roadNear)return {ok:true,newPiece:false};
    return {ok:false,why:"已自动修边：保留可建部分"};
  }
  return {ok:true};
}
function ugbAbsorb(cells,anchor){
  const add=new Set(cells);
  for(const k of cells){
    const [i,j]=k.split(",").map(Number);
    for(let di=-1;di<=1;di++)for(let dj=-1;dj<=1;dj++)add.add((i+di)+","+(j+dj));
  }
  const oldPieces=ugb.map(p=>({...p,set:new Set(p.cells)}));
  const all=new Set();for(const p of oldPieces)for(const k of p.cells)all.add(k);for(const k of add)all.add(k);
  const unseen=new Set(all),pieces=[];
  while(unseen.size){
    const start=unseen.values().next().value;unseen.delete(start);
    const comp=[],stack=[start];
    while(stack.length){
      const k=stack.pop();comp.push(k);
      const [i,j]=k.split(",").map(Number);
      for(let di=-1;di<=1;di++)for(let dj=-1;dj<=1;dj++){
        const nk=(i+di)+","+(j+dj);
        if(unseen.has(nk)){unseen.delete(nk);stack.push(nk);}
      }
    }
    const hit=oldPieces.filter(p=>comp.some(k=>p.set.has(k)));
    let seedDist=Infinity;
    for(const k of comp){const c=cellCenterOf(k);seedDist=Math.min(seedDist,Math.hypot(c.x-SEED.x,c.y-SEED.y));}
    pieces.push({id:hit.length?hit[0].id:"u"+(++ugbSeq),cells:comp,seedDist:Math.round(seedDist),connected:hit.length?hit.some(p=>p.connected):true,createdAt:hit.length?Math.min(...hit.map(p=>p.createdAt||0)):Date.now()});
  }
  ugb=pieces;ugbInvalidate();
  return ugbStats();
}
function ugbRestore(v){ugb=v?JSON.parse(JSON.stringify(v)):[];ugbSeq=Math.max(ugbSeq,ugb.length);ugbInvalidate();}
function ugbInferFromWorld(){
  const cells=new Set();
  for(const c of prep){
    if(c.cx!==undefined){for(const k of cellsRect(c.cx,c.cy,c.w,c.h,c.ang))cells.add(k);}
    else if(c.cell){cells.add(cellKey(c.x+c.w/2,c.y+c.h/2));}
    else for(const k of cellsCircle(c.x,c.y,c.r))cells.add(k);
  }
  for(const k of land.keys())cells.add(k);
  for(const a of amenities)cells.add(cellKey(a.x,a.y));
  if(!cells.size){ugb=[];ugbInvalidate();return;}
  ugb=[];ugbAbsorb([...cells],{x:SEED.x,y:SEED.y});
}
// M3.5/M3.7：R1 高架+匝道进游戏（真实 elev 路；工具化：2/4 匝道、旋转、合法性、撤销、存档）
function r1Bez(p0,p1,p2,p3,n=26){const out=[];for(let i=0;i<=n;i++){const t=i/n,u=1-t;out.push([u*u*u*p0[0]+3*u*u*t*p1[0]+3*u*t*t*p2[0]+t*t*t*p3[0],u*u*u*p0[1]+3*u*u*t*p1[1]+3*u*t*t*p2[1]+t*t*t*p3[1]]);}return out;}
function r1Geometry(x,y,rot=0,template="2"){
  const rad=((rot%360)+360)%360*Math.PI/180,cs=Math.cos(rad),sn=Math.sin(rad);
  const T=([ux,uy])=>[x+ux*cs-uy*sn,y+ux*sn+uy*cs];
  const add=(local,level,elev)=>({pts:local.map(T).map(p=>({x:p[0],y:p[1]})),level,elev:!!elev});
  const out=[];
  if(template==="over"||template==="overpass"){
    // P1-2：单跨线/over 小模板——体量约 600×520m（原 2 匝道 920×920m 的 ~1/3）；v200：补 2 条落地引道接入路网（原高架两端悬空孤立）
    // 仅通行/景观层（不虚标立交收益）：地面大道接现有路网，高架直接跨过。
    out.push(add([[-300,0],[300,0]],'avenue',false)); // 地面大道（东西，600m）
    out.push(add([[0,-260],[0,260]],'express',true)); // 高架跨线（南北，520m）
    // v200：over 原先高架两端悬空（孤立）；补 2 条落地引道接入地面大道（ramp），高架与地面交叉仍不互通
    out.push(add(r1Bez([0,-260],[0,-180],[120,-40],[260,0]),'avenue',false)); // 北端→东向落地
    out.push(add(r1Bez([0,260],[0,180],[-120,40],[-260,0]),'avenue',false)); // 南端→西向落地
    for(let i=2;i<out.length;i++)out[i].ramp=true;
    return out;
  }
  out.push(add([[-460,0],[460,0]],'avenue',false)); // 地面大道（东西）
  out.push(add([[0,-460],[0,460]],'express',true)); // 高架快速路（南北）
  out.push(add(r1Bez([0,-460],[0,-280],[230,-90],[320,0]),'avenue',false)); // 北端→东向
  out.push(add(r1Bez([0,460],[0,280],[-230,90],[-320,0]),'avenue',false)); // 南端→西向
  if(template==="4"){
    out.push(add(r1Bez([0,-460],[0,-280],[-230,-90],[-320,0]),'avenue',false));
    out.push(add(r1Bez([0,460],[0,280],[230,90],[320,0]),'avenue',false));
  }
  for(let i=2;i<out.length;i++)out[i].ramp=true;
  return out;
}
function r1SamplePts(ops){const pts=[];for(const r of ops){for(let k=1;k<r.pts.length;k++){const a=r.pts[k-1],b=r.pts[k],n=Math.max(1,Math.ceil(Math.hypot(b.x-a.x,b.y-a.y)/60));for(let i=0;i<=n;i++)pts.push({x:a.x+(b.x-a.x)*i/n,y:a.y+(b.y-a.y)*i/n});}}return pts;}
function r1Validate(x,y,rot,template){
  const ops=r1Geometry(x,y,rot,template),pts=r1SamplePts(ops);
  for(const p of pts)if(!canRoad(p.x,p.y))return {ok:false,why:"水/山/不可建区域，换块空地"};
  const list=getBuildings();
  for(const b of list){const cx=b.footprint.x,cy=b.footprint.y;for(const p of pts){const dx=p.x-cx,dy=p.y-cy;if(dx*dx+dy*dy<55*55)return {ok:false,why:"附近有建筑（需 55m 安全区），换块空地"};}}
  return {ok:true,ops};
}
function placeR1Interchange(x,y,opt={}){
  x=+x||2500;y=+y||1500;const rot=+opt.rot||0;
  const template=(opt.template==="4")?"4":(opt.template==="over"||opt.template==="overpass")?"over":"2";
  let ops=opt.ops;
  if(opt.tool){const v=r1Validate(x,y,rot,template);if(!v.ok){toast("不能放立交："+v.why);showReason("立交",v.why);return {ok:false,why:v.why};}ops=v.ops;}
  ops=ops||r1Geometry(x,y,rot,template);
  const idx0=roads.length,added=[];
  for(const spec of ops){const r={pts:spec.pts.map(p=>({x:p.x,y:p.y})),level:spec.level,elev:!!spec.elev,...(spec.ramp?{ramp:true}:{}),br:spec.pts.slice(1).map(()=>false)};roads.push(r);added.push(r);if(opt.tool)recRoadAdd(r);}
  invalidateRoads();
  if(opt.tool){
    const g=getRoadGraph();const connected=g.segments.some(s=>s.road>=idx0&&s.connected);
    if(!connected){
      for(const r of added)arrDrop(roads,r);
      if(curEdit){curEdit.roadAdd=curEdit.roadAdd.filter(r=>!added.includes(r));if(editEmpty(curEdit))curEdit=null;}
      invalidateRoads();toast("立交需接入现有路网：地面大道要接到已有路");showReason("立交","需接入现有路网");requestRender();return {ok:false,why:"未接入现有路网"};
    }
    commitEdit("立交");saveWorld();
  }
  buildingCacheKey="";growthState=null;growthLocked=false;buildingStatsCache=null;requestRender();
  return {ok:true,x,y,rot,template,roads:roads.length,added:added.length};
}
window.__bcityR1={...(DBG_API?{place:placeR1Interchange}:{}),geometry:r1Geometry,validate:r1Validate}; // v223（Q39）：写入口仅 ?debug=1
if(qs.has("r1"))setTimeout(()=>{try{placeR1Interchange(+qs.get("r1x")||2500,+qs.get("r1y")||1500,{rot:+qs.get("r1rot")||0,template:qs.get("r1t")||"2"});}catch(e){}},0);

// P1-1：范围开关——临路 150m 可建带（已连通道路两侧各 150m）+ UGB 边界（drawUGB）/已整地（prep 层）
function drawRangeOverlay(){
  if(!rangeOn||cam.scale<0.02)return;
  let g=null;try{g=getRoadGraph();}catch(e){g=null;}
  if(!g||!g.segments.length)return;
  ctx.save();ctx.lineCap="round";ctx.lineJoin="round";
  ctx.strokeStyle="rgba(47,127,74,.085)";ctx.lineWidth=Math.max(2,300*cam.scale);
  for(const s of g.segments){
    if(!s.connected)continue;
    const A=w2s(s.a.x,s.a.y),B=w2s(s.b.x,s.b.y);
    ctx.beginPath();ctx.moveTo(A.x,A.y);ctx.lineTo(B.x,B.y);ctx.stroke();
  }
  ctx.restore();
}
function drawUGB(){
  if(!ugb.length||cam.scale<0.02)return;
  ctx.save();ctx.strokeStyle="rgba(64,84,70,.45)";ctx.lineWidth=1.2;ctx.setLineDash([5,5]);
  const all=ugbSet();
  for(const p of ugb){
    const set=new Set(p.cells);
    for(const k of p.cells){
      const [i,j]=k.split(",").map(Number);
      const x0=i*UGB_CELL,y0=j*UGB_CELL,x1=x0+UGB_CELL,y1=y0+UGB_CELL;
      const A=w2s(x0,y0),B=w2s(x1,y1);
      const edges=[[x0,y0,x1,y0,(i)+","+(j-1)],[x1,y0,x1,y1,(i+1)+","+j],[x0,y1,x1,y1,i+","+(j+1)],[x0,y0,x0,y1,(i-1)+","+j]];
      for(const [ax,ay,bx,by,nk] of edges){
        if(set.has(nk))continue;
        const P=w2s(ax,ay),Q=w2s(bx,by);
        ctx.beginPath();ctx.moveTo(P.x,P.y);ctx.lineTo(Q.x,Q.y);ctx.stroke();
      }
    }
  }
  ctx.setLineDash([]);ctx.restore();
}
function renderDataLayer(x0,x1,y0,y1){
  if(!dataLayer||cam.scale<0.08)return; // E11 只做 5km 单聚落；更远留给 E12 聚合
  const cell=LAND_CELL;
  const i0=Math.floor(x0/cell),i1=Math.floor(x1/cell),j0=Math.floor(y0/cell),j1=Math.floor(y1/cell);
  const fromSim=!!(simState&&simState.source==="sim"&&simCells);
  if(dataLayer==="landvalue"){
    ctx.globalAlpha=.82;
    for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
      const v=land.get(i+","+j);if(!v)continue;
      const c=fromSim?simCells.get(i+","+j):null;
      const val=c?c.V:v.landValue;
      if(!Number.isFinite(val))continue;
      const p=w2s(i*cell,j*cell);
      ctx.fillStyle=LV_COLORS[lvBin(val)];
      ctx.fillRect(p.x,p.y,cell*cam.scale+.6,cell*cam.scale+.6);
    }
  }else if(dataLayer==="traffic"){
    if(!fromSim)return;
    const TR=["#a9c79a","#d9d18c","#e8b271","#d98a62","#bf5d54"];
    ctx.globalAlpha=.84;
    for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
      const c=simCells.get(i+","+j);if(!c)continue;
      const val=Number.isFinite(Number(c.congestion))?Number(c.congestion):null;
      if(val===null)continue;
      const b=Math.max(0,Math.min(4,Math.floor(val*5)));
      const p=w2s(i*cell,j*cell);
      ctx.fillStyle=TR[b];
      ctx.fillRect(p.x,p.y,cell*cam.scale+.6,cell*cam.scale+.6);
    }
  }else if(dataLayer==="school"||dataLayer==="hospital"){
    const key=dataLayer;
    ctx.globalAlpha=.86;
    for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
      const v=land.get(i+","+j);if(!v)continue;
      const use=v.use||v.type;if(use!=="res"&&use!=="com")continue;
      if(!(cellDemand(v,key)>0))continue;
      const val=Number(v.service&&v.service[key])||0;
      const b=val<=0?0:val<.25?1:val<.5?2:val<.75?3:4;
      const p=w2s(i*cell,j*cell);
      ctx.fillStyle=SVC_COLORS[b];
      ctx.fillRect(p.x,p.y,cell*cam.scale+.6,cell*cam.scale+.6);
    }
  }else if(dataLayer==="population"){
    const px=cell*cam.scale,r=Math.max(1,Math.min(2.6,px*0.06)),gap=Math.max(2,px*0.22);
    ctx.fillStyle=INK;ctx.globalAlpha=.78;
    for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
      const v=land.get(i+","+j);if(!v)continue;
      const c=fromSim?simCells.get(i+","+j):null;
      const pop=c?c.pop:(v.population||0);
      if(!(pop>0))continue;
      const tier=popTier(pop);
      const p=w2s((i+.5)*cell,(j+.5)*cell);
      const offs=tier===1?[[0,0]]:tier===2?[[-gap,0],[gap,0]]:[[0,-gap],[-gap*0.87,gap*0.5],[gap*0.87,gap*0.5]];
      for(const [dx,dy] of offs){ctx.beginPath();ctx.arc(p.x+dx,p.y+dy,r,0,Math.PI*2);ctx.fill();}
    }
  }
  ctx.globalAlpha=1;
}
// CEN1：城市中心层级（rank 1/2/3/4；rank4 仅显式；中心与高度分离）
const CENTER_ROLES={heritage:{name:"历史/文化",cap:2,color:"#4f7a52"},cbd:{name:"经济",cap:3,color:"#b5623a"},civic:{name:"行政/公共",cap:2,color:"#4f6e7e"}};
const CENTER_MAIN_RADIUS=950;
let explicitCenters=[],centerRev=0,centerCache=null,centerCacheKey="";
function normalizeCenter(c){
  const role=CENTER_ROLES[c.role]?c.role:"civic";
  const rank=Math.max(1,Math.min(4,+c.rank||4));
  const cap=rank===4?CENTER_ROLES[role].cap:3;
  return {id:String(c.id||("c"+(explicitCenters.length+1))),x:+c.x||0,y:+c.y||0,rank,role,cap,radius:+c.radius||(rank===4?CENTER_MAIN_RADIUS:rank===3?700:420),explicit:!!c.explicit,source:c.source||"player",name:c.name||""};
}
function derivedCenters(){
  const out=[];let n=0;
  let zones=[];try{zones=zoneCacheGet().list;}catch(e){return out;}
  for(const z of zones){
    if(z.type!=="com")continue;
    const cells=z.cells.length;if(!cells)continue;
    const rank=cells>=3&&z.density>=2?3:2;
    if(rank===2&&cells<1)continue;
    let sx=0,sy=0;for(const k of z.cells){const [i,j]=k.split(",").map(Number);sx+=(i+.5)*LAND_CELL;sy+=(j+.5)*LAND_CELL;}
    out.push({id:"sub"+(++n),x:sx/cells,y:sy/cells,rank,role:rank===3?"cbd":"local",cap:3,radius:rank===3?700:420,explicit:false,source:"derived",name:""});
  }
  return out.sort((a,b)=>b.rank-a.rank);
}
function centersAll(){
  const key=landRevision+"|"+centerRev;
  if(key!==centerCacheKey){
    centerCacheKey=key;
    centerCache=[...explicitCenters.map(normalizeCenter),...derivedCenters()].sort((a,b)=>b.rank-a.rank);
  }
  return centerCache||[];
}
function centerAt(x,y){
  let best=null;
  for(const c of centersAll()){
    if(Math.hypot(x-c.x,y-c.y)>c.radius)continue;
    if(!best||c.rank>best.rank)best=c;
  }
  return best;
}
function centerRankAt(x,y){const c=centerAt(x,y);return c?c.rank:1;}
function centerHeightCap(x,y){const c=centerAt(x,y);return c&&c.rank===4?c.cap:3;}
function centerStats(){
  const all=centersAll(),main=all.find(c=>c.rank===4)||null,sub=all.filter(c=>c.rank===3).length,local=all.filter(c=>c.rank===2).length;
  return {main:main?{...main}:null,sub,local,rank4:all.filter(c=>c.rank===4).length,rank3:sub,rank2:local,rank1:0,count:all.length};
}
function clampBuildingsToCenters(list){
  for(const b of list){const cap=centerHeightCap(b.footprint.x,b.footprint.y);if(b.level>cap){b.level=cap;b.capacity=BUILD_CAP[b.type]?.[cap-1]||0;Object.assign(b,buildingDims(b.footprint,b.level,!!b.landmark));}}
}
function drawCenters(){
  if(qs.get("centers")==="0")return;
  if((POSTER||CONCEPT)&&qs.get("centers")!=="1")return; // M3.20：concept/海报默认不画中心圆环（目标图无）；?centers=1 可开
  const list=centersAll();if(!list.length||cam.scale<0.02)return;
  for(const c of list){
    const p=w2s(c.x,c.y),role=CENTER_ROLES[c.role]||CENTER_ROLES.civic;
    ctx.save();
    if(c.rank===4){
      ctx.strokeStyle=role.color;ctx.lineWidth=1.6;ctx.setLineDash([4,3]);
      ctx.beginPath();ctx.arc(p.x,p.y,15,0,Math.PI*2);ctx.stroke();ctx.setLineDash([]);
      ctx.fillStyle="rgba(255,253,247,.9)";ctx.strokeStyle=role.color;ctx.lineWidth=1.4;
      if(c.role==="heritage"){
        ctx.beginPath();ctx.moveTo(p.x,p.y-7);ctx.lineTo(p.x+7,p.y);ctx.lineTo(p.x,p.y+7);ctx.lineTo(p.x-7,p.y);ctx.closePath();ctx.fill();ctx.stroke();
        ctx.beginPath();ctx.moveTo(p.x-11,p.y);ctx.lineTo(p.x+11,p.y);ctx.stroke();
      }else if(c.role==="cbd"){
        for(let k=-1;k<=1;k++){ctx.fillRect(p.x+k*5-1.5,p.y-6-k*2,3,12+k*2);ctx.strokeRect(p.x+k*5-1.5,p.y-6-k*2,3,12+k*2);}
      }else{
        ctx.beginPath();ctx.rect(p.x-7,p.y-7,14,14);ctx.fill();ctx.stroke();
        ctx.beginPath();ctx.moveTo(p.x,p.y-10);ctx.lineTo(p.x,p.y+10);ctx.stroke();
      }
    }else if(c.rank===3){
      ctx.strokeStyle=role.color;ctx.globalAlpha=.8;ctx.lineWidth=1.3;
      ctx.beginPath();ctx.arc(p.x,p.y,7,0,Math.PI*2);ctx.stroke();
      ctx.beginPath();ctx.arc(p.x,p.y,2,0,Math.PI*2);ctx.fillStyle=role.color;ctx.fill();
    }else{
      ctx.fillStyle=role.color;ctx.globalAlpha=.38;ctx.beginPath();ctx.arc(p.x,p.y,2.5,0,Math.PI*2);ctx.fill();
    }
    ctx.restore();
  }
}
// C15：zone → 静态建筑（footprint 模板/临街/退界/公共区硬约束）
const BUILDINGS=qs.get("buildings")!=="0";
// D6：默认正常游戏开启生长；C15 静态测试（?buildings=1 且无 growth）保持全静态。
// growth=1 保留旧测试节奏（每 zone 1 栋、每 tick 最多 3）；growth=2 为正常游戏“生活城市”节奏。
const GROWTH_MODE=BUILDINGS?(qs.get("growth")==="0"?0:qs.get("growth")==="1"?1:qs.get("growth")==="2"?2:(!qs.has("buildings")?2:0)):0;
const GROWTH=GROWTH_MODE>0;
const BUILD_COLORS={
  // ART1：低层深/重，高层浅/轻；色相=类型
  res:["#B8644A","#D98E6A","#E9BE9E"],
  com:["#477B7D","#6FA3A3","#A5C5C2"],
  school:["#6D9155","#96B878","#C4D9A4"],
  hospital:["#A25C7A","#C47F9A","#E4BCD0"],
  park:["#8E7A35","#BAA44E","#DCCB7A"]
};
const BUILD_ACCENT={res:"#8E4E3A",com:"#2F5A5C",school:"#4F6B3A",hospital:"#6F3E55",park:"#6E5A22",landmark:"#5E3D22"};
const BUILD_CAP={res:[8,24,60],com:[10,30,80],school:[200,400,800],hospital:[100,300,600],park:[0,0,0]};
const BUILD_COVER={res:[.13,.24,.36],com:[.13,.24,.36],school:[.36,.4,.44],hospital:[.34,.38,.42],park:[.14,.18,.22]};
// W2：真实尺度——普通建筑小体量为主；学校/医院保持大占地
const BUILD_AREA={res:700,com:650,school:6000,hospital:5500,park:900};
let buildingCache=null,buildingCacheKey="",buildingSeq=0,buildingStatsCache=null;
let zoneBuildCache=new Map(); // B 线：按 zone 的建筑生成缓存（增量 rebuild）
let buildingVisible=BUILDINGS; // A5-M2：建筑层独立开关，只影响绘制
let growthState=null;
let growthPickedTotal=0,growthToastAt=0,growthHintAt=0,growthHintKey="";
// v229（F-19 长局复活）：候选长满后按小时级补种/加密——每约 0.87 设计小时（157 tick）在 placeable 耗尽时，
// 用新 wave seed 重新生成一批候选（保留已建/已有候选，重映射 id；不改存档结构；重载后按 tick 重新计时）。
const GROWTH_WAVE_INTERVAL=157, GROWTH_WAVE_MAX=16;
let growthWave=0,growthNextWaveTick=180,growthWavesAdded=0,growthWaveLog=[];
function resetGrowthWaves(tick,startWave=0){growthWave=Math.max(0,Math.min(GROWTH_WAVE_MAX,Math.floor(Number(startWave)||0)));growthWavesAdded=0;growthWaveLog=[];growthNextWaveTick=tick>=0?tick+GROWTH_WAVE_INTERVAL:180;} // P0-1：本次生长出的新楼计数（用于 HUD「新楼 +N」/存档恢复）；growthHintAt/growthHintKey=细区/长满轻提示节流（同一满格状态只提示一次）
let growthDemRetryTimer=0,growthDemRetry=0; // P0：DEM/地形后到时的候选补刷新（非 boot 模式/重载也能自动恢复 rGrow 与锚点）
// W1：depth 权重生成 seed（同 seed 复现；?seed= 便于复现/测试）
let buildingSeedOverride=0;
let buildingGen=4; // v220：新档建筑生成版本（4=小区/校园/商业业态分层；3=v219 真实描边形态保留；2=v217；旧档无字段→1 保留 01 候选对齐）
function buildingSeedValue(){return buildingSeedOverride||(Number(qs.get("seed"))>>>0)||bHash(preset+"|"+slot+"|w1");}
function mulberry32(a){return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
// W1：每个区/地块的 depth（1/2/3）；旧档没有 depth 时回落到 density/level
function zoneDepthOf(v){return v?Math.max(1,Math.min(3,Math.floor(+(v.depth||v.density||v.level)||1))):1;}
function weightedPickCell(rng,cells,totalW){let t=rng()*totalW;for(const c of cells){t-=c.w;if(t<=0)return c;}return cells[cells.length-1];}
function bHash(k){let h=2166136261;for(let i=0;i<k.length;i++){h^=k.charCodeAt(i);h=Math.imul(h,16777619);}return (h>>>0);}
function cellBounds(k){const [i,j]=k.split(",").map(Number);return {x0:i*LAND_CELL,y0:j*LAND_CELL,x1:(i+1)*LAND_CELL,y1:(j+1)*LAND_CELL,cx:(i+.5)*LAND_CELL,cy:(j+.5)*LAND_CELL};}
function rectCorners(cx,cy,w,h,ang){const c=Math.cos(ang),s=Math.sin(ang),hw=w/2,hh=h/2;return [{x:cx-hw*c+hh*s,y:cy-hw*s-hh*c},{x:cx+hw*c+hh*s,y:cy+hw*s-hh*c},{x:cx+hw*c-hh*s,y:cy+hw*s+hh*c},{x:cx-hw*c-hh*s,y:cy-hw*s+hh*c}];}
function fpRects(fp){const c=Math.cos(fp.ang),s=Math.sin(fp.ang),out=[];for(const r of fp.rects)out.push({cx:fp.x+r.dx*c-r.dy*s,cy:fp.y+r.dx*s+r.dy*c,w:r.w,h:r.h,ang:fp.ang+(Number(r.a)||0)});return out;}
function fpCorners(fp){const out=[];for(const r of fpRects(fp))out.push(...rectCorners(r.cx,r.cy,r.w,r.h,r.ang));return out;}
function satOverlap(A,B,gap=0){
  // OBB SAT（标量版，不分配数组；与旧 corners/axes 版逐例等价，300k 随机用例校验 0 差异）
  const ca=Math.cos(A.ang),sa=Math.sin(A.ang),cb=Math.cos(B.ang),sb=Math.sin(B.ang);
  const aw=(A.w+gap)/2,ah=(A.h+gap)/2,bw=(B.w+gap)/2,bh=(B.h+gap)/2;
  const dx=B.cx-A.cx,dy=B.cy-A.cy;
  // AABB 宽相（两 OBB 的轴对齐包围盒不相交 ⇒ 必不相交）
  const rax=Math.abs(ca)*aw+Math.abs(sa)*ah, ray=Math.abs(sa)*aw+Math.abs(ca)*ah;
  const rbx=Math.abs(cb)*bw+Math.abs(sb)*bh, rby=Math.abs(sb)*bw+Math.abs(cb)*bh;
  if(dx>=rax+rbx||-dx>=rax+rbx||dy>=ray+rby||-dy>=ray+rby)return false;
  const cd=Math.abs(ca*cb+sa*sb),sd=Math.abs(-sa*cb+ca*sb);
  const beU=bw*cd+bh*sd,beV=bw*sd+bh*cd;
  if(Math.abs(dx*ca+dy*sa)>=aw+beU)return false;
  if(Math.abs(-dx*sa+dy*ca)>=ah+beV)return false;
  const aeU=aw*cd+ah*sd,aeV=aw*sd+ah*cd;
  if(Math.abs(dx*cb+dy*sb)>=bw+aeU)return false;
  if(Math.abs(-dx*sb+dy*cb)>=bh+aeV)return false;
  return true;
}
function segDist(px,py,a,b){const dx=b.x-a.x,dy=b.y-a.y,L=dx*dx+dy*dy;let ex,ey;if(L<1){ex=px-a.x;ey=py-a.y;}else{let t=((px-a.x)*dx+(py-a.y)*dy)/L;t=t<0?0:t>1?1:t;ex=px-(a.x+dx*t);ey=py-(a.y+dy*t);}return Math.sqrt(ex*ex+ey*ey);}
function nearestRoadSeg(x,y,connectedOnly){
  const g=getRoadGraph();let best=null;
  for(const sg of g.segments){
    if(connectedOnly&&!sg.connected)continue;
    const d=segDist(x,y,sg.a,sg.b);if(!best||d<best.d)best={d,sg};
  }
  return best;
}
function roadClearanceOf(fp,fast){
  let min=Infinity;const c=Math.cos(fp.ang),s=Math.sin(fp.ang),rects=fp.rects;
  for(let q=0;q<rects.length;q++){
    const rr=rects[q],cx=fp.x+rr.dx*c-rr.dy*s,cy=fp.y+rr.dx*s+rr.dy*c,hw=rr.w/2,hh=rr.h/2;
    const ra=rr.a?fp.ang+rr.a:fp.ang,ca=rr.a?Math.cos(ra):c,sa=rr.a?Math.sin(ra):s;
    const pts=[[cx-hw*ca+hh*sa,cy-hw*sa-hh*ca],[cx+hw*ca+hh*sa,cy+hw*sa-hh*ca],[cx+hw*ca-hh*sa,cy+hw*sa+hh*ca],[cx-hw*ca-hh*sa,cy-hw*sa+hh*ca],[cx,cy]];
    for(const [px,py] of pts){
      // fast：只要 <60m 内的最近路（阈值 18m 判定与全局最近路完全等价）；更远返回 999
      const hit=fast?nearestRoadSegGrid(px,py,false,60):nearestRoadSeg(px,py,false);
      if(hit)min=Math.min(min,hit.d);else if(fast&&min===Infinity)min=999;
    }
  }
  return min;
}
// 建筑生成热路径：道路段空间索引（100m 格），候选只查附近的段，不扫全网。
const RIDX_OFF=2048,RIDX_BASE=4096;
function getRoadIndex(){
  if(roadIndexCache)return roadIndexCache;
  const g=getRoadGraph(),cell=100,grid=new Map(),cgrid=new Map();
  for(const sg of g.segments){
    const x0=Math.min(sg.a.x,sg.b.x),x1=Math.max(sg.a.x,sg.b.x);
    const y0=Math.min(sg.a.y,sg.b.y),y1=Math.max(sg.a.y,sg.b.y);
    const i0=Math.floor((x0-1)/cell),i1=Math.floor((x1+1)/cell);
    const j0=Math.floor((y0-1)/cell),j1=Math.floor((y1+1)/cell);
    for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
      const k=(i+RIDX_OFF)*RIDX_BASE+(j+RIDX_OFF);
      let arr=grid.get(k);if(!arr)grid.set(k,arr=[]);arr.push(sg);
      if(sg.connected){let ca=cgrid.get(k);if(!ca)cgrid.set(k,ca=[]);ca.push(sg);}
    }
  }
  roadIndexCache={grid,cgrid,cell,segments:g.segments};
  return roadIndexCache;
}
function nearestRoadSegGrid(x,y,connectedOnly,maxDist){
  const idx=getRoadIndex();if(!idx.segments.length||!Number.isFinite(maxDist))return null;
  const grid=connectedOnly?idx.cgrid:idx.grid;if(!grid.size)return null;
  const pad=2,cell=idx.cell;
  const i0=Math.floor((x-maxDist-pad)/cell),i1=Math.floor((x+maxDist+pad)/cell);
  const j0=Math.floor((y-maxDist-pad)/cell),j1=Math.floor((y+maxDist+pad)/cell);
  let best=null;
  for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
    const arr=grid.get((i+RIDX_OFF)*RIDX_BASE+(j+RIDX_OFF));if(!arr)continue;
    for(let q=0;q<arr.length;q++){
      const sg=arr[q];
      const d=segDist(x,y,sg.a,sg.b);
      if(d>maxDist)continue;
      if(!best||d<best.d)best={d,sg};
    }
  }
  return best;
}
function footprintRoadOkGrid(fp,centerHit){
  const c=Math.cos(fp.ang),s=Math.sin(fp.ang),rects=fp.rects;
  for(let q=0;q<rects.length;q++){
    const rr=rects[q],cx=fp.x+rr.dx*c-rr.dy*s,cy=fp.y+rr.dx*s+rr.dy*c,hw=rr.w/2,hh=rr.h/2;
    const ra=rr.a?fp.ang+rr.a:fp.ang,ca=rr.a?Math.cos(ra):c,sa=rr.a?Math.sin(ra):s;
    if(nearestRoadSegGrid(cx-hw*ca+hh*sa,cy-hw*sa-hh*ca,false,18)||nearestRoadSegGrid(cx+hw*ca+hh*sa,cy+hw*sa-hh*ca,false,18)||nearestRoadSegGrid(cx+hw*ca-hh*sa,cy+hw*sa+hh*ca,false,18)||nearestRoadSegGrid(cx-hw*ca-hh*sa,cy-hw*sa+hh*ca,false,18)||nearestRoadSegGrid(cx,cy,false,18))return false;
  }
  const r0=rects[0],cx0=fp.x+r0.dx*c-r0.dy*s,cy0=fp.y+r0.dx*s+r0.dy*c;
  // 主循环已算过同一中心点（rect0 无偏移时）→ 直接复用，少一次 150m 邻域扫描
  const hit=(centerHit&&Math.abs(cx0-fp.x)<1e-6&&Math.abs(cy0-fp.y)<1e-6)?centerHit:nearestRoadSegGrid(cx0,cy0,true,150);
  if(hit&&hit.d<=150)return true;
  return blockAccessAt(fp.x,fp.y); // v222：街区内部（已围合+已接路网）视为有内部通路
}
// 已落位 footprints 的空间哈希；候选只和 bbox 附近的建筑做 SAT，避免 O(n²)。
const PLACED_GRID=250;
function fpBounds(fp){
  let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
  const c=Math.cos(fp.ang),s=Math.sin(fp.ang),rects=fp.rects;
  for(let q=0;q<rects.length;q++){
    const rr=rects[q],cx=fp.x+rr.dx*c-rr.dy*s,cy=fp.y+rr.dx*s+rr.dy*c,hw=rr.w/2,hh=rr.h/2;
    const ra=rr.a?fp.ang+rr.a:fp.ang,ca=rr.a?Math.cos(ra):c,sa=rr.a?Math.sin(ra):s;
    const ex=Math.abs(ca)*hw+Math.abs(sa)*hh,ey=Math.abs(sa)*hw+Math.abs(ca)*hh;
    if(cx-ex<x0)x0=cx-ex;if(cx+ex>x1)x1=cx+ex;if(cy-ey<y0)y0=cy-ey;if(cy+ey>y1)y1=cy+ey;
  }
  return {x0,y0,x1,y1};
}
function placedGridAdd(grid,fp){
  const b=fpBounds(fp);
  const i0=Math.floor((b.x0-2)/PLACED_GRID),i1=Math.floor((b.x1+2)/PLACED_GRID);
  const j0=Math.floor((b.y0-2)/PLACED_GRID),j1=Math.floor((b.y1+2)/PLACED_GRID);
  for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
    const k=i+","+j;let arr=grid.get(k);if(!arr)grid.set(k,arr=[]);arr.push(fp);
  }
}
function footprintOverlapGrid(fp,grid,gap=1.5){
  const b=fpBounds(fp);
  const i0=Math.floor((b.x0-2-gap)/PLACED_GRID),i1=Math.floor((b.x1+2+gap)/PLACED_GRID);
  const j0=Math.floor((b.y0-2-gap)/PLACED_GRID),j1=Math.floor((b.y1+2+gap)/PLACED_GRID);
  let rs=null;const seen=new Set();
  for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
    const arr=grid.get(i+","+j);if(!arr)continue;
    for(const o of arr){
      if(seen.has(o))continue;seen.add(o);
      // 包围盒宽相（gap 1.5 各扩 1.5；不相交则必不重叠）
      let ob=o._bb;if(!ob){ob=fpBounds(o);o._bb=ob;}
      if(b.x1+gap<ob.x0-gap||b.x0-gap>ob.x1+gap||b.y1+gap<ob.y0-gap||b.y0-gap>ob.y1+gap)continue;
      if(!rs)rs=fpRects(fp);
      for(const q of fpRects(o))for(const r of rs)if(satOverlap(r,q,gap))return true;
    }
  }
  return false;
}
// W2：形态矩阵（BUILDING_FORM_RULES）——复杂平面只 L1/L2；L3 只用 rect/slab/podium/twin；曲线进 W3，不进随机池
const FORM_BY_LEVEL=[["rect","row","L","U","courtyard","garden"],["rect","L","U","courtyard","slab","podium","garden"],["rect","slab","podium","twin","point"]];
// v219：真实建筑卫星描边 → 新档 gen3 形态集（回字/梳形/工字/T/大盒商业/三塔/蝶形/弧形/折线；gen1/gen2 池不变）
const GEN3_FORMS_BY_LEVEL=[
  ["rect","row","L","U","courtyard","quad","garden","chevron","mall"],
  ["rect","L","U","courtyard","quad","slab","podium","garden","arc","chevron","H","comb","mall","twin","butterfly","T"],
  ["rect","slab","podium","twin","point","triple","butterfly","T","H","quad","mall","chevron"]
];
const GEN3_PUBLIC_FORMS={school:["comb","H","quad","T","rect","L","U","courtyard"],hospital:["H","comb","quad","T","podium","rect","U","L"]};
// ===== v220：小区 / 校园 / 商业业态（只在 buildingGen>=4 的新档生效；gen1/2/3 原样） =====
const GEN4_FORMS=["rect","row","L","U","courtyard","quad","garden","chevron","mall","slab","podium","twin","point","triple","butterfly","T","H","comb","arc","tower"];
const COMMUNITY_NAMES=["梧桐里","云栖苑","江湾新村","青禾家园","听泉小区","望江里","银杏苑","松风里","锦绣花园","和悦家园","东篱苑","水岸人家","兰亭里","春晓园","枫林湾","明月居"];
// 商业业态：同一片商业区里按角色给出「地/楼」差异（商场大占地低层；写字楼小占地高层；综合体大占地多塔；商铺小）
// v230：大型商业体（商场/综合体）占地明显大于普通住宅/商铺；写字楼改紧凑塔楼（tower 方形，2D 不再像住宅板楼）
const COM_ROLES={
  mall:{area:4600,forms:["mall","quad","mall","podium"],cap:2.2,label:"商场"},
  complex:{area:5400,forms:["triple","mall","podium","triple"],cap:1.7,label:"综合体"},
  office:{area:920,forms:["tower","tower","tower","rect","point"],cap:1.0,label:"写字楼"},
  retail:{area:420,forms:["row","L","rect","courtyard","U"],cap:0.45,label:"商铺"}
};
function planComRoles(count,lvl,nCells,rng){
  const out=[];
  for(let i=0;i<count;i++){
    let r;
    if(nCells>=5)r=i===0?"complex":(i===1?"mall":(i===2?"mall":(rng()<.42?"retail":"office")));
    else if(nCells>=3)r=i===0?(lvl>=3?"complex":"mall"):(i===1?(rng()<.58?"mall":"retail"):(rng()<.35?"retail":"office"));
    else if(nCells===2)r=i===0?(rng()<.52?"mall":"office"):(rng()<.45?"retail":"office");
    else r=lvl>=3?(rng()<.38?"mall":"office"):(rng()<.5?"retail":"mall");
    if(lvl<=1&&(r==="mall"||r==="complex"))r="retail";
    out.push(r);
  }
  return out;
}
// 小区：每个住宅区（res zoneId）= 一个小区；在住宅区里用「小区」模式再画小矩形 → 新 res 区 = 新小区（不并入大区）
let communityCache={key:"",map:null};
function communityMap(){
  const out=new Map();
  if(buildingGen<4)return out;
  const ckey=buildingSeedValue()+"|"+landRevision+"|g"+buildingGen;
  if(communityCache.key===ckey&&communityCache.map)return communityCache.map;
  try{
    const cl=zoneClusters().filter(c=>c.type==="res").slice().sort((a,b)=>(zoneIdNum(a.id)-zoneIdNum(b.id))||(a.id<b.id?-1:1));
    const used=new Set(),seed=buildingSeedValue();
    for(const c of cl){
      const md=c.cells.reduce((a,q)=>a+(q.depth||1),0)/Math.max(1,c.cells.length);
      const style=md>=2.5?"高层":md>=1.6?"小高层":"洋房";
      let idx=((zoneIdNum(c.id)||1)+bHash(seed+"|"+c.id+"|cm"))%COMMUNITY_NAMES.length,tries=0;
      while(used.has(COMMUNITY_NAMES[idx])&&tries<COMMUNITY_NAMES.length){idx=(idx+1)%COMMUNITY_NAMES.length;tries++;}
      let name=COMMUNITY_NAMES[idx];if(used.has(name))name=COMMUNITY_NAMES[idx]+"·"+(zoneIdNum(c.id)||1);used.add(name);
      let sx=0,sy=0;for(const q of c.cells){sx+=q.x;sy+=q.y;}
      out.set(c.id,{id:c.id,name,style,meanDepth:md,x:sx/Math.max(1,c.cells.length),y:sy/Math.max(1,c.cells.length),cells:c.cells.map(q=>q.k)});
    }
  }catch(e){}
  communityCache={key:ckey,map:out};
  return out;
}
// 学校/医院校园：按地块拆成 2–3 栋（主楼/教学或门诊/宿舍或住院/体育馆）+ 1 块操场或院区广场；总容量与原单栋一致
function campusPlanFor(cluster,cells,type,seed){
  const n=cells.length,sorted=cells.slice().sort((a,b)=>(a.k<b.k?-1:1));
  let fieldCell=null;
  if(n>=2){let best=-1;for(const c of sorted){const nr=nearestRoadSeg(c.x,c.y,true);const d=nr?nr.d:0;if(d>best){best=d;fieldCell=c;}}}
  const bCells=sorted.filter(c=>c!==fieldCell);
  const nB=Math.min(2,Math.max(1,bCells.length));
  const useCells=bCells.slice(0,nB).sort((a,b)=>(a.k<b.k?-1:1));
  const roles=type==="school"?["main","teaching"]:["main","outpatient"];
  const roleLabel=type==="school"?["教学楼","实验/教学楼"]:["门诊综合楼","住院/医技楼"];
  const targets=type==="school"?[2300,1500]:[2500,1900];
  const forms=type==="school"?[["comb","quad","H"],["comb","H","T","L"]]:[["H","comb","quad"],["mall","podium","T","twin","slab"]];
  const capW=nB===1?[1]:[.60,.40];
  const rng=mulberry32(bHash(cluster.id+"|"+seed+"|campus"));
  const list=[];
  for(let i=0;i<nB;i++){
    const fs=forms[i]||forms[forms.length-1];
    const form=fs[Math.floor(rng()*fs.length)%fs.length];
    list.push({cell:useCells[i],role:roles[i]||"wing",campusRole:roleLabel[i]||"附属楼",form,lvl:Math.max(1,Math.min(3,useCells[i].depth||cluster.density||1)),target:targets[i]*(0.92+0.16*rng()),capW:capW[i]||0.24});
  }
  let field=null;
  if(fieldCell){
    const b=cellBounds(fieldCell.k);
    const kind=type==="school"?"track":"plaza";
    field={kind,x:b.cx,y:b.cy,w:Math.min(98,LAND_CELL-22),h:kind==="track"?Math.min(72,LAND_CELL-30):Math.min(84,LAND_CELL-24),ang:0};
  }
  return {list,field,fieldCell};
}

const SIZE_TIER_MULT={small:.50,mid:.85,large:1.45};
// W4：真实尺度/最小地基（L3≥18m 面宽、L2≥10m、L1≥6m；地标≥24m；H/W≤8，地标≤7）
const BUILD_MIN={1:{w:6,a:60},2:{w:10,a:250},3:{w:18,a:600},landmark:{w:24,a:1000}};
function buildingAreaOf(fp){return (fp.rects||[]).reduce((a,r)=>a+r.w*r.h,0);}
function buildingDims(fp,level,landmark){
  const short=Math.max(1,Math.min(fp.w,fp.h)),long=Math.max(fp.w,fp.h),area=buildingAreaOf(fp);
  let h=level>=3?(landmark?110+((bHash(fp.x+"|"+fp.y+"|h")%30)):48+((bHash(fp.x+"|"+fp.y+"|h")%38)))
    :level===2?18+((bHash(fp.x+"|"+fp.y+"|h")%14)):8+((bHash(fp.x+"|"+fp.y+"|h")%6));
  if(landmark)h=Math.max(h,105);
  const maxSlender=landmark?7:8;
  h=Math.min(h,short*maxSlender);
  const foundation=landmark?Math.max(4,+(h/18).toFixed(1)):level>=3?Math.max(2,+(h/18).toFixed(1)):level===2?Math.max(2,+(h/15).toFixed(1)):Math.max(1,+(h/15).toFixed(1));
  return {heightM:+h.toFixed(1),widthM:+short.toFixed(1),depthM:+long.toFixed(1),foundationM:foundation,areaM2:+area.toFixed(1)};
}
function buildingScaleOk(fp,level,landmark){
  const m=landmark?BUILD_MIN.landmark:BUILD_MIN[level]||BUILD_MIN[1];
  return Math.min(fp.w,fp.h)>=m.w-0.01&&buildingAreaOf(fp)>=m.a-0.01;
}
function buildingFormAllowed(type,level,form){
  if(type==="park")return form==="rect";
  const lv=Math.max(1,Math.min(3,level|0));
  if(buildingGen>=4)return GEN4_FORMS.includes(form);
  if(buildingGen>=3){
    if(type==="school"||type==="hospital")return (GEN3_PUBLIC_FORMS[type]||[]).includes(form);
    return GEN3_FORMS_BY_LEVEL[lv-1].includes(form);
  }
  return FORM_BY_LEVEL[lv-1].includes(form);
}
function buildingFormPool(type,level,variant,gen2){
  if(buildingGen>=3){
    // v219 真实描边形态池：住宅（独栋/联排/回字/弧形板/折线/蝶形塔/三塔）；商业（大盒/裙楼/双塔/三塔/工字/蝶形/T）；学校医院（梳形/工字/回字/T）
    // 新形态给 2–3 票权重，保证新档常见而不是稀有彩蛋；同池仍有旧形态保证变化
    if(type==="school")return level>=3?["comb","comb","H","quad","T","rect"]:["comb","comb","H","quad","T","L"];
    if(type==="hospital")return level>=3?["H","H","comb","comb","T","quad"]:["H","H","comb","comb","T","quad"];
    if(level>=3)return type==="com"?["mall","mall","twin","triple","triple","podium","butterfly","butterfly","butterfly","T","T","H","H","slab","point","rect"]:["twin","slab","point","butterfly","butterfly","butterfly","triple","triple","podium","quad","chevron","chevron","rect"];
    if(level===2)return type==="com"?["mall","mall","podium","twin","comb","comb","comb","H","H","T","T","arc","chevron","chevron","quad","butterfly","butterfly","slab","L","courtyard","rect"]:["garden","quad","quad","U","L","arc","arc","chevron","chevron","courtyard","slab","podium","butterfly","T","rect"];
    return type==="com"?["row","rect","L","U","courtyard","mall","mall"]:["garden","garden","row","rect","quad","quad","L","U","courtyard","chevron","chevron"];
  }
  if(!gen2){ // v217：旧档/01 保持原形态池，候选逐个对齐、不重排
    if(level>=3)return ["twin","slab","slab","podium","rect"];
    if(level===2)return type==="com"?["podium","U","slab","L","courtyard","rect"]:["U","L","courtyard","rect","slab","podium"];
    return type==="com"?["row","rect","L","U"]:["row","row","row","rect","L","U","courtyard"];
  }
  // v217 新生成器：住宅更多独栋/花园/L/U，商业更多裙楼/双塔/点式；同一形态不刷屏
  if(level>=3)return type==="com"?["twin","slab","podium","point","rect"]:["twin","slab","point","podium","rect"];
  if(level===2)return type==="com"?["podium","U","slab","L","courtyard","twin","rect"]:["garden","U","L","courtyard","rect","slab","podium"];
  return type==="com"?["row","rect","L","U","courtyard"]:["garden","garden","row","rect","L","U","courtyard"];
}
function chooseBuildingForm(type,level,variant,rng,gen2){
  const pool=buildingFormPool(type,level,variant,gen2).filter(f=>buildingFormAllowed(type,level,f));
  return pool.length?pool[Math.min(pool.length-1,Math.floor(rng()*pool.length))]:"rect";
}
function pickSizeTier(level,rng,gen2){
  const u=rng();
  if(gen2){ // 新生成器：大小更有对比（小/中/大）
    if(level>=3)return u<.28?"small":u<.82?"mid":"large";
    if(level===2)return u<.48?"small":u<.86?"mid":"large";
    return u<.60?"small":u<.92?"mid":"large";
  }
  if(level>=3)return u<.40?"small":u<.88?"mid":"large";
  if(level===2)return u<.60?"small":u<.90?"mid":"large";
  return u<.74?"small":u<.96?"mid":"large";
}
// W2：中心更密/更高（只用 rank≥3 中心；无中心/派生 rank2 时无影响，保 W1 回归）
function centerBoostAt(x,y){
  const c=centerAt(x,y);
  if(!c||c.rank<3)return {t:0,dens:0,height:0,rank:c?c.rank:1};
  const t=Math.max(0,Math.min(1,1-Math.hypot(x-c.x,y-c.y)/Math.max(1,c.radius)));
  return {t,dens:t*.5,height:t>=.42?1:0,rank:c.rank};
}
function _buildingTemplate(type,level,targetArea,variant="new",form="rect",gen2=false){
  const ar=type==="school"?1.9:type==="hospital"?1.7:type==="com"?1.65:variant==="suburb"?1.25:1.5;
  let w=Math.sqrt(targetArea*ar),h=targetArea/w;
  if(type==="park")return {shape:"rect",w:w*.7,h:h*.7,rects:[{dx:0,dy:0,w:w*.7,h:h*.7}]};
  if(!buildingFormAllowed(type,level,form))form="rect";
  const hw=w/2,hd=h/2,R=(dx,dy,ww,hh)=>({dx,dy,w:ww,h:hh}),RA=(dx,dy,ww,hh,deg)=>({dx,dy,w:ww,h:hh,a:deg*Math.PI/180}); // RA：带局部旋转的矩形（真实弧形/折线/蝶形翼）
  if(form==="tower"){
    // v230：写字楼——方形紧凑塔楼（2D 俯视是近方形塔顶，不是住宅板楼/蝶形翼）
    const s=Math.sqrt(Math.max(240,targetArea*1.08));
    return {shape:"tower",w:s,h:s,rects:[R(0,0,s,s)]};
  }
  if(form==="row"){
    // 排屋：沿街面切成 3–9 个单元，只 L1（矩阵硬约束）；v217 新档单元宽/进深/错位有变化，不再一排一模一样
    const n=Math.max(3,Math.min(gen2?7:9,Math.round(w/(gen2?14:13)))),u=w/n;
    if(gen2)return {shape:"row",w,h,rects:Array.from({length:n},(_,k)=>{const vw=u*(0.76+0.16*(((k*5+3)%4)/3));const vh=h*(0.76+0.16*(((k*3+1)%3)/2));return R(-hw+u*(k+.5),((k%2)?0.07:-0.04)*h,Math.max(5,vw),Math.max(5,vh));})};
    return {shape:"row",w,h,rects:Array.from({length:n},(_,k)=>R(-hw+u*(k+.5),0,Math.max(5,u*.84),h*.84))};
  }
  if(form==="garden")return {shape:"garden",w,h,rects:[R(0,-h*.06,w*.68,h*.58),R(w*.29,h*.26,w*.26,h*.30)]};
  if(form==="point")return {shape:"point",w,h,rects:[R(0,0,w*.74,h*.74),R(-w*.32,h*.26,w*.20,h*.20)]};
  if(form==="L")return {shape:"L",w,h,rects:[R(0,0,w,h*.60),R(-w*.29,h*.35,w*.30,h*.34)]};
  if(form==="U")return {shape:"U",w,h,rects:[R(0,h*.34,w,h*.28),R(-w*.36,0,w*.24,h*.72),R(w*.36,0,w*.24,h*.72)]};
  if(form==="courtyard")return {shape:"courtyard",w,h,rects:[R(0,-h*.34,w,h*.30),R(-w*.36,h*.06,w*.24,h*.52),R(w*.36,h*.06,w*.24,h*.52)]};
  if(form==="slab")return {shape:"slab",w,h,rects:[R(0,0,w,h*.60)]};
  if(form==="podium")return {shape:"podium",w,h,rects:[R(0,h*.16,w,h*.52),R(w*.10,-h*.22,w*.46,h*.44)]};
  if(form==="twin")return {shape:"twin",w,h,rects:[R(0,h*.32,w,h*.30),R(-w*.25,-h*.10,w*.40,h*.56),R(w*.25,-h*.10,w*.40,h*.56)]};
  // ===== v219：真实卫星描边形态（回字/梳形/工字/T/大盒/三塔/蝶形/弧形/折线）=====
  if(form==="quad")return {shape:"quad",w,h,rects:[R(0,-h*.34,w,h*.26),R(0,h*.34,w,h*.26),R(-w*.34,0,w*.26,h*.44),R(w*.34,0,w*.26,h*.44)]};
  if(form==="comb")return {shape:"comb",w,h,rects:[R(-w*.34,0,w*.24,h),R(w*.12,-h*.31,w*.62,h*.24),R(w*.12,0,w*.70,h*.24),R(w*.12,h*.31,w*.54,h*.24)]};
  if(form==="H")return {shape:"H",w,h,rects:[R(-w*.34,0,w*.24,h),R(w*.34,0,w*.24,h),R(0,0,w*.50,h*.26)]};
  if(form==="T")return {shape:"T",w,h,rects:[R(0,h*.16,w*.30,h*.68),R(0,-h*.32,w,h*.28)]};
  if(form==="mall")return {shape:"mall",w,h,rects:[R(0,h*.08,w*.86,h*.60),R(-w*.04,-h*.29,w*.46,h*.26),R(w*.38,h*.24,w*.16,h*.34)]};
  if(form==="triple")return {shape:"triple",w,h,rects:[R(0,h*.31,w,h*.32),R(-w*.31,-h*.12,w*.24,h*.62),R(0,-h*.17,w*.26,h*.72),R(w*.31,-h*.12,w*.24,h*.62)]};
  if(form==="butterfly")return {shape:"butterfly",w,h,rects:[RA(0,-h*.08,w*.62,h*.26,90),RA(-w*.20,h*.10,w*.58,h*.26,-32),RA(w*.20,h*.10,w*.58,h*.26,32)]};
  if(form==="arc"){const segs=5,out=[];for(let k=0;k<segs;k++){const t=k-(segs-1)/2;out.push(RA(t*w*.155,t*t*h*.055-h*.10,w*.24,h*.40,t*14));}return {shape:"arc",w,h,rects:out};}
  if(form==="chevron")return {shape:"chevron",w,h,rects:[RA(-w*.24,-h*.02,w*.38,h*.40,24),RA(w*.24,-h*.02,w*.38,h*.40,-24),R(0,h*.16,w*.26,h*.30)]};
  return {shape:"rect",w,h,rects:[R(0,0,w,h)]};
}
function buildingTemplate(type,level,targetArea,variant="new",form="rect",gen2=false){
  const tpl=_buildingTemplate(type,level,targetArea,variant,form,gen2);
  // v133/W2：最小面宽/进深在所有形态收缩之后 clamp；L3 18/18 保留
  const minW=level>=3?18:level>=2?12:8,minH=level>=3?18:level>=2?12:8;
  let sx=1,sy=1;
  if(tpl.w<minW)sx=minW/tpl.w;
  if(tpl.h<minH)sy=minH/tpl.h;
  if(sx!==1||sy!==1){
    tpl.w*=sx;tpl.h*=sy;
    for(const r of tpl.rects){r.dx*=sx;r.dy*=sy;r.w*=sx;r.h*=sy;}
  }
  return tpl;
}
// W3：特殊/地标曲线形态——只给显式 rank≥3/4 中心内的公共文化位，不进随机池；每城≤3
const LANDMARK_FORMS=["oval","Y","ring","skybridge","arcCivic"];
const LANDMARK_NAMES={oval:"椭圆塔",Y:"Y形塔",ring:"环形",skybridge:"连廊双塔",arcCivic:"弧形公共"};
function landmarkTemplate(type,level,targetArea,form){
  // 碰撞/校验用外包矩形（保守）；渲染再按曲线展开，保证不压路/不穿水/不重叠
  const base=buildingTemplate(type,level,targetArea,"new","rect");
  const w=base.w,h=base.h;
  return {shape:form,w,h,rects:[{dx:0,dy:0,w,h}],curve:form};
}
function drawLandmarkBuilding(b,detail,alpha){
  const fp=b.footprint,p=w2s(fp.x,fp.y);
  const w=Math.max(3,fp.w*cam.scale),h=Math.max(3,fp.h*cam.scale);
  const pal=BUILD_COLORS[b.type]||BUILD_COLORS.res;
  const fill=pal[Math.min(pal.length-1,Math.max(0,b.level-1))];
  const accent=BUILD_ACCENT[b.type]||BUILD_ACCENT.landmark||BUILD_ACCENT.res;
  const line="rgba(62,68,60,.55)";
  ctx.save();ctx.translate(p.x,p.y);ctx.globalAlpha=alpha;ctx.lineJoin="round";
  if(!detail){
    // 5km：曲线降级为简单椭圆轮廓，不画细部
    ctx.fillStyle=fill;ctx.strokeStyle=line;ctx.lineWidth=.8;
    ctx.beginPath();ctx.ellipse(0,0,Math.max(2,w*.34),Math.max(1.5,h*.30),0,0,Math.PI*2);ctx.fill();ctx.stroke();
    ctx.restore();return;
  }
  ctx.strokeStyle=line;ctx.lineWidth=Math.max(.8,Math.min(1.6,cam.scale*2));
  if(b.curve==="oval"){
    ctx.fillStyle=fill;ctx.beginPath();ctx.ellipse(0,0,w/2,h/2,0,0,Math.PI*2);ctx.fill();ctx.stroke();
    // M3：檐口/女儿墙环 + 屋顶设备
    ctx.strokeStyle='rgba(255,255,255,.34)';ctx.lineWidth=1;
    ctx.beginPath();ctx.ellipse(0,0,w*.44,h*.44,0,0,Math.PI*2);ctx.stroke();
    ctx.strokeStyle='rgba(62,68,60,.20)';ctx.lineWidth=.8;
    ctx.beginPath();ctx.ellipse(0,0,w*.30,h*.30,0,0,Math.PI*2);ctx.stroke();
    ctx.fillStyle=accent;ctx.globalAlpha=alpha*.42;
    ctx.fillRect(-w*.11,-h*.11,Math.max(2,w*.22),Math.max(1.5,h*.22));ctx.globalAlpha=alpha;
    ctx.strokeStyle='rgba(255,255,255,.26)';ctx.lineWidth=.8;
    ctx.beginPath();ctx.ellipse(0,0,w*.20,h*.20,0,0,Math.PI*2);ctx.stroke();
  }else if(b.curve==="ring"){
    ctx.strokeStyle=fill;ctx.lineWidth=Math.max(3,Math.min(12,Math.min(w,h)*.18));
    ctx.beginPath();ctx.ellipse(0,0,w/2,h/2,0,0,Math.PI*2);ctx.stroke();
    ctx.strokeStyle=line;ctx.lineWidth=.9;ctx.beginPath();ctx.ellipse(0,0,w*.24,h*.24,0,0,Math.PI*2);ctx.stroke();
    // M3：外檐口白环 + 环上设备/加建 accent 段
    ctx.strokeStyle='rgba(255,255,255,.32)';ctx.lineWidth=1;
    ctx.beginPath();ctx.ellipse(0,0,w*.44,h*.44,0,0,Math.PI*2);ctx.stroke();
    ctx.strokeStyle=accent;ctx.globalAlpha=alpha*.44;ctx.lineWidth=Math.max(3,Math.min(7,Math.min(w,h)*.09));
    ctx.beginPath();ctx.ellipse(0,0,w*.34,h*.34,0,Math.PI*.22,Math.PI*.78);ctx.stroke();
    ctx.beginPath();ctx.ellipse(0,0,w*.34,h*.34,0,Math.PI*1.22,Math.PI*1.78);ctx.stroke();
    ctx.globalAlpha=alpha;
  }else if(b.curve==="Y"){
    ctx.fillStyle=fill;
    for(let k=0;k<3;k++){ctx.save();ctx.rotate(k*Math.PI*2/3-Math.PI/2);ctx.fillRect(-w*.07,-h*.5,w*.14,h*.5);ctx.restore();}
    ctx.beginPath();ctx.arc(0,0,Math.max(2,w*.17),0,Math.PI*2);ctx.fill();ctx.stroke();
    // M3：三翼檐口线 + 中心屋顶设备
    ctx.strokeStyle='rgba(255,255,255,.32)';ctx.lineWidth=.9;
    for(let k=0;k<3;k++){ctx.save();ctx.rotate(k*Math.PI*2/3-Math.PI/2);
      ctx.beginPath();ctx.moveTo(0,-w*.26);ctx.lineTo(0,-h*.47);ctx.stroke();
      ctx.beginPath();ctx.moveTo(-w*.04,-w*.30);ctx.lineTo(-w*.04,-h*.44);ctx.stroke();ctx.restore();}
    ctx.fillStyle=accent;ctx.globalAlpha=alpha*.42;
    ctx.beginPath();ctx.arc(0,0,Math.max(2,w*.13),0,Math.PI*2);ctx.fill();ctx.globalAlpha=alpha;
  }else if(b.curve==="skybridge"){
    ctx.fillStyle=fill;
    ctx.fillRect(-w*.40,-h*.36,w*.30,h*.72);
    ctx.fillRect(w*.10,-h*.36,w*.30,h*.72);
    ctx.fillRect(-w*.10,-h*.08,w*.20,h*.16);
    ctx.strokeStyle=line;ctx.lineWidth=.9;
    ctx.strokeRect(-w*.40,-h*.36,w*.30,h*.72);ctx.strokeRect(w*.10,-h*.36,w*.30,h*.72);ctx.strokeRect(-w*.10,-h*.08,w*.20,h*.16);
    // M3：双塔屋顶设备 + 塔顶檐口 + 连廊结构线
    ctx.fillStyle=accent;ctx.globalAlpha=alpha*.44;
    ctx.fillRect(-w*.35,-h*.28,Math.max(2,w*.20),Math.max(1.5,h*.17));
    ctx.fillRect(w*.15,-h*.28,Math.max(2,w*.20),Math.max(1.5,h*.17));
    ctx.globalAlpha=alpha;
    // 塔顶檐口 + 连廊上下结构线（双线）
    ctx.strokeStyle='rgba(255,255,255,.32)';ctx.lineWidth=.9;
    ctx.beginPath();ctx.moveTo(-w*.38,-h*.30);ctx.lineTo(-w*.12,-h*.30);ctx.stroke();
    ctx.beginPath();ctx.moveTo(w*.12,-h*.30);ctx.lineTo(w*.38,-h*.30);ctx.stroke();
    ctx.strokeStyle='rgba(62,68,60,.24)';ctx.lineWidth=.8;
    ctx.beginPath();ctx.moveTo(-w*.38,h*.30);ctx.lineTo(-w*.12,h*.30);ctx.stroke();
    ctx.beginPath();ctx.moveTo(w*.12,h*.30);ctx.lineTo(w*.38,h*.30);ctx.stroke();
    ctx.strokeStyle='rgba(255,255,255,.28)';ctx.lineWidth=.8;
    ctx.beginPath();ctx.moveTo(-w*.10,-h*.06);ctx.lineTo(w*.10,-h*.06);ctx.stroke();
    ctx.beginPath();ctx.moveTo(-w*.10,h*.06);ctx.lineTo(w*.10,h*.06);ctx.stroke();
  }else{
    // 弧形公共：半圆/弧形体
    ctx.fillStyle=fill;ctx.beginPath();ctx.arc(0,0,w*.5,Math.PI,0);ctx.closePath();ctx.fill();ctx.stroke();
    ctx.strokeStyle="rgba(255,255,255,.34)";ctx.lineWidth=.8;
    ctx.beginPath();ctx.arc(0,0,w*.34,Math.PI*1.08,Math.PI*1.92);ctx.stroke();
    // M3：外檐口弧 + 屋顶设备扇段 + 直边结构线
    ctx.strokeStyle='rgba(255,255,255,.34)';ctx.lineWidth=1;
    ctx.beginPath();ctx.arc(0,0,w*.44,Math.PI*1.06,Math.PI*1.94);ctx.stroke();
    ctx.fillStyle=accent;ctx.globalAlpha=alpha*.34;
    ctx.beginPath();ctx.moveTo(0,0);ctx.arc(0,0,w*.44,Math.PI*1.16,Math.PI*1.56);ctx.closePath();ctx.fill();
    ctx.globalAlpha=alpha;
    // 屋顶设备：两条径向加建带
    ctx.fillStyle=accent;ctx.globalAlpha=alpha*.30;
    for(const a0 of [Math.PI*1.62,Math.PI*1.80]){
      ctx.beginPath();ctx.moveTo(w*.12*Math.cos(a0),w*.12*Math.sin(a0));
      ctx.lineTo(w*.40*Math.cos(a0),w*.40*Math.sin(a0));
      ctx.lineTo(w*.40*Math.cos(a0+.10),w*.40*Math.sin(a0+.10));
      ctx.lineTo(w*.12*Math.cos(a0+.10),w*.12*Math.sin(a0+.10));
      ctx.closePath();ctx.fill();
    }
    ctx.globalAlpha=alpha;
    ctx.strokeStyle='rgba(255,255,255,.20)';ctx.lineWidth=.7;
    ctx.beginPath();ctx.moveTo(-w*.48,0);ctx.lineTo(w*.48,0);ctx.stroke();
  }
  ctx.restore();
}
function footprintInsideCell(fp,k){
  const b=cellBounds(k),m=4;
  for(const p of fpCorners(fp))if(p.x<b.x0+m||p.x>b.x1-m||p.y<b.y0+m||p.y>b.y1-m)return false;
  return true;
}
let _zoneIdxMap=null,_zoneIdxRev=-1;
function zoneIdxMap(){
  if(_zoneIdxMap&&_zoneIdxRev===landRevision)return _zoneIdxMap;
  const m=new Map();
  for(const [k,v] of land){if(!v||!v.zoneId)continue;const p=k.split(","),i=+p[0],j=+p[1];m.set((i+2048)*4096+(j+2048),v.zoneId);}
  _zoneIdxMap=m;_zoneIdxRev=landRevision;
  return m;
}
function footprintInZone(fp,zoneId){
  const c=Math.cos(fp.ang),s=Math.sin(fp.ang),rects=fp.rects,zi=zoneIdxMap();
  const inz=(px,py)=>zi.get((Math.floor(px/LAND_CELL)+2048)*4096+(Math.floor(py/LAND_CELL)+2048))===zoneId;
  for(let q=0;q<rects.length;q++){
    const rr=rects[q],cx=fp.x+rr.dx*c-rr.dy*s,cy=fp.y+rr.dx*s+rr.dy*c,hw=rr.w/2,hh=rr.h/2;
    const ra=rr.a?fp.ang+rr.a:fp.ang,ca=rr.a?Math.cos(ra):c,sa=rr.a?Math.sin(ra):s;
    const x0=cx-hw*ca+hh*sa,y0=cy-hw*sa-hh*ca,x1=cx+hw*ca+hh*sa,y1=cy+hw*sa-hh*ca,x2=cx+hw*ca-hh*sa,y2=cy+hw*sa+hh*ca,x3=cx-hw*ca-hh*sa,y3=cy-hw*sa+hh*ca;
    if(!inz(x0,y0)||!inz(x1,y1)||!inz(x2,y2)||!inz(x3,y3))return false;
    if(!inz((x0+x1)/2,(y0+y1)/2)||!inz((x1+x2)/2,(y1+y2)/2)||!inz((x2+x3)/2,(y2+y3)/2)||!inz((x3+x0)/2,(y3+y0)/2))return false;
    if(!inz(cx,cy))return false;
  }
  return true;
}
function zoneClusters(){
  const map=new Map();
  for(const [k,v] of land){
    if(!v||!v.zoneId)continue;
    let c=map.get(v.zoneId);
    if(!c){c={id:v.zoneId,type:v.zoneType||v.use,density:Math.max(1,Math.min(3,+(v.density||v.level||1))),cells:[]};map.set(v.zoneId,c);}
    c.cells.push({k,v,x:cellBounds(k).cx,y:cellBounds(k).cy,depth:zoneDepthOf(v)});
  }
  return [...map.values()];
}
function footprintTerrainOk(fp){
  const c=Math.cos(fp.ang),s=Math.sin(fp.ang),rects=fp.rects;
  const ok=(px,py)=>{if(waterAt(px,py))return false;const t=terrainAt(px,py);return !!(t&&t.elev!==null&&t.buildable);};
  for(let q=0;q<rects.length;q++){
    const rr=rects[q],cx=fp.x+rr.dx*c-rr.dy*s,cy=fp.y+rr.dx*s+rr.dy*c,hw=rr.w/2,hh=rr.h/2;
    const ra=rr.a?fp.ang+rr.a:fp.ang,ca=rr.a?Math.cos(ra):c,sa=rr.a?Math.sin(ra):s;
    if(!ok(cx-hw*ca+hh*sa,cy-hw*sa-hh*ca)||!ok(cx+hw*ca+hh*sa,cy+hw*sa-hh*ca)||!ok(cx+hw*ca-hh*sa,cy+hw*sa+hh*ca)||!ok(cx-hw*ca-hh*sa,cy-hw*sa+hh*ca)||!ok(cx,cy))return false;
  }
  return true;
}
function footprintRoadOk(fp){
  const clr=roadClearanceOf(fp,true);if(clr<18)return false;
  const c=fpRects(fp)[0],hit=nearestRoadSeg(c.cx,c.cy,true);
  if(hit&&hit.d<=150)return true;
  return blockAccessAt(fp.x,fp.y);
}
function footprintOverlap(fp,placed,gap=1.5){
  const rs=fpRects(fp);
  for(const b of placed)for(const o of fpRects(b.footprint))for(const r of rs)if(satOverlap(r,o,gap))return true;
  return false;
}
function layoutVariantOf(cluster,mean){
  const forced=cluster.cells.map(c=>c.v&&c.v.variant).find(Boolean);
  if(forced)return forced;
  const d=Math.hypot(mean.x-SEED.x,mean.y-SEED.y);
  if(d<900&&cluster.density>=2)return "old";
  if(d>2400||cluster.density===1)return "suburb";
  return "new";
}
// B2：区道路环境签名——只包含区周边 420m 内的“已连通”路段（几何+等级）；改路只失效附近区
function zoneRoadEnvSig(cluster){
  const g=getRoadGraph();let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9;
  for(const c of cluster.cells){x0=Math.min(x0,c.x-60);x1=Math.max(x1,c.x+60);y0=Math.min(y0,c.y-60);y1=Math.max(y1,c.y+60);}
  const R=420,parts=[];
  for(const sg of g.segments){
    if(!sg.connected)continue;
    const a=sg.a,b=sg.b,ax0=Math.min(a.x,b.x),ax1=Math.max(a.x,b.x),ay0=Math.min(a.y,b.y),ay1=Math.max(a.y,b.y);
    const dx=Math.max(0,ax0-x1,x0-ax1),dy=Math.max(0,ay0-y1,y0-ay1);
    if(dx*dx+dy*dy>R*R)continue;
    parts.push(Math.round(Math.min(a.x,b.x))+","+Math.round(Math.min(a.y,b.y))+","+Math.round(Math.max(a.x,b.x))+","+Math.round(Math.max(a.y,b.y))+","+sg.level);
  }
  parts.sort();return parts.join(";");
}
const DU0=[0,-14,14,-28,28],DU1=[0,-10,10,20,-20,30],DDS=[0,12,-12,24,-20,32],SHRINKS=[1,.85,.7,.55,.42];
function generateBuildings(){
  if(!BUILDINGS)return [];
  const _genT0=performance.now();
  const out=[];buildingSeq=0;
  const gen2=buildingGen>=2;
  const gap=gen2?6:1.5; // v217：新档楼间距 6m（旧档保持 1.5m 候选对齐；渲染另加区色留白/屋顶变化）
  const seed=buildingSeedValue();
  const tSeed0=terrainAt(SEED.x,SEED.y);const demReady0=tSeed0&&tSeed0.elev!==null?1:0;
  // 历史：demCache.size 变化会全局失效；改为按区 terrainReady 签名，DEM 补到哪个区只重算哪个区
  // v219：派生中心（商业区→次中心→高度提升）也进缓存签名——画区顺序不同不再产生旧候选/读档形态漂移
  const csig=centersAll().map(c=>c.id+":"+Math.round(c.x)+","+Math.round(c.y)+":"+c.rank+":"+Math.round(c.radius)).join(";");
  const cachePrefix=[seed,centerRev,csig,GROWTH_MODE,BUILDINGS?1:0,(typeof terrainVer!=="undefined"?terrainVer:0),"g"+buildingGen].join("|");
  let cacheHits=0,cacheMisses=0;
  // 清理已不存在的区缓存；先把 buildingSeq 提到缓存最大 id，避免新建筑与缓存 id 冲突
  const liveIds=new Set();
  for(const [k,v] of land)if(v&&v.zoneId)liveIds.add(v.zoneId);
  for(const k of [...zoneBuildCache.keys()])if(!liveIds.has(k))zoneBuildCache.delete(k);
  for(const e of zoneBuildCache.values())for(const b of e.list)buildingSeq=Math.max(buildingSeq,parseInt(String(b.id).slice(1))||0);
  // W3：地标只认显式 rank≥3/4 中心；每城最多 3 个；形式由 seed 轮转、同 seed 复现
  const explicitCentersForLandmark=centersAll().filter(c=>c.explicit&&c.rank>=3);
  const landmarkOffset=bHash("w3|"+seed)%LANDMARK_FORMS.length;
  let landmarkBudget=3,landmarkOrd=0;
  // W1：每个区/地块存 depth 1/2/3；按 weight=depth² 加权抽地块，再落建筑；level=depth
  const clusters=zoneClusters().slice().sort((a,b)=>(zoneIdNum(a.id)-zoneIdNum(b.id))||(a.id<b.id?-1:1));
  const placedGrid=new Map();
  for(const cluster of clusters){
    const type=cluster.type;if(!BUILD_CAP[type])continue;
    const cells=cluster.cells.map(c=>({...c,depth:Math.max(1,Math.min(3,zoneDepthOf(c.v)))}))
      .sort((a,b)=>{const [ai,aj]=a.k.split(",").map(Number),[bi,bj]=b.k.split(",").map(Number);return (ai-bi)||(aj-bj);});
    if(!cells.length)continue;
    const mean=cluster.cells.reduce((a,c)=>({x:a.x+c.x,y:a.y+c.y}),{x:0,y:0});
    mean.x/=cluster.cells.length;mean.y/=cluster.cells.length;
    const near=nearestRoadSeg(mean.x,mean.y,true);
    if(!near)continue;
    const variant=layoutVariantOf(cluster,mean);
    const landmarkEligible=(type==="school"||type==="hospital")&&explicitCentersForLandmark.some(c=>Math.hypot(mean.x-c.x,mean.y-c.y)<=c.radius);
    // B 线：未变区直接复用缓存（地标候选区不缓存，避免全局 landmark 配额漂移）
    let zkey="",zoutStart=out.length;
    if(!landmarkEligible){
      const cellSig=cells.map(c=>c.k+":"+c.depth+":"+(c.v&&c.v.variant||"")+":"+(c.v&&(c.v.density||c.v.level)||"")).join(",");
      const roadSig=zoneRoadEnvSig(cluster);
      let readySig=0;for(const c of cells){const t=terrainAt(c.x,c.y);if(t&&t.elev!==null)readySig++;}
      zkey=[cachePrefix,cluster.type,cluster.density,readySig,cellSig,roadSig].join("|");
      const hit=zoneBuildCache.get(cluster.id);
      if(hit&&hit.key===zkey){out.push(...hit.list);cacheHits++;continue;}
      cacheMisses++;
      if(readySig<cells.length)zkey=""; // DEM 未齐：本次结果不缓存，DEM 到位后只重算这些区
    }
    // W3：公共文化位（学校/医院）落在显式中心内 → 曲线地标；不进随机池；每城≤3
    let landmarkForm=null;
    if((type==="school"||type==="hospital")&&landmarkBudget>0
      &&explicitCentersForLandmark.some(c=>Math.hypot(mean.x-c.x,mean.y-c.y)<=c.radius)){
      landmarkForm=LANDMARK_FORMS[(landmarkOrd+landmarkOffset)%LANDMARK_FORMS.length];
      landmarkOrd++;landmarkBudget--;
    }
    const vscale=variant==="old"?0.8:variant==="new"?1.18:0.95;
    const ang=Math.atan2(near.sg.b.y-near.sg.a.y,near.sg.b.x-near.sg.a.x);
    const ux=Math.cos(ang),uy=Math.sin(ang),nx=-uy,ny=ux;
    const side=Math.sign((mean.x-near.sg.a.x)*nx+(mean.y-near.sg.a.y)*ny)||1;
    const n0=near.sg.a.x*nx+near.sg.a.y*ny;
    const proj=cells.map(c=>c.x*ux+c.y*uy);
    let uMin=Math.min(...proj)-60,uMax=Math.max(...proj)+60;
    if(uMax-uMin<100){uMin=mean.x*ux+mean.y*uy-70;uMax=mean.x*ux+mean.y*uy+70;}
    // W1：权重 depth²，浅色区也至少保留少量建筑（每区按平均 depth 计数）
    const weights=cells.map(c=>({...c,w:Math.pow(c.depth,2)}));
    const totalW=weights.reduce((a,c)=>a+c.w,0)||weights.length;
    const meanDepth=cells.reduce((a,c)=>a+c.depth,0)/cells.length;
    const isPublic=type==="school"||type==="hospital";
    const gen4=buildingGen>=4;
    const commMap=gen4?communityMap():null;
    const community=gen4&&type==="res"&&commMap?commMap.get(cluster.id)||null:null;
    const campusPlan=(gen4&&isPublic&&!landmarkForm)?campusPlanFor(cluster,cells,type,seed):null;
    // v217：新档每格约 0.9–1.6 栋（按深度递增）——不再 1 格 2–3 栋堆叠；旧档保持原公式
    const baseCount=isPublic?(campusPlan?campusPlan.list.length:1):type==="park"?Math.max(1,cells.length):(gen2?Math.max(1,Math.round(cells.length*(1.05+0.45*(meanDepth-1)))):Math.max(1,Math.round(cells.length*meanDepth)));
    // W2：中心更密（rank≥3 中心范围内按距离加计；无中心时不变，保 W1/C15 回归）
    const cen=centerBoostAt(mean.x,mean.y);
    let count=isPublic||type==="park"?baseCount:Math.max(1,Math.round(baseCount*(1+cen.dens)));
    // v217 新档：只沿临街一排落楼（frontage ≤150m 的规则下，背街格本就不能起楼），按临街长度封顶，避免把十几栋硬挤在同一段路上
    let rows=count>=4?2:1;
    if(gen2){
      rows=1;
      const frontLen=Math.max(80,uMax-uMin);
      const capN=Math.max(2,Math.round(frontLen/(type==="com"?46:36)));
      count=Math.min(count,capN);
    }
    if(campusPlan&&count<campusPlan.list.length)campusPlan.list=campusPlan.list.slice(0,count);
    const comRoles=(gen4&&type==="com")?planComRoles(count,Math.max(1,Math.min(3,Math.round(meanDepth))),cells.length,mulberry32(bHash(cluster.id+"|"+seed+"|roles"))):null;
    const perRow=Math.ceil(count/rows);
    const cellCount=new Map();
    const rng=mulberry32(bHash(cluster.id+"|"+seed+"|w1"));
    const variation=(i)=>0.9+0.2*((Math.sin((i+1)*12.9898+cluster.cells.length*7.13)*43758.5453)%1+1)%1;
    let campusFieldUsed=false;
    for(let i=0;i<count;i++){
      const cp=campusPlan?campusPlan.list[i]:null;
      const role=comRoles?comRoles[i]||"office":null;
      const plot=cp?cp.cell:weightedPickCell(rng,weights,totalW);            // 按 depth² 加权抽地块（校园按分配地块）
      const plotDepth=cp?Math.max(1,Math.min(3,cp.lvl||1)):Math.max(1,Math.min(3,plot.depth||cluster.density||1));
      const row=i%rows,col=Math.floor(i/rows);
      // W2：小多/大少 + 形态池；同 seed 复现（每栋独立确定性 rng）
      const brng=mulberry32(bHash(cluster.id+"|"+seed+"|"+i+"|w2"));
      let sizeTier=isPublic||type==="park"?"mid":pickSizeTier(plotDepth,brng,gen2);
      let sizeMult=isPublic||type==="park"?1:(gen2?({small:.62,mid:.95,large:1.6}[sizeTier]||.95):SIZE_TIER_MULT[sizeTier]);
      let formLow=chooseBuildingForm(type,plotDepth,variant,brng,gen2);
      let formHigh=plotDepth<3?chooseBuildingForm(type,plotDepth+1,variant,brng,gen2):formLow;
      let target=(landmarkForm?(BUILD_AREA[type]||1200)*0.62:(BUILD_AREA[type]||1200))*variation(i)*vscale*(plotDepth>=3?1.4:1)*sizeMult*(gen2?1.06:1);
      let roleSpec=null;
      if(cp){
        // 校园：主楼/教学(门诊)/宿舍(住院) 分栋，各自目标面积与形态；总容量拆给各栋
        sizeTier="mid";sizeMult=1;formLow=cp.form;formHigh=cp.form;
        target=cp.target*(0.92+0.16*variation(i))*vscale;
      }else if(role){
        // 商业业态：商场(大占地低层)/综合体/写字楼(小占地高层)/商铺(小)
        roleSpec=COM_ROLES[role]||COM_ROLES.office;
        const pool=roleSpec.forms.filter(f=>buildingFormAllowed(type,plotDepth,f));
        formLow=pool.length?pool[Math.floor(brng()*pool.length)%pool.length]:"rect";formHigh=formLow;
        sizeTier="mid";sizeMult=1;
        const lvlScale=role==="office"?(plotDepth===1?0.62:plotDepth===2?0.9:1.08):(role==="retail"?(plotDepth===1?1:0.9):1);
        target=roleSpec.area*(0.90+0.22*variation(i))*vscale*lvlScale;
      }
      let placed=null;
      // mode 0：落在抽中地块的沿街位置；mode 1：回退到整区均匀分布（数量/旧版兼容）
      const uPlot0=plot.x*ux+plot.y*uy;
      const vPlot0=((plot.x*nx+plot.y*ny)-n0)*side;
      for(const mode of [0,1]){
        if(placed)break;
        for(const shrink of SHRINKS){
          const tpl=landmarkForm?landmarkTemplate(type,plotDepth,target*shrink,landmarkForm):buildingTemplate(type,plotDepth,target*shrink,variant,formLow,gen2);
          for(const du of (mode===0?DU0:DU1))for(const dd of DDS){
            let uPos,depth;
            if(gen2){
              // v217 新档：按“抽中地块”中心落位（不再一律贴路 18/24m 导致楼跑到区外/挤成一排）——楼确实落在所属地块里
              uPos=mode===0?uPlot0+du*0.62:uMin+12+((col+.5)/perRow)*(uMax-uMin-24)+du*0.6;
              const inBlkDeep=blockAccessAt(plot.x,plot.y);
              const targetD=Math.min(Math.max(vPlot0,20),inBlkDeep?360:138); // v222：街区内可进深；街外仍临路 ≤150m
              depth=n0+side*(targetD+dd*0.5);
            }else{
              const setback=type==="school"||type==="hospital"?32:variant==="old"?18:24;
              depth=n0+side*(setback+tpl.h/2+row*(tpl.h+14))+dd*side;
              uPos=mode===0?uPlot0+du:uMin+12+((col+.5)/perRow)*(uMax-uMin-24)+du;
            }
            const x=ux*uPos+nx*depth,y=uy*uPos+ny*depth;
            const nb=nearestRoadSegGrid(x,y,true,150);
            const inBlk=blockAccessAt(x,y);
            let angUse=variant==="old"?ang+(variation(i)-0.5)*0.18:(nb?Math.atan2(nb.sg.b.y-nb.sg.a.y,nb.sg.b.x-nb.sg.a.x):ang);
            const cb=centerBoostAt(x,y);
            const lvl=Math.min(3,centerHeightCap(x,y),plotDepth+cb.height);
            const formUse=lvl===plotDepth?formLow:(lvl>plotDepth?formHigh:(buildingFormAllowed(type,lvl,formLow)?formLow:chooseBuildingForm(type,lvl,variant,brng,gen2)));
            // v217 新档：独栋/花园与郊区独栋允许一点点朝向偏转，打破“全部平行路”的整齐感（仍以路向为主）
            if(gen2&&formUse==="garden")angUse+=(variation(i)-0.5)*0.26;
            else if(gen2&&variant==="suburb"&&formUse!=="row"&&formUse!=="slab")angUse+=(variation(i)-0.5)*0.10;
            const tpl2=lvl!==plotDepth?(landmarkForm?landmarkTemplate(type,lvl,target*shrink,landmarkForm):buildingTemplate(type,lvl,target*shrink,variant,formUse,gen2)):tpl;
            let fp={shape:tpl2.shape,ang:angUse,x,y,w:tpl2.w,h:tpl2.h,rects:tpl2.rects.map(r=>({...r}))};
            // 主矩形无偏移时，中心到最近连通路 >150m ⇒ footprintRoadOkGrid 必失败（精确剪枝）；街区内可进深
            {const r0=tpl2.rects[0];if(!inBlk&&r0&&r0.dx===0&&r0.dy===0&&(!nb||nb.d>150))continue;}
            if(!footprintInZone(fp,cluster.id))continue;
            if(!footprintTerrainOk(fp))continue;
            const limW=landmarkForm?24:(lvl>=3?18:lvl===2?10:6);
            const limA=landmarkForm?1000:(lvl>=3?600:lvl===2?250:60);
            let areaNow=(fp.rects||[]).reduce((a,r)=>a+r.w*r.h,0),shortNow=Math.min(fp.w,fp.h);
            let roadChecked=false,ovChecked=false;
            if(shortNow<limW-0.01||areaNow<limA-0.01){
              const factor=Math.min(4,Math.max(1.08,limA/Math.max(1,areaNow)*1.1,(limW/Math.max(1,shortNow))**2*1.1));
              if(factor>3.5)continue;
              const tpl3=landmarkForm?landmarkTemplate(type,lvl,target*shrink*factor,landmarkForm):buildingTemplate(type,lvl,target*shrink*factor,variant,formUse,gen2);
              const fp3={shape:tpl3.shape,ang:angUse,x,y,w:tpl3.w,h:tpl3.h,rects:tpl3.rects.map(r=>({...r}))};
              areaNow=(fp3.rects||[]).reduce((a,r)=>a+r.w*r.h,0);shortNow=Math.min(fp3.w,fp3.h);
              if(shortNow<limW-0.01||areaNow<limA-0.01)continue;
              if(!footprintInZone(fp3,cluster.id)||!footprintTerrainOk(fp3)||!footprintRoadOkGrid(fp3,nb)||footprintOverlapGrid(fp3,placedGrid,gap))continue;
              fp=fp3;roadChecked=true;ovChecked=true;
            }
            if(!roadChecked&&!footprintRoadOkGrid(fp,nb))continue;
            if(!ovChecked&&footprintOverlapGrid(fp,placedGrid,gap))continue;
            const ck=Math.floor(x/LAND_CELL)+","+Math.floor(y/LAND_CELL);
            if((cellCount.get(ck)||0)>=4)continue;
            placed=fp;placed._cell=ck;break;
          }
          if(placed)break;
        }
      }
      if(!placed)continue;
      cellCount.set(placed._cell,(cellCount.get(placed._cell)||0)+1);
      placedGridAdd(placedGrid,placed);
      if(landmarkForm)placed.curve=landmarkForm;
      // level=depth：取实际落位地块的 depth（旧档无 depth 回落到 density）
      const cv=land.get(placed._cell);
      const cellDepth=cv&&cv.zoneId===cluster.id?zoneDepthOf(cv):plotDepth;
      // W2：中心更高（rank≥3 中心圈内 +1，封顶 3 且受 center cap）
      const cbf=centerBoostAt(placed.x,placed.y);
      const bl=Math.min(3,centerHeightCap(placed.x,placed.y),cellDepth+cbf.height);
      const dims0=buildingDims(placed,bl,!!landmarkForm);
      let dims=dims0,capVal=(BUILD_CAP[type][bl-1]||0);
      if(cp){
        capVal=Math.max(1,Math.round(capVal*(cp.capW||1)));
      }else if(roleSpec){
        capVal=Math.max(1,Math.round(capVal*(roleSpec.cap||1)));
        if(role==="mall"||role==="retail"||role==="complex"){
          const hh=role==="mall"?(14+(bHash("mall|"+placed.x+"|"+placed.y)%6)):role==="complex"?(24+(bHash("cpx|"+placed.x+"|"+placed.y)%10)):(8+(bHash("ret|"+placed.x+"|"+placed.y)%4));
          dims={...dims,heightM:hh,foundationM:Math.max(1,+(hh/18).toFixed(1))};
        }else if(role==="office"){
          const hh=Math.max(58,Math.min(128,Math.round((Number(dims.heightM)||60)*1.28)));
          dims={...dims,heightM:hh,foundationM:Math.max(1,+(hh/18).toFixed(1))};
        }
      }
      let fieldForThis=null;
      if(cp&&!campusFieldUsed&&campusPlan.field){fieldForThis={...campusPlan.field};campusFieldUsed=true;}
      out.push({id:"b"+(++buildingSeq),zoneId:cluster.id,cell:placed._cell,type,level:bl,capacity:capVal,footprint:placed,...dims,
        ...(landmarkForm?{landmark:true,curve:landmarkForm}:{}),
        ...(role?{role}:{}),
        ...(community?{community:{name:community.name,style:community.style}}:{}),
        ...(cp?{campus:cluster.id,campusRole:cp.campusRole,campusField:fieldForThis||undefined}:{})});
    }
    if(!landmarkEligible&&zkey)zoneBuildCache.set(cluster.id,{key:zkey,list:out.slice(zoutStart)}); // 空区也缓存；DEM/地形变化经 cachePrefix/readySig 失效
  }
  window.__bcityGenStats={hits:cacheHits,misses:cacheMisses,zones:clusters.length,buildings:out.length,ms:+(performance.now()-_genT0).toFixed(1)};
  return out;
}
function growthClamp(x,a,b){return Math.max(a,Math.min(b,x));}
// v197：生长需求指数（sim 快照优先；无 sim 时用人口/就业平衡兜底）
function growthDemandNow(){
  const sim=simState&&simState.source==="sim"?simState:null;
  const dm=sim&&sim.summary&&sim.summary.stats&&sim.summary.stats.demand;
  if(dm&&Number.isFinite(Number(dm.res))&&Number.isFinite(Number(dm.com)))return {res:growthClamp(Number(dm.res),0,1),com:growthClamp(Number(dm.com),0,1),source:"sim"};
  try{
    const ps=populationStats();const p=Math.max(1,ps.population),j=Math.max(1,ps.jobs);
    return {res:growthClamp(0.5+0.35*(j/p-0.6),0,1),com:growthClamp(0.5+0.35*(0.6-j/p),0,1),source:"estimate"};
  }catch(e){return {res:0.5,com:0.5,source:"none"};}
}
function growthCandidate(b){
  const v=land.get(b.cell)||{};
  const c=cellBounds(b.cell);
  const sim=simState&&simState.source==="sim"?simState:null;
  const sc=sim&&simCells?simCells.get(b.cell):null;
  const rd0=connectedRoadDist(c.cx,c.cy);
  const blkAcc=blockAccessAt(c.cx,c.cy);
  const rd=blkAcc?Math.min(rd0,150):rd0;
  const cong=sc&&Number.isFinite(Number(sc.congestion))?growthClamp(Number(sc.congestion),0,1):0;
  let roadAccess=sc&&sc.factors&&Number.isFinite(Number(sc.factors.road))
    ? growthClamp(Number(sc.factors.road)*(1-0.35*cong),0,1)
    : Math.exp(-growthClamp(rd,0,1500)/500)*(1-0.35*cong);
  if(blkAcc)roadAccess=Math.max(roadAccess,0.62);
  const svc=v.service||{school:0,hospital:0};
  let service=b.type==="school"?Number(svc.school||0):b.type==="hospital"?Number(svc.hospital||0):0.6*Number(svc.school||0)+0.4*Number(svc.hospital||0);
  if(sc&&sc.factors&&Number.isFinite(Number(sc.factors.service))){const ss=Number(sc.factors.service);if(b.type==="res"||b.type==="com")service=ss;else if(b.type==="park")service=Math.max(service,ss*0.5);}
  const lv=sc&&Number.isFinite(Number(sc.V))?growthClamp(Number(sc.V)/100,0,1):growthClamp(Number(v.landValue||0)/100,0,1);
  const density=growthClamp(Number(v.density||v.level||1)/3,0,1);
  const tb=terrainBias(c.cx,c.cy);
  const terrain=growthClamp(Number(tb&&tb.density!==undefined?tb.density:1),0,1);
  const near=nearestRoadSeg(c.cx,c.cy,true);
  const frontage=blkAcc?Math.max(0.6,near?growthClamp(1-near.d/150,0,1):0):(near?growthClamp(1-near.d/150,0,1):0);
  const dm=growthDemandNow();
  const demand=b.type==="res"?dm.res:b.type==="com"?dm.com:b.type==="park"?0.45:0.5;
  return {...b,features:{roadAccess,service,landValue:lv,density,terrain,frontage,demand},penalty:0};
}
const GROWTH_DEMAND_WEIGHT=0.12;
function growthInView(b){
  const c=cellBounds(b.cell);
  if(Math.hypot(c.cx-SEED.x,c.cy-SEED.y)>5000)return false;
  // FIX-LIFE P0（F-17）：正常游戏（GROWTH_MODE===2）5km 内全城生长，不再受相机视野限制——
  // SIM_MODEL：相机不改变模拟；否则 2km 近景/平移时视野外街区停长，10h 后拉近看街景城市就不长了。
  // 仅 ?growth=1 测试夹具（GROWTH_MODE===1）保留旧视野门，保证 d6/f1s 夹具结果与 v198 一致。
  if(GROWTH_MODE===2)return true;
  if(!W||!H)return true;
  const hw=W/2/cam.scale,hh=H/2/cam.scale;
  return c.cx>=cam.x-hw&&c.cx<=cam.x+hw&&c.cy>=cam.y-hh&&c.cy<=cam.y+hh;
}
function growthStateKey(){
  const tSeed=terrainAt(SEED.x,SEED.y);const demReady=tSeed&&tSeed.elev!==null?1:0;
  return landRevision+"|"+roadRevision+"|"+demReady+"|"+(BUILDINGS?1:0)+"|"+GROWTH_MODE+"|"+buildingSeedValue()+"|g"+buildingGen;
}
function defaultGrowthSeed(){return Number(qs.get("seed"))||bHash(preset+"|"+slot+"|d6");}
function firstGrowthActive(all){
  if(GROWTH_MODE===1){
    const firstByZone=new Map();
    for(const b of all)if(!firstByZone.has(b.zoneId))firstByZone.set(b.zoneId,b);
    return [...firstByZone.values()].sort((a,b)=>(zoneIdNum(a.zoneId)-zoneIdNum(b.zoneId))||(a.id<b.id?-1:1));
  }
  // 正常游戏：每个 zone 先有锚点，再按 cell 填充到约 35% 候选；不一次放满。
  const limit=Math.max(1,Math.ceil(all.length*0.35));
  const firstByZone=new Map(),seenCell=new Set(),out=[];
  for(const b of all)if(!firstByZone.has(b.zoneId))firstByZone.set(b.zoneId,b);
  for(const b of firstByZone.values()){if(out.length>=limit)break;out.push(b);seenCell.add(b.cell);}
  for(const b of all){
    if(out.length>=limit)break;
    if(seenCell.has(b.cell))continue;
    out.push(b);seenCell.add(b.cell);
  }
  return out.sort((a,b)=>(zoneIdNum(a.zoneId)-zoneIdNum(b.zoneId))||(a.id<b.id?-1:1));
}
function initGrowth(key){
  const all=generateBuildings();
  // 首片只从合法候选里选（中心/限高导致的异常候选不进 active，避免一开局 checks 就红）
  const active=firstGrowthActive(all.filter(growthCandidateValidCached));
  // v229（F-19）：新街区城把“加密预留”计入目标容量（基础候选容量 × 1.8；实测 10h 加密后已建容量≈1.83×基础），
  // 使人口/就业/财政随补种加密持续增长，而不是基础候选长满后立刻顶到上限；01（旧画区）与已有存档 target=base，口径不变。
  const baseCap0=all.reduce((s,b)=>s+(Number(b.capacity)||0),0);
  const targetFactor0=(GROWTH_MODE===2&&blockModeOn())?1.8:1;
  growthState={
    key,
    candidates:all,
    active,
    activeIds:new Set(active.map(b=>b.id)),
    blockedIds:new Set(),
    terrainVer:(typeof terrainVer!=="undefined"?terrainVer:0),
    tick:-1,
    seed:defaultGrowthSeed(),
    mode:GROWTH_MODE,
    lastPicked:[],
    restored:false,
    stale:false,
    baseFullCapacity:baseCap0,
    targetFactor:targetFactor0,
    targetCapacity:baseCap0*targetFactor0,
  };
  growthLocked=false;
  growthPickedTotal=0;
  growthDemRetry=0;
  resetGrowthWaves(-1);
  buildingCache=active;
  buildingStatsCache=null;
  updateGrowthTag();
  if(all.length)scheduleSimAfterGrowthChange();
  else if(zoneStats().count>0)scheduleGrowthDemRetry();
  return growthState;
}
// F1S：读档恢复后 DEM/key 变化时只刷新候选，不重置已恢复的 active
function scheduleGrowthStaleRefresh(delay=520){
  if(!GROWTH)return;
  clearTimeout(growthStaleTimer);
  growthStaleTimer=setTimeout(()=>{
    growthStaleTimer=0;
    try{
      if(!growthState)return;
      if(drawing){scheduleGrowthStaleRefresh(320);return;}
      if(!growthState.stale)return;
      refreshGrowthCandidates(growthStateKey());
      growthLocked=true;buildingStatsCache=null;
      if(typeof updateHUD==="function")updateHUD(false);
      requestRender();
    }catch(e){}
  },delay);
}
let growthDemTimer=0;
function scheduleGrowthRefreshForDem(){
  if(!GROWTH)return;
  clearTimeout(growthDemTimer);
  growthDemTimer=setTimeout(()=>{
    growthDemTimer=0;
    try{
      if(!growthState)return;
      if(drawing){scheduleGrowthRefreshForDem();return;}
      const key=growthStateKey();
      if(growthState.key!==key||growthState.stale||!growthState.candidates.length){
        refreshGrowthCandidates(key);
        growthLocked=true;
        if(typeof updateHUD==="function")updateHUD(false);
        requestRender();
      }
    }catch(e){}
  },420);
}
// 分区格高程是否齐备（DEM 后到时的保护：未齐前不拿半成品候选/几何校验去剔除已建楼栋）
function growthZonesTerrainReady(){
  try{
    const zs=zoneStats();
    for(const z of zs.zones||[]){
      for(const k of z.cells||[]){
        const [i,j]=k.split(",").map(Number);
        const t=terrainAt((i+.5)*LAND_CELL,(j+.5)*LAND_CELL);
        if(!t||t.elev===null)return false;
      }
    }
    return true;
  }catch(e){return false;}
}
// FIX-B 接线：候选/锚点就绪后通知 sim-adapter 重建一次（adapter 自带 400ms 防抖）；
// 避免 ?notutorial=1 冷启动时 adapter 首刷新早于 candidates → buildCoverage={} → built 全 0 → pop 卡 0。
// 播放中加楼由 adapter.advanceTo 每 tick setBuilt 增量同步，无需每 tick 重建。
function scheduleSimAfterGrowthChange(){
  try{const a=window.__bcitySimAdapter;if(a&&typeof a.scheduleRefresh==="function")a.scheduleRefresh();}catch(e){}
}
// DEM/地形后到：候选为空但已有分区时，短延迟重试刷新（最多 8 次），让非 boot/重载场景也能自动补齐候选与首片锚点
function scheduleGrowthDemRetry(){
  if(!GROWTH||growthDemRetry>=8)return;
  growthDemRetry++;
  clearTimeout(growthDemRetryTimer);
  growthDemRetryTimer=setTimeout(()=>{
    growthDemRetryTimer=0;
    try{
      if(!growthState)return;
      if(drawing){scheduleGrowthDemRetry();return;}
      if(growthState.candidates.length)return;
      refreshGrowthCandidates(growthStateKey());
      buildingStatsCache=null;
      if(typeof updateHUD==="function")updateHUD(false);
      requestRender();
    }catch(e){}
  },420);
}
// 落首片锚点：只从合法候选里选（中心/限高/临路导致的异常候选不进 active，避免一开局 checks 就红）
function seedGrowthAnchors(){
  if(!growthState)return false;
  const valid=growthState.candidates.filter(growthCandidateValidCached);
  if(!valid.length)return false;
  const active=firstGrowthActive(valid);
  if(!active.length)return false;
  growthState.active=active;
  growthState.activeIds=new Set(active.map(b=>b.id));
  growthState.blockedIds=new Set();
  growthState.lastPicked=[];
  growthState.reconcile={candidates:growthState.candidates.length,exact:0,near:0,kept:0,dropped:0,blocked:0};
  growthState.stale=false;
  buildingCache=active;buildingStatsCache=null;
  updateGrowthTag();
  return true;
}
function refreshGrowthCandidates(key){
  if(!growthState)return initGrowth(key);
  growthState.key=key;
  growthState.candidates=generateBuildings();
  growthState.stale=false;
  const baseCapR=growthState.candidates.reduce((s,b)=>s+(Number(b&&b.capacity)||0),0);
  let tfR=Number(growthState.targetFactor);
  if(!Number.isFinite(tfR)||tfR<1)tfR=1;
  tfR=Math.min(2.5,tfR);
  growthState.baseFullCapacity=baseCapR;
  growthState.targetFactor=tfR;
  growthState.targetCapacity=baseCapR*tfR;
  // F-19：保留当前波次（重载后 refresh 不得把已保存/已进行的波次清零；旧种子重放会空转）；下一波按当前 tick 重新计时
  resetGrowthWaves(growthState.tick,growthWave); // 候选重算（编辑/DEM 后到）后继续补种；已建楼栋保留
  growthState.reconcile=growthState.reconcile||null;
  growthState.terrainVer=(typeof terrainVer!=="undefined"?terrainVer:0);
  // DEM/地形后到：候选仍为空但已有分区 → 安排短延迟重试（非 boot 模式/重载打开旧档时也能自动恢复 rGrow/锚点）
  if(growthState.candidates.length)growthDemRetry=0;
  else if(zoneStats().count>0)scheduleGrowthDemRetry();
  const beforeActive=growthState.active?growthState.active.length:0;
  const wasRestored=!!growthState.restored;
  const hadActive=beforeActive>0;
  // P0：只要当前还没有任何已建楼栋、且存在合法候选，就重新落首片锚点——
  // 不再要求 tick<0 / 未锁定 / 未恢复。覆盖“先播放再画区”“重载后 active=0”“旧档无楼”等晚建场景。
  // 已有楼栋的城市（01 的 155 栋、d6/f1s 夹具）不会进这里，绝不重置/重跑锚点。
  if(!hadActive){
    if(!seedGrowthAnchors())reconcileGrowthActive(true);
  }else if(!growthZonesTerrainReady()){
    // 已建城市：DEM/地形未齐时只做不校验的协调，避免把旧楼误判为失效而清空
    reconcileGrowthActive(false);
  }else{
    reconcileGrowthActive(true);
    // 编辑/失效把楼栋全部剔除后，若仍有合法候选，按“空城”重新落锚点（避免空 active 永久锁死）
    if(!growthState.active.length)seedGrowthAnchors();
  }
  // FIX-LIFE：编辑导致已建楼栋一次减少 ≥9 栋 → 记拆改年表（读档恢复后的 reconcile 不记，避免旧档补造）
  try{const afterActive=growthState.active?growthState.active.length:0;if(!wasRestored&&beforeActive-afterActive>=9)chronicleReformActive(beforeActive-afterActive);}catch(e){}
  // 候选/锚点就绪后通知 sim 重建（buildCoverage 生效；防抖由 adapter 处理）
  if(growthState.candidates.length>0)scheduleSimAfterGrowthChange();
  return growthState;
}
// 旧存档/旧生成器兼容：存档里的建筑 ID 可能与重算候选 ID 不一致（如 b1705 vs b1），
// 按“地块+类型+落位/尺寸”归一匹配；匹配不到的保留，并把与已建建筑重叠的候选标 blocked，避免生长叠楼（C15 overlap）。
function buildingIdentity(b){
  if(!b||!b.footprint)return "";
  const f=b.footprint;
  return [b.zoneId||"",b.cell||"",b.type||"",Math.round(Number(f.x)||0),Math.round(Number(f.y)||0),Math.round(Number(f.w)||0),Math.round(Number(f.h)||0)].join("|");
}
// 生长候选合法性（与 buildingChecks 同一组 C15 规则；缓存到候选对象，避免每 tick 重算）
// 主要挡住：中心高度提升导致 lvl 与落位尺寸不匹配（scale）、zone/地形/临路/中心限高 等候选异常；不改变 generateBuildings/静态证据。
function growthCandidateValid(b){
  if(!b||!b.footprint||!BUILD_CAP[b.type])return false;
  const v=land.get(b.cell);
  if(!v||v.zoneId!==b.zoneId||(v.zoneType||v.use)!==b.type)return false;
  if(!buildingScaleOk(b.footprint,b.level,!!b.landmark))return false;
  if(b.heightM&&b.widthM&&b.heightM/b.widthM>(b.landmark?7.01:8.01))return false;
  if(!footprintInZone(b.footprint,b.zoneId))return false;
  if(!footprintTerrainOk(b.footprint))return false;
  if(roadClearanceOf(b.footprint,true)<18)return false;
  const hit=nearestRoadSeg(b.footprint.x,b.footprint.y,true);
  if((!hit||hit.d>150)&&!blockAccessAt(b.footprint.x,b.footprint.y))return false;
  if(b.level>centerHeightCap(b.footprint.x,b.footprint.y))return false;
  return true;
}
function growthCandidateValidCached(b){
  if(!b)return false;
  if(b._gv===true)return true; // 只缓存“合法”；DEM/地形后到时不把候选永久判死
  b._gv=growthCandidateValid(b);
  return b._gv;
}
function reconcileGrowthActive(validateSaved){
  if(!growthState)return;
  const cands=Array.isArray(growthState.candidates)?growthState.candidates:[];
  const byKey=new Map(),byCellType=new Map();
  for(const c of cands){
    const k=buildingIdentity(c);if(!byKey.has(k))byKey.set(k,c);
    const ck=(c.cell||"")+"|"+(c.type||"");let arr=byCellType.get(ck);if(!arr)byCellType.set(ck,arr=[]);arr.push(c);
  }
  const active=[],ids=new Set(),used=new Set(),unmatched=[];
  let mExact=0,mNear=0,mSaved=0,mDropped=0;
  const savedActive=Array.isArray(growthState.active)?growthState.active.slice():[];
  // 旧楼 3×3 邻域索引：近邻匹配时，新候选不得与“别的旧楼”重叠，保证 active 集合始终无重叠（C15 overlap 不回归）
  const savedByCell=new Map();
  for(const a of savedActive){
    const [ai,aj]=String(a.cell||"").split(",").map(Number);
    if(!Number.isFinite(ai)||!Number.isFinite(aj))continue;
    for(let di=-1;di<=1;di++)for(let dj=-1;dj<=1;dj++){
      const k=(ai+di)+","+(aj+dj);let arr=savedByCell.get(k);if(!arr)savedByCell.set(k,arr=[]);arr.push(a);
    }
  }
  // 1) 精确匹配（同落位/尺寸）；2) 同格同类型就近匹配（DEM 加载时序导致候选落位略有差异时仍能对上，避免“旧楼把新候选全挡住”或叠楼）
  for(const b of savedActive){
    const m=byKey.get(buildingIdentity(b));
    if(m&&!used.has(m.id)&&growthCandidateValidCached(m)){active.push(m);ids.add(m.id);used.add(m.id);mExact++;}
    else unmatched.push(b);
  }
  for(const b of unmatched){
    const arr=byCellType.get((b.cell||"")+"|"+(b.type||""))||[];
    let best=null,bs=Infinity;
    for(const c of arr){
      if(used.has(c.id)||!growthCandidateValidCached(c))continue;
      const near=(savedByCell.get(String(c.cell||""))||[]).filter(a=>a!==b);
      if(near.length&&footprintOverlap(c.footprint,near))continue;
      const d=Math.hypot((Number(c.footprint.x)||0)-(Number(b.footprint.x)||0),(Number(c.footprint.y)||0)-(Number(b.footprint.y)||0));
      const s=d+(c.level!==b.level?45:0);
      if(s<bs){bs=s;best=c;}
    }
    if(best&&bs<=95){active.push(best);ids.add(best.id);used.add(best.id);mNear++;}
    else if(!validateSaved||growthCandidateValid(b)){active.push(b);ids.add(b.id);used.add(b.id);mSaved++;}
    else mDropped++; // 编辑后已压到路/被改区/地形/限高不再成立的旧楼：移除，保证 checks ok
  }
  // 建筑落位可能跨相邻格（footprintInZone 只要求落在同区格内），所以按 3×3 邻域索引已建建筑
  const activeGrid=new Map();for(const a of active)placedGridAdd(activeGrid,a.footprint);
  const blocked=new Set();
  for(const c of cands){
    if(used.has(c.id)){blocked.add(c.id);continue;}
    if(!growthCandidateValidCached(c)){blocked.add(c.id);continue;}
    if(footprintOverlapGrid(c.footprint,activeGrid,1.5)){blocked.add(c.id);continue;}
  }
  growthState.active=active;
  growthState.activeIds=ids;
  growthState.blockedIds=blocked;
  growthState.reconcile={candidates:cands.length,exact:mExact,near:mNear,kept:mSaved,dropped:mDropped,blocked:blocked.size};
  buildingCache=active;
  buildingStatsCache=null;
}
// P0-1：生长 picker 本地兜底（sim-core 不可用/未就绪时，时间推进仍能驱动生长）。
// 算法与 sim-core/growth.js 同源：加权效用 + 种子 softmax；有 window.__bcityGrowth（sim-adapter 注入）时优先用它。
const GROWTH_FALLBACK_WEIGHTS=Object.freeze({roadAccess:0.30,service:0.20,landValue:0.18,density:0.15,terrain:0.07,frontage:0.10});
function growthFallbackScore(candidate,weights=GROWTH_FALLBACK_WEIGHTS){
  const f=candidate&&candidate.features?candidate.features:(candidate||{});
  const g=k=>{const v=Number(f[k]);return Number.isFinite(v)?v:0;};
  const pen=Number(candidate&&candidate.penalty!==undefined?candidate.penalty:0)||0;
  let s=-pen;
  for(const [k,w] of Object.entries(weights||{})){const ww=Number(w);if(Number.isFinite(ww))s+=ww*g(k);}
  return Math.max(0,Math.min(1,s));
}
function growthFallbackSelect(candidates,options={}){
  const opts={k:1,topK:12,temperature:0.18,seed:1,tick:0,maxPerCell:1,maxPerZone:1,...(options||{})};
  const k=Math.max(0,Math.floor(Number(opts.k)||0));
  const topK=Math.max(1,Math.floor(Number(opts.topK)||12));
  const temperature=Math.max(0.0001,Number(opts.temperature)||0.18);
  const maxPerCell=Math.max(0,Math.floor(Number(opts.maxPerCell??1)));
  const maxPerZone=Math.max(0,Math.floor(Number(opts.maxPerZone??1)));
  const weights={...GROWTH_FALLBACK_WEIGHTS,...(opts.weights||{})};
  const ranked=(Array.isArray(candidates)?candidates:[]).map((candidate,index)=>({
    candidate,id:String(candidate&&candidate.id!==undefined?candidate.id:"c"+index),
    cell:candidate&&candidate.cell!==undefined?String(candidate.cell):null,
    zoneId:candidate&&candidate.zoneId!==undefined?String(candidate.zoneId):null,
    score:growthFallbackScore(candidate,weights),
  })).sort((a,b)=>(b.score-a.score)||(a.id<b.id?-1:a.id>b.id?1:0));
  const pool=ranked.slice(0,Math.min(ranked.length,topK));
  const rng=mulberry32(((Number(opts.seed)>>>0)^Math.imul((Number(opts.tick)|0)+1,0x9E3779B1))>>>0);
  const picked=[],cellCounts=new Map(),zoneCounts=new Map(),remaining=pool.slice();
  while(picked.length<k&&remaining.length){
    const eligible=remaining.filter(entry=>{
      if(maxPerCell&&entry.cell&&(cellCounts.get(entry.cell)||0)>=maxPerCell)return false;
      if(maxPerZone&&entry.zoneId&&(zoneCounts.get(entry.zoneId)||0)>=maxPerZone)return false;
      return true;
    });
    if(!eligible.length)break;
    const maxScore=Math.max(...eligible.map(entry=>entry.score));
    const w=eligible.map(entry=>Math.exp((entry.score-maxScore)/temperature));
    const total=w.reduce((s,v)=>s+v,0);
    let roll=rng()*total,chosen=eligible[eligible.length-1];
    for(let i=0;i<eligible.length;i++){roll-=w[i];if(roll<=0){chosen=eligible[i];break;}}
    remaining.splice(remaining.indexOf(chosen),1);picked.push(chosen);
    if(chosen.cell)cellCounts.set(chosen.cell,(cellCounts.get(chosen.cell)||0)+1);
    if(chosen.zoneId)zoneCounts.set(chosen.zoneId,(zoneCounts.get(chosen.zoneId)||0)+1);
  }
  return {picked:picked.map(entry=>({...entry.candidate,_score:entry.score})),ranked:ranked.map((entry,index)=>({...entry.candidate,_score:entry.score,_rank:index+1})),weights,seed:Number(opts.seed)>>>0,tick:Number(opts.tick)|0};
}
const GROWTH_FALLBACK_PICKER={select:growthFallbackSelect,score:growthFallbackScore,weights:GROWTH_FALLBACK_WEIGHTS,local:true};
// sim-adapter 加载成功后会覆盖成 sim-core 的 picker；App 里 sim-core 缺失时保留本地兜底（时间→生长照常工作）
if(!window.__bcityGrowth||typeof window.__bcityGrowth.select!=="function")window.__bcityGrowth=GROWTH_FALLBACK_PICKER;
function growthPickerIsLocal(){return !!(window.__bcityGrowth&&window.__bcityGrowth.local);}
// 全城统一建成度（FIX-B 口径）：Σ 已建楼栋 capacity / Σ 候选楼栋 capacity，clamp 0..1；无候选时 null。
// 逐格 ratio 会把“155 栋集中在 70 格”的 01 城压成 0.147；统一建成度更符合“已建/候选容量比”的直觉。
function growthBuiltRatio(){
  if(!GROWTH||!growthState)return null;
  // v229（F-19）：分母固定为“基础候选容量”（首波候选，补种前的基数）；补种/加密候选只增加已建，
  // 不稀释建成度——否则 sim 的 built=Σ已建/Σ候选 会随补种骤降，出现“楼越多、人口/就业越少”的反常。
  let full=0,built=0;
  const target=Number(growthState.targetCapacity);
  const baseline=Number(growthState.baseFullCapacity);
  if(Number.isFinite(target)&&target>0)full=target;
  else if(Number.isFinite(baseline)&&baseline>0)full=baseline;
  else for(const b of growthState.candidates||[]){if(b)full+=Number(b.capacity)||0;}
  for(const b of growthState.active||[]){if(b)built+=Number(b.capacity)||0;}
  if(!(full>0))return null;
  return Math.max(0,Math.min(1,built/full));
}
// P1：可长楼口径（报告 rGrow / 节流提示 / 诊断共用）
// candidates=候选楼栋总数；valid=通过 C15 合法性校验的候选；placeable=当前可被生长选中（合法、未建、未满格、不与已建重叠；不含视野条件）；active=已建楼栋。
let _gpCache=null;
function growthPlacementInfo(){
  if(!GROWTH)return null;
  const st=growthState;
  if(!st)return {candidates:0,valid:0,placeable:0,emptyPlaceable:0,active:0};
  const tv=(typeof terrainVer!=="undefined"?terrainVer:0);
  const cands=Array.isArray(st.candidates)?st.candidates:[];
  const active=Array.isArray(st.active)?st.active:[];
  if(_gpCache&&_gpCache.st===st&&_gpCache.cands===st.candidates&&_gpCache.active===st.active&&_gpCache.actLen===active.length&&_gpCache.tv===tv&&_gpCache.lr===landRevision&&_gpCache.rr===roadRevision&&_gpCache.bl===st.blockedIds)return _gpCache.info;
  const activeCells=new Map(),activeGrid=new Map();
  for(const b of active){activeCells.set(b.cell,(activeCells.get(b.cell)||0)+1);placedGridAdd(activeGrid,b.footprint);}
  // v227：重叠判定用 fpBounds 空间网格（旧 3×3 格子对旋转/大进深楼可能漏检；与生成器同一套 SAT/网格）
  const overlaps=b=>footprintOverlapGrid(b.footprint,activeGrid,1.5);
  let valid=0,placeable=0,emptyPlaceable=0;
  for(const b of cands){
    if(!growthCandidateValidCached(b))continue;
    valid++;
    if(st.activeIds&&st.activeIds.has(b.id))continue;
    if(overlaps(b))continue;
    if((activeCells.get(b.cell)||0)>=Math.max(1,b.level||1))continue;
    placeable++;
    if(!(activeCells.get(b.cell)||0))emptyPlaceable++;
  }
  const info={candidates:cands.length,valid,placeable,emptyPlaceable,active:active.length};
  _gpCache={st,cands:st.candidates,active:st.active,actLen:active.length,tv,lr:landRevision,rr:roadRevision,bl:st.blockedIds,info};
  return info;
}
let _gtLast=null,_gtPulses=0;
function updateGrowthTag(){
  const el=document.getElementById("growthTag");
  if(!el)return;
  const show=GROWTH&&growthPickedTotal>0;
  const txt="新楼 +"+growthPickedTotal;
  el.hidden=!show;
  el.style.display=show?"inline-block":"none";
  if(el.dataset.v!==undefined&&el.dataset.v!==txt){_gtPulses++;el.classList.remove("pulse");void el.offsetWidth;el.classList.add("pulse");setTimeout(()=>el.classList.remove("pulse"),820);}
  el.dataset.v=txt;el.textContent=txt;
  el.title="已长出的新楼（规则建筑）"+(growthPickerIsLocal()?" · 本地生长": " · sim 生长")+"；暂停时保留，继续播放会继续长";
}
// v229（F-19 长局复活）：placeable 耗尽且到达补种时刻时，换一个 wave seed 重新生成候选（加密/补种）。
// 已建 active、既有候选、blockedIds 全部保留；只追加新候选并重映射 id；不改存档结构（重载后按 tick 重新计时）。
function growthWaveCapacity(){
  let cap=0;
  for(const [k,v] of land){const t=v&&(v.zoneType||v.use||v.type);if(t==="res"||t==="com"||t==="park"||t==="school"||t==="hospital")cap+=Math.max(1,Math.min(3,Math.floor(Number(v.depth||v.level||1))||1));}
  return Math.min(900,cap);
}
function replenishGrowthCandidates(tick){
  if(!GROWTH||!growthState)return 0;
  if(growthWave>=GROWTH_WAVE_MAX)return 0;
  if(tick<growthNextWaveTick)return 0;
  let gi=null;try{gi=growthPlacementInfo();}catch(e){}
  if(gi&&gi.placeable>2){growthNextWaveTick=tick+30;return 0;} // 还有可落位候选，先让它长完再补
  if(!growthState.active.length)return 0;
  if(growthState.active.length>=growthWaveCapacity())return 0; // 地块等级容量（每格 max(1,level)）满了才算真长满
  const baseSeed=buildingSeedValue()>>>0;
  const waveIndex=growthWave+1;
  const waveSeed=((baseSeed+Math.imul(waveIndex,2654435761))>>>0)||1;
  const cacheSnap=new Map(zoneBuildCache),seqBefore=buildingSeq,prevOverride=buildingSeedOverride;
  let rawCands=[];const t0=performance.now();
  try{buildingSeedOverride=waveSeed;rawCands=generateBuildings();}catch(e){rawCands=[];}
  finally{buildingSeedOverride=prevOverride;zoneBuildCache.clear();for(const [k,v] of cacheSnap)zoneBuildCache.set(k,v);buildingSeq=seqBefore;}
  let maxSeq=0;
  for(const b of growthState.active)maxSeq=Math.max(maxSeq,parseInt(String(b.id).slice(1))||0);
  for(const b of growthState.candidates)maxSeq=Math.max(maxSeq,parseInt(String(b.id).slice(1))||0);
  let added=0;
  for(const c of rawCands){
    if(!c||!c.id||!c.cell||!c.footprint||!Array.isArray(c.footprint.rects))continue;
    c.id="b"+(++maxSeq);
    if(Object.prototype.hasOwnProperty.call(c,"_cv"))delete c._cv;
    growthState.candidates.push(c);added++;
  }
  growthWave=waveIndex;
  growthNextWaveTick=tick+GROWTH_WAVE_INTERVAL;
  if(added){
    growthWavesAdded+=added;
    growthWaveLog.push({wave:waveIndex,tick,seed:waveSeed,added,ms:+(performance.now()-t0).toFixed(1),active:growthState.active.length,pending:growthState.candidates.length});
    if(growthWaveLog.length>24)growthWaveLog.shift();
    _gpCache=null;growthHintKey="";buildingStatsCache=null;
  }
  return added;
}
function growthTick(tick){
  if(!GROWTH)return [];
  getBuildings();
  if(!growthState||!Number.isFinite(Number(tick)))return [];
  const n=Math.max(0,Math.floor(Number(tick)));
  if(n<=growthState.tick)return [];
  // 候选兜底刷新：DEM/地形未就绪时生成的候选可能缺区/落位不同；播放推进前按当前地形与分区重算一次，并保住已建楼栋。
  // 判断“地形是否就绪”：分区格中心 terrainAt 有 elev（缺瓦片会触发后台加载，下一 tick 再重算），避免拿半成品候选当最终结果。
  try{
    const tv=(typeof terrainVer!=="undefined"?terrainVer:0);
    let need=false;
    if(!growthState.candidates.length||growthState.terrainVer!==tv||growthState.stale)need=true;
    if(!need){
      const zs=zoneStats();const covered=new Set();for(const b of growthState.candidates)if(b&&b.zoneId)covered.add(b.zoneId);
      for(const z of zs.zones||[]){
        if(!covered.has(z.id)){need=true;break;}
        for(const k of z.cells){
          const [i,j]=k.split(",").map(Number);
          const t=terrainAt((i+.5)*LAND_CELL,(j+.5)*LAND_CELL);
          if(!t||t.elev===null){need=true;break;}
        }
        if(need)break;
      }
    }
    if(need){
      // 统一走 refreshGrowthCandidates：只要当前没有已建楼栋且存在合法候选，就会重新落首片锚点
      //（覆盖先播放再画区/旧档无楼/DEM 后到等场景）；已有楼栋的城市只做候选协调，不重置。
      refreshGrowthCandidates(growthStateKey());
      growthState.terrainVer=tv;
    }
  }catch(e){}
  // v229（F-19）：候选长满/耗尽时按小时级补种/加密（placeable>2 时顺延）；10h 长局不再 tick180 后静止
  try{if(n>=0)replenishGrowthCandidates(n);}catch(e){}
  const picker=(window.__bcityGrowth&&typeof window.__bcityGrowth.select==="function")?window.__bcityGrowth:GROWTH_FALLBACK_PICKER;
  const activeCells=new Map(),activeGrid=new Map();
  for(const b of growthState.active){activeCells.set(b.cell,(activeCells.get(b.cell)||0)+1);placedGridAdd(activeGrid,b.footprint);}
  // 旧档兼容：候选若与已建建筑重叠（旧生成器/连通性变化/大旋转楼跨两格），一律不再长，保证 C15 overlap 不回归
  // v227：由 3×3 格子改为 fpBounds 空间网格，覆盖旋转/异形/超一格的大楼
  const overlapsActive=b=>footprintOverlapGrid(b.footprint,activeGrid,1.5);
  const pool=growthState.candidates
    .filter(b=>!growthState.activeIds.has(b.id)&&!(growthState.blockedIds&&growthState.blockedIds.has(b.id))&&growthInView(b))
    // P0：activeCells.get(cell) 为空（空置格）时必须按 0 计；原写法 undefined < n 恒为 false，空置格永远进不了 pool
    .filter(b=>(activeCells.get(b.cell)||0) < Math.max(1,b.level||1))
    .filter(b=>!overlapsActive(b)&&growthCandidateValidCached(b));
  // 先填空白格、再加密（避免 6 个格子叠满、另外 6 个格子一直空着导致“长一半就停”）
  const hasEmptyCell=pool.some(b=>!(activeCells.get(b.cell)||0));
  const remaining=(hasEmptyCell?pool.filter(b=>!(activeCells.get(b.cell)||0)):pool).map(growthCandidate);
  const zones=zoneStats().count;
  const fastBlock=blockModeOn()&&GROWTH_MODE===2;
  const k=fastBlock
    ? Math.max(3,Math.min(12,Math.ceil(Math.max(1,zones)*1.5)))
    : (GROWTH_MODE===2
      ? Math.max(2,Math.min(8,Math.ceil(Math.max(1,zones)/2)))
      : Math.max(1,Math.min(3,Math.ceil(Math.max(1,zones)/3))));
  let picked=[];
  if(remaining.length){
    const baseW=picker.weights||GROWTH_FALLBACK_WEIGHTS;
    const weights={...baseW,demand:GROWTH_DEMAND_WEIGHT};
    const result=picker.select(remaining,{seed:growthState.seed,tick:n,k,topK:12,temperature:0.18,maxPerCell:1,maxPerZone:fastBlock?2:1,weights});
    picked=result.picked||[];
  }
  const added=[];
  for(const p of picked){
    const b=growthState.candidates.find(x=>x.id===p.id);
    if(b&&!growthState.activeIds.has(b.id)){growthState.activeIds.add(b.id);growthState.active.push(b);added.push(b);}
  }
  // 关键：即使没有新楼（无候选/不在视野/未画区），tick 也要前进，避免 growth.state().tick 永远停在 -1
  growthState.tick=n;
  growthLocked=true; // 一旦开始生长/读档恢复，后续编辑只做增量协调，不再重置已建楼栋
  if(added.length){
    growthState.lastPicked=added.map(b=>b.id);
    growthPickedTotal+=added.length;
    buildingCache=growthState.active;
    buildingStatsCache=null;
    updateGrowthTag();
    requestRender();
    if(typeof updateHUD==="function")updateHUD(false);
    if(typeof updateTimeUI==="function")updateTimeUI();
    const now=performance.now();
    if(now>=growthToastAt){
      growthToastAt=now+2200;
      toast("新楼 +"+added.length+" 栋 · 城市在生长");
    }
  }else{
    buildingCache=growthState.active;
    buildingStatsCache=null;
    updateGrowthTag();
    // P1：本次没长楼且已有候选时，给一次轻提示（时间节流，避免每 tick 刷屏）：
    //  - 无楼且 0 栋合规 → 区太窄/离路不足/地形受限（加宽区或降低密度）
    //  - 已有楼且候选全满/被挡 → 本区候选已长满/暂无可落位
    try{
      if(growthState.candidates.length>0){
        const gi=growthPlacementInfo();
        const now=performance.now();
        if(gi&&gi.placeable>0){growthHintKey="";} // 又有可落位候选 → 下次长满可再提示一次
        else if(gi&&gi.placeable===0&&now>=growthHintAt){
          // 同一满格状态只提示一次（候选/已建/合规数不变就不重复，避免 10h 长跑每 12s 刷屏）；
          // 时间节流防编辑后短时间连发。新增区/候选变化 → key 变化 → 允许再次提示。
          const hintKey=gi.candidates+"|"+gi.active+"|"+gi.valid;
          if(hintKey!==growthHintKey){
            let msg="";
            if(gi.active>0){
              const waiting=growthWave<GROWTH_WAVE_MAX&&gi.active<growthWaveCapacity();
              msg=waiting
                ?("本区候选已长满/暂无可落位（候选 "+gi.candidates+"）；约 "+Math.max(0,growthNextWaveTick-n)+" tick 后补种/加密新一批")
                :("本区候选已长满/暂无可落位（候选 "+gi.candidates+"）");
            }
            else if(gi.valid===0&&growthZonesTerrainReady()){
              msg="暂无楼可落位：候选 "+gi.candidates+" 栋、0 栋合规（区太窄/离路不足/地形受限）；加宽区或降低密度";
            }
            if(msg){
              growthHintKey=hintKey;
              growthHintAt=now+12000;
              toast(msg);
              if(gi.active===0)showReason("生长",msg);
            }
          }
        }
      }
    }catch(e){}
  }
  return added;
}
function getBuildings(){
  const key=growthStateKey();
  if(GROWTH){
    if(!growthState)initGrowth(key);
    else if(growthState.key!==key){
      // 读档/已生长城市：编辑（路/区）不再重置已建楼栋；候选延后到时间推进时统一刷新（避免每笔 1s 级重算）
      if(growthState.restored||growthLocked||growthState.tick>=0){
        if(!growthState.stale){
          growthState.stale=true;
          // 立刻剔除已删除/改用途区里的旧楼，避免悬空楼与 checks 违规
          const before=growthState.active.length;
          if(before){
            // 同类型区合并：把旧楼的 zoneId 改挂到新 zid，楼栋保留；已删区/改用途才移除
            growthState.active=growthState.active.filter(b=>{
              const v=land.get(b.cell);
              if(!v||!v.zoneId)return false;
              if((v.zoneType||v.use)!==b.type)return false;
              if(v.zoneId!==b.zoneId)b.zoneId=v.zoneId;
              return true;
            });
            if(growthState.active.length!==before){growthState.activeIds=new Set(growthState.active.map(b=>b.id));buildingStatsCache=null;growthState.lastPicked=growthState.lastPicked.filter(id=>growthState.activeIds.has(id));}
            else buildingStatsCache=null;
          }
        }
      } else initGrowth(key); // 新档：画路/画区后按当前分区重新给起步锚点（保持原行为）
    }
    return growthState.active;
  }
  if(key!==buildingCacheKey){buildingCacheKey=key;buildingCache=generateBuildings();buildingStatsCache=null;}
  return buildingCache||[];
}
// F1S：建筑/生长快照（building footprint 是纯数据，可直接 JSON）
function sanitizeSavedBuilding(b){
  if(!b||typeof b!=="object"||!b.id||!b.cell||!b.type||!b.footprint||!Array.isArray(b.footprint.rects))return null;
  const f=b.footprint;
  const level=Math.max(1,Math.min(3,Math.floor(Number(b.level)||1)));
  const landmark=!!(b.landmark&&LANDMARK_FORMS.includes(String(b.curve||"")));
  const dims=Number(b.heightM)>0?{heightM:Number(b.heightM),widthM:Number(b.widthM)||0,depthM:Number(b.depthM)||0,foundationM:Number(b.foundationM)||0,areaM2:Number(b.areaM2)||0}:buildingDims(f,level,landmark);
  return {
    id:String(b.id),
    settlementId:String(b.settlementId||"s1"),
    zoneId:String(b.zoneId||""),
    cell:String(b.cell),
    type:String(b.type),
    level,
    capacity:Math.max(0,Math.round(Number(b.capacity)||0)),
    ...(landmark?{landmark:true,curve:String(b.curve)}:{}),
    ...(b.role?{role:String(b.role)}:{}),
    ...(b.community&&b.community.name?{community:{name:String(b.community.name),style:String(b.community.style||"")}}:{}),
    ...(b.campus?{campus:String(b.campus),campusRole:String(b.campusRole||"")}:{}),
    ...(b.campusField?{campusField:{kind:String(b.campusField.kind||"track"),x:Number(b.campusField.x)||0,y:Number(b.campusField.y)||0,w:Number(b.campusField.w)||0,h:Number(b.campusField.h)||0,ang:Number(b.campusField.ang)||0}}:{}),
    ...dims,
    footprint:{
      shape:String(f.shape||"rect"),
      ang:Number(f.ang)||0,x:Number(f.x)||0,y:Number(f.y)||0,w:Number(f.w)||0,h:Number(f.h)||0,
      rects:f.rects.map(r=>({dx:Number(r.dx)||0,dy:Number(r.dy)||0,w:Number(r.w)||0,h:Number(r.h)||0,...(Number(r.a)?{a:+Number(r.a).toFixed(5)}:{})})),
    },
  };
}
function serializeBuilding(b){
  if(!b||!b.footprint||!Array.isArray(b.footprint.rects))return null;
  const f=b.footprint;
  return {
    id:b.id,settlementId:b.settlementId||"s1",zoneId:b.zoneId,cell:b.cell,type:b.type,level:b.level,capacity:b.capacity,
    ...(b.landmark?{landmark:true,curve:b.curve}:{}),
    ...(b.role?{role:String(b.role)}:{}),
    ...(b.community&&b.community.name?{community:{name:String(b.community.name),style:String(b.community.style||"")}}:{}),
    ...(b.campus?{campus:String(b.campus),campusRole:String(b.campusRole||"")}:{}),
    ...(b.campusField?{campusField:{kind:String(b.campusField.kind||"track"),x:Number(b.campusField.x)||0,y:Number(b.campusField.y)||0,w:Number(b.campusField.w)||0,h:Number(b.campusField.h)||0,ang:Number(b.campusField.ang)||0}}:{}),
    ...(b.heightM?{heightM:b.heightM,widthM:b.widthM,depthM:b.depthM,foundationM:b.foundationM,areaM2:b.areaM2}:{}),
    footprint:{shape:f.shape,ang:f.ang,x:f.x,y:f.y,w:f.w,h:f.h,rects:f.rects.map(r=>({dx:r.dx,dy:r.dy,w:r.w,h:r.h,...(Number(r.a)?{a:+Number(r.a).toFixed(5)}:{})}))},
  };
}
function serializeBuildings(list){return (Array.isArray(list)?list:[]).map(serializeBuilding).filter(Boolean);}
function growthSnapshot(){
  if(!GROWTH||!growthState)return null;
  return {
    settlementId:"s1",
    seed:growthState.seed,
    mode:growthState.mode,
    tick:growthState.tick,
    activeIds:[...growthState.activeIds],
    lastPicked:growthState.lastPicked.slice(),
    pickedTotal:growthPickedTotal,
    ...(Number(growthState.targetFactor)>1?{targetCapacity:Math.round(Number(growthState.targetCapacity)||0),targetFactor:+Number(growthState.targetFactor).toFixed(3)}:{}),
    ...(growthWave>0?{wave:growthWave}:{}), // F-19：重载后从下一波继续补种（01/旧档 wave=0 不写此键）
  };
}
function restoreGrowthSave(snap,buildings){
  if(!GROWTH||!snap||typeof snap!=="object")return false;
  const key=growthStateKey();
  let base=[];
  try{base=generateBuildings();}catch(e){base=[];}
  let active=Array.isArray(buildings)?buildings.map(sanitizeSavedBuilding).filter(Boolean):[];
  if(!active.length&&Array.isArray(snap.activeIds)&&snap.activeIds.length){
    const byId=new Map(base.map(b=>[b.id,b]));
    active=snap.activeIds.map(id=>byId.get(String(id))).filter(Boolean);
  }
  // 旧档/早期档：有分区但没有任何建筑记录 -> 按当前逻辑给首片（只选合法候选），不把空列表锁死；
  // DEM/候选未就绪时先保持空，后续 refreshGrowthCandidates 按“空城”重新落锚点。
  if(!active.length&&zoneStats().count>0)active=firstGrowthActive(base.filter(growthCandidateValidCached));
  const seed=Number.isFinite(Number(snap.seed))?(Number(snap.seed)>>>0):defaultGrowthSeed();
  const tick=Number.isFinite(Number(snap.tick))?Math.max(-1,Math.floor(Number(snap.tick))):-1;
  // v229（F-19）：新街区城存档带 targetCapacity/targetFactor（加密预留）与 wave；旧档/01 无这些键 → target=base、wave=0，口径不变。
  // 注意：读档瞬间 DEM/候选可能尚未就绪（baseCapS 可能为 0），因此优先按 targetFactor 恢复，targetCapacity 兜底；
  // 之后 refreshGrowthCandidates 会用真实 baseCapR×targetFactor 重算。
  const baseCapS=base.reduce((s,b)=>s+(Number(b&&b.capacity)||0),0);
  let targetCapS=baseCapS,tfS=1;
  {const sf=Number(snap.targetFactor),tc=Number(snap.targetCapacity);
    if(Number.isFinite(sf)&&sf>=1){tfS=Math.min(2.5,sf);targetCapS=(Number.isFinite(tc)&&tc>0)?tc:(baseCapS>0?baseCapS*tfS:0);}
    else if(Number.isFinite(tc)&&tc>0&&baseCapS>0){tfS=Math.max(1,Math.min(2.5,tc/baseCapS));targetCapS=baseCapS*tfS;}}
  const savedWave=Math.max(0,Math.min(GROWTH_WAVE_MAX,Math.floor(Number(snap.wave)||0)));
  growthState={
    key,candidates:base,active,
    activeIds:new Set(active.map(b=>b.id)),
    blockedIds:new Set(),
    terrainVer:(typeof terrainVer!=="undefined"?terrainVer:0),
    tick,seed,mode:GROWTH_MODE,
    lastPicked:Array.isArray(snap.lastPicked)?snap.lastPicked.map(String):[],
    restored:true,
    stale:false,
    baseFullCapacity:baseCapS,
    targetFactor:tfS,
    targetCapacity:targetCapS,
  };
  growthLocked=true;
  growthPickedTotal=Number.isFinite(Number(snap.pickedTotal))?Math.max(0,Math.floor(Number(snap.pickedTotal))):0;
  resetGrowthWaves(tick,savedWave); // F-19：重载后保留已补种波次，并按当前 tick 重新计时（已建含加密楼保留；reconcile 兜住未匹配的加密楼）
  growthState.blockedIds=new Set();
  reconcileGrowthActive(false); // DEM/道路图未就绪时不做几何合法性剔除；后续 refresh/tick 再校验
  updateGrowthTag();
  // DEM 后到：读档时若候选还没生成出来，自动短延迟重试，避免 rGrow 一直「候选 0 · 已建 155」直到首次播放
  growthDemRetry=0;
  if(!growthState.candidates.length&&zoneStats().count>0)scheduleGrowthDemRetry();
  return true;
}
function buildingStats(){
  if(buildingStatsCache)return buildingStatsCache;
  const list=getBuildings(),byType={res:0,com:0,school:0,hospital:0,park:0},byLevel=[0,0,0];
  let cap=0,area=0;
  for(const b of list){byType[b.type]=(byType[b.type]||0)+1;cap+=b.capacity;byLevel[b.level-1]++;for(const r of b.footprint.rects)area+=r.w*r.h;}
  buildingStatsCache={count:list.length,capacity:cap,byType,byLevel,area:+(area/1e6).toFixed(2)};
  return buildingStatsCache;
}
function drawFootprintRounded(r,scale,rad,fill,stroke,lineWidth){
  const p=w2s(r.cx,r.cy);
  ctx.save();ctx.translate(p.x,p.y);ctx.rotate(r.ang);
  const w=r.w*scale,h=r.h*scale,rr=Math.max(.6,Math.min(4,rad));
  ctx.beginPath();ctx.roundRect(-w/2,-h/2,w,h,rr);
  if(fill){ctx.fillStyle=fill;ctx.fill();}
  if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=lineWidth;ctx.stroke();}
  ctx.restore();
}
// M3：2km/1km 屋顶细节（主色由 caller 填充；这里只加设备/加建 accent、檐口/女儿墙线、1km 屋顶线/入口）
// 纯平涂色块 + 1px 级结构线；不新增贴图/渐变，不新增 hex（accent 复用 BUILD_ACCENT）。
function drawRoofDetail(r,level,accent,alpha,km1){
  const p=w2s(r.cx,r.cy);
  ctx.save();ctx.translate(p.x,p.y);ctx.rotate(r.ang);
  const w=r.w*cam.scale,h=r.h*cam.scale;
  if(w<6||h<5){ctx.restore();return;}
  // 檐口/女儿墙：顶部白高光 + 内侧女儿墙线；底部阴影线（线宽随缩放 0.9–1.2px）
  const lw=Math.max(.9,Math.min(1.2,cam.scale*1.4));
  ctx.strokeStyle='rgba(255,255,255,.42)';ctx.lineWidth=lw;
  ctx.beginPath();ctx.moveTo(-w*.43,-h*.40);ctx.lineTo(w*.43,-h*.40);ctx.stroke();
  ctx.strokeStyle='rgba(255,255,255,.24)';ctx.lineWidth=lw*.8;
  ctx.beginPath();ctx.moveTo(-w*.41,-h*.29);ctx.lineTo(w*.41,-h*.29);ctx.stroke();
  ctx.strokeStyle='rgba(62,68,60,.26)';ctx.lineWidth=lw*.8;
  ctx.beginPath();ctx.moveTo(-w*.43,h*.40);ctx.lineTo(w*.43,h*.40);ctx.stroke();
  if(level>=2){
    ctx.strokeStyle='rgba(62,68,60,.22)';ctx.lineWidth=lw*.7;
    ctx.beginPath();ctx.moveTo(-w*.38,0);ctx.lineTo(w*.38,0);ctx.stroke();
  }
  // 设备/加建 accent 色块：低深高浅（同类型深色 token；L1/L2 更重、更大）
  ctx.fillStyle=accent;
  const w1=Math.max(2,w*(level>=3?.20:.24)),h1=Math.max(1.5,h*(level>=3?.15:.18));
  ctx.globalAlpha=alpha*(level>=3?.40:.52);
  ctx.fillRect(-w*.22,-h*.22,w1,h1);
  ctx.globalAlpha=alpha*(level>=3?.26:.34);
  ctx.fillRect(w*.03,h*.01,Math.max(1.5,w*.15),Math.max(1,h*.11));
  ctx.globalAlpha=alpha;
  // 加建/天窗白高光（1px 级结构线）
  ctx.strokeStyle='rgba(255,255,255,.22)';ctx.lineWidth=.7;
  ctx.beginPath();ctx.moveTo(-w*.22,-h*.22);ctx.lineTo(-w*.22+w1,-h*.22);ctx.stroke();
  if(km1){
    // 1km：内圈屋顶线 + 中缝/翼缝 + 入口缺口 + 楼层线
    ctx.strokeStyle='rgba(255,255,255,.24)';ctx.lineWidth=.85;
    ctx.beginPath();ctx.roundRect(-w*.39,-h*.35,w*.78,h*.70,1.2);ctx.stroke();
    ctx.strokeStyle='rgba(62,68,60,.20)';ctx.lineWidth=.7;
    ctx.beginPath();ctx.moveTo(-w*.38,0);ctx.lineTo(w*.38,0);ctx.stroke();
    if(level>=3){ctx.beginPath();ctx.moveTo(0,-h*.33);ctx.lineTo(0,h*.33);ctx.stroke();}
    ctx.strokeStyle='rgba(62,68,60,.14)';ctx.lineWidth=.6;
    ctx.beginPath();ctx.moveTo(-w*.36,-h*.12);ctx.lineTo(w*.36,-h*.12);ctx.moveTo(-w*.36,h*.14);ctx.lineTo(w*.36,h*.14);ctx.stroke();
    ctx.fillStyle='rgba(62,68,60,.34)';
    ctx.fillRect(-w*.05,h*.34,w*.10,Math.max(1,h*.05));
  }
  ctx.restore();
}
// M3.7：Emoji 公园——绿底块 + 2–5 棵小树（单侧影/亮顶），5km 也有 2 棵
function drawEmojiPark(b,visRects,alpha,detail){
  ctx.save();
  for(const r of visRects){
    ctx.globalAlpha=alpha*.85;drawFootprintRounded({...r,x:r.x+.7/cam.scale,y:r.y+1.1/cam.scale,w:r.w,h:r.h},cam.scale,3.2,"rgba(48,60,78,.22)",null,0);
    ctx.globalAlpha=alpha;drawFootprintRounded(r,cam.scale,3.0,"#c9e0cb","rgba(96,120,100,.35)",detail?.9:.7);
  }
  ctx.restore();
  const n=detail?5:2;
  for(let i=0;i<n;i++){
    const rr=visRects[i%visRects.length];if(!rr)continue;
    const h=bHash(String(b.id)+"|t"+i);
    const px=w2s(rr.cx+(h%1000/1000-.5)*rr.w*.62,rr.cy+((h>>10)%1000/1000-.5)*rr.h*.62);
    const R=detail?Math.max(3.4,Math.min(5.6,rr.w*cam.scale*.20)):Math.max(1.8,Math.min(3.0,rr.w*cam.scale*.16));
    ctx.save();ctx.globalAlpha=alpha*.42;ctx.fillStyle="rgba(40,56,46,.55)";ctx.beginPath();ctx.ellipse(px.x+R*.35,px.y+R*.75,R*.95,R*.55,0,0,Math.PI*2);ctx.fill();ctx.restore();
    ctx.save();ctx.globalAlpha=alpha;ctx.fillStyle=(i%2)?"#7fae86":"#6f9a63";ctx.beginPath();ctx.arc(px.x,px.y,R,0,Math.PI*2);ctx.fill();
    ctx.fillStyle="rgba(255,255,255,.34)";ctx.beginPath();ctx.arc(px.x-R*.32,px.y-R*.34,R*.42,0,Math.PI*2);ctx.fill();ctx.restore();
  }
}
// M3.6：Emoji 式建筑——少色平涂 + 单侧投影 + 顶高光/底暗带 + 2km 简笔窗/门/医院十字
function drawEmojiBuilding(b,visRects,alpha,detail,km1){
  const arr=EMOJI_PAL[b.type]||EMOJI_PAL.res;
  const idx=(b.type==="res"||b.type==="com")?(bHash(String(b.id)+"|e")%arr.length):0;
  const base=arr[idx];
  const alphaUse=alpha;
  // 单侧投影（只一层）
  ctx.save();ctx.globalAlpha=alphaUse*.38;
  const ax=detail?1.4:.9,ay=detail?2.0:1.5;
  for(const r of visRects){const sh={x:r.x+ax/cam.scale,y:r.y+ay/cam.scale,w:r.w,h:r.h};drawFootprintRounded(sh,cam.scale,detail?2.0:1.5,'rgba(54,64,82,.26)',null,0);}
  ctx.restore();
  for(const r of visRects){
    const p=w2s(r.cx,r.cy);ctx.save();ctx.translate(p.x,p.y);ctx.rotate(r.ang);
    const w=r.w*cam.scale,h=r.h*cam.scale,rr=Math.max(.8,Math.min(detail?3.2:2.2,Math.min(w,h)*.22));
    // 底色块 + 细描边（简笔边）
    ctx.globalAlpha=alphaUse;
    ctx.beginPath();ctx.roundRect(-w/2,-h/2,w,h,rr);
    ctx.fillStyle=base;ctx.fill();
    ctx.strokeStyle="rgba(84,96,114,.34)";ctx.lineWidth=detail?1:.7;ctx.stroke();
    // 顶高光 / 底暗带：裁在圆角内，用两条平涂表达体积（非渐变、非3D）
    ctx.save();ctx.beginPath();ctx.roundRect(-w/2,-h/2,w,h,rr);ctx.clip();
    const topH=Math.max(1.2,h*.20);
    ctx.fillStyle="rgba(255,255,255,.28)";ctx.fillRect(-w/2,-h/2,w,topH);
    const botH=Math.max(1.4,h*.26);
    ctx.fillStyle="rgba(54,64,82,.12)";ctx.fillRect(-w/2,h/2-botH,w,botH);
    if(h>7){ctx.fillStyle="rgba(54,64,82,.06)";ctx.fillRect(w/2-Math.max(1,w*.10),-h/2,Math.max(1,w*.10),h);}
    ctx.restore();
    // 2km 简笔细节：医院白十字 / 学校小旗 / 其他窗点·门
    if(detail&&w>=7&&h>=6){
      const cx=0,cy=0;
      if(b.type==="hospital"){
        ctx.fillStyle="rgba(255,255,255,.92)";ctx.fillRect(cx-1,-Math.min(4,h*.22),2,Math.min(8,h*.44));ctx.fillRect(cx-Math.min(4,w*.22),-1,Math.min(8,w*.44),2);
        if(km1&&w>=12){ctx.strokeStyle="rgba(255,255,255,.8)";ctx.lineWidth=1.2;ctx.beginPath();ctx.arc(0,0,Math.min(w,h)*.22,0,Math.PI*2);ctx.stroke();ctx.fillStyle="rgba(255,255,255,.92)";ctx.font=`700 ${Math.max(6,Math.min(w,h)*.30)}px sans-serif`;ctx.textAlign="center";ctx.textBaseline="middle";ctx.fillText("H",0,1);}
      }else if(b.type==="com"){
        // 商业：简笔遮阳棚条 + 橱窗
        ctx.fillStyle="rgba(255,255,255,.72)";ctx.fillRect(-w*.30,-h*.06,w*.60,Math.max(1.4,h*.11));
        ctx.fillStyle="rgba(44,58,78,.28)";for(let k=0;k<3;k++)ctx.fillRect(-w*.30+k*w*.22,-h*.06,Math.max(1,w*.08),Math.max(1.4,h*.11));
        ctx.fillStyle="rgba(44,58,78,.30)";ctx.fillRect(-w*.27,h*.16,Math.max(2,w*.18),Math.max(1.5,h*.12));ctx.fillRect(w*.09,h*.16,Math.max(2,w*.18),Math.max(1.5,h*.12));
      }else if(b.type==="res"){
        // 住宅：屋脊线 + 2 窗 + 小门
        ctx.strokeStyle="rgba(255,255,255,.55)";ctx.lineWidth=Math.max(.8,w*.03);ctx.beginPath();ctx.moveTo(-w*.32,-h*.20);ctx.lineTo(w*.32,-h*.20);ctx.stroke();
        ctx.fillStyle="rgba(44,58,78,.32)";const ww=Math.max(1.3,w*.11),hh=Math.max(1.3,h*.11);ctx.fillRect(-w*.22,-h*.02,ww,hh);ctx.fillRect(w*.11,-h*.02,ww,hh);
        if(km1){ctx.fillStyle="rgba(44,58,78,.42)";ctx.fillRect(-Math.max(1,w*.05),h*.26,Math.max(2,w*.10),Math.max(1.2,h*.11));}
      }else if(b.type==="school"){
        ctx.fillStyle="rgba(255,255,255,.9)";ctx.fillRect(cx-1.2,-Math.min(4,h*.25),2.4,Math.min(6,h*.36));
        ctx.fillStyle="rgba(66,110,84,.7)";ctx.fillRect(cx-1.2,-Math.min(4,h*.25),Math.min(5,w*.28),1.8);
      }else{
        ctx.fillStyle="rgba(52,66,84,.36)";
        const cols=w>=13?3:2,rows=h>=10?2:1;
        for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){const ww=Math.max(1.1,w*.10),hh=Math.max(1.1,h*.10);ctx.fillRect(cx-(cols*ww*1.8)/2+i*ww*1.8,cy-h*.12+j*hh*2.0,ww,hh);}
        if(km1){ctx.fillStyle="rgba(52,66,84,.45)";ctx.fillRect(-Math.max(1,w*.05),h*.28,Math.max(2,w*.10),Math.max(1.2,h*.10));}
      }
    }
    ctx.restore();
  }
}
// ================= M3.8 城市肌理层（只视觉）：小楼/停车场/操场 =================
// 规则建筑（C15/W4）不动；这里只在区内的空地补“背景城市肌理”，不参与 stats/容量/checks。
function fabricCellKey(x,y){return (Math.floor(x/12)+4096)*8192+(Math.floor(y/12)+4096);}
function fabricBuild(){
  const _fabT0=performance.now();
  const list=getBuildings();
  const nearRoad=(x,y)=>nearestRoadSegGrid(x,y,true,600)||nearestRoadSeg(x,y,true); // 600m 内与全量最近路等价
  // 肌理只随路/区/地形变化；不随建筑数量变化（否则每次生长 tick 都全量重建，1s 级卡顿）
  const key=[landRevision,roadRevision,terrainVer||0,zoneMode].join("|");
  if(fabricCache&&fabricKey===key)return fabricCache;
  // 编辑/拖动期间沿用旧肌理，停手 180ms 后再重建一次；避免每笔拖动都重建 2000 栋肌理
  if(fabricCache&&(drawing||lowQ||performance.now()<fabricDeferUntil)){
    if(!fabricTimer){const wait=Math.max(60,Math.ceil((fabricDeferUntil-performance.now())+40));fabricTimer=setTimeout(()=>{fabricTimer=0;if(!drawing)requestRender();},wait);}
    return fabricCache;
  }
  const occ=new Map();
  const markRect=(x,y,w,h,ang=0)=>{const ca=Math.cos(ang),sa=Math.sin(ang);const hw=w/2,hh=h/2;for(let u=-hw;u<=hw;u+=6)for(let v=-hh;v<=hh;v+=6){const px=x+u*ca-v*sa,py=y+u*sa+v*ca;occ.set(fabricCellKey(px,py),1);}};
  const free=(x,y,w,h,ang=0)=>{const ca=Math.cos(ang),sa=Math.sin(ang);const hw=w/2,hh=h/2;for(let u=-hw;u<=hw;u+=6)for(let v=-hh;v<=hh;v+=6){const px=x+u*ca-v*sa,py=y+u*sa+v*ca;if(occ.has(fabricCellKey(px,py)))return false;if(waterMask&&waterAt(px,py))return false;}return true;};
  // 1) 规则建筑占位
  for(const b of list)for(const r of fpRects(b.footprint))markRect(r.cx,r.cy,r.w+5,r.h+5,r.ang);
  // 2) 道路廊道占位（采样）
  for(const r of roads){
    const half=(ROAD_W[r.level]||ROAD_W.street)/2+4;
    for(let k=1;k<r.pts.length;k++){const a=r.pts[k-1],b=r.pts[k],n=Math.max(1,Math.ceil(Math.hypot(b.x-a.x,b.y-a.y)/24));for(let i=0;i<=n;i++){const x=a.x+(b.x-a.x)*i/n,y=a.y+(b.y-a.y)*i/n;markRect(x,y,half*2,half*2,0);}}
  }
  // M3.9：街树 + 公交站（沿路采样；只视觉）
  const trees=[],stops=[];
  for(const r of roads){
    if(r.ramp||r.level==="lane")continue;
    const off=(ROAD_W[r.level]||ROAD_W.street)/2+7;
    let acc=0;const stopEvery=r.level==="avenue"?560:760;
    for(let k=1;k<r.pts.length;k++){
      const a=r.pts[k-1],b=r.pts[k],dx=b.x-a.x,dy=b.y-a.y,L=Math.hypot(dx,dy)||1,nx=-dy/L,ny=dx/L;
      for(let d=0;d<L;d+=70){
        if(trees.length<420&&((acc/70|0)%2===0)){
          const t=d/L,px=a.x+dx*t,py=a.y+dy*t;
          for(const side of [-1,1]){
            if(((bHash(Math.round(px*3)+"|t"+side)|0)%5)===0)continue;
            const tx=px+nx*off*side,ty=py+ny*off*side;
            if(occ.has(fabricCellKey(tx,ty))||(waterMask&&waterAt(tx,ty))||!canRoad(tx,ty))continue;
            trees.push({x:tx,y:ty,seed:bHash(Math.round(tx*2)+"|"+Math.round(ty*2))});
            if(trees.length>=420)break;
          }
        }
        if(r.level!=="express"&&stops.length<26&&acc>=stopEvery){acc=0;const t=d/L,px=a.x+dx*t,py=a.y+dy*t;const side=(stops.length%2)?1:-1;const sx=px+nx*(off+2)*side,sy=py+ny*(off+2)*side;if(!occ.has(fabricCellKey(sx,sy))&&!(waterMask&&waterAt(sx,sy))&&canRoad(sx,sy))stops.push({x:sx,y:sy,ang:Math.atan2(dy,dx)});}
        acc+=70;
      }
    }
  }
  // 统计每格/每区
  const clusters=new Map();
  for(const [k,v] of land){
    if(!v||!v.zoneId)continue;const t=v.zoneType||v.use;if(!["res","com","park","school","hospital"].includes(t))continue;
    let c=clusters.get(v.zoneId);if(!c){c={id:v.zoneId,type:t,cells:[],depth:zoneDepthOf(v)};clusters.set(v.zoneId,c);}
    const [i,j]=k.split(",").map(Number);c.cells.push({k,i,j,x:(i+.5)*LAND_CELL,y:(j+.5)*LAND_CELL,depth:zoneDepthOf(v)});
  }
  const infill=[],lots=[],fields=[],lanes=[],plazas=[];
  let total=0;const MAX=3000;
  const nearAng=(x,y)=>{const hit=nearRoad(x,y);return hit?Math.atan2(hit.sg.b.y-hit.sg.a.y,hit.sg.b.x-hit.sg.a.x):0;};
  for(const c of clusters.values()){
    const cells=c.cells.slice().sort((a,b)=>a.i-b.i||a.j-b.j);
    // 操场/球场：公园、学校、医院优先（每区一个，找空位）
    if(((!APPLE)||CONCEPT)&&(c.type==="park"||(!APPLE&&c.type==="school"))&&fields.length<10&&cam.scale>=0.2){
      for(const cell of cells){
        const ang=nearAng(cell.x,cell.y);const w=58,h=34;
        if(free(cell.x,cell.y,w+8,h+8,ang)){const kind=c.type==="park"?((bHash(c.id+"|fk")>>>2)%2?"track":"basket"):((bHash(c.id+"|fk")>>>3)%2?"track":"basket");fields.push({x:cell.x,y:cell.y,w,h,ang,type:c.type,kind});markRect(cell.x,cell.y,w+10,h+10,ang);break;}
      }
    }
    // 停车场：商业区 2 个（大车场）；住宅仅高强度 1 个；找空位（收敛占地，把空间让给楼）
    if(((!APPLE)||CONCEPT)&&(c.type==="com"||(c.type==="res"&&c.depth>=3))&&cam.scale>=0.2){
      let doneLots=0;const maxLots=c.type==="com"?2:1;
      for(const cell of cells){
        if(doneLots>=maxLots)break;
        const ang=nearAng(cell.x,cell.y);const w=c.type==="com"?46:28,h=c.type==="com"?26:16;
        if(free(cell.x,cell.y,w+6,h+6,ang)){lots.push({x:cell.x,y:cell.y,w,h,ang});markRect(cell.x,cell.y,w+8,h+8,ang);doneLots++;}
      }
    }
    // v230：商业街区铺装广场（替代商业区内的小住宅肌理；广场+树+停车让商业区一眼区别于住宅）
    if(APPLE&&CONCEPT&&blockModeOn()&&c.type==="com"){
      let doneP=0;const maxP=3;
      for(const cell of cells){
        if(doneP>=maxP)break;
        const ang=nearAng(cell.x,cell.y);const w=42+((bHash(c.id+"|pz"+doneP)>>>3)%14),h=24+((bHash(c.id+"|pz"+doneP)>>>7)%8);
        if(free(cell.x,cell.y,w+8,h+8,ang)){plazas.push({x:cell.x,y:cell.y,w,h,ang});markRect(cell.x,cell.y,w+10,h+10,ang);doneP++;}
      }
    }
  }
  // v230：街区内部小路（纯视觉；不进 roads/规则/存档）——不再逐格画 120m 方格环：
  // 从市政路缘“开口”伸进街区内部的有机小径/枝状小路（避让规则楼/广场/停车/操场），尽端回车头 + 支路；
  // 住宅=暖色步道（沿路树）、商业=冷灰后勤/落客道、公园=蜿蜒小径；01/旧画区（grid）不画内部路。
  if(APPLE&&blockModeOn()){
    const lpClear=(pts,half,allowRoad=false)=>{for(let i=1;i<pts.length;i++){const a=pts[i-1],b=pts[i],n=Math.max(1,Math.ceil(Math.hypot(b.x-a.x,b.y-a.y)/7));for(let k=0;k<=n;k++){const x=a.x+(b.x-a.x)*k/n,y=a.y+(b.y-a.y)*k/n;if(!canRoad(x,y)||(waterMask&&waterAt(x,y)))return false;if(allowRoad){const nr=nearRoad(x,y);if(nr&&nr.d<=(ROAD_W[nr.sg.level]||ROAD_W.street)/2+6)continue;}for(let u=-half;u<=half;u+=Math.max(2,half/2))for(let v=-half;v<=half;v+=Math.max(2,half/2)){if(occ.has(fabricCellKey(x+u,y+v)))return false;}}}return true;};
    const lpMark=(pts,half)=>{for(let i=1;i<pts.length;i++){const a=pts[i-1],b=pts[i],n=Math.max(1,Math.ceil(Math.hypot(b.x-a.x,b.y-a.y)/6));for(let k=0;k<=n;k++){const x=a.x+(b.x-a.x)*k/n,y=a.y+(b.y-a.y)*k/n;markRect(x,y,Math.max(4,half*2+2),Math.max(4,half*2+2),0);}}};
    const blkClusters=[...clusters.values()].filter(c=>["res","com","park"].includes(c.type)&&c.cells.length>=1&&c.cells.length<=110);
    for(const c of blkClusters){
      const xs=c.cells.map(q=>q.x),ys=c.cells.map(q=>q.y);
      const bx0=Math.min(...xs)-60,bx1=Math.max(...xs)+60,by0=Math.min(...ys)-60,by1=Math.max(...ys)+60;
      const bw=bx1-bx0,bh=by1-by0;if(bw*bh/(c.cells.length*14400)<0.5)continue; // 非紧凑街区（旧画区）不画
      const cx=(bx0+bx1)/2,cy=(by0+by1)/2;
      const half=c.type==="com"?3.8:c.type==="park"?2.1:2.6;
      const rnd=mulberry32(bHash(c.id+"|lanes|v230"));
      const laneStart=lanes.length;
      // v230：格栅 BFS 找“街边开口 → 街区中心”的内部小路（绕开规则楼/广场/停车/操场/道路），每块 1–3 条，
      // 在中心自然汇成小路口/回车场；再从最近路缘接到开口。比逐格方格环更像小区路/后勤道。
      const G=12;
      const gx0=bx0+10,gy0=by0+10,gx1=bx1-10,gy1=by1-10;
      const gw=Math.max(1,Math.floor((gx1-gx0)/G)),gh=Math.max(1,Math.floor((gy1-gy0)/G));
      const cellPos=(x,y)=>({x:gx0+(x+.5)*G,y:gy0+(y+.5)*G});
      const freeG=new Uint8Array(gw*gh);
      for(let y=0;y<gh;y++)for(let x=0;x<gw;x++){
        const wx=gx0+(x+.5)*G,wy=gy0+(y+.5)*G;
        if(!canRoad(wx,wy)||(waterMask&&waterAt(wx,wy)))continue;
        const nr=nearRoad(wx,wy);if(nr&&nr.d<(ROAD_W[nr.sg.level]||ROAD_W.street)/2+9)continue;
        let ok=true;
        for(let u=-half-1.5;u<=half+1.5&&ok;u+=Math.max(2,half/2))for(let v=-half-1.5;v<=half+1.5;v+=Math.max(2,half/2))if(occ.has(fabricCellKey(wx+u,wy+v))){ok=false;break;}
        if(ok)freeG[y*gw+x]=1;
      }
      const bfs=(sx,sy,tx,ty)=>{const q=[sy*gw+sx],prev=new Map([[sy*gw+sx,-1]]);const goal=ty*gw+tx;let qi=0,found=-1;while(qi<q.length){const cur=q[qi++];if(cur===goal){found=cur;break;}const cx2=cur%gw,cy2=(cur/gw)|0;for(const [dx2,dy2] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]]){const nx2=cx2+dx2,ny2=cy2+dy2;if(nx2<0||ny2<0||nx2>=gw||ny2>=gh)continue;const ni=ny2*gw+nx2;if(prev.has(ni)||!freeG[ni])continue;prev.set(ni,cur);q.push(ni);}}if(found<0)return null;const out=[];let c=found;while(c!==-1){out.push(c);c=prev.get(c);}return out.reverse();};
      // 中心目标：离街区几何中心最近的可走格
      let ctr=null,bestC=1e9;
      for(let y=0;y<gh;y++)for(let x=0;x<gw;x++){if(!freeG[y*gw+x])continue;const p=cellPos(x,y),dd=Math.hypot(p.x-cx,p.y-cy);if(dd<bestC){bestC=dd;ctr={x,y};}}
      // 边界开口：优先靠路、且能从路缘接入的格；每块最多 1–3 条（住宅 3、商业 2、公园 1）
      const bd=[];
      for(let y=0;y<gh;y++)for(let x=0;x<gw;x++){
        if(!freeG[y*gw+x])continue;if(x>1&&y>1&&x<gw-2&&y<gh-2)continue;
        const p=cellPos(x,y),nr=nearRoad(p.x,p.y);if(!nr)continue;
        // 入口：从最近路缘接到开口（允许路廊，画在路下）
        const sg=nr.sg,sdx=sg.b.x-sg.a.x,sdy=sg.b.y-sg.a.y,sl2=sdx*sdx+sdy*sdy||1;let s0=((p.x-sg.a.x)*sdx+(p.y-sg.a.y)*sdy)/sl2;s0=Math.max(0,Math.min(1,s0));
        const rp={x:sg.a.x+sdx*s0,y:sg.a.y+sdy*s0},rh=(ROAD_W[sg.level]||ROAD_W.street)/2+7;const vx=rp.x-p.x,vy=rp.y-p.y,L=Math.hypot(vx,vy)||1;
        let ep=null,entryOk=false;
        if(L>rh+8){const tt=(L-rh)/L;ep={x:p.x+vx*tt,y:p.y+vy*tt};entryOk=lpClear([{x:p.x,y:p.y},ep],half,true);}
        bd.push({x,y,p,ep,entry:entryOk,d:nr.d});
      }
      bd.sort((a,b)=>(a.entry?0:1)-(b.entry?0:1)||a.d-b.d);
      const maxRoutes=c.type==="res"?3:c.type==="com"?2:1;
      let made=0;const used=[];
      for(const st of bd){
        if(made>=maxRoutes||!ctr)break;
        if(used.some(o=>Math.hypot(o.x-st.p.x,o.y-st.p.y)<80))continue;
        const path=bfs(st.x,st.y,ctr.x,ctr.y);if(!path||path.length<4)continue;
        // 平滑：每 2 格取一点；首点用开口点，末点靠近中心
        const wp=path.map(ci=>({x:gx0+((ci%gw)+.5)*G,y:gy0+(((ci/gw)|0)+.5)*G}));
        const pts=wp.filter((_,i)=>i%2===0||i===wp.length-1);
        // 入口（先标入口，再标主路，避免入口被主路挡）；入口被楼挡住时仍保留街区内主路（从边界开口起）
        if(st.entry&&st.ep){lpMark([{x:st.p.x,y:st.p.y},st.ep],half);lanes.push({pts:[{x:st.p.x,y:st.p.y},st.ep],kind:"entry",type:c.type,w:half*2});}
        lpMark(pts,half);lanes.push({pts,kind:"lane",type:c.type,w:half*2,bulb:true,bx:pts[pts.length-1].x,by:pts[pts.length-1].y});
        made++;used.push(st.p);
      }
      // 沿小路种树（住宅/公园）
      if(c.type==="res"||c.type==="park"){
        for(let li=laneStart;li<lanes.length;li++){
          const ln=lanes[li];if(ln.kind==="entry")continue;
          for(let seg=1;seg<ln.pts.length;seg++){
            const a=ln.pts[seg-1],b=ln.pts[seg],L=Math.hypot(b.x-a.x,b.y-a.y);if(L<6)continue;
            const ux=(b.x-a.x)/L,uy=(b.y-a.y)/L,nx=-uy,ny=ux;
            for(let d=3;d<=Math.max(3,L-2);d+=18){
              if(trees.length>=555)break;
              const side2=((Math.round(d/18)+seg+li)&1)?1:-1,off=half+6;
              const tx=a.x+ux*d+nx*off*side2,ty=a.y+uy*d+ny*off*side2;
              if(tx<bx0+8||tx>bx1-8||ty<by0+8||ty>by1-8)continue;
              if((waterMask&&waterAt(tx,ty))||!canRoad(tx,ty))continue;
              const nrT=nearRoad(tx,ty);if(nrT&&nrT.d<(ROAD_W[nrT.sg.level]||ROAD_W.street)/2+5)continue;
              trees.push({x:tx,y:ty,seed:bHash(Math.round(tx*2)+"|"+Math.round(ty*2))});
            }
          }
        }
      }
    }
  }
  // M3.13：按目标图（ref-7）重做布局——成排板楼/长条街墙 + 平行内部板楼 + 停车/操场（只视觉）
  const zonedAt=(x,y)=>{const v=land.get(Math.floor(x/LAND_CELL)+","+Math.floor(y/LAND_CELL));if(!v||!v.zoneId)return null;const t=v.zoneType||v.use;if(t!=="res"&&t!=="com")return null;return {type:t,depth:zoneDepthOf(v),zid:v.zoneId};};
  const angAt=(x,y)=>{const h=nearRoad(x,y);return h?Math.atan2(h.sg.b.y-h.sg.a.y,h.sg.b.x-h.sg.a.x):0;};
  for(const r of roads){
    if(r.ramp||r.level==="lane"||r.level==="express")continue;
    const half=(ROAD_W[r.level]||ROAD_W.street)/2;
    for(let k=1;k<r.pts.length;k++){
      const a=r.pts[k-1],b=r.pts[k],dx=b.x-a.x,dy=b.y-a.y,L=Math.hypot(dx,dy)||1,ux=dx/L,uy=dy/L,nx=-uy,ny=ux,ang=Math.atan2(dy,dx);
      for(const side of [-1,1]){
        // 逐栋判断所在区（长路穿过城区时，不能只在起点/中点判断，否则整条街跳过）
        for(let ri=0;ri<4;ri++){
          const base0=8;
          let d=6;let guard=0;
          while(d<L-10&&guard++<120&&total<MAX){
            const keyp=Math.round((a.x+ux*d)/4)+"|"+Math.round((a.y+uy*d)/4)+"|W"+ri+"|"+side+"|"+r.level;
            const hw=bHash(keyp+"|w"),hd=bHash(keyp+"|d"),hp=bHash(keyp+"|p");
            // 先估一个落点判区（商业要用 com 尺寸），再按类型定长条尺寸与落点
            const pz=zonedAt(a.x+ux*(d+24)+nx*(half+base0+22)*side,a.y+uy*(d+24)+ny*(half+base0+22)*side);
            const zt=pz?pz.type:null;
            let bw=zt==="com"?(pz.depth>=2?36:28)+(hw%22):(ri===0?26:22)+(hw%21); // 商业=沿街长条商铺(28–57m)；住宅=22–46m 板楼
            let bd=zt==="com"?11+(hd%5):(ri===0?15:13)+(hd%6); // 商业 11–15m 进深；住宅 13–20m
            const base=base0,centerOff=half+base+ri*(zt==="com"?22:24)+bd/2;
            const bx=a.x+ux*(d+bw/2)+nx*centerOff*side,by=a.y+uy*(d+bw/2)+ny*centerOff*side;
            const z=zonedAt(bx,by);
            if(!z){d+=12;continue;}
            const rowsAllowed=z.type==="com"?3:(z.depth>=3?4:z.depth===2?3:2);
            if(ri>=rowsAllowed){d+=bw/2+5;continue;}
            const prob=ri===0?.97:(ri===1?.93:(ri===2?.87:.82));
            if(((hp%1000)/1000)>prob){d+=bw+5;continue;}
            if(!free(bx,by,bw+4,bd+4,ang)){
              bw=14+((hw>>>4)%7);bd=10+((hd>>>4)%5);
              const bx2=a.x+ux*(d+bw/2)+nx*(half+base+ri*(z.type==="com"?22:24)+bd/2)*side,by2=a.y+uy*(d+bw/2)+ny*(half+base+ri*(z.type==="com"?22:24)+bd/2)*side;
              const z2=zonedAt(bx2,by2);
              if(!z2||!free(bx2,by2,bw+3,bd+3,ang)){d+=10;continue;}
              markRect(bx2,by2,bw+4,bd+4,ang);
              infill.push({x:bx2,y:by2,w:bw,h:bd,ang,type:z2.type,seed:hp,kind:z2.type==="com"?"shop":"house",front:-side,row:ri,level:z.depth});
              total++;d+=bw+5;continue;
            }
            markRect(bx,by,bw+4,bd+4,ang);
            infill.push({x:bx,y:by,w:bw,h:bd,ang,type:z.type,seed:hp,kind:z.type==="com"?"shop":(bw>=20?"slab":"house"),front:-side,row:ri,level:z.depth});
            total++;d+=bw+5;
          }
        }
      }
    }
  }
  // 街区内部：住宅=与最近道路平行的板楼条带（每格 2–4 条带）；商业=每格 2 条长条商铺（商业街/带状店，不做小住宅）
  for(const [ck,cv] of land){
    if(!cv||!cv.zoneId)continue;
    const t=cv.zoneType||cv.use;if(t!=="res"&&t!=="com")continue;
    const isCom=t==="com";
    const depth=zoneDepthOf(cv);const [ci,cj]=ck.split(",").map(Number);
    const cx=(ci+.5)*LAND_CELL,cy=(cj+.5)*LAND_CELL;
    const ang=angAt(cx,cy),ux=Math.cos(ang),uy=Math.sin(ang),nx=-uy,ny=ux;
    const bands=isCom?2:(depth>=3?4:depth===2?3:2);
    for(let bi=0;bi<bands;bi++){
      if(total>=MAX)break;
      const off=isCom?(bi?15:-15):(bi-(bands-1)/2)*24;
      for(const su of (isCom?[0]:[-27,27])){
        if(total>=MAX)break;
        const hh=bHash(ck+"|band"+bi+"|s"+su);
        const sx=cx+ux*su+nx*off+((hh%5)-2),sy=cy+uy*su+ny*off+(((hh>>>3)%5)-2);
        const z=zonedAt(sx,sy);if(!z||z.type!==t)continue;
        const w=isCom?(32+(hh%22)):(22+(hh%16)),h=isCom?(11+((hh>>>5)%5)):(13+((hh>>>5)%6)); // 商业 32–53×11–15m 长条；住宅 22–37×13–18m 板楼
        if(!free(sx,sy,w+4,h+4,ang)){
          const w2=isCom?(24+((hh>>>6)%12)):(16+((hh>>>6)%8)),h2=isCom?(9+((hh>>>9)%4)):(11+((hh>>>9)%4));
          if(!free(sx,sy,w2+3,h2+3,ang))continue;
          markRect(sx,sy,w2+4,h2+4,ang);
          infill.push({x:sx,y:sy,w:w2,h:h2,ang,type:t,seed:hh,kind:isCom?"shop":"house",front:1,row:9,level:depth});
          total++;continue;
        }
        markRect(sx,sy,w+4,h+4,ang);
        infill.push({x:sx,y:sy,w,h,ang,type:t,seed:hh,kind:isCom?"shop":(w>=18?"slab":"house"),front:1,row:9,level:depth});
        total++;
      }
    }
  }
  // M3.11：院内/后院树（区块内部不要空）+ 覆盖率统计（对照真实 20–30%）
  if(!APPLE)for(const c of clusters.values()){
    if(c.type!=="res"&&c.type!=="com")continue;
    for(const cell of c.cells){
      if(trees.length>=560)break;
      const h=bHash(cell.k+"|y");
      for(const [ox,oy] of [[0,0],[-34,26],[36,-28]]){
        if(trees.length>=560)break;
        const tx=cell.x+ox+((h%13)-6),ty=cell.y+oy+(((h>>>4)%13)-6);
        if(occ.has(fabricCellKey(tx,ty))||(waterMask&&waterAt(tx,ty))||!canRoad(tx,ty))continue;
        if(((bHash(Math.round(tx)+"|"+Math.round(ty))>>>2)%3)===0)continue;
        trees.push({x:tx,y:ty,seed:bHash(Math.round(tx*2)+"|"+Math.round(ty*2)),yard:true});
        occ.set(fabricCellKey(tx,ty),1);
      }
    }
  }
  // 覆盖率：居住/商业 建筑占地（规则+肌理）/ 区面积；目标参考 20–25% / 25–30%
  const zoneArea={res:0,com:0},ruleArea={res:0,com:0},fabArea={res:0,com:0};
  for(const c of clusters.values())if(c.type==="res"||c.type==="com")zoneArea[c.type]+=c.cells.length*LAND_CELL*LAND_CELL;
  for(const b of list)if(b.type==="res"||b.type==="com")for(const r of fpRects(b.footprint))ruleArea[b.type]+=r.w*r.h;
  for(const b of infill)fabArea[b.type]+=b.w*b.h;
  // 建成地块覆盖率（有点建筑/规则的区格为分母，对照规划 20–30% 口径）
  const cellArea={res:new Set(),com:new Set()};for(const b of list)if(b.type==="res"||b.type==="com")cellArea[b.type].add(Math.floor(b.footprint.x/LAND_CELL)+","+Math.floor(b.footprint.y/LAND_CELL));
  for(const b of infill)cellArea[b.type].add(Math.floor(b.x/LAND_CELL)+","+Math.floor(b.y/LAND_CELL));
  const builtCov={res:cellArea.res.size?+(((ruleArea.res+fabArea.res)/(cellArea.res.size*LAND_CELL*LAND_CELL))*100).toFixed(1):0,com:cellArea.com.size?+(((ruleArea.com+fabArea.com)/(cellArea.com.size*LAND_CELL*LAND_CELL))*100).toFixed(1):0};
  const cov={res:zoneArea.res?+(((ruleArea.res+fabArea.res)/zoneArea.res)*100).toFixed(1):0,com:zoneArea.com?+(((ruleArea.com+fabArea.com)/zoneArea.com)*100).toFixed(1):0};
  window.__bcityFabricStats={infill:infill.length,fields:fields.length,lots:lots.length,plazas:plazas.length,trees:trees.length,stops:stops.length,lanes:lanes.length,zoneArea,ruleArea,fabArea,coverage:cov,builtCov,builtCells:{res:cellArea.res.size,com:cellArea.com.size}};
  window.__bcityFabricMs=+(performance.now()-_fabT0).toFixed(1);
  fabricCache={infill,lots,fields,trees,stops,lanes,plazas,key};fabricKey=key;
  return fabricCache;
}
function drawField(f,alpha,detail){
  const p=w2s(f.x,f.y),w=f.w*cam.scale,h=f.h*cam.scale;if(w<10||h<7)return;
  ctx.save();ctx.translate(p.x,p.y);ctx.rotate(f.ang);
  ctx.globalAlpha=alpha*.30;ctx.fillStyle="rgba(48,60,78,.32)";ctx.beginPath();ctx.roundRect(-w/2+1.2,-h/2+1.8,w,h,Math.min(8,h*.28));ctx.fill();
  if(f.kind==="basket"){
    // 篮球场：蓝绿场地 + 白线 + 两端篮圈
    ctx.globalAlpha=alpha;ctx.fillStyle="#8fb9c9";ctx.beginPath();ctx.roundRect(-w*.38,-h*.40,w*.76,h*.80,3);ctx.fill();
    ctx.strokeStyle="rgba(255,255,255,.82)";ctx.lineWidth=Math.max(.8,w*.016);
    ctx.strokeRect(-w*.36,-h*.38,w*.72,h*.76);ctx.beginPath();ctx.moveTo(0,-h*.38);ctx.lineTo(0,h*.38);ctx.stroke();
    ctx.beginPath();ctx.arc(0,0,Math.min(w,h)*.16,0,Math.PI*2);ctx.stroke();
    ctx.beginPath();ctx.arc(-w*.30,0,Math.min(w,h)*.10,0,Math.PI*2);ctx.stroke();ctx.beginPath();ctx.arc(w*.30,0,Math.min(w,h)*.10,0,Math.PI*2);ctx.stroke();
    ctx.fillStyle="#f2d27a";ctx.beginPath();ctx.arc(-w*.30,0,Math.max(1.2,w*.022),0,Math.PI*2);ctx.fill();ctx.beginPath();ctx.arc(w*.30,0,Math.max(1.2,w*.022),0,Math.PI*2);ctx.fill();
    ctx.restore();return;
  }
  // 操场：陶土跑道 + 内场草地 + 简笔白线
  ctx.globalAlpha=alpha;ctx.fillStyle="#d7a48d";ctx.beginPath();ctx.roundRect(-w/2,-h/2,w,h,Math.min(8,h*.28));ctx.fill();
  ctx.fillStyle="#b6d6a4";ctx.beginPath();ctx.roundRect(-w*.34,-h*.30,w*.68,h*.60,3);ctx.fill();
  if(detail){
    ctx.strokeStyle="rgba(255,255,255,.75)";ctx.lineWidth=Math.max(.8,w*.012);
    ctx.strokeRect(-w*.34,-h*.30,w*.68,h*.60);
    ctx.beginPath();ctx.moveTo(0,-h*.30);ctx.lineTo(0,h*.30);ctx.stroke();
    ctx.beginPath();ctx.arc(0,0,Math.min(w,h)*.11,0,Math.PI*2);ctx.stroke();
    ctx.fillStyle="#f6f3e8";ctx.beginPath();ctx.arc(-w*.22,0,Math.max(1,w*.02),0,Math.PI*2);ctx.fill();ctx.beginPath();ctx.arc(w*.22,0,Math.max(1,w*.02),0,Math.PI*2);ctx.fill();
  }
  ctx.restore();
}
function drawParking(l,alpha,detail){
  const p=w2s(l.x,l.y),w=l.w*cam.scale,h=l.h*cam.scale;if(w<9||h<6)return;
  ctx.save();ctx.translate(p.x,p.y);ctx.rotate(l.ang);
  ctx.globalAlpha=alpha*.28;ctx.fillStyle="rgba(48,60,78,.32)";ctx.beginPath();ctx.roundRect(-w/2+1.2,-h/2+1.6,w,h,3);ctx.fill();
  ctx.globalAlpha=alpha;ctx.fillStyle="#cdd3da";ctx.beginPath();ctx.roundRect(-w/2,-h/2,w,h,3);ctx.fill();
  ctx.strokeStyle="rgba(255,255,255,.75)";ctx.lineWidth=Math.max(.7,w*.012);
  const n=detail?6:4;for(let i=0;i<n;i++){const x=-w*.42+i*w*.84/(n-1);ctx.beginPath();ctx.moveTo(x,-h*.42);ctx.lineTo(x,h*.42);ctx.stroke();}
  if(detail){ctx.fillStyle="#a9c9e8";ctx.beginPath();ctx.roundRect(-w*.30,-h*.20,w*.13,h*.36,2);ctx.fill();ctx.fillStyle="#f2d27a";ctx.beginPath();ctx.roundRect(w*.12,-h*.20,w*.13,h*.36,2);ctx.fill();}
  ctx.restore();
}
function drawPlaza(pz,alpha,detail){
  const q=w2s(pz.x,pz.y),w=pz.w*cam.scale,h=pz.h*cam.scale;if(w<8||h<5)return;
  ctx.save();ctx.translate(q.x,q.y);ctx.rotate(pz.ang);
  ctx.globalAlpha=alpha*.22;ctx.fillStyle="rgba(48,60,78,.28)";ctx.beginPath();ctx.roundRect(-w/2+1,-h/2+1.4,w,h,3);ctx.fill();
  ctx.globalAlpha=alpha;ctx.fillStyle="#e9e6de";ctx.beginPath();ctx.roundRect(-w/2,-h/2,w,h,3);ctx.fill();
  ctx.strokeStyle="rgba(255,255,255,.64)";ctx.lineWidth=Math.max(.6,w*.010);
  if(detail){const nx=Math.max(2,Math.round(w/9)),ny=Math.max(1,Math.round(h/9));for(let i=1;i<nx;i++){const x=-w/2+w*i/nx;ctx.beginPath();ctx.moveTo(x,-h*.42);ctx.lineTo(x,h*.42);ctx.stroke();}for(let j=1;j<ny;j++){const y=-h/2+h*j/ny;ctx.beginPath();ctx.moveTo(-w*.42,y);ctx.lineTo(w*.42,y);ctx.stroke();}}
  ctx.fillStyle="rgba(152,182,148,.92)";const n=detail?2:1;for(let k=0;k<n;k++){const x=(k?-.26:.26)*w,y=(k?-.16:.12)*h;ctx.beginPath();ctx.roundRect(x-w*.08,y-h*.08,w*.16,h*.16,2);ctx.fill();}
  ctx.restore();
}
function drawFabricBuild(b,alpha,detail,km1){
  const p=w2s(b.x,b.y),w=b.w*cam.scale,h=b.h*cam.scale;if(w<3||h<3)return;
  const arr=(b.type==="com"?EMOJI_PAL.com:EMOJI_PAL.res);const base=arr[b.seed%arr.length];
  ctx.save();ctx.translate(p.x,p.y);ctx.rotate(b.ang);
  const rr=Math.min(2.2,Math.min(w,h)*.22);
  // 单侧影
  ctx.globalAlpha=alpha*.26;ctx.fillStyle="rgba(54,64,82,.30)";ctx.beginPath();ctx.roundRect(-w/2+.8,-h/2+1.2,w,h,rr);ctx.fill();
  // 底色块 + 细描边
  ctx.globalAlpha=alpha;ctx.fillStyle=base;ctx.beginPath();ctx.roundRect(-w/2,-h/2,w,h,rr);ctx.fill();
  ctx.strokeStyle="rgba(84,96,114,.34)";ctx.lineWidth=.65;ctx.stroke();
  // 顶亮 / 底暗
  ctx.save();ctx.beginPath();ctx.roundRect(-w/2,-h/2,w,h,rr);ctx.clip();
  ctx.fillStyle="rgba(255,255,255,.26)";ctx.fillRect(-w/2,-h/2,w,Math.max(1,h*.18));
  ctx.fillStyle="rgba(54,64,82,.11)";ctx.fillRect(-w/2,h/2-Math.max(1,h*.22),w,Math.max(1,h*.22));
  ctx.restore();
  if(detail&&w>=5.5&&h>=4.5){
    const roof=(b.seed>>>3)%3; // 0 平屋顶 / 1 双坡 / 2 四坡
    const isShop=b.type==="com"||b.kind==="shop";
    ctx.save();ctx.beginPath();ctx.roundRect(-w/2,-h/2,w,h,rr);ctx.clip();
    if(b.kind==="house"&&roof!==0){
      // 双坡/四坡屋顶：两片坡面 + 屋脊线 + 檐口影
      ctx.fillStyle="rgba(255,255,255,.24)";ctx.fillRect(-w*.42,-h*.40,w*.84,h*.44);
      ctx.fillStyle="rgba(44,58,78,.13)";ctx.fillRect(-w*.42,-h*.40+h*.44,w*.84,h*.36);
      ctx.strokeStyle="rgba(255,255,255,.60)";ctx.lineWidth=Math.max(.7,w*.026);
      ctx.beginPath();ctx.moveTo(-w*.42,-h*.02);ctx.lineTo(w*.42,-h*.02);ctx.stroke();
      ctx.strokeStyle="rgba(44,58,78,.22)";ctx.lineWidth=.65;ctx.beginPath();ctx.moveTo(-w*.42,-h*.40);ctx.lineTo(-w*.42,h*.38);ctx.moveTo(w*.42,-h*.40);ctx.lineTo(w*.42,h*.38);ctx.stroke();
      if(km1){ctx.fillStyle="rgba(54,62,74,.58)";ctx.fillRect(w*.16,-h*.34,Math.max(1.4,w*.09),Math.max(2.2,h*.14));} // 烟囱
    }else{
      // 平屋顶：女儿墙内圈 + 设备/天窗
      ctx.fillStyle="rgba(236,239,244,.38)";ctx.fillRect(-w*.40,-h*.36,w*.80,h*.70);
      ctx.strokeStyle="rgba(255,255,255,.50)";ctx.lineWidth=Math.max(.6,w*.020);ctx.strokeRect(-w*.40,-h*.36,w*.80,h*.70);
      ctx.fillStyle="rgba(255,255,255,.65)";ctx.fillRect(-w*.30,-h*.24,Math.max(1.5,w*.14),Math.max(1.2,h*.14));
      ctx.fillStyle="rgba(64,76,94,.20)";ctx.fillRect(w*.08,-h*.22,Math.max(1.5,w*.13),Math.max(1.2,h*.13));
      if(b.kind==="slab"&&w>=12){for(let i=0;i<3;i++){ctx.fillStyle=i%2?"rgba(255,255,255,.55)":"rgba(64,76,94,.16)";ctx.fillRect(-w*.24+i*w*.18,-h*.22,Math.max(1.4,w*.10),Math.max(1.2,h*.12));}}
      if(km1){ctx.fillStyle="rgba(255,255,255,.48)";ctx.fillRect(-w*.08,h*.04,Math.max(1.5,w*.12),Math.max(1,h*.10));}
    }
    ctx.restore();
    // 沿街立面：窗/门/店面（贴 front 边；front=±1 表示朝路一侧）
    const fy=b.front*h*.36;
    ctx.save();ctx.beginPath();ctx.roundRect(-w/2,-h/2,w,h,rr);ctx.clip();
    if(isShop){
      const sy=fy-(b.front>0?h*.10:-h*.02);
      ctx.fillStyle="rgba(255,255,255,.72)";ctx.fillRect(-w*.34,sy-b.front*h*.10,w*.68,h*.20);
      // 遮阳棚条纹
      ctx.fillStyle=base;for(let i=0;i<4;i++)ctx.fillRect(-w*.34+i*w*.17,sy-b.front*h*.16,w*.085,h*.08);
      ctx.fillStyle="rgba(44,58,78,.30)";for(let i=0;i<3;i++)ctx.fillRect(-w*.34+i*w*.24,sy-b.front*h*.04,Math.max(1.4,w*.14),Math.max(1.2,h*.10));
      if(w>=9){ctx.fillStyle="rgba(255,255,255,.85)";ctx.fillRect(-w*.22,sy-b.front*h*.26,Math.max(2.5,w*.30),Math.max(1.6,h*.13));ctx.fillStyle=base;ctx.fillRect(-w*.20,sy-b.front*h*.245,Math.max(1.5,w*.10),Math.max(1,h*.09));}
    }else{
      // 住宅：2–4 扇窗 + 门
      const n=b.kind==="slab"?(w>=18?5:w>=13?4:3):(w>=10?3:2),ww=Math.max(1.2,b.kind==="slab"?w*.075:w*.11),hh=Math.max(1.2,h*.13);
      ctx.fillStyle="rgba(44,58,78,.34)";
      for(let i=0;i<n;i++){const x=-w*.32+i*(w*.64/Math.max(1,n-1||1));ctx.fillRect(x,fy-(b.front>0?hh:0),ww,hh);}
      ctx.fillStyle="rgba(44,58,78,.46)";ctx.fillRect(w*.30,fy-(b.front>0?h*.10:0),Math.max(1.6,w*.10),Math.max(1.6,h*.12));
      if(km1){ctx.strokeStyle="rgba(255,255,255,.55)";ctx.lineWidth=.6;for(let i=0;i<n;i++){const x=-w*.32+i*(w*.64/Math.max(1,n-1||1));ctx.strokeRect(x,fy-(b.front>0?hh:0),ww,hh);}}
    }
    ctx.restore();
  }
  ctx.restore();
}
function drawEmojiTree(t,alpha,detail){
  const p=w2s(t.x,t.y);const R=detail?Math.max(3.4,Math.min(5.6,cam.scale*6.2)):Math.max(1.7,Math.min(2.8,cam.scale*6.2));
  ctx.save();ctx.globalAlpha=alpha*.42;ctx.fillStyle="rgba(40,56,46,.55)";ctx.beginPath();ctx.ellipse(p.x+R*.35,p.y+R*.72,R*.95,R*.52,0,0,Math.PI*2);ctx.fill();ctx.restore();
  ctx.save();ctx.globalAlpha=alpha;ctx.fillStyle=(t.seed&1)?"#7fae86":"#6f9a63";ctx.beginPath();ctx.arc(p.x,p.y,R,0,Math.PI*2);ctx.fill();
  ctx.fillStyle="rgba(255,255,255,.34)";ctx.beginPath();ctx.arc(p.x-R*.32,p.y-R*.34,R*.42,0,Math.PI*2);ctx.fill();ctx.restore();
}
function drawBusStop(st,alpha,detail){
  const p=w2s(st.x,st.y);const s=detail?11.5:7.6;
  ctx.save();ctx.translate(p.x,p.y);
  ctx.fillStyle="rgba(44,58,78,.30)";ctx.beginPath();ctx.roundRect(-s/2+.8,-s/2+1.2,s,s,Math.max(2,s*.24));ctx.fill();
  ctx.fillStyle="#4f7fb5";ctx.beginPath();ctx.roundRect(-s/2,-s/2,s,s,Math.max(2,s*.24));ctx.fill();
  ctx.strokeStyle="rgba(255,255,255,.72)";ctx.lineWidth=.9;ctx.stroke();
  const p2=makiPath("bus");if(p2){const k=s*.72/15;ctx.save();ctx.translate(-s*.36,-s*.36);ctx.scale(k,k);ctx.fillStyle="#fff";ctx.fill(p2);ctx.restore();}
  ctx.restore();
}
// FIX-LIFE P1（F-13）：背景肌理按全城建成度淡入（与 FIX-B 的 growthBuiltRatio 同源）。
// 旧版 5km 空地已画满浅色肌理，0–8 栋时看起来“楼满城”，与报告「建筑 N 栋」矛盾。
// 公式：factor = 0.35 + 0.65 * min(1, cov/0.5)；01（cov≈0.71）与静态夹具（!GROWTH）factor=1 不变；
// 新档/早期（0 栋）≈0.35，随长楼渐显。不影响 lowQ / zoom<0.2 的既有跳过路径。
function fabricBuildAlpha(){
  if(!GROWTH)return 1;
  let cov=null;try{cov=growthBuiltRatio();}catch(e){cov=null;}
  if(cov==null)return 0.35;
  return 0.35+0.65*Math.min(1,Math.max(0,cov)/0.5);
}
function drawFabric(){
  if(!FABRIC||lowQ||cam.scale<0.2)return;
  if(!BUILDINGS)return;
  const fb=fabricBuild();const alpha=Math.max(.82,Math.min(1,cam.scale/.32))*fabricBuildAlpha();
  const detail=cam.scale>=.42;const km1=cam.scale>=.70;
  if(APPLE){
    // v230：商业街区硬质铺装（大商业体/写字楼/广场的“底”）：整块铺浅冷灰石板+分缝，替代空蓝地；住宅/公园不铺；仅街区模式（01/旧画区保持原样）
    if(CONCEPT&&blockModeOn()){
      const comBoxes=new Map();
      for(const [k,v] of land){if(!v||(v.zoneType||v.use)!=="com")continue;const [i,j]=k.split(",").map(Number);let b=comBoxes.get(v.zoneId);if(!b){b=[i,j,i,j];comBoxes.set(v.zoneId,b);}if(i<b[0])b[0]=i;if(j<b[1])b[1]=j;if(i>b[2])b[2]=i;if(j>b[3])b[3]=j;}
      for(const b of comBoxes.values()){
        const x0=b[0]*LAND_CELL+5,y0=b[1]*LAND_CELL+5,x1=(b[2]+1)*LAND_CELL-5,y1=(b[3]+1)*LAND_CELL-5;
        const p0=w2s(x0,y0),p1=w2s(x1,y1),w=p1.x-p0.x,h=p1.y-p0.y;if(w<8||h<8)continue;
        ctx.save();ctx.globalAlpha=alpha*.84;ctx.fillStyle="#e6edf2";ctx.beginPath();ctx.roundRect(p0.x,p0.y,w,h,Math.min(6,cam.scale*6));ctx.fill();
        ctx.globalAlpha=alpha*.9;ctx.strokeStyle="rgba(255,255,255,.68)";ctx.lineWidth=Math.max(.6,Math.min(1.1,cam.scale*.8));ctx.stroke();
        if(cam.scale>=.42){ctx.globalAlpha=alpha*.34;ctx.strokeStyle="rgba(126,142,156,.58)";ctx.lineWidth=Math.max(.45,Math.min(.75,cam.scale*.55));const step=18*cam.scale;for(let x=p0.x+step;x<p1.x-4;x+=step){ctx.beginPath();ctx.moveTo(x,p0.y+3);ctx.lineTo(x,p1.y-3);ctx.stroke();}for(let y=p0.y+step;y<p1.y-4;y+=step){ctx.beginPath();ctx.moveTo(p0.x+3,y);ctx.lineTo(p1.x-3,y);ctx.stroke();}}
        ctx.restore();
      }
    }
    // v230：内部小路（住宅暖色步道/商业冷灰后勤道/公园蜿蜒小径；明显细于市政路、无中线）+ 广场/停车/公园场地/树 + 分类型背景肌理
    const laneStyle={res:{fill:"#fffdf7",edge:"rgba(132,98,62,.92)",line:"rgba(255,255,255,.85)"},com:{fill:"#f7f5ef",edge:"rgba(86,98,110,.92)",line:"rgba(255,255,255,.8)"},park:{fill:"#f8edd3",edge:"rgba(136,104,60,.88)",line:"rgba(255,255,255,.6)"}};
    for(const ln of (fb.lanes||[])){
      const st=laneStyle[ln.type]||laneStyle.res;
      const pts=ln.pts.map(q=>w2s(q.x,q.y));if(pts.length<2)continue;
      const baseM=Number(ln.w)||4.6;
      const wpx=Math.max(1.25,Math.min(8.2,cam.scale*baseM));
      const drawPath=()=>{ctx.beginPath();ctx.moveTo(pts[0].x,pts[0].y);for(let i=1;i<pts.length;i++){const p1=pts[i];if(i<pts.length-1){const p2=pts[i+1];const mx=(p1.x+p2.x)/2,my=(p1.y+p2.y)/2;ctx.quadraticCurveTo(p1.x,p1.y,mx,my);}else ctx.lineTo(p1.x,p1.y);}};
      ctx.save();ctx.globalAlpha=alpha*(cam.scale<.3?.72:.92);ctx.lineCap="round";ctx.lineJoin="round";
      drawPath();ctx.strokeStyle="rgba(70,78,84,.18)";ctx.lineWidth=wpx+2.6;ctx.stroke();
      drawPath();ctx.strokeStyle=st.edge;ctx.lineWidth=wpx+1.6;ctx.stroke();
      drawPath();ctx.strokeStyle=st.fill;ctx.lineWidth=wpx;ctx.stroke();
      if(cam.scale>=.55){
        drawPath();ctx.strokeStyle=st.line;ctx.lineWidth=Math.max(.6,wpx*.22);ctx.stroke();
        if(ln.type==="com"&&ln.kind!=="entry"){ctx.strokeStyle="rgba(255,255,255,.55)";ctx.lineWidth=Math.max(.6,Math.min(1,wpx*.14));ctx.setLineDash([2,7]);drawPath();ctx.stroke();ctx.setLineDash([]);}
      }
      if(ln.bulb&&ln.bx!==undefined){const bp=w2s(ln.bx,ln.by);ctx.beginPath();ctx.arc(bp.x,bp.y,Math.max(2.4,wpx*.78),0,Math.PI*2);ctx.fillStyle=st.fill;ctx.fill();ctx.strokeStyle=st.edge;ctx.lineWidth=1.1;ctx.stroke();}
      ctx.restore();
    }
    for(const pz of (fb.plazas||[]))drawPlaza(pz,alpha,detail);
    for(const f of (fb.fields||[]))if(f.type==="park")drawField(f,alpha,detail);
    for(const l of (fb.lots||[]))drawParking(l,alpha,detail);
    for(const t of (fb.trees||[]))drawEmojiTree(t,alpha,detail);
    for(const b of fb.infill){
      const r={x:b.x,y:b.y,w:b.w,h:b.h,ang:b.ang,cx:b.x,cy:b.y};
      const isCom=b.type==="com"||b.kind==="shop";
      ctx.save();ctx.globalAlpha=alpha*(CONCEPT?.11:.20);drawFootprintRounded({x:r.x+.9/cam.scale,y:r.y+1.3/cam.scale,w:r.w,h:r.h},cam.scale,1.2,"rgba(92,82,70,.55)",null,0);ctx.restore();
      ctx.globalAlpha=alpha;
      if(isCom){
        drawFootprintRounded(r,cam.scale,cam.scale>=.7?1.1:0.7,CONCEPT?"#eef3f8":"#e9eef4",CONCEPT?"rgba(86,110,132,.62)":"rgba(84,96,114,.38)",cam.scale<.1?.55:.8);
        if(cam.scale>=.42&&b.w*cam.scale>=7){
          const p=w2s(b.x,b.y);ctx.save();ctx.translate(p.x,p.y);ctx.rotate(b.ang);
          const w2=b.w*cam.scale,h2=b.h*cam.scale,front=b.front||-1;
          ctx.fillStyle="rgba(255,255,255,.74)";ctx.beginPath();ctx.roundRect(-w2*.34,-h2*.22,w2*.68,h2*.40,1);ctx.fill();
          ctx.fillStyle="rgba(110,128,142,.40)";ctx.beginPath();ctx.roundRect(w2*.10,-h2*.16,Math.max(1.8,w2*.12),Math.max(1.2,h2*.14),.6);ctx.fill();
          const col=["#c77f5e","#4f7f9e","#c9a35f","#7d9b7a"][b.seed%4];
          ctx.fillStyle=col;ctx.beginPath();ctx.roundRect(-w2*.40,-front*h2*.40-h2*.06,w2*.80,Math.max(1.8,h2*.12),.8);ctx.fill();
          ctx.fillStyle="rgba(255,255,255,.84)";for(let k=0;k<4;k++)ctx.fillRect(-w2*.34+k*w2*.17,-front*h2*.40-Math.max(.2,h2*.02),Math.max(1,w2*.07),Math.max(1,h2*.05));
          ctx.restore();
        }
      }else{
        drawFootprintRounded(r,cam.scale,cam.scale>=.7?1.2:0.7,CONCEPT?"#fcf7ef":APPLE_BUILD,CONCEPT?"rgba(146,126,100,.58)":"rgba(120,108,96,.38)",cam.scale<.1?.55:.8);
      }
    }
    ctx.globalAlpha=1;return;
  }
  // 内部道路（小区/街区环路+入口）：窄白路 + 细边，画在最底层
  for(const ln of (fb.lanes||[])){
    const pts=ln.pts.map(q=>w2s(q.x,q.y));if(pts.length<2)continue;
    const wpx=Math.max(1.8,Math.min(4.8,cam.scale*6.5)),cpx=wpx+2.2;
    ctx.save();ctx.globalAlpha=alpha;ctx.lineCap="round";ctx.lineJoin="round";
    ctx.strokeStyle="rgba(146,156,166,.55)";ctx.lineWidth=cpx;ctx.beginPath();pts.forEach((q,i)=>i?ctx.lineTo(q.x,q.y):ctx.moveTo(q.x,q.y));ctx.stroke();
    ctx.strokeStyle="#fffdf7";ctx.lineWidth=wpx;ctx.beginPath();pts.forEach((q,i)=>i?ctx.lineTo(q.x,q.y):ctx.moveTo(q.x,q.y));ctx.stroke();
    if(cam.scale>=.55){ctx.strokeStyle="rgba(190,196,204,.75)";ctx.lineWidth=Math.max(.7,wpx*.18);ctx.setLineDash([4,4]);ctx.beginPath();pts.forEach((q,i)=>i?ctx.lineTo(q.x,q.y):ctx.moveTo(q.x,q.y));ctx.stroke();ctx.setLineDash([]);}
    ctx.restore();
  }
  for(const f of fb.fields)drawField(f,alpha,detail);
  for(const l of fb.lots)drawParking(l,alpha,detail);
  for(const t of (fb.trees||[]))drawEmojiTree(t,alpha,detail);
  for(const b of fb.infill)drawFabricBuild(b,alpha,detail,km1);
  if(detail)for(const st of (fb.stops||[]))drawBusStop(st,alpha,detail);
}
// ===== B 关键美术（纯视觉叠加，不改 footprint/容量/ID/规则）：公共设施院区铺装 + 体育场跑道 =====
// 学校/医院：院区铺装 + 细虚线内院 + 操场跑道/红十字；体育场：名为体育场(等)的 POI 画椭圆跑道。
// 全部在建筑/道路之下绘制（被建筑、道路自然覆盖），不新增水陆冲突（临水自动收缩/跳过），仅 concept。
function drawParkDetail(){
  if(!CONCEPT||lowQ||cam.scale<0.42)return;
  const sc=cam.scale;
  for(const [k,v] of land){
    if(!v||(v.zoneType||v.use||v.type)!=="park")continue;
    const [i,j]=k.split(",").map(Number);
    const cx=(i+.5)*LAND_CELL,cy=(j+.5)*LAND_CELL;
    const p=w2s(cx,cy),half=LAND_CELL*sc*.5;
    if(p.x<-half-8||p.x>W+half+8||p.y<-half-8||p.y>H+half+8)continue;
    // 每格 6 棵确定性树 + 2 丛灌木；2km 更清晰，5km 不画
    const n=6;
    for(let t=0;t<n;t++){
      const h1=hash(i*37+t*11.3,j*53+t*7.7),h2=hash(i*19.1+t*3.3,j*29.7+t*5.9),h3=hash(i*7.7+t*13.1,j*17.3+t*2.3);
      const tx=p.x+(h1-.5)*half*1.45,ty=p.y+(h2-.5)*half*1.45;
      const r=(1.15+1.5*h3)*(sc>=.7?1.05:.85);
      ctx.save();
      ctx.fillStyle="rgba(96,110,86,.18)";ctx.beginPath();ctx.ellipse(tx+.7,ty+r*.75,r*1.05,r*.55,0,0,Math.PI*2);ctx.fill();
      ctx.fillStyle=sc>=.7?(t%3===0?"#8fa97e":t%3===1?"#9cb68a":"#a8c095"):"rgba(140,162,124,.85)";
      ctx.beginPath();ctx.arc(tx,ty,r,0,Math.PI*2);ctx.fill();
      if(sc>=.7){ctx.fillStyle="rgba(255,255,255,.22)";ctx.beginPath();ctx.arc(tx-r*.28,ty-r*.32,r*.42,0,Math.PI*2);ctx.fill();}
      ctx.restore();
    }
    // 一条很淡的园路（对角微弯）
    if(sc>=.6){
      ctx.save();ctx.strokeStyle="rgba(203,193,170,.55)";ctx.lineWidth=Math.max(1.1,sc*1.6);ctx.lineCap="round";
      ctx.beginPath();ctx.moveTo(p.x-half*.7,p.y+half*.42);ctx.quadraticCurveTo(p.x,p.y-half*.15,p.x+half*.7,p.y-half*.38);ctx.stroke();
      ctx.restore();
    }
  }
}
// ===== v220：校园操场/院区广场 + 小区边界/标签（gen4；01/旧档不画） =====
function drawCampusFields(list){
  if(!CONCEPT||CLEAN||POSTER||cam.scale<0.14)return;
  const sc=cam.scale;
  for(const b of list){
    const f=b.campusField;if(!f)continue;
    const p=w2s(f.x,f.y);if(p.x<-160||p.x>W+160||p.y<-140||p.y>H+140)continue;
    const w=f.w*sc,h=f.h*sc;if(w<8||h<6)continue;
    ctx.save();ctx.translate(p.x,p.y);ctx.rotate(f.ang||0);
    if(f.kind==="track"){
      ctx.beginPath();ctx.roundRect(-w/2,-h/2,w,h,Math.max(3,Math.min(9,w*.07)));
      ctx.fillStyle="rgba(247,243,232,.94)";ctx.fill();ctx.strokeStyle="rgba(150,142,126,.38)";ctx.lineWidth=1;ctx.stroke();
      const rx=w*.40,ry=h*.40;
      ctx.beginPath();ctx.ellipse(0,0,rx,ry,0,0,Math.PI*2);ctx.fillStyle="rgba(212,168,136,.58)";ctx.fill();ctx.strokeStyle="rgba(150,120,96,.46)";ctx.lineWidth=Math.max(1,Math.min(2.4,sc*2.4));ctx.stroke();
      ctx.beginPath();ctx.ellipse(0,0,rx*.60,ry*.58,0,0,Math.PI*2);ctx.fillStyle="rgba(190,207,170,.88)";ctx.fill();ctx.strokeStyle="rgba(140,160,120,.36)";ctx.lineWidth=.8;ctx.stroke();
      if(w>64){ctx.strokeStyle="rgba(255,255,255,.58)";ctx.lineWidth=.8;ctx.beginPath();ctx.moveTo(0,-ry*.58);ctx.lineTo(0,ry*.58);ctx.stroke();ctx.beginPath();ctx.arc(0,0,Math.max(1.5,ry*.14),0,Math.PI*2);ctx.stroke();}
    }else{
      ctx.beginPath();ctx.roundRect(-w/2,-h/2,w,h,Math.max(3,Math.min(9,w*.07)));
      ctx.fillStyle="rgba(248,244,235,.94)";ctx.fill();ctx.strokeStyle="rgba(150,142,126,.38)";ctx.lineWidth=1;ctx.stroke();
      ctx.strokeStyle="rgba(150,142,126,.40)";ctx.lineWidth=.9;ctx.beginPath();ctx.ellipse(0,0,w*.25,h*.27,0,0,Math.PI*2);ctx.stroke();
      const arm=Math.max(3,Math.min(7,Math.min(w,h)*.09)),th=Math.max(1.4,Math.min(3,arm*.44));ctx.fillStyle="rgba(180,90,86,.74)";ctx.fillRect(-arm,-th,arm*2,th*2);ctx.fillRect(-th,-arm,th*2,arm*2);
      // 停车位细线
      if(w>70){ctx.strokeStyle="rgba(150,142,126,.34)";ctx.lineWidth=.8;for(let k=-1;k<=1;k++){const yy=h*.32+k*h*.07;ctx.beginPath();ctx.moveTo(-w*.34,yy);ctx.lineTo(-w*.34+w*.16,yy);ctx.stroke();}}
    }
    ctx.restore();
  }
}
function resCommunityList(){
  if(buildingGen<4)return [];
  return [...communityMap().values()].sort((a,b)=>(zoneIdNum(a.id)-zoneIdNum(b.id))||(a.id<b.id?-1:1));
}
function drawCommunityBounds(){
  if(buildingGen<4||CLEAN||POSTER||cam.scale<0.26)return;
  const list=resCommunityList();if(!list.length)return;
  ctx.save();ctx.strokeStyle="rgba(176,122,86,.58)";ctx.lineWidth=cam.scale>=.7?1.35:1.0;ctx.setLineDash(cam.scale>=.7?[5,4]:[3,4]);
  for(const cm of list){
    const set=new Set(cm.cells);
    for(const k of cm.cells){
      const [i,j]=k.split(",").map(Number);const x0=i*LAND_CELL,y0=j*LAND_CELL,x1=x0+LAND_CELL,y1=y0+LAND_CELL;
      const edges=[];
      if(!set.has((i+1)+","+j))edges.push([x1,y0,x1,y1]);
      if(!set.has((i-1)+","+j))edges.push([x0,y0,x0,y1]);
      if(!set.has(i+","+(j+1)))edges.push([x0,y1,x1,y1]);
      if(!set.has(i+","+(j-1)))edges.push([x0,y0,x1,y0]);
      for(const [ax,ay,bx,by] of edges){
        const A=w2s(ax,ay),B=w2s(bx,by);
        if((A.x<-20&&B.x<-20)||(A.x>W+20&&B.x>W+20)||(A.y<-20&&B.y<-20)||(A.y>H+20&&B.y>H+20))continue;
        ctx.beginPath();ctx.moveTo(A.x,A.y);ctx.lineTo(B.x,B.y);ctx.stroke();
      }
    }
  }
  ctx.setLineDash([]);ctx.restore();
}
function drawBlockLabels(){
  if(!blockModeOn()||CLEAN||POSTER||cam.scale<0.28){window.__bcityBlockLabels={drawn:0,bodies:[]};return;}
  const bm=blockMap();if(bm.empty){window.__bcityBlockLabels={drawn:0,bodies:[]};return;}
  const prev=((window.__bcityLabels&&window.__bcityLabels.boxes)||[]).slice();
  try{for(const c of (window.__bcityCommunityLabels&&window.__bcityCommunityLabels.bodies)||[])prev.push({x:c.x-34,y:c.y-9,w:68,h:18});}catch(e){}
  const placed=[];const bodies=[];
  for(const b of bm.blocks){
    const comp=blockComposition(b);if(!comp.mix)continue;
    const p=w2s(b.cx,b.cy);if(p.x<50||p.x>W-50||p.y<70||p.y>H-40)continue;
    const txt="复合体 · 小区+商业"+(comp.park>0?"+公园":"");
    ctx.save();ctx.font="600 9.8px 'PingFang SC',system-ui,sans-serif";ctx.textAlign="center";ctx.textBaseline="middle";
    const tw=ctx.measureText(txt).width+18,th=18;
    let chosen=null;
    for(const [ox,oy] of [[0,-16],[0,18],[-36,0],[36,0],[0,-32],[0,34]]){
      const bx=p.x+ox,by=p.y+oy;
      if(bx-tw/2<12||bx+tw/2>W-12||by-th/2<62||by+th/2>H-36)continue;
      const hit=prev.some(r=>bx-tw/2<r.x+r.w+4&&bx+tw/2>r.x-4&&by-th/2<r.y+r.h+4&&by+th/2>r.y-4)||placed.some(r=>Math.abs(bx-r.x)<(tw/2+r.w/2+4)&&Math.abs(by-r.y)<(th/2+r.h/2+3));
      if(!hit){chosen={x:bx,y:by};break;}
    }
    if(chosen){
      const {x:bx,y:by}=chosen;
      ctx.beginPath();ctx.roundRect(bx-tw/2,by-th/2,tw,th,8);ctx.fillStyle="rgba(250,243,232,.97)";ctx.fill();ctx.strokeStyle="rgba(154,92,47,.55)";ctx.lineWidth=1;ctx.stroke();
      ctx.fillStyle="#6b4527";ctx.fillText(txt,bx,by+.5);
      placed.push({x:bx,y:by,w:tw,h:th});bodies.push({id:b.id,label:txt,x:Math.round(bx),y:Math.round(by)});
    }
    ctx.restore();
  }
  window.__bcityBlockLabels={drawn:placed.length,bodies};
}
function drawCommunityLabels(){
  if(buildingGen<4||CLEAN||POSTER||cam.scale<0.42)return;
  const list=resCommunityList();if(!list.length){window.__bcityCommunityLabels={drawn:0,bodies:[]};return;}
  const prev=(window.__bcityLabels&&window.__bcityLabels.boxes)||[];const placed=[];const bodies=[];
  for(const cm of list){
    const p=w2s(cm.x,cm.y);if(p.x<30||p.x>W-30||p.y<60||p.y>H-36)continue;
    const txt=cm.name+(cm.style?" · "+cm.style:"");
    ctx.save();ctx.font="9.5px 'PingFang SC',system-ui,sans-serif";ctx.textAlign="center";ctx.textBaseline="middle";
    const tw=ctx.measureText(txt).width+16,th=17;
    let chosen=null;
    for(const [ox,oy] of [[0,-12],[0,14],[-34,0],[34,0],[0,-28],[0,30],[0,42]]){
      const bx=p.x+ox,by=p.y+oy;
      if(bx-tw/2<12||bx+tw/2>W-12||by-th/2<56||by+th/2>H-34)continue;
      const hit=prev.some(r=>bx-tw/2<r.x+r.w+4&&bx+tw/2>r.x-4&&by-th/2<r.y+r.h+4&&by+th/2>r.y-4)||placed.some(r=>Math.abs(bx-r.x)<(tw/2+r.w/2+4)&&Math.abs(by-r.y)<(th/2+r.h/2+3));
      if(!hit){chosen={x:bx,y:by};break;}
    }
    if(chosen){
      const {x:bx,y:by}=chosen;
      ctx.beginPath();ctx.roundRect(bx-tw/2,by-th/2,tw,th,7);ctx.fillStyle="rgba(255,250,240,.96)";ctx.fill();ctx.strokeStyle="rgba(176,122,86,.55)";ctx.lineWidth=1;ctx.stroke();
      ctx.fillStyle="#5c4635";ctx.fillText(txt,bx,by+.5);
      placed.push({x:bx,y:by,w:tw,h:th});bodies.push({name:cm.name,style:cm.style,x:Math.round(bx),y:Math.round(by)});
    }
    ctx.restore();
  }
  window.__bcityCommunityLabels={drawn:placed.length,bodies};
}
function drawFacilityGrounds(){
  if(!CONCEPT||lowQ||cam.scale<0.14)return;
  const sc=cam.scale;
  for(const a of amenities){
    if(!a||(a.type!=="school"&&a.type!=="hospital"))continue;
    const p=w2s(a.x,a.y);
    if(p.x<-180||p.x>W+180||p.y<-160||p.y>H+160)continue;
    const ang=nearestRoadAngle(a.x,a.y)??0;
    const baseW=a.type==="school"?220:228,baseH=a.type==="school"?150:158; // v228：收进 240×240 校园地块内
    let k=0;
    for(const kk of [1,.82,.64]){
      const w=baseW*kk,h=baseH*kk,c=Math.cos(ang),s=Math.sin(ang);
      let wet=0;
      for(const [u,v] of [[0,0],[-.5,-.5],[.5,-.5],[.5,.5],[-.5,.5],[-.42,0],[.42,0],[0,-.42],[0,.42]]){
        if(waterAt(a.x+u*w*c-v*h*s,a.y+u*w*s+v*h*c))wet++;
      }
      if(wet===0){k=kk;break;}
      if(kk===.64&&wet<=1){k=kk;break;}
    }
    if(!k)continue;
    const Wp=baseW*k*sc,Hp=baseH*k*sc;
    ctx.save();
    ctx.translate(p.x,p.y);ctx.rotate(ang);
    // 院区铺装（极淡暖纸色 + 细边；不遮地形/水）
    ctx.beginPath();ctx.roundRect(-Wp/2,-Hp/2,Wp,Hp,Math.max(3,Math.min(9,Wp*.06)));
    ctx.fillStyle="rgba(248,244,235,.86)";ctx.fill();
    ctx.strokeStyle="rgba(150,142,126,.36)";ctx.lineWidth=1;ctx.stroke();
    // 内院轮廓（细虚线）
    ctx.setLineDash([Math.max(2,Math.min(5,sc*11)),Math.max(2,Math.min(5,sc*7))]);
    ctx.strokeStyle="rgba(150,142,126,.26)";ctx.lineWidth=.8;
    ctx.beginPath();ctx.roundRect(-Wp*.42,-Hp*.40,Wp*.84,Hp*.80,Math.max(2,Math.min(7,Wp*.05)));ctx.stroke();
    ctx.setLineDash([]);
    if(a.type==="school"){
      // 操场：椭圆跑道 + 内场草地（院区左侧）
      const rx=Math.max(7,Wp*.24),ry=Math.max(4.5,Hp*.29),cx=-Wp*.14,cy=0;
      ctx.beginPath();ctx.ellipse(cx,cy,rx,ry,0,0,Math.PI*2);
      ctx.fillStyle="rgba(228,216,190,.60)";ctx.fill();
      ctx.strokeStyle="rgba(160,140,100,.52)";ctx.lineWidth=Math.max(1.1,Math.min(2.4,sc*2.4));ctx.stroke();
      ctx.beginPath();ctx.ellipse(cx,cy,rx*.62,ry*.58,0,0,Math.PI*2);
      ctx.fillStyle="rgba(196,210,176,.72)";ctx.fill();
      ctx.strokeStyle="rgba(160,140,100,.32)";ctx.lineWidth=.7;ctx.stroke();
      // 院区右侧：教学楼院落轮廓（只细线，不画实心彩色块/不与真实建筑抢体量）
      if(Wp>42){
        ctx.strokeStyle="rgba(150,142,126,.46)";ctx.lineWidth=Math.max(.8,Math.min(1.3,sc*1.7));
        ctx.beginPath();ctx.roundRect(Wp*.14,-Hp*.28,Wp*.24,Hp*.20,Math.max(1,Math.min(3,Hp*.04)));ctx.stroke();
        ctx.beginPath();ctx.roundRect(Wp*.14,Hp*.08,Wp*.24,Hp*.20,Math.max(1,Math.min(3,Hp*.04)));ctx.stroke();
      }
    }else{
      // 医院：院区中部偏西的落客环道 + 红十字标识（避开东侧/南侧道路，不被路压）；左侧门诊楼院落细线
      const cx=-Wp*.06,cy=Hp*.06;
      ctx.strokeStyle="rgba(150,142,126,.34)";ctx.lineWidth=.8;
      ctx.beginPath();ctx.ellipse(cx,cy,Math.max(7,Wp*.11),Math.max(5.5,Hp*.13),0,0,Math.PI*2);ctx.stroke();
      const arm=Math.max(2.4,Math.min(6,Math.min(Wp,Hp)*.07)),th=Math.max(1.3,Math.min(3,arm*.44));
      ctx.fillStyle="rgba(180,90,86,.74)";
      ctx.fillRect(cx-arm,cy-th,arm*2,th*2);ctx.fillRect(cx-th,cy-arm,th*2,arm*2);
      // 院区左侧：门诊楼/病房楼院落轮廓（细线；不画实心彩色块）
      if(Wp>42){
        ctx.strokeStyle="rgba(150,142,126,.46)";ctx.lineWidth=Math.max(.8,Math.min(1.3,sc*1.7));
        ctx.beginPath();ctx.roundRect(-Wp*.40,-Hp*.24,Wp*.18,Hp*.48,Math.max(1,Math.min(3,Hp*.04)));ctx.stroke();
      }
    }
    ctx.restore();
  }
  // 体育场/运动场：POI 名称含 体育场/运动场/球场/体育中心/体育馆 → 公园底上画椭圆跑道+草地（只视觉层）
  const cpois=Array.isArray(window.__bcityPOIs)?window.__bcityPOIs:[];
  for(const q of cpois){
    if(!q||typeof q!=="object"||q.area)continue;
    if(!/体育场|运动场|球场|体育中心|体育馆/.test(String(q.name||"")))continue;
    const p=w2s(q.x,q.y);
    if(p.x<-160||p.x>W+160||p.y<-140||p.y>H+140)continue;
    const rx=150*sc,ry=88*sc;
    if(rx<12)continue;
    ctx.save();
    ctx.translate(p.x,p.y);
    ctx.beginPath();ctx.ellipse(0,0,rx,ry,0,0,Math.PI*2);
    ctx.fillStyle="rgba(232,221,198,.72)";ctx.fill();
    ctx.strokeStyle="rgba(170,152,116,.58)";ctx.lineWidth=Math.max(1.3,Math.min(3.2,sc*3.0));ctx.stroke();
    ctx.strokeStyle="rgba(170,152,116,.32)";ctx.lineWidth=.7;
    ctx.beginPath();ctx.ellipse(0,0,rx*.84,ry*.82,0,0,Math.PI*2);ctx.stroke();
    ctx.beginPath();ctx.ellipse(0,0,rx*.68,ry*.64,0,0,Math.PI*2);
    ctx.fillStyle="rgba(196,212,176,.86)";ctx.fill();
    ctx.strokeStyle="rgba(140,160,120,.42)";ctx.lineWidth=.8;ctx.stroke();
    if(cam.scale>=0.5){
      ctx.strokeStyle="rgba(255,255,255,.70)";ctx.lineWidth=.9;
      ctx.beginPath();ctx.moveTo(0,-ry*.64);ctx.lineTo(0,ry*.64);ctx.stroke();
      ctx.beginPath();ctx.ellipse(0,0,rx*.16,ry*.20,0,0,Math.PI*2);ctx.stroke();
    }
    ctx.restore();
  }
}
// v230：商业建筑 2D 识别——写字楼=冷蓝玻璃方塔（幕墙网格+核心筒+女儿墙）；大型商业体=大盒屋顶（天窗/中庭+主力店+卸货/入口雨棚+屋顶设备）；商铺=冷色低层+招牌带
function _localRectPx(r,dxf,dyf,wf,hf){const cc=Math.cos(r.ang),ss=Math.sin(r.ang);return {...r,cx:r.cx+(r.w*dxf)*cc-(r.h*dyf)*ss,cy:r.cy+(r.w*dxf)*ss+(r.h*dyf)*cc,w:r.w*wf,h:r.h*hf};}
function _conceptShadow(rs,alpha,k){
  ctx.save();ctx.globalAlpha=alpha*(0.10+0.12*k);ctx.fillStyle="rgba(72,88,108,.55)";
  const ox=(.8+1.4*k)/cam.scale,oy=(1.3+2.4*k)/cam.scale;
  for(const r of rs)drawFootprintRounded({...r,x:r.cx+ox,y:r.cy+oy,w:r.w,h:r.h},cam.scale,1.4,"rgba(72,88,108,.55)",null,0);
  ctx.restore();
}
function drawOfficeTowerConcept(b,alpha){
  const rs=fpRects(b.footprint);if(!rs.length)return;
  const lw=cam.scale<0.1?0.6:Math.max(.7,Math.min(1.2,cam.scale*1.8));
  const hM=Number(b.heightM)||68,tall=Math.max(0,Math.min(1,(hM-26)/70));
  _conceptShadow(rs,alpha,tall);
  const seed=bHash(String(b.id)+"|of");
  const glass=["#c3d9e9","#b7d1e4","#cfe1ef"][seed%3];
  for(let ri=0;ri<rs.length;ri++){
    const r=rs[ri],w=r.w*cam.scale,h=r.h*cam.scale;
    drawFootprintRounded(r,cam.scale,cam.scale>=.7?1.5:.9,ri?"#eaf2f8":"#f2f7fb","rgba(76,104,130,.74)",lw);
    if(w<5.5||h<5)continue;
    // 女儿墙白框 + 玻璃幕墙顶面
    drawFootprintRounded(_localRectPx(r,0,0,.86,.86),cam.scale,cam.scale>=.7?1.0:.7,"#e6f0f8","rgba(86,112,136,.64)",Math.max(.55,Math.min(.9,cam.scale*.9)));
    drawFootprintRounded(_localRectPx(r,0,0,.72,.72),cam.scale,cam.scale>=.7?.9:.6,glass,"rgba(76,104,130,.58)",Math.max(.5,Math.min(.8,cam.scale*.8)));
    if(cam.scale>=.42&&w>=9&&h>=8){
      const p=w2s(r.cx,r.cy);ctx.save();ctx.translate(p.x,p.y);ctx.rotate(r.ang);
      const gw=r.w*cam.scale*.72,gh=r.h*cam.scale*.72;
      // 幕墙分格
      ctx.strokeStyle="rgba(255,255,255,.74)";ctx.lineWidth=Math.max(.55,Math.min(.9,cam.scale*.7));
      const nv=Math.max(3,Math.min(6,Math.round(gw/3.8))),nh=Math.max(3,Math.min(5,Math.round(gh/3.8)));
      for(let k=1;k<nv;k++){const x=-gw/2+gw*k/nv;ctx.beginPath();ctx.moveTo(x,-gh/2);ctx.lineTo(x,gh/2);ctx.stroke();}
      for(let k=1;k<nh;k++){const y=-gh/2+gh*k/nh;ctx.beginPath();ctx.moveTo(-gw/2,y);ctx.lineTo(gw/2,y);ctx.stroke();}
      // 核心筒/屋顶机房
      const cw=Math.max(3.2,gw*.28),ch=Math.max(2.8,gh*.24);
      ctx.fillStyle="rgba(126,152,174,.88)";ctx.beginPath();ctx.roundRect(-cw/2,-ch/2,cw,ch,1);ctx.fill();
      ctx.strokeStyle="rgba(255,255,255,.62)";ctx.lineWidth=.65;ctx.stroke();
      ctx.fillStyle="rgba(86,112,136,.55)";ctx.beginPath();ctx.roundRect(-cw*.28,-ch*.26,cw*.56,ch*.52,.6);ctx.fill();
      // 角部设备/天线
      ctx.fillStyle="rgba(247,251,254,.95)";ctx.beginPath();ctx.roundRect(gw*.24,gh*.24,Math.max(2.2,gw*.12),Math.max(1.8,gh*.10),.8);ctx.fill();
      if(b.level>=3){ctx.fillStyle="rgba(236,244,250,.96)";ctx.beginPath();ctx.arc(-gw*.31,-gh*.31,Math.max(1.3,gw*.05),0,Math.PI*2);ctx.fill();ctx.strokeStyle="rgba(86,112,136,.55)";ctx.lineWidth=.6;ctx.stroke();}
      ctx.restore();
    }
  }
}
function drawMallConcept(b,alpha){
  const rs=fpRects(b.footprint);if(!rs.length)return;
  const complex=b.role==="complex";
  const lw=cam.scale<0.1?0.65:Math.max(.75,Math.min(1.35,cam.scale*2.0));
  const seed=bHash(String(b.id)+"|mall"),k=.35; // 低层大盒：影子短
  _conceptShadow(rs,alpha,k);
  let nr=null;try{nr=nearestRoadSeg(b.footprint.x,b.footprint.y,true);}catch(e){}
  for(let ri=0;ri<rs.length;ri++){
    const r=rs[ri],w=r.w*cam.scale,h=r.h*cam.scale;
    drawFootprintRounded(r,cam.scale,cam.scale>=.7?1.6:.9,ri?"#eef3f6":"#f7f9fa","rgba(92,108,120,.72)",lw);
    if(w<9||h<7)continue;
    // 屋面浅色底板
    drawFootprintRounded(_localRectPx(r,0,0,.90,.86),cam.scale,cam.scale>=.7?1.1:.7,"#e9eef2","rgba(104,120,134,.48)",Math.max(.55,Math.min(.9,cam.scale*.9)));
    const cc=Math.cos(r.ang),ss=Math.sin(r.ang),p=w2s(r.cx,r.cy);
    ctx.save();ctx.translate(p.x,p.y);ctx.rotate(r.ang);
    const W=r.w*cam.scale,H=r.h*cam.scale;
    // 天窗/中庭：沿长轴的大玻璃带（综合体双带+中庭圆）
    const longX=W>=H;
    const gcol=["#b9d5e7","#add0e4","#c6dcea"][seed%3];
    const bands=complex?2:1;
    for(let bi=0;bi<bands;bi++){
      const bw=(longX?W*.62:H*.56),bh=(longX?H*.20:H*.20);
      const off=(bi-(bands-1)/2)*(longX?H*.26:H*.26);
      ctx.save();ctx.translate(longX?0:off,longX?off:0);
      ctx.fillStyle="rgba(255,255,255,.92)";ctx.beginPath();ctx.roundRect(-bw/2-1.2,-bh/2-1.2,bw+2.4,bh+2.4,Math.min(3.5,bh*.34));ctx.fill();
      ctx.fillStyle=gcol;ctx.beginPath();ctx.roundRect(-bw/2,-bh/2,bw,bh,Math.min(3,bh*.30));ctx.fill();
      ctx.strokeStyle="rgba(255,255,255,.82)";ctx.lineWidth=Math.max(.55,Math.min(.9,cam.scale*.65));
      const n=Math.max(3,Math.min(9,Math.round((longX?bw:bh)/4.2)));
      for(let k=1;k<n;k++){const t=-1+2*k/n;if(longX){ctx.beginPath();ctx.moveTo(bw*t/2,-bh/2);ctx.lineTo(bw*t/2,bh/2);ctx.stroke();}else{ctx.beginPath();ctx.moveTo(-bw/2,bh*t/2);ctx.lineTo(bw/2,bh*t/2);ctx.stroke();}}
      ctx.strokeStyle="rgba(86,112,136,.40)";ctx.lineWidth=.6;ctx.beginPath();ctx.moveTo(longX?-bw/2:0,longX?0:-bh/2);ctx.lineTo(longX?bw/2:0,longX?0:bh/2);ctx.stroke();
      ctx.restore();
    }
    if(complex){ // 中庭圆顶 + 后部塔楼顶
      ctx.fillStyle="rgba(255,255,255,.94)";ctx.beginPath();ctx.arc(0,0,Math.min(W,H)*.135,0,Math.PI*2);ctx.fill();
      ctx.fillStyle="#9fc3da";ctx.beginPath();ctx.arc(0,0,Math.min(W,H)*.105,0,Math.PI*2);ctx.fill();
      ctx.strokeStyle="rgba(255,255,255,.8)";ctx.lineWidth=.7;ctx.beginPath();ctx.arc(0,0,Math.min(W,H)*.06,0,Math.PI*2);ctx.stroke();
    }
    // 主力店/锚点：一端暖色大盒
    const anchorCol=["#e9c6a4","#e4bfa0","#edcfb0"][seed%3];
    const aw=(longX?W*.19:H*.86),ah=(longX?H*.80:W*.18);
    if(longX){ctx.fillStyle=anchorCol;ctx.beginPath();ctx.roundRect(-W*.43,-ah/2,aw,ah,Math.min(4,ah*.22));ctx.fill();ctx.strokeStyle="rgba(150,116,86,.58)";ctx.lineWidth=.7;ctx.stroke();ctx.fillStyle="rgba(255,255,255,.65)";ctx.fillRect(-W*.40,-ah*.30,aw*.55,Math.max(1.5,ah*.14));}
    else{ctx.fillStyle=anchorCol;ctx.beginPath();ctx.roundRect(-aw/2,-H*.43,aw,ah,Math.min(4,aw*.22));ctx.fill();ctx.strokeStyle="rgba(150,116,86,.58)";ctx.lineWidth=.7;ctx.stroke();}
    // 屋顶设备 + 太阳能板
    ctx.fillStyle="rgba(146,160,172,.82)";for(let u=0;u<2;u++){const ux=(longX?W*.12:W*.30)*(u?1:-1),uy=(longX?H*.30:H*.10)*(u?1:-1);ctx.beginPath();ctx.roundRect(ux-2.2,uy-1.6,4.4,3.2,.8);ctx.fill();}
    if(cam.scale>=.42){
      ctx.fillStyle="rgba(96,128,158,.72)";const sw=Math.min(W*.22,14);
      for(let s=0;s<3;s++){ctx.fillRect((longX?W*.24:H*.28)-(s*sw*0.35), (longX?-H*.38:H*.24)+s*Math.max(2,H*.045), sw, Math.max(1.2,H*.022));}
      // 卸货区：后侧虚线带
      ctx.strokeStyle="rgba(92,108,120,.38)";ctx.setLineDash([3,3]);ctx.lineWidth=.7;ctx.strokeRect(-W*.40,(longX?-H*.46:H*.40),W*.80,Math.max(2.2,H*.06));ctx.setLineDash([]);
    }
    // 入口雨棚 + 招牌（朝最近路一侧）
    if(nr){
      const rp=nr.sg.a;const t=Math.max(0,Math.min(1,((r.cx-rp.x)*(nr.sg.b.x-rp.x)+(r.cy-rp.y)*(nr.sg.b.y-rp.y))/(Math.hypot(nr.sg.b.x-rp.x,nr.sg.b.y-rp.y)**2||1)));
      const nearX=nr.sg.a.x+(nr.sg.b.x-nr.sg.a.x)*t,nearY=nr.sg.a.y+(nr.sg.b.y-nr.sg.a.y)*t;
      const vx=nearX-r.cx,vy=nearY-r.cy;
      const lx=vx*cc+vy*ss,ly=-vx*ss+vy*cc;
      const sx=Math.abs(lx)/Math.max(1,r.w)>=Math.abs(ly)/Math.max(1,r.h)?Math.sign(lx)||1:0;
      const sy=sx?0:(Math.sign(ly)||1);
      const ew=longX?W*.34:H*.30,eh=longX?H*.16:W*.30;
      const ex=sx*(W/2-ew*.32),ey=sy*(H/2-eh*.32);
      ctx.fillStyle="rgba(255,255,255,.94)";ctx.beginPath();ctx.roundRect(ex-ew/2,ey-eh/2,ew,eh,Math.min(3,eh*.25));ctx.fill();
      ctx.strokeStyle="rgba(92,108,120,.55)";ctx.lineWidth=.7;ctx.stroke();
      // 招牌色块（青绿/珊瑚轮换）+ 白色字块
      ctx.fillStyle=(seed&1)?"#4f7f9e":"#c77f5e";const sw2=ew*.62,sh2=Math.max(2.4,eh*.34);
      ctx.beginPath();ctx.roundRect(ex-sw2/2,ey-sh2/2,sw2,sh2,1.2);ctx.fill();
      ctx.fillStyle="rgba(255,255,255,.85)";const nbar=3;for(let k=0;k<nbar;k++)ctx.fillRect(ex-sw2*.32+k*sw2*.24,ey-sh2*.22,sw2*.15,Math.max(1,sh2*.42));
    }
    ctx.restore();
    // 综合体：屋顶上露出玻璃塔楼顶（方形幕墙，和写字楼同语言）
    if(complex&&cam.scale>=.42&&w>=14&&h>=10){
      const ts=Math.min(11,Math.min(w,h)*.24);
      const tx=w*.24,ty=-h*.22;
      ctx.save();ctx.translate(p.x,p.y);ctx.rotate(r.ang);
      ctx.fillStyle="rgba(255,255,255,.96)";ctx.beginPath();ctx.roundRect(tx-ts/2-1.4,ty-ts/2-1.4,ts+2.8,ts+2.8,2);ctx.fill();
      ctx.fillStyle="#bfd6e7";ctx.beginPath();ctx.roundRect(tx-ts/2,ty-ts/2,ts,ts,1.4);ctx.fill();
      ctx.strokeStyle="rgba(255,255,255,.8)";ctx.lineWidth=.7;for(let k=1;k<3;k++){ctx.beginPath();ctx.moveTo(tx-ts/2+ts*k/3,ty-ts/2);ctx.lineTo(tx-ts/2+ts*k/3,ty+ts/2);ctx.stroke();ctx.beginPath();ctx.moveTo(tx-ts/2,ty-ts/2+ts*k/3);ctx.lineTo(tx+ts/2,ty-ts/2+ts*k/3);ctx.stroke();}
      ctx.fillStyle="rgba(126,152,174,.9)";ctx.beginPath();ctx.roundRect(tx-ts*.16,ty-ts*.14,ts*.32,ts*.28,.8);ctx.fill();
      ctx.restore();
    }
  }
}
function drawRetailConcept(b,alpha){
  const rs=fpRects(b.footprint);if(!rs.length)return;
  const lw=cam.scale<0.1?0.6:Math.max(.65,Math.min(1.05,cam.scale*1.5));
  _conceptShadow(rs,alpha,.25);
  let nr=null;try{nr=nearestRoadSeg(b.footprint.x,b.footprint.y,true);}catch(e){}
  const seed=bHash(String(b.id)+"|ret");
  for(let ri=0;ri<rs.length;ri++){
    const r=rs[ri],w=r.w*cam.scale,h=r.h*cam.scale;
    drawFootprintRounded(r,cam.scale,cam.scale>=.7?1.1:.7,ri?"#f2f6f9":"#f7fafb","rgba(92,108,120,.66)",lw);
    if(w<6||h<4.5)continue;
    const cc=Math.cos(r.ang),ss=Math.sin(r.ang);
    let sx=0,sy=0;
    if(nr){
      const ra=nr.sg.a,rb=nr.sg.b,t=Math.max(0,Math.min(1,((r.cx-ra.x)*(rb.x-ra.x)+(r.cy-ra.y)*(rb.y-ra.y))/((Math.hypot(rb.x-ra.x,rb.y-ra.y)**2)||1)));
      const vx=ra.x+(rb.x-ra.x)*t-r.cx,vy=ra.y+(rb.y-ra.y)*t-r.cy,lx=vx*cc+vy*ss,ly=-vx*ss+vy*cc;
      if(Math.abs(lx)/Math.max(1,r.w)>=Math.abs(ly)/Math.max(1,r.h))sx=Math.sign(lx)||1;else sy=Math.sign(ly)||1;
    }
    if(cam.scale>=.42&&w>=8&&h>=5){
      // 招牌带（沿街一侧）+ 玻璃店面线
      const col=["#c77f5e","#4f7f9e","#c9a35f","#7d9b7a"][seed%4];
      if(sx){const bw=Math.max(1.6,w*.06);ctx.fillStyle=col;ctx.beginPath();ctx.roundRect(sx>0?r.w*cam.scale/2-bw-2:-r.w*cam.scale/2+2,-r.h*cam.scale*.30,bw,r.h*cam.scale*.60,1);ctx.fill();}
      else{const bh=Math.max(1.6,h*.08);ctx.fillStyle=col;const p=w2s(r.cx,r.cy);ctx.save();ctx.translate(p.x,p.y);ctx.rotate(r.ang);ctx.beginPath();ctx.roundRect(-w*.30,sy>0?h/2-bh-2:-h/2+2,w*.60,bh,1);ctx.fill();ctx.restore();}
      if(cam.scale>=.7){
        const p=w2s(r.cx,r.cy);ctx.save();ctx.translate(p.x,p.y);ctx.rotate(r.ang);
        // 平屋顶设备 + 天窗
        ctx.fillStyle="rgba(232,238,242,.9)";ctx.beginPath();ctx.roundRect(-w*.22,-h*.24,w*.44,h*.40,1.2);ctx.fill();
        ctx.strokeStyle="rgba(120,136,148,.45)";ctx.lineWidth=.6;ctx.stroke();
        ctx.fillStyle="rgba(144,158,170,.7)";ctx.beginPath();ctx.roundRect(w*.14,-h*.20,Math.max(2,w*.12),Math.max(1.6,h*.16),.7);ctx.fill();
        ctx.restore();
      }
    }
  }
}
function drawBuildings(){
  if(!BUILDINGS||!buildingVisible||cam.scale<0.03)return;
  const list=getBuildings();if(!list.length)return;
  if(APPLE){
    // 苹果风：所有建筑统一浅色块（不按类型/不画屋顶窗）；用途靠区域底色
    // B（concept）：L3 商业/住宅塔楼加“顶面内缩 + 高层双阶退台 + 加长落影”（纯视觉叠加，不改 footprint/规则）
    const alpha=Math.max(.85,Math.min(1,cam.scale/.32));
    const lw=cam.scale<0.1?.6:Math.max(.7,Math.min(1.1,cam.scale*1.9));
    const conceptTower=CONCEPT&&cam.scale>=0.12;
    if(CONCEPT&&!CLEAN)drawCampusFields(list); // v220：校园操场/院区广场（在楼与留白之下）
    // v217：楼间留白（区色描边）——先铺一圈“地面色”，再画楼；挨得近的楼不再视觉上叠在一起（01 旧楼栋也受益）
    if(CONCEPT){
      const haloPx=cam.scale>=.7?1.9:cam.scale>=.42?1.55:1.0,hw=haloPx/cam.scale;
      for(const b of list){
        if(cam.scale<0.07&&b.type!=="school"&&b.type!=="hospital")continue;
        if(b.type==="park")continue;
        const fill=CONCEPT_ZONE_FILL[b.type]||"#f4eee2";
        ctx.save();ctx.globalAlpha=alpha*.96;ctx.fillStyle=fill;
        for(const r of fpRects(b.footprint))drawFootprintRounded({...r,w:r.w+hw*2,h:r.h+hw*2},cam.scale,cam.scale>=.7?2.0:1.3,fill,null,0);
        ctx.restore();
      }
    }
    for(const b of list){
      if(cam.scale<0.07&&b.type!=="school"&&b.type!=="hospital")continue;
      if(b.type==="park")continue;
      // v230：商业建筑按业态专门绘制（2D 可辨）：写字楼=玻璃方塔；商场/综合体=大盒屋顶；商铺=低层+招牌带
      if(CONCEPT&&b.type==="com"&&b.role==="office"){drawOfficeTowerConcept(b,alpha);continue;}
      if(CONCEPT&&b.type==="com"&&(b.role==="mall"||b.role==="complex")){drawMallConcept(b,alpha);continue;}
      if(CONCEPT&&b.type==="com"&&b.role==="retail"){drawRetailConcept(b,alpha);continue;}
      const rs=fpRects(b.footprint);
      const hM=b.heightM||(b.level>=3?60:b.level===2?24:10);
      const tall=conceptTower?Math.max(0,Math.min(1,(hM-26)/54)):0;
      const tower=conceptTower&&b.level>=3&&b.role!=="mall"&&b.role!=="retail"; // v220：商场/商铺按低层大盒画，不做塔楼退台
      const rfSeed=bHash(String(b.id)+"|roof"),rfMode=rfSeed%5,baseSeed=bHash(String(b.id)+"|base");
      const rowShape=!!(b.footprint&&b.footprint.shape==="row");
      const cb=CONCEPT?(CONCEPT_BUILD[b.type]||CONCEPT_BUILD.res):null;
      const baseFill=cb?(cb.bases?cb.bases[baseSeed%cb.bases.length]:cb.base):(CONCEPT?(tower?"#faf7f0":"#fdfbf6"):APPLE_BUILD);
      const lineCol=cb?cb.line:(CONCEPT?"rgba(138,128,110,.64)":"rgba(120,108,96,.42)");
      const roofCols=cb?(cb.roofs||[cb.roof]):null,roof2Cols=cb?(cb.roof2s||[cb.roof2]):null,accCols=cb?(cb.accents||[cb.accent]):null;
      // 落影略收短，避免相邻楼影子互相覆盖
      ctx.save();ctx.globalAlpha=alpha*(CONCEPT?.10:.22);ctx.fillStyle="rgba(92,82,70,.55)";
      for(const r of rs){const sh={x:r.x+.7/cam.scale,y:r.y+1.15/cam.scale,w:r.w,h:r.h};drawFootprintRounded(sh,cam.scale,1.4,"rgba(92,82,70,.55)",null,0);}
      ctx.restore();
      if(tower&&tall>0.12){
        const ox=(0.8+1.1*tall)/cam.scale,oy=(1.2+1.9*tall)/cam.scale;
        ctx.save();ctx.globalAlpha=alpha*(0.08+0.10*tall);ctx.fillStyle="rgba(92,82,70,.6)";
        for(const r of rs){const sh={x:r.x+ox,y:r.y+oy,w:r.w,h:r.h};drawFootprintRounded(sh,cam.scale,1.4,"rgba(92,82,70,.6)",null,0);}
        ctx.restore();
      }
      ctx.globalAlpha=alpha;
      for(let ri=0;ri<rs.length;ri++){
        const r=rs[ri];
        // v219：屋顶面板/设备按矩形自身朝向做局部偏移（旋转翼/弧形/折线楼也能对齐；未旋转矩形等价旧绘制）
        const rLocal=(dxf,dyf,wf,hf)=>{const cc=Math.cos(r.ang),ss=Math.sin(r.ang);return {...r,cx:r.cx+(r.w*dxf)*cc-(r.h*dyf)*ss,cy:r.cy+(r.w*dxf)*ss+(r.h*dyf)*cc,w:r.w*wf,h:r.h*hf};};
        const bcol=cb&&cb.bases&&rowShape?cb.bases[(baseSeed+ri)%cb.bases.length]:baseFill;
        drawFootprintRounded(r,cam.scale,cam.scale>=.7?1.4:0.8,bcol,lineCol,lw);
        // v217：住宅/商业/学校/医院——屋顶按楼随机：居中面板 / 双面板 / 偏移面板 / 屋顶花园 / 露台，配同系屋顶色+设备色；排屋每单元轮流换色
        if(cb&&!tower){
          const w=r.w*cam.scale,h=r.h*cam.scale;
          const big=cam.scale>=0.42&&w>=8&&h>=6;
          const rowMini=rowShape&&cam.scale>=0.42&&w>=3.2&&h>=4; // v219：排屋小单元也画屋顶（不再是一排白盒子）
          if(big||(w>=9&&h>=7)||rowMini){
            const rc=roofCols?roofCols[(rfSeed+ri)%roofCols.length]:cb.roof;
            const ac=accCols?accCols[(rfSeed+ri*2)%accCols.length]:cb.accent;
            const mode=rowShape?ri%3:rfMode;
            if(big&&mode===1&&w>=12&&h>=8){
              drawFootprintRounded(rLocal(-.19,-.04,.34,.52),cam.scale,0.5,rc,cb.line,Math.max(.5,Math.min(.85,cam.scale)));
              drawFootprintRounded(rLocal(.19,.02,.34,.52),cam.scale,0.5,rc,cb.line,Math.max(.5,Math.min(.85,cam.scale)));
              ctx.save();ctx.globalAlpha=alpha*.5;drawFootprintRounded(rLocal(0,-.22,.14,.14),cam.scale,0.5,ac,null,0);ctx.restore();
            }else if(big&&mode===2&&w>=10&&h>=7){
              drawFootprintRounded(rLocal(.07,-.06,.56,.46),cam.scale,0.55,rc,cb.line,Math.max(.5,Math.min(.85,cam.scale)));
              ctx.save();ctx.globalAlpha=alpha*.5;drawFootprintRounded(rLocal(-.24,.18,.14,.12),cam.scale,0.5,ac,null,0);ctx.restore();
            }else if(big&&mode===3&&w>=10&&h>=7){
              const green=b.type==="res";
              drawFootprintRounded(rLocal(0,0,.58,.48),cam.scale,0.55,green?"#e3ecd8":"#e9f0ea",cb.line,Math.max(.5,Math.min(.85,cam.scale)));
              ctx.save();ctx.globalAlpha=alpha*.65;const n=green?3:2;for(let k=0;k<n;k++)drawFootprintRounded(rLocal((k-(n-1)/2)*.14,k%2?.06:-.05,.12,.10),cam.scale,0.5,green?"#8fb18a":ac,null,0);ctx.restore();
            }else{
              drawFootprintRounded(rLocal(0,0,.62,.52),cam.scale,0.55,rc,cb.line,Math.max(.55,Math.min(.9,cam.scale)));
              ctx.save();ctx.globalAlpha=alpha*.55;drawFootprintRounded(rLocal(-.18,-.16,.20,.16),cam.scale,0.5,ac,null,0);ctx.restore();
            }
          }
        }
      }
      if(tower){
        const tRoof=roofCols?roofCols[rfSeed%roofCols.length]:(cb?cb.roof:"#fffefb");
        const tRoof2=roof2Cols?roof2Cols[(rfSeed>>1)%roof2Cols.length]:(cb?cb.roof2:"#fffefc");
        const tAcc=accCols?accCols[(rfSeed>>2)%accCols.length]:(cb?cb.accent:"#8a8a8a");
        for(const r of rs){
          const w=r.w*cam.scale,h=r.h*cam.scale;
          if(w<5||h<3.6)continue;
          const rLocal=(dxf,dyf,wf,hf)=>{const cc=Math.cos(r.ang),ss=Math.sin(r.ang);return {...r,cx:r.cx+(r.w*dxf)*cc-(r.h*dyf)*ss,cy:r.cy+(r.w*dxf)*ss+(r.h*dyf)*cc,w:r.w*wf,h:r.h*hf};};
          if(w>=8&&h>=6.5){
            drawFootprintRounded(rLocal(.02,.36,.88,.20),cam.scale,0.7,"rgba(150,142,126,.20)",null,0);
          }
          const inset1=b.type==="com"?0.24:0.21;
          drawFootprintRounded(rLocal(0,0,1-2*inset1,1-2*inset1),cam.scale,0.7,tRoof,cb?cb.line:"rgba(140,132,116,.52)",Math.max(.6,Math.min(1.05,cam.scale*1.4)));
          // 第二阶：2/3 塔楼保留退台（随机跳过，塔顶轮廓不再一模一样）
          if(cam.scale>=0.42&&w>=11&&h>=8&&!(rfMode===4&&b.level<3)){
            const inset2=b.type==="com"?0.36:0.34;
            drawFootprintRounded(rLocal(0,0,1-2*inset2,1-2*inset2),cam.scale,0.6,tRoof2,cb?cb.line:"rgba(140,132,116,.5)",Math.max(.55,Math.min(.95,cam.scale*1.15)));
          }
          // 塔顶设备/花园：位置随楼变化（四角轮换；mode3 为绿色屋顶）
          if(cb&&w>=9&&h>=8){
            const ax=[-.19,.17,-.18,.16][rfMode%4],ay=[-.17,-.16,.16,.15][rfMode%4];
            const green=rfMode===3;
            ctx.save();ctx.globalAlpha=alpha*.55;drawFootprintRounded(rLocal(ax,ay,.22,.18),cam.scale,0.5,green?"#8fb18a":tAcc,null,0);ctx.restore();
          }
        }
      }
    }
    ctx.globalAlpha=1;return;
  }
  const alpha=Math.max(.82,Math.min(1,cam.scale/.32));
  const detail=cam.scale>=.42; // 2km/1km
  const km1=cam.scale>=.70; // 1km 近景：屋顶线/翼缝/入口
  const lw=cam.scale<0.1?0.65:Math.max(.8,Math.min(1.25,cam.scale*2.2));
  for(const b of list){
    if(cam.scale<0.07&&b.type!=="school"&&b.type!=="hospital")continue;
    const pal=(MODERN&&MODERN_BUILD[b.type])||BUILD_COLORS[b.type]||BUILD_COLORS.res;
    const accent=MODERN?"#77879b":(BUILD_ACCENT[b.type]||BUILD_ACCENT.res);
    const fill=pal[Math.min(pal.length-1,Math.max(0,b.level-1))];
    // W3：曲线地标单独绘制；5km 用简单轮廓、2km 展开曲线
    if(b.landmark&&b.curve){
      if(detail){ctx.globalAlpha=Math.min(1,alpha*.9);for(const r of fpRects(b.footprint)){const pad={...r,w:r.w+2.4/cam.scale,h:r.h+2.4/cam.scale};drawFootprintRounded(pad,cam.scale,2.4,'rgba(90,75,55,.18)',null,0);}}
      drawLandmarkBuilding(b,detail,alpha);continue;
    }
    if(b.type==="park"){
      const prs=fpRects(b.footprint).map(r=>{const vs=(!detail&&!b.landmark)?1.35:1.02;return {...r,w:Math.max(r.w*vs,5/cam.scale),h:Math.max(r.h*vs,5/cam.scale)};});
      if(EMOJI){drawEmojiPark(b,prs,alpha,detail);continue;}
      ctx.globalAlpha=alpha;
      for(const r of prs)drawFootprintRounded(r,cam.scale,1.2,fill,null,0);
      continue;
    }
    // 2km 高层 foundation pad（只视觉，不改碰撞）
    if(detail&&b.level>=3){
      ctx.globalAlpha=Math.min(1,alpha*.9);
      for(const r of fpRects(b.footprint)){
        const pad={...r,w:r.w+2/cam.scale,h:r.h+2/cam.scale};
        drawFootprintRounded(pad,cam.scale,2.4,'rgba(90,75,55,.17)',null,0);
      }
    }
    ctx.globalAlpha=alpha;
    ctx.strokeStyle=MODERN?"rgba(66,80,96,.55)":"rgba(62,68,60,.50)";ctx.lineWidth=lw;
    // M3.6：建筑可见尺寸放大（只改绘制，不改规则 footprint）：5km ×1.45 且最小 6px；2km ×1.08；1km×1；地标不放大
    const visScale=(!detail&&!b.landmark)?1.45:(cam.scale<1.0?1.08:1);
    const visMin=(!detail&&!b.landmark)?6:(cam.scale<0.55?5:0);
    const visRects=fpRects(b.footprint).map(r=>{
      if(visScale===1&&!visMin)return r;
      return {...r,w:Math.max(r.w*visScale,visMin/cam.scale),h:Math.max(r.h*visScale,visMin/cam.scale)};
    });
    if(EMOJI){
      drawEmojiBuilding(b,visRects,alpha,detail,km1);
      continue;
    }
    if(b.type!=="park"){
      ctx.save();ctx.globalAlpha=alpha*(detail?.5:.34);
      const ax=detail?1.2:.9,ay=detail?1.8:1.4;
      for(const r of visRects){
        const sh={x:r.x+ax/cam.scale,y:r.y+ay/cam.scale,w:r.w,h:r.h};
        drawFootprintRounded(sh,cam.scale,detail?1.8:1.2,'rgba(74,62,44,.20)',null,0);
      }
      ctx.restore();
    }
    for(const r of visRects){
      drawFootprintRounded(r,cam.scale,detail?1.6:0.8,fill,MODERN?"rgba(66,80,96,.55)":"rgba(62,68,60,.50)",lw);
      if(detail)drawRoofDetail(r,b.level,accent,alpha,km1);
    }
  }
  ctx.globalAlpha=1;
}
let checksCache=null,checksCacheKey="";
function buildingChecks(){
  // v224（审查 Q13）：按当前状态缓存 + 重叠检查走空间哈希，避免每次悬停/移动做 O(B²) 全量。
  const list=getBuildings();
  const ckKey=[landRevision,roadRevision,terrainVer||0,centerRev||0,buildingCacheKey||"",list.length,list[0]?.id||"",list[list.length-1]?.id||"",explicitCenters.length,GROWTH&&growthState?(growthState.activeIds?growthState.activeIds.size:0):0,blockCache?(blockCache.rev||0):0].join("|");
  if(checksCache&&checksCacheKey===ckKey)return checksCache;
  const checks={outsideZone:[],road:[],terrain:[],overlap:[],publicMix:[],frontage:[],perCell:[],centerCap:[],landmark:[],scale:[]},cellCount=new Map();
  // v227（用户反馈“建筑重叠没改完”）：重叠检查改用 fpBounds（含旋转/异形/多矩形）空间网格；
  // 旧版用 f.w/f.h 做键，斜向长条楼（如 40×120 旋转 45°）会漏检。
  const ovGrid=new Map();
  for(const b of list){
    const v=land.get(b.cell);
    if(!v||v.zoneId!==b.zoneId||v.zoneType!==b.type)checks.outsideZone.push(b.id);
    if(!footprintInZone(b.footprint,b.zoneId))checks.outsideZone.push(b.id);
    if(!footprintTerrainOk(b.footprint))checks.terrain.push(b.id);
    if(roadClearanceOf(b.footprint,true)<18)checks.road.push(b.id);
    if(footprintOverlapGrid(b.footprint,ovGrid,1.5))checks.overlap.push(b.id);
    if((b.type==="school"&&v.zoneType!=="school")||(b.type==="hospital"&&v.zoneType!=="hospital"))checks.publicMix.push(b.id);
    const hit=nearestRoadSeg(b.footprint.x,b.footprint.y,true);
    if((!hit||hit.d>150)&&!blockAccessAt(b.footprint.x,b.footprint.y))checks.frontage.push(b.id);
    if(b.level>centerHeightCap(b.footprint.x,b.footprint.y))checks.centerCap.push(b.id);
    const ck=Math.floor(b.footprint.x/LAND_CELL)+","+Math.floor(b.footprint.y/LAND_CELL);
    const n=(cellCount.get(ck)||0)+1;cellCount.set(ck,n);if(n>4)checks.perCell.push(b.id);
    if(b.landmark&&(!LANDMARK_FORMS.includes(String(b.curve||""))||b.level<2))checks.landmark.push(b.id);
    if(!buildingScaleOk(b.footprint,b.level,!!b.landmark))checks.scale.push(b.id);
    if(b.heightM&&b.widthM&&b.heightM/b.widthM>(b.landmark?7.01:8.01))checks.scale.push(b.id);
    placedGridAdd(ovGrid,b.footprint);
  }
  const landmarkCount=list.filter(b=>b.landmark).length;
  if(landmarkCount>3)checks.landmark.push("count:"+landmarkCount);
  const ok=!checks.outsideZone.length&&!checks.road.length&&!checks.terrain.length&&!checks.overlap.length&&!checks.publicMix.length&&!checks.frontage.length&&!checks.perCell.length&&!checks.centerCap.length&&!checks.landmark.length&&!checks.scale.length;
  checksCache={ok,checks,stats:buildingStats()};checksCacheKey=ckKey;
  return checksCache;
}
// E18：候选格建筑可行性（只读；与 C15 生成规则同一组检查）
function buildingProbeAtCell(k){
  const v=land.get(k);
  if(!v||!v.zoneId)return {ok:false,reason:"区外：先整地或修一条接上的路"};
  const type=v.zoneType||v.use;
  if(!BUILD_CAP[type])return {ok:false,reason:"该区类型不生成建筑",type};
  const existing=getBuildings().find(b=>b.cell===k);
  if(existing)return {ok:true,existing:true,reason:"已有建筑",type,level:existing.level};
  const level=Math.max(1,Math.min(3,+(v.density||v.level||1)));
  const b=cellBounds(k),near=nearestRoadSeg(b.cx,b.cy,true);
  if((!near||near.d>150)&&!blockAccessAt(b.cx,b.cy))return {ok:false,reason:"房子要沿路",type,level};
  const target=BUILD_AREA[type]||1200;
  let reason="这里太挤：房子放不下";
  for(const shrink of [1,.85,.7,.55,.42]){
    const tpl=buildingTemplate(type,level,target*shrink);
    for(const off of [[0,0],[-32,-28],[32,-28],[-32,28],[32,28],[0,-32],[0,32],[-32,0],[32,0]]){
      const fp={shape:tpl.shape,ang:0,x:b.cx+off[0],y:b.cy+off[1],w:tpl.w,h:tpl.h,rects:tpl.rects.map(r=>({...r}))};
      if(!footprintInsideCell(fp,k))continue;
      if(!footprintTerrainOk(fp)){reason="水/陡坡：地形不可建";continue;}
      if(!footprintRoadOk(fp)){reason="房子离路太近/太远";continue;}
      if(footprintOverlap(fp,getBuildings())){reason="已有建筑占位";continue;}
      return {ok:true,reason:"可长建筑",type,level};
    }
  }
  return {ok:false,reason,type,level};
}
window.__bcityCommunities={list:()=>resCommunityList(),labels:()=>window.__bcityCommunityLabels||{drawn:0,bodies:[]}};
window.__bcityBuildings={all:()=>getBuildings(),stats:buildingStats,gen:()=>buildingGen,probeCell:buildingProbeAtCell,overlapScan:(gap=1.5)=>{const arr=getBuildings(),pairs=[];for(let i=0;i<arr.length;i++)for(let j=i+1;j<arr.length;j++)if(footprintOverlap(arr[i].footprint,[arr[j]],gap))pairs.push([arr[i].id,arr[j].id]);return{pairs,gap,n:arr.length};},checks:()=>buildingChecks(),cacheStats:()=>({zones:zoneBuildCache.size,buildings:[...zoneBuildCache.values()].reduce((a,e)=>a+e.list.length,0)}),clearZoneCache:()=>{if(!DBG_API)return false;zoneBuildCache.clear();return true;},rebuild:()=>{if(!DBG_API)return null;buildingCacheKey="";growthState=null;growthLocked=false;buildingStatsCache=null;requestRender();return buildingStats();},checks:buildingChecks,fabricAlpha:()=>fabricBuildAlpha(),bench:(n=3)=>{getBuildings();const t0=performance.now();for(let i=0;i<n;i++)render();return +((performance.now()-t0)/n).toFixed(2);},growth:{enabled:()=>GROWTH,mode:()=>GROWTH_MODE,picker:()=>(growthPickerIsLocal()?"local":"sim"),state:()=>growthState?{key:growthState.key,seed:growthState.seed,mode:growthState.mode,tick:growthState.tick,active:growthState.active.length,candidates:growthState.candidates.length,lastPicked:growthState.lastPicked.slice(),activeIds:[...growthState.activeIds],blocked:growthState.blockedIds?growthState.blockedIds.size:0,reconcile:growthState.reconcile||null,restored:!!growthState.restored,locked:growthLocked,pickedTotal:growthPickedTotal,picker:growthPickerIsLocal()?"local":"sim",wave:growthWave,nextWaveTick:growthNextWaveTick,waveAdded:growthWavesAdded,waveMax:GROWTH_WAVE_MAX,waveInterval:GROWTH_WAVE_INTERVAL,waveLog:growthWaveLog.slice(),capacity:growthWaveCapacity(),baseFull:growthState.baseFullCapacity||0,target:Math.round(Number(growthState.targetCapacity)||0),targetFactor:growthState.targetFactor||1}:null,grow:(tick)=>DBG_API?growthTick(tick):null,diag:()=>{if(!growthState)return null;const all=growthState.candidates||[];const by={};for(const z of new Set(all.map(b=>b.zoneId||'?'))){const l=all.filter(b=>b.zoneId===z);by[z]={type:l[0]&&l[0].type,cand:l.length,active:growthState.active.filter(b=>b.zoneId===z).length,valid:l.filter(b=>growthCandidateValidCached(b)).length,inView:l.filter(growthInView).length};}const ac={};for(const b of growthState.active)ac[b.cell]=(ac[b.cell]||0)+1;return {tick:growthState.tick,active:growthState.active.length,candidates:all.length,valid:all.filter(b=>growthCandidateValidCached(b)).length,inView:all.filter(growthInView).length,placeable:(growthPlacementInfo()||{}).placeable||0,blocked:growthState.blockedIds?growthState.blockedIds.size:0,byZone:by,activeCells:ac};},reset:()=>{if(!DBG_API)return null;growthState=null;growthLocked=false;growthPickedTotal=0;buildingCacheKey="";buildingStatsCache=null;updateGrowthTag();requestRender();return buildingStats();}}};
// A5-M2：建筑层独立开关（只影响绘制，不影响 building 数据/生长）
{
  const bar=document.getElementById("bldgBar"),btn=document.getElementById("bldgToggle");
  if(bar&&!BUILDINGS)bar.style.display="none";
  if(btn&&BUILDINGS){
    const sync=()=>{btn.classList.toggle("on",buildingVisible);btn.textContent=buildingVisible?"显示":"隐藏";btn.setAttribute("aria-pressed",buildingVisible?"true":"false");};
    sync();
    btn.onclick=()=>{buildingVisible=!buildingVisible;sync();requestRender();};
  }
}
window.__bcityCenters={all:()=>centersAll().map(c=>({...c})),stats:centerStats,rankAt:centerRankAt,capAt:centerHeightCap,roles:()=>Object.fromEntries(Object.entries(CENTER_ROLES).map(([k,v])=>[k,{...v}]))};
if(qs.has("centers"))Object.assign(window.__bcityCenters,{
  setExplicit:(o={})=>{
    const role=CENTER_ROLES[o.role]?o.role:"civic";
    const c=normalizeCenter({id:o.id||"main",x:+o.x||SEED.x,y:+o.y||SEED.y,rank:4,role,radius:CENTER_MAIN_RADIUS,explicit:true,source:o.source||"player",name:o.name||"主中心"});
    explicitCenters=[c];centerRev++;centerCacheKey="";growthState=null;growthLocked=false;buildingCacheKey="";buildingStatsCache=null;
    saveWorld();requestRender();return {...c};
  },
  clear:()=>{explicitCenters=[];centerRev++;centerCacheKey="";growthState=null;growthLocked=false;buildingCacheKey="";buildingStatsCache=null;saveWorld();requestRender();return true;},
  view:(x,y,s)=>{cam.x=x;cam.y=y;if(s)cam.scale=s;requestRender();}
});
if(qs.has("buildings"))window.__bcityBuildings.test={
  seedZone(cells,type,density,zid,variant){
    if(!BUILD_CAP[type])return false;
    for(const k of cells){const [i,j]=k.split(",").map(Number);const x=(i+.5)*LAND_CELL,y=(j+.5)*LAND_CELL;land.set(k,{type,use:type,level:density,density,depth:Math.max(1,Math.min(3,density)),zoneId:zid,zoneType:type,variant:variant||undefined,color:ZONE_FILL[type],population:0,jobs:0,service:{school:0,hospital:0},landValue:50,terrain:null});}
    if(/^z\d+$/.test(String(zid)))zoneSeq=Math.max(zoneSeq,zoneIdNum(zid));
    invalidateZones();buildingCacheKey="";requestRender();return true;
  },
  // W1 测试夹具：非 DEMO 模式下起一条路/摆相机（?buildings=1 时可用，不进存档之外的状态）
  seedRoad(pts,level){const r={pts:pts.map(p=>({x:p[0],y:p[1]})),level:level||"street",br:pts.slice(1).map(()=>false)};roads.push(r);invalidateRoads();requestRender();return roads.length-1;},
  clearRoads(){roads.length=0;invalidateRoads();requestRender();},
  view(x,y,s){cam.x=x;cam.y=y;if(s)cam.scale=s;requestRender();},
  // W1 测试：走与 paintZone 相同的 applyZonePaint（同用途重叠 depth+1）
  paintZoneForTest(cells,type,density){
    const valid=cells.map(k=>{const [i,j]=k.split(",").map(Number);return {k,cx:(i+.5)*LAND_CELL,cy:(j+.5)*LAND_CELL};});
    const zid=applyZonePaint(valid,type,Math.max(1,Math.min(3,density||1)));
    invalidateZones();buildingCacheKey="";buildingStatsCache=null;requestRender();return zid;
  },
  depthAt(k){const v=land.get(k);return v?{zoneId:v.zoneId||null,type:v.zoneType||v.use||null,density:+(v.density||v.level||1),depth:zoneDepthOf(v)}:null;},
  depthStats(){const by={};for(const [k,v] of land){if(!v||!v.zoneId)continue;const z=v.zoneId;const o=by[z]||(by[z]={zoneId:z,type:v.zoneType||v.use,cells:0,depths:[0,0,0]});o.cells++;o.depths[zoneDepthOf(v)-1]++;}for(const o of Object.values(by)){o.depth=+(o.depths.reduce((a,n,i)=>a+n*(i+1),0)/Math.max(1,o.cells)).toFixed(2);}return by;},
  seed(v){buildingSeedOverride=Math.max(0,Math.floor(Number(v)||0));buildingCacheKey="";growthState=null;growthLocked=false;buildingStatsCache=null;requestRender();return buildingSeedValue();},
  seedValue:()=>buildingSeedValue(),
  clear(){for(const [k,v] of [...land])if(v&&v.zoneId)land.delete(k);invalidateZones();buildingCacheKey="";requestRender();},
  all:()=>getBuildings().map(b=>({...b,footprint:{...b.footprint,rects:b.footprint.rects.map(r=>({...r}))}})),
  probeAt(x,y,type="res"){const tpl=buildingTemplate(type,1,1200);const fp={shape:tpl.shape,ang:0,x,y,w:tpl.w,h:tpl.h,rects:tpl.rects.map(r=>({...r}))};const t=terrainAt(x,y);return {terrainOk:!!t&&t.elev!==null&&t.buildable&&!waterAt(x,y),roadClearance:+roadClearanceOf(fp).toFixed(1),roadOk:roadClearanceOf(fp)>=18,frontage:!!nearestRoadSeg(x,y,true)};}
};
// =====================================================================================
// E21 区界 B：合并同向边 + 7px 圆角 + 不跨水/路（只改视觉外轮廓；不动 zone mask / 规则）
// 流程：视野区格 → 收外轮廓边 → 同向边并 runs（消 120m 台阶）→ 按水/路采样裁剪（被切
//       断时按可见片区出线）→ 端点连链 → 屏幕空间 arcTo 圆角。
// 结果按 (landRevision, roadRevision, 水域版本, 视野格范围, 缩放) 缓存；平移/缩放/编辑失效。
// =====================================================================================
const ZONE_OUTLINE_STEP=Math.max(15,LAND_CELL*0.125); // 水/路裁剪采样间距（m）
const ZONE_OUTLINE_MAX_CELLS=9000;                    // 性能保险：视野区格上限

function zoneOutlineRange(){
  const m=2,cell=LAND_CELL;
  const hw=W/2/cam.scale,hh=H/2/cam.scale;
  return {i0:Math.floor((cam.x-hw)/cell)-m,i1:Math.floor((cam.x+hw)/cell)+m,
          j0:Math.floor((cam.y-hh)/cell)-m,j1:Math.floor((cam.y+hh)/cell)+m};
}
function zoneOutlineZK(v){return v?(v.zoneId||("u:"+(v.zoneType||v.use||v.type||"res"))):null;}
function zoneOutlineCellKey(x,y){return Math.round(x*2)/2+","+Math.round(y*2)/2;}

// 道路可见走廊（世界米）：当前缩放下最宽等级的路面+casing，再留 1.5px 屏幕余量 → 界不压路
function zoneOutlineRoadHalfWorld(){
  let px=0;
  for(const lvl of ["express","avenue","street","lane"])px=Math.max(px,(roadWidthPx(lvl,cam.scale)+roadCasePx(lvl,cam.scale))/2);
  return (px+1.5)/cam.scale;
}
function zoneOutlineRoadBlocked(x,y,halfW){
  const hit=nearestRoadSegGrid(x,y,false,halfW);
  if(!hit)return false;
  const w=(roadWidthPx(hit.sg.level,cam.scale)+roadCasePx(hit.sg.level,cam.scale))/2;
  return hit.d*cam.scale<=w+1.5;
}

function zoneOutlineAddEdge(maps,style,axis,fixed,from){
  const m=maps[style][axis==="v"?0:1];
  let set=m.get(fixed);
  if(!set){set=new Set();m.set(fixed,set);}
  set.add(from);
}

// 端点连链：只沿“度=2”的端点继续，缺口/分支处收口 → 每个可见片区一条折线
function zoneOutlineChain(subs){
  if(!subs.length)return [];
  const ends=new Map();
  for(let i=0;i<subs.length;i++){
    const s=subs[i],k1=zoneOutlineCellKey(s.x1,s.y1),k2=zoneOutlineCellKey(s.x2,s.y2);
    let a=ends.get(k1);if(!a){a=[];ends.set(k1,a);}a.push({i,end:1});
    let b=ends.get(k2);if(!b){b=[];ends.set(k2,b);}b.push({i,end:2});
  }
  const used=new Uint8Array(subs.length),chains=[];
  const other=(s,end)=>end===1?{x:s.x2,y:s.y2}:{x:s.x1,y:s.y1};
  function walk(fromKey){
    const pts=[];
    for(let guard=0;guard<subs.length+2;guard++){
      const list=ends.get(fromKey)||[];
      if(list.length!==2)break;       // 缺口端点/分支：收口
      let nxt=null;
      for(const o of list)if(!used[o.i]){nxt=o;break;}
      if(!nxt)break;
      used[nxt.i]=1;
      const p=other(subs[nxt.i],nxt.end);
      pts.push(p);fromKey=zoneOutlineCellKey(p.x,p.y);
    }
    return pts;
  }
  for(let i=0;i<subs.length;i++){
    if(used[i])continue;
    used[i]=1;
    const s=subs[i],k1=zoneOutlineCellKey(s.x1,s.y1),k2=zoneOutlineCellKey(s.x2,s.y2);
    const fwd=walk(k2),bwd=walk(k1);
    const chain=[];
    for(let k=bwd.length-1;k>=0;k--)chain.push(bwd[k]);
    chain.push({x:s.x1,y:s.y1},{x:s.x2,y:s.y2});
    for(const p of fwd)chain.push(p);
    chains.push(chain);
  }
  return chains;
}

// M3.1：已建成区 = 建筑外轮廓凸包 + 30m 外扩 + Chaikin 圆角（贴合建筑，不按 120m 方格）
let zoneShapeCache=null,zoneShapeKey="";
function zoneShapeChaikin(pts,iters){let p=pts;for(let it=0;it<iters;it++){const n=p.length,out=[];for(let i=0;i<n;i++){const a=p[i],b=p[(i+1)%n];out.push({x:a.x*.75+b.x*.25,y:a.y*.75+b.y*.25});out.push({x:a.x*.25+b.x*.75,y:a.y*.25+b.y*.75});}p=out;}return p;}
function zoneShapeHull(pts){
  if(pts.length<3)return pts;
  const a=pts.slice().sort((p,q)=>p.x-q.x||p.y-q.y),lo=[],hi=[];
  for(const p of a){while(lo.length>=2&&((lo[lo.length-1].x-lo[lo.length-2].x)*(p.y-lo[lo.length-2].y)-(lo[lo.length-1].y-lo[lo.length-2].y)*(p.x-lo[lo.length-2].x))<=0)lo.pop();lo.push(p);}
  for(let i=a.length-1;i>=0;i--){const p=a[i];while(hi.length>=2&&((hi[hi.length-1].x-hi[hi.length-2].x)*(p.y-hi[hi.length-2].y)-(hi[hi.length-1].y-hi[hi.length-2].y)*(p.x-hi[hi.length-2].x))<=0)hi.pop();hi.push(p);}
  lo.pop();hi.pop();return lo.concat(hi);
}
function zoneShapeData(){
  const list=getBuildings();
  const key=[buildingCacheKey||"",landRevision,list.length,list[0]?.id||"",list[list.length-1]?.id||"",GROWTH&&growthState?growthState.tick:0].join("|");
  if(zoneShapeCache&&zoneShapeKey===key)return zoneShapeCache;
  const groups=new Map(),types=new Map(),margin=30;
  for(const b of list){
    if(!b||!b.zoneId)continue;
    let g=groups.get(b.zoneId);if(!g){g=[];groups.set(b.zoneId,g);}
    if(!types.has(b.zoneId))types.set(b.zoneId,b.type||"res");
    for(const r of fpRects(b.footprint)){
      const x0=r.x-margin,x1=r.x+r.w+margin,y0=r.y-margin,y1=r.y+r.h+margin;
      g.push({x:x0,y:y0},{x:x1,y:y0},{x:x1,y:y1},{x:x0,y:y1});
    }
  }
  // 空区（已画区但未长建筑）：用区格四角外扩 26m + 圆角平滑，给一个柔和临时片区，不再画 120m 方格
  const empty=new Map();
  for(const [k,v] of land){
    if(!v||!v.zoneId)continue;
    const t=v.zoneType||v.use;if(t!=="res"&&t!=="com"&&t!=="park"&&t!=="school"&&t!=="hospital")continue;
    let g=empty.get(v.zoneId);if(!g){g=[];empty.set(v.zoneId,g);}
    const [i,j]=k.split(",").map(Number),x0=i*LAND_CELL,y0=j*LAND_CELL,x1=x0+LAND_CELL,y1=y0+LAND_CELL,m=26;
    g.push({x:x0-m,y:y0-m},{x:x1+m,y:y0-m},{x:x1+m,y:y1+m},{x:x0-m,y:y1+m});
    if(!types.has(v.zoneId))types.set(v.zoneId,t);
  }
  const shapes=[],built=new Set();
  for(const [zid,pts] of groups){
    if(pts.length<8)continue;
    let h=zoneShapeHull(pts);if(h.length<3)continue;
    h=zoneShapeChaikin(h,2);
    shapes.push({zid,type:types.get(zid)||"res",pts:h,built:true});
    built.add(zid);
  }
  for(const [zid,pts] of empty){
    if(built.has(zid)||pts.length<8)continue;
    let h=zoneShapeHull(pts);if(h.length<3)continue;
    h=zoneShapeChaikin(h,2);
    shapes.push({zid,type:types.get(zid)||"res",pts:h,built:false});
  }
  zoneShapeCache={shapes,built,key};zoneShapeKey=key;
  return zoneShapeCache;
}
function zoneOutlineBuild(zr){
  const stats={cells:0,edges:0,runs:0,subruns:0,chains:0,corners:0,cornersRounded:0,maxRunCells:0,
    clipped:{water:0,road:0},clippedRuns:{water:0,road:0},samples:0};
  const maps=[[new Map(),new Map()],[new Map(),new Map()]]; // [style][axis: 0=v 1=h]
  const conn=new Map();
  for(const z of zoneStats().zones)conn.set(z.id,!!z.connected);
  const built=zoneShapeData().built;
  for(let j=zr.j0;j<=zr.j1;j++)for(let i=zr.i0;i<=zr.i1;i++){
    const v=land.get(i+","+j);if(!v)continue;
    if(v.zoneId&&(ZONE_ORGANIC||built.has(v.zoneId)))continue; // 有机模式全部走 shape；旧模式已建成区也走 shape
    const k=zoneOutlineZK(v);if(k===null)continue;
    stats.cells++;
    const style=(v.zoneId&&!conn.get(v.zoneId))?1:0; // 1=未接路虚线
    const l=land.get((i-1)+","+j),r=land.get((i+1)+","+j),t=land.get(i+","+(j-1)),b=land.get(i+","+(j+1));
    if(!l||zoneOutlineZK(l)!==k){stats.edges++;zoneOutlineAddEdge(maps,style,"v",i,j);}
    if(!r||zoneOutlineZK(r)!==k){stats.edges++;zoneOutlineAddEdge(maps,style,"v",i+1,j);}
    if(!t||zoneOutlineZK(t)!==k){stats.edges++;zoneOutlineAddEdge(maps,style,"h",j,i);}
    if(!b||zoneOutlineZK(b)!==k){stats.edges++;zoneOutlineAddEdge(maps,style,"h",j+1,i);}
  }
  const roadHalf=zoneOutlineRoadHalfWorld();
  const subAll=[[],[]];
  const runToSubs=(style,run)=>{
    stats.runs++;
    if(run.cells>stats.maxRunCells)stats.maxRunCells=run.cells;
    const len=run.b-run.a,n=Math.max(1,Math.ceil(len/ZONE_OUTLINE_STEP));
    const blocked=new Array(n+1);
    let water=false,road=false;
    for(let k=0;k<=n;k++){
      const t=run.a+len*k/n;
      const x=run.axis==="v"?run.fixed*LAND_CELL:t;
      const y=run.axis==="v"?t:run.fixed*LAND_CELL;
      stats.samples++;
      const w=!!(waterMask&&waterAt(x,y));
      const rd=zoneOutlineRoadBlocked(x,y,roadHalf);
      blocked[k]=w||rd;
      if(w){stats.clipped.water++;water=true;}
      if(rd){stats.clipped.road++;road=true;}
    }
    if(water)stats.clippedRuns.water++;
    if(road)stats.clippedRuns.road++;
    let start=-1;
    const pushSub=(s,e)=>{
      const a=run.a+len*s/n,b=run.a+len*e/n;
      if(b-a<0.5)return;
      subAll[style].push(run.axis==="v"
        ?{axis:"v",x1:run.fixed*LAND_CELL,y1:a,x2:run.fixed*LAND_CELL,y2:b}
        :{axis:"h",x1:a,y1:run.fixed*LAND_CELL,x2:b,y2:run.fixed*LAND_CELL});
    };
    for(let k=0;k<=n;k++){
      if(!blocked[k]){if(start<0)start=k;continue;}
      if(start>=0){pushSub(start,k-1);start=-1;}
    }
    if(start>=0)pushSub(start,n);
  };
  for(let style=0;style<2;style++)for(let axis=0;axis<2;axis++){
    const m=maps[style][axis];
    for(const [fixed,set] of m){
      const arr=[...set].sort((a,b)=>a-b);
      let s=arr[0],p=arr[0];
      for(let k=1;k<arr.length;k++){
        if(arr[k]===p+1){p=arr[k];continue;}
        runToSubs(style,{axis:axis===0?"v":"h",fixed,a:s*LAND_CELL,b:(p+1)*LAND_CELL,cells:p-s+1});
        s=p=arr[k];
      }
      runToSubs(style,{axis:axis===0?"v":"h",fixed,a:s*LAND_CELL,b:(p+1)*LAND_CELL,cells:p-s+1});
    }
  }
  const chains=[[],[]];
  let sig=2166136261>>>0;
  const feed=(str)=>{for(let i=0;i<str.length;i++){sig^=str.charCodeAt(i);sig=Math.imul(sig,16777619)>>>0;}};
  for(let style=0;style<2;style++){
    const subs=subAll[style];
    stats.subruns+=subs.length;
    for(const s of subs)feed(`${Math.round(s.x1)},${Math.round(s.y1)},${Math.round(s.x2)},${Math.round(s.y2)};`);
    const ch=zoneOutlineChain(subs);
    stats.chains+=ch.length;
    for(const chain of ch){
      for(let k=1;k<chain.length-1;k++){
        const a=chain[k-1],b=chain[k],c=chain[k+1];
        const v1x=b.x-a.x,v1y=b.y-a.y,v2x=c.x-b.x,v2y=c.y-b.y;
        if(Math.abs(v1x*v2x+v1y*v2y)<0.01&&(v1x||v1y)&&(v2x||v2y)){stats.corners++;stats.cornersRounded++;}
      }
      chains[style].push(chain);
    }
  }
  return {key:"",chains,subs:subAll[0].concat(subAll[1]),stats,signature:("0000000"+sig.toString(16)).slice(-8),
          ms:{build:0,draw:0,total:0},frames:0};
}

function zoneOutlineStroke(chains){
  for(const ch of chains){
    if(ch.length<2)continue;
    const p0=w2s(ch[0].x,ch[0].y);
    let px=p0.x,py=p0.y;
    ctx.moveTo(px,py);
    for(let i=1;i<ch.length;i++){
      const p=w2s(ch[i].x,ch[i].y);
      if(i<ch.length-1){
        const n=w2s(ch[i+1].x,ch[i+1].y);
        const l1=Math.hypot(p.x-px,p.y-py),l2=Math.hypot(n.x-p.x,n.y-p.y);
        const cross=Math.abs((p.x-px)*(n.y-p.y)-(p.y-py)*(n.x-p.x));
        const rr=Math.min(ZONE_OUTLINE_R,l1*0.5,l2*0.5);
        if(cross>0.01&&rr>0.5){ctx.arcTo(p.x,p.y,n.x,n.y,rr);px=p.x;py=p.y;continue;}
      }
      ctx.lineTo(p.x,p.y);px=p.x;py=p.y;
    }
  }
}

function drawZoneOutline(){
  if(!zoneOutlineEnabled)return;
  const zr=zoneOutlineRange();
  const key=[landRevision,roadRevision,zoneOutlineWaterRev,zr.i0,zr.i1,zr.j0,zr.j1,+cam.scale.toFixed(4),zoneShapeKey].join("|");
  if(!zoneOutlineCache||zoneOutlineCache.key!==key){
    const tb=performance.now();
    zoneOutlineCache=zoneOutlineBuild(zr);
    zoneOutlineCache.key=key;
    zoneOutlineCache.ms.build=performance.now()-tb;
  }
  const cache=zoneOutlineCache;
  const td=performance.now();
  ctx.save();ctx.lineCap="round";ctx.lineJoin="round";
  if(cam.scale>=0.15){
    ctx.lineWidth=ZONE_OUTLINE_HALO;
    ctx.strokeStyle=`rgba(56,68,56,${ZONE_OUTLINE_HALO_ALPHA})`;
    ctx.setLineDash([]);ctx.beginPath();zoneOutlineStroke(cache.chains[0]);ctx.stroke();
  }
  ctx.lineWidth=1;
  ctx.strokeStyle=`rgba(56,68,56,${ZONE_OUTLINE_ALPHA.solid})`;ctx.setLineDash([]);
  ctx.beginPath();zoneOutlineStroke(cache.chains[0]);ctx.stroke();
  ctx.strokeStyle=`rgba(56,68,56,${ZONE_OUTLINE_ALPHA.dashed})`;ctx.setLineDash([6,5]);
  ctx.beginPath();zoneOutlineStroke(cache.chains[1]);ctx.stroke();
  ctx.setLineDash([]);ctx.restore();
  cache.ms.draw=performance.now()-td;
  cache.ms.total=cache.ms.build+cache.ms.draw;
  cache.frames++;
}

// 证据/QA：已绘片段采样自检 + 指定点附近的断开缺口
function zoneOutlineVerify(){
  if(!zoneOutlineCache)return {samples:0,waterHits:0,roadHits:0};
  const roadHalf=zoneOutlineRoadHalfWorld();
  let samples=0,waterHits=0,roadHits=0;
  for(const s of zoneOutlineCache.subs){
    const len=Math.hypot(s.x2-s.x1,s.y2-s.y1),n=Math.max(1,Math.ceil(len/ZONE_OUTLINE_STEP));
    for(let k=0;k<=n;k++){
      const t=k/n,x=s.x1+(s.x2-s.x1)*t,y=s.y1+(s.y2-s.y1)*t;
      samples++;
      if(waterMask&&waterAt(x,y))waterHits++;
      if(zoneOutlineRoadBlocked(x,y,roadHalf))roadHits++;
    }
  }
  return {samples,waterHits,roadHits};
}
function zoneOutlineProbeGap(p){
  if(!zoneOutlineCache)return null;
  const r=p.r||160,spans=[];
  for(const s of zoneOutlineCache.subs){
    if(Math.abs(s.x1-p.x)>2)continue;
    const a=Math.min(s.y1,s.y2),b=Math.max(s.y1,s.y2);
    if(b<p.y-r||a>p.y+r)continue;
    spans.push([a,b]);
  }
  spans.sort((a,b)=>a[0]-b[0]);
  let prev=p.y-r;
  for(const [a,b] of spans){
    if(a>prev&&p.y>prev-0.5&&p.y<a+0.5)
      return {gap:+(a-prev).toFixed(1),above:+(p.y-prev).toFixed(1),below:+(a-p.y).toFixed(1),from:+prev.toFixed(1),to:+a.toFixed(1)};
    prev=Math.max(prev,b);
  }
  return null;
}
const zoneOutlineStats=()=>zoneOutlineCache
  ?{...zoneOutlineCache.stats,ms:{...zoneOutlineCache.ms},frames:zoneOutlineCache.frames,enabled:zoneOutlineEnabled}
  :{built:false,enabled:zoneOutlineEnabled};
window.__bcityZoneOutline={
  stats:zoneOutlineStats,
  radius:()=>ZONE_OUTLINE_R,
  alpha:()=>({...ZONE_OUTLINE_ALPHA,halo:ZONE_OUTLINE_HALO_ALPHA}),
  enabled:()=>zoneOutlineEnabled,
  setEnabled(v){zoneOutlineEnabled=!!v;requestRender();return zoneOutlineEnabled;},
  signature:()=>zoneOutlineCache?zoneOutlineCache.signature:null,
  verify:zoneOutlineVerify,
  probeGap:zoneOutlineProbeGap,
  rebuild(){zoneOutlineCache=null;requestRender();}
};

window.__bcityBlocks={
  mode:()=>zoneMode,
  blocks:()=>{const bm=blockMap();return bm.blocks.map(b=>{const c=blockComposition(b);return{id:b.id,cx:Math.round(b.cx),cy:Math.round(b.cy),areaM2:b.areaM2,cells:b.cells.slice(),connected:b.connected,label:c.label,mix:c.mix,res:c.res,com:c.com,park:c.park,comms:c.comms,buildable:c.buildable,hasBuildings:c.hasBuildings};});},
  at:(x,y)=>{const b=blockAtPoint(x,y);if(!b)return null;const c=blockComposition(b);return{id:b.id,label:c.label,areaM2:b.areaM2,connected:b.connected,cells:b.cells.length,buildable:c.buildable,designated:c.designated,mix:c.mix,res:c.res,com:c.com,park:c.park,comms:c.comms,hasBuildings:c.hasBuildings};},
  invalidate:()=>{invalidateBlocks();requestRender();},
};
if(TRACE_ALLOWED)window.__bcityTrace={enabled:()=>traceOn,set(v){traceOn=!!v;if(traceOn)initTrace();requestRender();return traceOn;},toggle(){return this.set(!traceOn);}}; // v223（Q35）：正式版默认不注册；仅 ?debug=1 / ?trace=1
function drawTraceUnderlay(){
  if(!traceOn)return;
  if(!traceImg){initTrace();return;}
  if(!traceReady)return;
  // 临摹底图：yichang=2000×2000 方图 5km 对齐 (980,-220)；concept=1600×900 宽图 5km×2.8125km 对齐 TRACE_CX/CY
  if(traceMode()==="concept"){
    const CX=+qs.get("tracecx")||700, CY=+qs.get("tracecy")||-700;
    const hw=2500, hh=2812.5/2;
    const p=w2s(CX-hw,CY-hh), wpx=5000*cam.scale, hpx=2812.5*cam.scale;
    ctx.save();ctx.globalAlpha=.55;ctx.imageSmoothingEnabled=true;
    ctx.drawImage(traceImg,0,0,1600,900,p.x,p.y,wpx,hpx);
    ctx.globalAlpha=1;ctx.restore();return;
  }
  const TRACE_CX=980,TRACE_CY=-220;const size=5000*cam.scale;
  const p=w2s(TRACE_CX-2500,TRACE_CY-2500);
  ctx.save();ctx.globalAlpha=.55;ctx.imageSmoothingEnabled=true;
  ctx.drawImage(traceImg,0,0,2000,2000,p.x,p.y,size,size);
  ctx.globalAlpha=1;ctx.restore();
}
// E13：路名/区名/POI 标签（5km 大道/中心/片区；2km 加主街；1km 更细；低清不画；贪心避让）
const LABEL_POOLS={
  expressEW:["沿江快速路","东山快速路","江湾快速路"],expressNS:["西陵快速路","云集快速路","发展快速路"],
  avenueEW:["沿江大道","东山大道","夷陵大道","发展大道","江湾大道"],avenueNS:["西陵大道","胜利大道","云集大道","解放大道","港窑大道"],
  streetEW:["一马路","二马路","三马路","四马路","五马路","六马路","七马路","八马路"],streetNS:["江湾一街","江湾二街","江湾三街","江湾四街","东山一街","东山二街"],
  res:["江北居住区","东山居住区","江湾居住区","西陵居住区","伍家居住区"],com:["江湾商业区","东山商务区","西陵商务区","解放路商圈"],
  park:["滨江公园","东山公园","江湾公园","西陵公园"],school:["江汇实验小学","江汇中学","东山学校"],hospital:["江汇医院","市中心医院"]
};
function labelHash(x,y,k){let h=Math.imul((x|0)+1013,374761393)^Math.imul((y|0)+7919,668265263)^Math.imul(k|0,2246822519);h=Math.imul(h^(h>>>13),1274126177);return (h^(h>>>16))>>>0;}
function labelPick(arr,seed,used){if(!arr||!arr.length)return "";for(let i=0;i<arr.length;i++){const n=arr[(seed+i)%arr.length];if(!used.has(n)){used.add(n);return n;}}return arr[seed%arr.length];}
// FIX-LIFE P1（F-21）：自动命名去重——池子里名字都被占用时不再回落到同名，而是按出现次序加 二/三/四…
// （同一城多所学校/医院不再重名；已有自定义名不受影响，命名面板自定义仍优先。）
const LABEL_SUFFIX=["二","三","四","五","六","七","八","九","十"];
function uniqueLabelPick(arr,seed,used){
  if(!arr||!arr.length)return "";
  for(let i=0;i<arr.length;i++){const n=arr[(seed+i)%arr.length];if(!used.has(n)){used.add(n);return n;}}
  const base=arr[seed%arr.length];
  for(const sfx of LABEL_SUFFIX){const n=base+sfx;if(!used.has(n)){used.add(n);return n;}}
  let k=11;while(used.has(base+k))k++;const n=base+k;used.add(n);return n;
}
// 设施显示名（自动命名稳定且同类不重名）：按 amenities 顺序/位置哈希取池名；池耗尽后加 二/三…；
// 自定义名（a.name）优先并占用名额，自动名避开同名。渲染/年表/QA 共用。
function amenityAutoNameMap(){
  const used={school:new Set(),hospital:new Set(),park:new Set()};
  for(const a of amenities){if(a&&a.name&&used[a.type])used[a.type].add(a.name);}
  const out=new Map(),ord={school:0,hospital:0,park:0};
  for(const a of amenities){
    if(!a)continue;
    if(a.name){out.set(a,a.name);continue;}
    if(!used[a.type])continue;
    const pool=a.type==="school"?LABEL_POOLS.school:a.type==="hospital"?LABEL_POOLS.hospital:LABEL_POOLS.park;
    const k=++ord[a.type];
    out.set(a,uniqueLabelPick(pool,labelHash(a.x,a.y,k),used[a.type]));
  }
  return out;
}
function amenityDisplayName(a){if(!a)return "";if(a.name)return a.name;try{return amenityAutoNameMap().get(a)||"";}catch(e){return "";}}
function labelPathMid(r){const p=r.pts;let total=0;for(let i=1;i<p.length;i++)total+=Math.hypot(p[i].x-p[i-1].x,p[i].y-p[i-1].y);let target=total*.5,acc=0;for(let i=1;i<p.length;i++){const d=Math.hypot(p[i].x-p[i-1].x,p[i].y-p[i-1].y);if(acc+d>=target){const t=d?((target-acc)/d):0;return {x:p[i-1].x+(p[i].x-p[i-1].x)*t,y:p[i-1].y+(p[i].y-p[i-1].y)*t,len:total};}acc+=d;}return {x:p[0].x,y:p[0].y,len:total};}
function labelPathAt(r,t){const p=r.pts;let total=0;for(let i=1;i<p.length;i++)total+=Math.hypot(p[i].x-p[i-1].x,p[i].y-p[i-1].y);let target=total*t,acc=0;for(let i=1;i<p.length;i++){const d=Math.hypot(p[i].x-p[i-1].x,p[i].y-p[i-1].y);if(acc+d>=target){const k=d?((target-acc)/d):0;return {x:p[i-1].x+(p[i].x-p[i-1].x)*k,y:p[i-1].y+(p[i].y-p[i-1].y)*k,len:total};}acc+=d;}return {x:p[0].x,y:p[0].y,len:total};}
function labelInView(x,y,pad=80){const p=w2s(x,y);return p.x>pad&&p.x<W-pad&&p.y>pad&&p.y<H-pad?p:null;}
// ================= M3.3 城市名片（CSLModernMap 参考：标题/统计/环形图/图例；canvas 内绘制，可导出 PNG） =================
function cardData(){
  let res=0,com=0,park=0;
  for(const v of land.values()){const use=v.use||v.type;if(use==="res")res++;else if(use==="com")com++;else if(use==="park")park++;}
  // 与 HUD 同源口径（容量×入住率；估算=已建楼栋占比）
  const ps=populationStats();
  const pop=ps.population,jobs=ps.jobs;
  const rs=roadStats(),ms=metroStats(),bst=buildingStats(),zs=zoneStats(),cst=centerStats(),ug=ugbStats();
  const schools=amenities.filter(a=>a.type==="school").length,hospitals=amenities.filter(a=>a.type==="hospital").length;
  const tier=cityTier({prepKm2:prepAreaKm2(),roadKm:rs.km,levels:rs.levels,regional:rs.regional,resKm2:res*.0144,comKm2:com*.0144,parkKm2:park*.0144,schools,hospitals,metroLines:ms.lines,metroKm:ms.km,centers:comClusters()});
  return {pop,jobs,pr:prepAreaKm2(),roadKm:rs.km,bld:bst,zs,ug,schools,hospitals,metroLines:ms.lines,metroKm:ms.km,tier,centers:cst,timeText:time.disabled?"":("第 "+timeYear()+" 年 · "+timeMonth()+" 月"),title:PRESETS[preset]||"江汇 · 山城"};
}
function drawCityCard(){
  if(!CARD)return;
  const d=cardData();const W0=W,H0=H;
  const x=W0-372,y=74,w=340,h=Math.min(H0-110,690);
  ctx.save();
  // 面板
  ctx.shadowColor="rgba(30,40,28,.18)";ctx.shadowBlur=26;ctx.shadowOffsetY=8;
  ctx.fillStyle="rgba(252,250,242,.95)";ctx.beginPath();ctx.roundRect(x,y,w,h,16);ctx.fill();
  ctx.shadowColor="transparent";ctx.strokeStyle="rgba(70,90,70,.16)";ctx.lineWidth=1;ctx.stroke();
  // 顶部品牌
  const pad=22;let yy=y+30;
  ctx.textAlign="left";ctx.textBaseline="alphabetic";
  ctx.fillStyle="#5d6b5e";ctx.font="600 9px 'PingFang SC',sans-serif";ctx.fillText("BCITY  ·  城 市 名 片",x+pad,yy);
  yy+=26;ctx.fillStyle="#1f3a2b";ctx.font="700 23px 'PingFang SC',sans-serif";ctx.fillText(d.title,x+pad,yy);
  yy+=19;ctx.fillStyle="#7a8578";ctx.font="10px 'PingFang SC',sans-serif";ctx.fillText((d.tier?d.tier.name+" · ":"")+"江汇 5 km"+(d.timeText?" · "+d.timeText:""),x+pad,yy);
  yy+=14;ctx.strokeStyle="rgba(70,90,70,.16)";ctx.beginPath();ctx.moveTo(x+pad,yy);ctx.lineTo(x+w-pad,yy);ctx.stroke();
  // 统计（2 列 × 3 行）
  yy+=20;
  const items=[["人口",d.pop.toLocaleString()],["就业",d.jobs.toLocaleString()],["建筑",d.bld.count+" 栋"],["道路",d.roadKm.toFixed(1)+" km"],["片区",d.zs.count+" 片"],["设施","校 "+d.bld.byType.school+" · 医 "+d.bld.byType.hospital+" · 铁 "+d.metroLines]];
  const colW=(w-pad*2)/2;
  for(let i=0;i<items.length;i++){
    const cx=x+pad+(i%2)*colW,cy=yy+Math.floor(i/2)*54;
    ctx.fillStyle="#8a9488";ctx.font="9px 'PingFang SC',sans-serif";ctx.fillText(items[i][0],cx,cy);
    const vlen=String(items[i][1]).length;const fs=vlen>12?13:vlen>9?15:19;
    ctx.fillStyle="#22382c";ctx.font="600 "+fs+"px 'PingFang SC',sans-serif";ctx.fillText(items[i][1],cx,cy+24);
  }
  yy+=3*54+6;
  ctx.strokeStyle="rgba(70,90,70,.13)";ctx.beginPath();ctx.moveTo(x+pad,yy);ctx.lineTo(x+w-pad,yy);ctx.stroke();
  // 环形图：建筑类型
  yy+=22;
  const types=[["res","居住","#7fae86"],["com","商业","#d99a78"],["school","学校","#d6b56a"],["hospital","医院","#c98a8a"],["park","公园","#9dbf7f"]];
  const total=Math.max(1,d.bld.count);let a0=-Math.PI/2;
  const cx0=x+pad+58,cy0=yy+58,rr=44;
  for(const [k,lab,col] of types){
    const v=d.bld.byType[k]||0;if(!v)continue;const a1=a0+Math.PI*2*v/total;
    ctx.beginPath();ctx.moveTo(cx0,cy0);ctx.arc(cx0,cy0,rr,a0,a1);ctx.closePath();ctx.fillStyle=col;ctx.fill();a0=a1;
  }
  ctx.beginPath();ctx.arc(cx0,cy0,rr*.58,0,Math.PI*2);ctx.fillStyle="rgba(252,250,242,.96)";ctx.fill();
  ctx.textAlign="center";ctx.fillStyle="#22382c";ctx.font="700 18px 'PingFang SC',sans-serif";ctx.fillText(String(d.bld.count),cx0,cy0+3);
  ctx.fillStyle="#8a9488";ctx.font="8px 'PingFang SC',sans-serif";ctx.fillText("建筑",cx0,cy0+17);
  ctx.textAlign="left";
  let ly=yy+22;const lx=x+pad+128;
  for(const [k,lab,col] of types){
    const v=d.bld.byType[k]||0;ctx.fillStyle=col;ctx.beginPath();ctx.arc(lx,ly-3,4,0,Math.PI*2);ctx.fill();
    ctx.fillStyle="#3d4a3e";ctx.font="9.5px 'PingFang SC',sans-serif";ctx.fillText(lab,lx+10,ly);
    ctx.fillStyle="#6f7a6e";ctx.font="9px 'PingFang SC',sans-serif";ctx.fillText(v+(v?(" · "+Math.round(v/total*100)+"%"):""),lx+48,ly);
    ly+=21;
  }
  yy+=128;
  ctx.strokeStyle="rgba(70,90,70,.13)";ctx.beginPath();ctx.moveTo(x+pad,yy);ctx.lineTo(x+w-pad,yy);ctx.stroke();
  // 图例：道路等级
  yy+=22;ctx.fillStyle="#8a9488";ctx.font="9px 'PingFang SC',sans-serif";ctx.fillText("路网层级",x+pad,yy);
  let lx2=x+pad;yy+=18;
  for(const [lab,col,wd] of [["快速路","#fbf9f2",7],["大道","#fbf9f2",6],["主街","#fbf9f2",4],["支路","#fbf9f2",2.5]]){
    ctx.strokeStyle="rgba(90,100,88,.55)";ctx.lineWidth=wd+2;ctx.lineCap="round";ctx.beginPath();ctx.moveTo(lx2+3,yy);ctx.lineTo(lx2+26,yy);ctx.stroke();
    ctx.strokeStyle=col;ctx.lineWidth=wd;ctx.beginPath();ctx.moveTo(lx2+3,yy);ctx.lineTo(lx2+26,yy);ctx.stroke();
    ctx.fillStyle="#4f5b4f";ctx.font="9px 'PingFang SC',sans-serif";ctx.fillText(lab,lx2+32,yy+3);
    lx2+=68;
  }
  yy+=24;
  // POI 摘要
  const poi=[];if(d.centers.main)poi.push("主中心 · "+(CENTER_ROLES[d.centers.main.role]?.name||""));
  poi.push("学校 "+d.bld.byType.school,"医院 "+d.bld.byType.hospital,"公园 "+d.bld.byType.park,"地铁 "+d.metroLines+" 线 · "+d.metroKm.toFixed(1)+" km");
  ctx.fillStyle="#5d6b5e";ctx.font="9.5px 'PingFang SC',sans-serif";ctx.fillText(poi.join("  ·  "),x+pad,yy);
  yy+=26;
  // 页脚
  ctx.fillStyle="#98a195";ctx.font="8.5px 'PingFang SC',sans-serif";ctx.fillText("数据：当前存档 · 江汇 5 km · Bcity 开发版",x+pad,y+h-16);
  ctx.restore();
}
// ===== 命名层（A）：路名/桥名/地铁站——数据格式以 core 的 window.__bcityRoadNames / __bcityMetroStations 为准 =====
// roadNames: [{road:index,name}] 或 [{bridge:true,road:index,name,x,y}]（也兼容 {bridge:true,name,x,y}）；metroStations: [{name,x,y}]
const NAMED_ROAD_MAX_5KM=5; // 5km 最多显示的有名道路数（桥另计，最多 4）
function roadLenOf(r){const p=(r&&r.pts)||[];let t=0;for(let i=1;i<p.length;i++)t+=Math.hypot(p[i].x-p[i-1].x,p[i].y-p[i-1].y);return t;}
function roadBridgeRuns(r){
  const out=[];if(!r||!r.pts||r.pts.length<2||!r.br||!r.br.some(Boolean))return out;
  const p=r.pts;
  for(const [i0,i1] of bridgeRuns(r.br)){
    const a=Math.max(0,i0),b=Math.min(p.length-1,i1+1);if(b<=a)continue;
    let len=0;const segs=[];
    for(let i=a;i<b;i++){const d=Math.hypot(p[i+1].x-p[i].x,p[i+1].y-p[i].y);segs.push(d);len+=d;}
    let target=len*.5,acc=0,mid={x:p[a].x,y:p[a].y};
    for(let i=a;i<b;i++){if(acc+segs[i-a]>=target){const k=segs[i-a]?((target-acc)/segs[i-a]):0;mid={x:p[i].x+(p[i+1].x-p[i].x)*k,y:p[i].y+(p[i+1].y-p[i].y)*k};break;}acc+=segs[i-a];}
    out.push({i0:a,i1:b,len,mid});
  }
  return out;
}
function roadRunPointAt(r,run,t){
  const p=r.pts,a=run.i0,b=run.i1;let len=0;
  for(let i=a;i<b;i++)len+=Math.hypot(p[i+1].x-p[i].x,p[i+1].y-p[i].y);
  let target=len*Math.max(0,Math.min(1,t)),acc=0;
  for(let i=a;i<b;i++){const d=Math.hypot(p[i+1].x-p[i].x,p[i+1].y-p[i].y);if(acc+d>=target){const k=d?((target-acc)/d):0;return {x:p[i].x+(p[i+1].x-p[i].x)*k,y:p[i].y+(p[i+1].y-p[i].y)*k};}acc+=d;}
  return {x:p[b].x,y:p[b].y};
}
function namingRoadEntries(){
  const arr=Array.isArray(window.__bcityRoadNames)?window.__bcityRoadNames:[];
  const out=[];
  for(let i=0;i<arr.length;i++){
    const e=arr[i];if(!e||typeof e!=="object")continue;
    const name=typeof e.name==="string"?e.name.trim():"";if(!name)continue;
    const road=Number.isFinite(+e.road)?+e.road:-1;
    if(e.bridge===true)out.push({bridge:true,name,road,run:Array.isArray(e.run)?e.run:null,x:Number.isFinite(+e.x)?+e.x:null,y:Number.isFinite(+e.y)?+e.y:null,index:i});
    else if(road>=0)out.push({bridge:false,name,road,index:i});
  }
  return out;
}
function namingBridgeAnchor(e){
  if(e.road>=0){const r=roads[e.road];if(r&&r.pts&&r.pts.length>=2){const runs=roadBridgeRuns(r);if(runs.length){
    let best=null;
    if(e.x!==null&&e.y!==null){let bd=1e9;for(const run of runs){const d=Math.hypot(run.mid.x-e.x,run.mid.y-e.y);if(d<bd){bd=d;best=run;}}}
    else best=runs.slice().sort((a,b)=>b.len-a.len)[0];
    if(best)return {r,run:best,x:best.mid.x,y:best.mid.y,len:best.len};
  }}}
  if(e.x!==null&&e.y!==null)return {r:null,run:null,x:e.x,y:e.y,len:0};
  return null;
}
function namingRoadRenderItems(){
  const out=[];
  for(const e of namingRoadEntries()){
    if(e.bridge){const a=namingBridgeAnchor(e);if(!a)continue;out.push({kind:"bridge",name:e.name,road:e.road,r:a.r,run:a.run,x:a.x,y:a.y,len:a.len||0,level:a.r?a.r.level:"avenue"});}
    else{const r=roads[e.road];if(!r||!r.pts||r.pts.length<2||r.ramp)continue;const runs=roadBridgeRuns(r);out.push({kind:"road",name:e.name,road:e.road,r,run:runs.slice().sort((a,b)=>b.len-a.len)[0]||null,len:roadLenOf(r),level:r.level});}
  }
  return out;
}
function namingRoadNameFor(idx){const e=namingRoadEntries().find(q=>!q.bridge&&q.road===idx);return e?e.name:"";}
function namingBridgeNameFor(idx){const e=namingRoadEntries().find(q=>q.bridge&&q.road===idx);return e?e.name:"";}
function namingStations(){
  const arr=Array.isArray(window.__bcityMetroStations)?window.__bcityMetroStations:[];
  const out=[];
  for(let i=0;i<arr.length;i++){
    const s=arr[i];if(!s||typeof s!=="object")continue;
    const x=+s.x,y=+s.y;if(!Number.isFinite(x)||!Number.isFinite(y))continue;
    out.push({name:(typeof s.name==="string"&&s.name.trim())||("地铁站 "+(out.length+1)),x,y,index:i});
  }
  return out;
}
function nearestMetroPoint(wx,wy,lineIdx){
  let best=null;
  for(let li=0;li<metro.length;li++){
    if(lineIdx!==null&&lineIdx!==undefined&&li!==lineIdx)continue;
    const p=metro[li]&&metro[li].pts;if(!p||p.length<2)continue;
    for(let i=1;i<p.length;i++){
      const a=p[i-1],b=p[i],dx=b.x-a.x,dy=b.y-a.y,L2=dx*dx+dy*dy;
      let t=L2?((wx-a.x)*dx+(wy-a.y)*dy)/L2:0;t=Math.max(0,Math.min(1,t));
      const qx=a.x+dx*t,qy=a.y+dy*t,d=Math.hypot(wx-qx,wy-qy);
      if(!best||d<best.dist)best={x:qx,y:qy,dist:d,line:li,seg:i-1};
    }
  }
  return best;
}
function namingMetroLines(){
  const out=[];
  for(let i=0;i<metro.length;i++){const p=metro[i]&&metro[i].pts;if(!p||p.length<2)continue;let len=0;for(let k=1;k<p.length;k++)len+=Math.hypot(p[k].x-p[k-1].x,p[k].y-p[k-1].y);out.push({index:i,pts:p.length,len});}
  return out;
}
// v203：200km 世界总览时的“起步城”标记（城市缩成几十像素时仍能看出城在哪；仅低倍率显示）
function drawCityOverviewMarker(){
  farCityBox=null;
  if(CLEAN||POSTER||CARD)return;
  if(cam.scale>=0.02)return; // 视野宽于约 72km 才显示
  const b=cityContentBounds();if(!b)return;
  const pw=b.w*cam.scale,ph=b.h*cam.scale;
  if(pw>90||ph>90)return; // 城已够大时不盖标记
  const p=w2s(b.cx,b.cy);if(p.x<-80||p.x>W+80||p.y<-80||p.y>H+80)return;
  const w=Math.max(12,pw+8),h=Math.max(9,ph+8);
  const name=((PRESETS[preset]||"江汇").split(" · ")[0])||"江汇";
  const lbl=name+" · 5km 起步城";
  ctx.save();
  // 5km 起步城占地：暖色块 + 虚线框（缩小后仍可见）
  ctx.fillStyle="rgba(210,196,170,.34)";ctx.beginPath();ctx.roundRect(p.x-w/2,p.y-h/2,w,h,5);ctx.fill();
  ctx.strokeStyle="rgba(120,110,92,.72)";ctx.lineWidth=1.1;ctx.setLineDash([3,3]);ctx.beginPath();ctx.roundRect(p.x-w/2,p.y-h/2,w,h,5);ctx.stroke();ctx.setLineDash([]);
  // 中心点
  ctx.fillStyle="#B06A4E";ctx.beginPath();ctx.arc(p.x,p.y,2.4,0,Math.PI*2);ctx.fill();
  ctx.strokeStyle="rgba(251,248,239,.92)";ctx.lineWidth=1.2;ctx.beginPath();ctx.arc(p.x,p.y,2.4,0,Math.PI*2);ctx.stroke();
  // 标签：优先下方，其次上方/右侧；避免压 HUD 与屏边
  ctx.font="10px PingFang SC, sans-serif";ctx.textAlign="center";ctx.textBaseline="middle";
  const tw=Math.min(170,Math.max(74,ctx.measureText(lbl).width+16)),th=17;
  const cands=[[p.x,p.y+h/2+12],[p.x,p.y-h/2-12],[p.x+w/2+tw/2+6,p.y],[p.x-w/2-tw/2-6,p.y]];
  let pos=null;
  for(const [cx,cy] of cands){
    if(cx-tw/2<8||cx+tw/2>W-8||cy-th/2<54||cy+th/2>H-12)continue;
    pos=[cx,cy];break;
  }
  if(pos){
    ctx.fillStyle="rgba(251,248,239,.93)";ctx.strokeStyle="rgba(158,148,128,.55)";ctx.lineWidth=.9;
    ctx.beginPath();ctx.roundRect(pos[0]-tw/2,pos[1]-th/2,tw,th,th/2);ctx.fill();ctx.stroke();
    ctx.fillStyle="#3b4a3c";ctx.fillText(lbl,pos[0],pos[1]+.5);
  }
  ctx.restore();
  // v207：200km 总览标记可点/可双击回城（命中框：城块 + 标签 + 余量）
  farCityBox={mx:p.x-w/2,my:p.y-h/2,mw:w,mh:h,lx:pos?pos[0]-tw/2:null,ly:pos?pos[1]-th/2:null,lw:tw,lh:th};
}
function farCityHit(cx,cy){
  if(!farCityBox)return false;
  const H=farCityBox,pad=8;
  const hit=(x,y,w,h)=>cx>=x-pad&&cx<=x+w+pad&&cy>=y-pad&&cy<=y+h+pad;
  return hit(H.mx,H.my,H.mw,H.mh)||(H.lx!==null&&hit(H.lx,H.ly,H.lw,H.lh));
}
function drawMapLabels(){
  if(!LABELS_ON||cam.scale<0.08||(POSTER&&!CONCEPT&&qs.get("labels")!=="1")){window.__bcityLabels={drawn:0,skipped:0,boxes:[],names:[],roads:0,bridges:0,stations:0,stationDots:0};return;}
  const boxes=[];let drawn=0,skipped=0;
  const labelTexts=[];let roadDrawn=0,bridgeDrawn=0,stationNameDrawn=0,stationDotCount=0;
  const dotBoxes=[]; // 命名层：地铁站点占位（标签需避让）
  const customAreas=CONCEPT&&Array.isArray(window.__bcityPOIs)&&window.__bcityPOIs.some(q=>q.area);
  const overlap=(b)=>boxes.some(o=>!(b.x+b.w<o.x||o.x+o.w<b.x||b.y+b.h<o.y||o.y+o.h<b.y));
  const overlapDot=(b)=>dotBoxes.some(o=>!(b.x+b.w<o.x||o.x+o.w<b.x||b.y+b.h<o.y||o.y+o.h<b.y));
  // M3.1：建筑安全框（屏幕坐标，bbox+2px）；标签不得压建筑
  const bldBoxes=[];
  try{
    for(const b of getBuildings()){
      for(const r of fpRects(b.footprint)){
        const p=w2s(r.x,r.y),bw=r.w*cam.scale,bh=r.h*cam.scale;
        if(p.x+bw<0||p.y+bh<0||p.x>W||p.y>H)continue;
        bldBoxes.push({x:p.x-2,y:p.y-2,w:bw+4,h:bh+4});
      }
    }
  }catch(e){}
  const hitBuilding=(b)=>bldBoxes.some(o=>!(b.x+b.w<o.x||o.x+o.w<b.x||b.y+b.h<o.y||o.y+o.h<b.y));
  // 片区/中心/POI 不压主路（快速路/大道/主街）；路名本身就在路上，跳过此检
  const hitRoad=(b)=>{
    const ex=8;
    for(const r of roads){
      if(r.level==="lane")continue;
      const p=r.pts;
      for(let i=1;i<p.length;i++){
        const A=w2s(p[i-1].x,p[i-1].y),B=w2s(p[i].x,p[i].y);
        for(let t=0;t<=1.001;t+=.2){const x=A.x+(B.x-A.x)*t,y=A.y+(B.y-A.y)*t;if(x>=b.x-ex&&x<=b.x+b.w+ex&&y>=b.y-ex&&y<=b.y+b.h+ex)return true;}
      }
    }
    return false;
  };
  const pill=(text,x,y,opt)=>{
    ctx.save();
    const fs=opt.fs||10;ctx.font=`${opt.bold?"600 ":""}${fs}px "PingFang SC","Hiragino Sans GB",sans-serif`;
    const tw=ctx.measureText(text).width;const dot=opt.dot?8:0;const w=tw+dot+12,h=fs+8;
    const b={x:Math.round(x-w/2),y:Math.round(y-h/2),w,h,kind:opt.kind};
    const avoidB=opt.kind==="center"&&!opt.force,avoidR=opt.kind!=="road"&&!opt.force; // force 时只避标签/屏幕边
    if(b.x<10||b.y<10||b.x+b.w>W-10||b.y+b.h>H-10||overlap(b)||overlapDot(b)||(avoidB&&hitBuilding(b))||(avoidR&&hitRoad(b))){skipped++;ctx.restore();return false;}
    boxes.push(b);drawn++;labelTexts.push({name:text,kind:opt.kind||""});
    const appleDot=APPLE?(opt.icon==="school"?"#6f9a6a":opt.icon==="hospital"?"#c45a52":opt.icon==="park"?"#679a63":opt.icon==="center"?"#7a5fa8":opt.dot||"#7d7468"):null;
    if(!APPLE){
      ctx.fillStyle=opt.bg||(MODERN?'rgba(255,255,252,.94)':'rgba(251,249,242,.86)');ctx.strokeStyle=opt.border||(MODERN?'rgba(40,55,42,.14)':'rgba(70,90,70,.16)');ctx.lineWidth=1;
      const rr=Math.min(5,h/2);ctx.beginPath();ctx.moveTo(b.x+rr,b.y);ctx.arcTo(b.x+b.w,b.y,b.x+b.w,b.y+b.h,rr);ctx.arcTo(b.x+b.w,b.y+b.h,b.x,b.y+b.h,rr);ctx.arcTo(b.x,b.y+b.h,b.x,b.y,rr);ctx.arcTo(b.x,b.y,b.x+b.w,b.y,rr);ctx.closePath();ctx.fill();ctx.stroke();
    }
    let tx=b.x+6;
    if(APPLE&&opt.icon){
      if(CONCEPT){
        // 概念图：小彩色圆 + 白色 glyph（学校绿/医院红/公园绿/中心紫）
        const ccol=opt.icon==="school"?"#6f9a6a":opt.icon==="hospital"?"#c45a52":opt.icon==="park"?"#679a63":opt.icon==="center"?"#7a5fa8":(opt.dot||"#8a8172");
        ctx.fillStyle=ccol;ctx.beginPath();ctx.arc(b.x+7.5,b.y+h/2,5.6,0,Math.PI*2);ctx.fill();
        const nm=opt.icon==="center"?"town-hall":(opt.icon==="park"?"park":opt.icon);const mp=makiPath(nm);if(mp){ctx.save();ctx.translate(b.x+7.5-4.2,b.y+h/2-4.2);ctx.scale(.56,.56);ctx.fillStyle="#fff";ctx.fill(mp);ctx.restore();}
        tx=b.x+16;
      }else{
        ctx.fillStyle=appleDot;ctx.beginPath();ctx.arc(b.x+7,b.y+h/2,3.0,0,Math.PI*2);ctx.fill();tx=b.x+13;
      }
    }else if(opt.icon&&!MODERN){
      // M3 目标 paper：小圆点（v157 口径），不用徽章
      ctx.fillStyle=opt.dot||"#6d9155";ctx.beginPath();ctx.arc(b.x+7,b.y+h/2,2.6,0,Math.PI*2);ctx.fill();tx=b.x+12;
    }else if(opt.icon){
      // M3.7：Maki CC0 图标做成 emoji 圆角徽章：单侧投影 + 色底 + 白 glyph
      const ix=b.x+8,iy=b.y+h/2;const name=opt.icon==="center"?"town-hall":(opt.icon==="park"?"park":opt.icon);
      const col=MAKI_BADGE[opt.icon]||"#5f8f5c";
      ctx.save();ctx.translate(ix,iy);
      ctx.fillStyle="rgba(54,64,82,.22)";ctx.beginPath();ctx.arc(.7,1.1,5.6,0,Math.PI*2);ctx.fill();
      ctx.fillStyle=col;ctx.beginPath();ctx.arc(0,0,5.2,0,Math.PI*2);ctx.fill();
      ctx.strokeStyle="rgba(255,255,255,.55)";ctx.lineWidth=.7;ctx.beginPath();ctx.arc(0,0,4.7,0,Math.PI*2);ctx.stroke();
      const p2=makiPath(name);if(p2){ctx.save();ctx.scale(.56,.56);ctx.translate(-7.5,-7.5);ctx.fillStyle="#fff";ctx.fill(p2);ctx.restore();}
      ctx.restore();tx=b.x+17;
    }else if(dot){ctx.fillStyle=opt.dot;ctx.beginPath();ctx.arc(b.x+7,b.y+h/2,2.6,0,Math.PI*2);ctx.fill();tx=b.x+12;}
    const ink=APPLE?(opt.icon==="school"?"#8a5a2a":opt.icon==="hospital"?"#b2463f":opt.icon==="park"?"#3d7349":opt.kind==="road"?"#6c665c":"#3c3832"):(opt.color||(MODERN?'#26332a':'#3b4a3d'));
    ctx.textBaseline='middle';ctx.textAlign='left';
    if(APPLE){ctx.strokeStyle="rgba(255,252,245,.92)";ctx.lineWidth=3.2;ctx.lineJoin="round";ctx.strokeText(text,tx,b.y+h/2+.5);}
    ctx.fillStyle=ink;ctx.fillText(text,tx,b.y+h/2+.5);
    ctx.restore();return true;
  };
  const used=new Set();
  const tryOffsets=(text,x,y,opt)=>{for(const [dx,dy] of [[0,0],[0,-20],[0,-34],[0,-46],[-34,0],[34,0],[0,20],[-34,-20],[34,-20],[-46,-34],[46,-34]]){if(pill(text,x+dx,y+dy,opt))return true;}return false;};
  // 0) 命名层：地铁站点占位（concept / 地名开 / ≥5km）；站名与圆点在下方绘制
  const namingLayerOn=CONCEPT&&namesOn&&cam.scale>=0.2;
  const stDots=namingLayerOn?namingStations().map(s=>{const p=w2s(s.x,s.y);return {...s,sx:p.x,sy:p.y};}).filter(s=>s.sx>-16&&s.sx<W+16&&s.sy>-16&&s.sy<H+16):[];
  for(const s of stDots)dotBoxes.push({x:s.sx-5,y:s.sy-5,w:10,h:10});
  stationDotCount=stDots.length;
  // 1) 中心（rank4/3，显式/有名）；有自定义区域 POI 时由 POI 接管
  if(!customAreas)for(const c of centersAll()){
    if(!c||c.rank<3)continue;
    if(c.rank===3&&!c.explicit&&!c.name)continue;
    const p=labelInView(c.x,c.y,100);if(!p)continue;
    const nm=c.name||(c.rank===4?"江汇主中心":"副中心");
    tryOffsets(nm,p.x,p.y-(c.rank===4?18:14),{kind:"center",icon:"center",fs:c.rank===4?11:10,bold:true,color:"#1f4d36",border:"rgba(47,127,74,.28)",bg:"rgba(255,253,247,.92)"});
  }
  // 2) 学校/医院（POI：5km ≤2、2km ≤4；paper 用小圆点，modern/emoji 用 Maki 徽章）
  // FIX-LIFE（F-21）：自动名使用稳定去重映射（同类不重名；已自定义名优先/不变）；先占位，避免区名重复占用设施名
  let poiN=0;const poiMax=CONCEPT?8:(cam.scale>=0.55?4:2);
  let autoNames=amenityAutoNameMap();
  for(const nm of autoNames.values())if(nm)used.add(nm);
  for(const a of amenities){
    if(poiN>=poiMax)continue;
    if(a.type!=="school"&&a.type!=="hospital"&&!(CONCEPT&&a.type==="park"))continue;
    const p=labelInView(a.x,a.y,90);if(!p)continue;
    const name=a.name||autoNames.get(a)||amenityDisplayName(a);
    if(tryOffsets(name,p.x,p.y-16,{kind:"poi",icon:a.type,fs:9.2,dot:a.type==="school"?"#6d9155":"#b55b5b",color:"#3b4a3d"}))poiN++;
  }
  // 2b) Concept POI（名称/图标由 seed.pois 指定；只概念风/可关）
  const cpois=(CONCEPT&&Array.isArray(window.__bcityPOIs))?window.__bcityPOIs:[];
  for(const q of cpois){
    if(q.area){ // 区域名（老城/青岭/青山村）：圆点+文字
      const p=labelInView(q.x,q.y,90);if(!p)continue;
      tryOffsets(q.name,p.x,p.y,{kind:"district",fs:q.fs||10,dot:q.dot||"#8a8172",color:"#3d372c",bold:true,force:true});
      continue;
    }
    const p=labelInView(q.x,q.y,90);if(!p)continue;
    const icon=q.icon||"attraction";
    tryOffsets(q.name,p.x,p.y,{kind:"poi",icon,fs:9.5,dot:q.dot||"#8a8172",force:true});
  }
  // 3) 区名（按 zoneId 聚合；只在 5km/2km 画 top 片区）；有自定义区域 POI 时不画自动区名
  if(cam.scale>=0.2&&!customAreas){
    const groups=new Map();
    for(const [key,v] of land){
      const t=v.zoneType||v.use||v.type;if(t!=="res"&&t!=="com"&&t!=="park"&&t!=="school"&&t!=="hospital")continue;
      const zid=v.zoneId||("g"+t);let g=groups.get(zid);if(!g){g={type:t,n:0,sx:0,sy:0,minX:1e9,maxX:-1e9,minY:1e9,maxY:-1e9,zid};groups.set(zid,g);}
      const [i,j]=key.split(",").map(Number);g.n++;g.sx+=(i+.5)*LAND_CELL;g.sy+=(j+.5)*LAND_CELL;
      g.minX=Math.min(g.minX,i*LAND_CELL);g.maxX=Math.max(g.maxX,(i+1)*LAND_CELL);g.minY=Math.min(g.minY,j*LAND_CELL);g.maxY=Math.max(g.maxY,(j+1)*LAND_CELL);
    }
    const smallTown=land.size<=40; // 小城/新档：≥2 格就给片区名，方便普通玩家把住宅/商业认出来；01（414 格）口径不变，标签数仍 22
    const blockComms=(blockModeOn()&&buildingGen>=4)?communityMap():null;
    const gs=[...groups.values()].filter(g=>g.n>=(smallTown?2:4)).sort((a,b)=>b.n-a.n); // 先全量按规模；进视图的才出标签（2km 不再被全局 top9 挤掉）
    const maxGroups=smallTown?5:(CONCEPT?3:(cam.scale>=0.55?6:5));
    let gcount=0;
    for(const g of gs){
      if(gcount>=maxGroups)break;
      // v222：街区模式下，住宅小区的名字由小区标签负责，不再叠一层“XX居住区”
      if(blockComms&&g.type==="res"&&blockComms.has(g.zid))continue;
      const x=g.sx/g.n,y=g.sy/g.n;const p=labelInView(x,y,100);if(!p)continue;gcount++;
      if(g.type==="school"||g.type==="hospital"){
        const name=uniqueLabelPick(LABEL_POOLS[g.type],labelHash(g.zid.length,g.n,g.type),used);
        tryOffsets(name,p.x,p.y-8,{kind:"poi",icon:g.type==="school"?"school":g.type==="hospital"?"hospital":g.type==="park"?"park":"park",fs:9.5,dot:g.type==="school"?"#6d9155":"#b55b5b",color:"#3b4a3d"});
      }else{
        const name=(window.__bcityZoneNames&&window.__bcityZoneNames[g.zid])||uniqueLabelPick(LABEL_POOLS[g.type]||LABEL_POOLS.res,labelHash(g.zid.length,g.n,g.type),used);
        // 片区内找空位：中心 + 四象限/边中点/网格，避建筑与主路
        const cand=[[x,y]];
        for(const [fx,fy] of [[.5,.2],[.5,.8],[.2,.5],[.8,.5],[.25,.25],[.75,.25],[.25,.75],[.75,.75],[.5,.35],[.5,.65]])cand.push([g.minX+(g.maxX-g.minX)*fx,g.minY+(g.maxY-g.minY)*fy]);
        // v216：区名按类型上色——住宅暖棕、商业冷蓝、公园绿；家长一眼知道这是哪类片区
        const dStyle=g.type==="com"?{color:"#33546b",bg:"rgba(238,245,251,.88)",border:"rgba(72,106,134,.24)"}:g.type==="park"?{color:"#4b6338",bg:"rgba(244,249,238,.88)",border:"rgba(86,112,72,.22)"}:{color:"#6b4632",bg:"rgba(253,245,236,.88)",border:"rgba(150,104,68,.24)"};
        for(const [cx,cy] of cand){const q=labelInView(cx,cy,100);if(q&&pill(name,q.x,q.y+2,{kind:"district",fs:9.8,bold:true,color:dStyle.color,bg:dStyle.bg,border:dStyle.border}))break;}
      }
    }
  }
  // 4) 路名（M3 候选口径：5km ≤2 快速/大道；2km ≤7 含主街；1km 同）；命名层有用户路名/桥名时优先用
  const maxRoads=CONCEPT?0:(cam.scale>=0.55?7:2);
  const cands=[];
  for(let ri=0;ri<roads.length;ri++){
    const r=roads[ri];
    if(r.ramp)continue; // 匝道不挂路名（避免高架枢纽标签乱）
    const lvl=r.level;if(lvl==="lane")continue;
    if(lvl==="street"&&cam.scale<0.55)continue;
    if(lvl==="express"&&cam.scale<0.2)continue;
    if(lvl==="avenue"&&cam.scale<0.2)continue;
    const m=labelPathMid(r);if(m.len<420)continue;
    if(!labelInView(m.x,m.y,90))continue;
    cands.push({r,idx:ri,lvl,len:m.len,m});
  }
  cands.sort((a,b)=>({express:0,avenue:1,street:2}[a.lvl]-{express:0,avenue:1,street:2}[b.lvl])||b.len-a.len);
  for(const c of cands.slice(0,maxRoads)){
    const a=c.r.pts[0],b=c.r.pts[c.r.pts.length-1];const ew=Math.abs(b.x-a.x)>=Math.abs(b.y-a.y);
    const pool=LABEL_POOLS[c.lvl+(ew?"EW":"NS")]||LABEL_POOLS.avenueEW;
    const name=c.r.name||namingRoadNameFor(c.idx)||namingBridgeNameFor(c.idx)||uniqueLabelPick(pool,labelHash(c.m.x,c.m.y,c.lvl.length),used);
    for(const t of [.5,.35,.65,.25,.75,.15,.85,.08,.92]){
      const q=labelPathAt(c.r,t),p=labelInView(q.x,q.y,90);if(!p)continue;
      if(pill(name,p.x,p.y,{kind:"road",fs:8.8,color:"#5f5b50",bg:"rgba(251,249,242,.84)"}))break;
    }
  }
  // 4b) 命名层（concept + 地名开 + ≥5km）：桥名 → 路名 → 地铁站名；全部参与标签避让
  //     5km 只显示 快速路/大道/桥 + ≤2 个重点站名；2km 起显示命名主街/支路与全部站名
  if(namingLayerOn){
    const items=namingRoadRenderItems();
    const bridgeItems=items.filter(x=>x.kind==="bridge").sort((a,b)=>(b.len||0)-(a.len||0));
    const roadItems=items.filter(x=>x.kind==="road");
    // 桥名（5km 起均显示；最多 4）
    const bridgeMax=cam.scale>=0.55?10:4;
    for(const it of bridgeItems){
      if(bridgeDrawn>=bridgeMax)break;
      let placed=false;
      const opts={kind:"bridge",fs:9.6,bold:true,color:"#5a4a32",bg:"rgba(250,246,235,.92)",border:"rgba(120,100,70,.28)",force:true};
      for(const t of [.5,.36,.64,.26,.74,.16,.84]){
        let q;
        if(it.r&&it.run)q=roadRunPointAt(it.r,it.run,t);else q={x:it.x,y:it.y};
        const p=labelInView(q.x,q.y,90);if(!p)continue;
        if(pill(it.name,p.x,p.y,opts)){placed=true;break;}
      }
      if(placed)bridgeDrawn++;
    }
    // 路名：5km 只 express/avenue；2km 起含主街/支路（匝道不挂）
    const roadMax=cam.scale>=0.55?10:NAMED_ROAD_MAX_5KM;
    const named=roadItems.filter(it=>{
      if(it.level==="express"||it.level==="avenue")return true;
      if(cam.scale>=0.55)return it.level==="street"||it.level==="lane";
      return false;
    }).sort((a,b)=>({express:0,avenue:1,street:2,lane:3}[a.level]-{express:0,avenue:1,street:2,lane:3}[b.level])||b.len-a.len);
    for(const it of named){
      if(roadDrawn>=roadMax)break;
      if(roadDrawn+bridgeDrawn>=14)break;
      let placed=false;
      const opts={kind:"road",fs:8.8,color:"#5f5b50",bg:"rgba(251,249,242,.86)",border:"rgba(70,90,70,.14)",force:true};
      for(const t of [.5,.36,.64,.26,.74,.16,.84]){
        const q=labelPathAt(it.r,t),p=labelInView(q.x,q.y,90);if(!p)continue;
        if(pill(it.name,p.x,p.y,opts)){placed=true;break;}
      }
      if(placed)roadDrawn++;
    }
    // 地铁站名：2km 全部站；5km 只离视野中心最近的 ≤2 个重点站
    let showSt=stDots;
    if(cam.scale<0.55){
      const cx=W/2,cy=H/2;
      showSt=stDots.slice().sort((a,b)=>Math.hypot(a.sx-cx,a.sy-cy)-Math.hypot(b.sx-cx,b.sy-cy)).slice(0,2);
    }
    const stOpts={kind:"metro",icon:"rail-metro",fs:8.8,dot:"#b5675f",color:"#7b5a55",force:true};
    for(const s of showSt){
      let placed=false;
      for(const [dx,dy] of [[0,-13],[0,13],[-30,0],[30,0],[0,-25],[0,25],[-30,-15],[30,-15],[-30,15],[30,15]]){
        if(pill(s.name,s.sx+dx,s.sy+dy,stOpts)){placed=true;break;}
      }
      if(placed)stationNameDrawn++;
    }
    // 站点圆点：最后画，保证在路名/站名之上可见
    for(const s of stDots){
      const rad=cam.scale>=0.55?4.2:2.9;
      ctx.save();
      ctx.beginPath();ctx.arc(s.sx,s.sy,rad+1.4,0,Math.PI*2);ctx.fillStyle="rgba(251,249,242,.96)";ctx.fill();
      ctx.beginPath();ctx.arc(s.sx,s.sy,rad,0,Math.PI*2);ctx.fillStyle="#fffef9";ctx.fill();ctx.strokeStyle=cam.scale<0.34?"#b5675f":"#bd5f58";ctx.lineWidth=1.7;ctx.stroke();
      if(cam.scale>=0.55){ctx.beginPath();ctx.arc(s.sx,s.sy,1.3,0,Math.PI*2);ctx.fillStyle="#bd5f58";ctx.fill();}
      ctx.restore();
    }
  }
  window.__bcityLabels={drawn,skipped,boxes:boxes.map(b=>({x:b.x,y:b.y,w:b.w,h:b.h,kind:b.kind})),names:labelTexts,roads:roadDrawn,bridges:bridgeDrawn,stations:stationNameDrawn,stationDots:stationDotCount};
}
// 城市名水印（DOM 叠加层：不占 Canvas 每帧开销；5km/海报显示；随城市内容定位到江面/空地）
let _wmSig="",_wmPending=false;
function scheduleCityWatermark(){if(_wmPending)return;_wmPending=true;requestAnimationFrame(()=>{_wmPending=false;updateCityWatermark();});}
function updateCityWatermark(){
  const el=document.getElementById("cityWatermark");if(!el)return;
  const fiveK=cam.scale>=0.21&&cam.scale<=0.42;
  const show=CONCEPT&&(POSTER||fiveK);
  if(!show){if(_wmSig!=="none"){el.style.display="none";_wmSig="none";}return;}
  const b=cityContentBounds();let wx=956,wy=3;
  if(b&&preset==="jianghui"){wx=b.cx-b.w*0.24;wy=b.cy+b.h*0.20;}
  const wm=w2s(wx,wy),cx0=wm.x,cy0=wm.y;
  if(cx0<-40||cx0>W-20||cy0<30||cy0>H-10){if(_wmSig!=="none"){el.style.display="none";_wmSig="none";}return;}
  const x=Math.round(cx0-2),y=Math.round(cy0-(POSTER?32:26)),sig=x+"|"+y+"|"+(POSTER?1:0);
  if(sig===_wmSig)return;_wmSig=sig;
  el.style.display="block";el.classList.toggle("poster",!!POSTER);el.style.opacity=POSTER?"1":".62";
  el.style.transform="translate("+x+"px,"+y+"px)";
}

window.__bcityExportCard=()=>{try{return cv.toDataURL("image/png");}catch(e){return null;}};
if(CARD&&!qs.has("poster")){
  window.addEventListener("load",()=>{const b=document.getElementById("cardExport");if(!b)return;b.style.display="block";b.onclick=()=>{const url=window.__bcityExportCard();if(!url)return;const a=document.createElement("a");a.href=url;a.download="bcity-city-card.png";document.body.appendChild(a);a.click();a.remove();};});
}
// ===================== v200 交通 P0：道路美术 / 地铁站点 / 立交可读 =====================
// 依据 docs/TRANSPORT_P0.md 与 00_总揽/研究/立体交通-道路美术-地铁-2026-12-18/；只改渲染/派生站，不改 ROAD_W/中心线几何/br/elev 旧语义。
const V200={
  // v202：道路退后一档（更薄的路宽/边线/人行道 + 更轻的次路/边色），让建筑、街区、绿地重新成为画面主体；快速路保留冷灰蓝作主锚点
  express:{surf:"#8490A1",edge:"#5F6B7B",mark:"#F7F1E2",median:"#AFBCA3",rail:"#E8DFCB"},
  avenue:{surf:"#CFC3AD",edge:"#8A7F6B",mark:"#FBF5E7",yellow:"#E4BF6E",side:"#F1EBDD",curb:"#B5AA95"},
  street:{surf:"#DFD7C7",edge:"#AFA48F",mark:"#FCF8EC",side:"#F1EBDD",curb:"#B5AA95"},
  lane:{surf:"#ECE6D9",edge:"#CAC1AE"},
  bridge:{deck:"#D9CEB9",edge:"#8A7F6B",rail:"#F2EAD9",railDark:"#8B7C63",pier:"#CEC3AD",shadow:"rgba(40,55,55,.22)"},
  shadow:"rgba(42,52,60,.22)", pier:"#CEC3AD"
};
const METRO_COLORS=["#BD5F58","#2F7F7D","#4A6F8F","#B7791F","#7B5E7B","#5F8F4E","#8A6A3F","#3F6E9C"];
// v218 独立地铁系统状态（线路选择/模式/画线点/吸附/覆盖圈）
let metroSel=-1,metroMode="draw",metroExtend=null,metroPending=[],metroDrag=null,metroSnap=null,metroHover=null,metroPress=null,metroCoverOn=true,metroPanelSig="",metroPanelTimer=0,metroUIOn=false;
function v200OffsetWorld(pts,d){
  const out=[];
  for(let i=0;i<pts.length;i++){
    const a=pts[Math.max(0,i-1)],b=pts[Math.min(pts.length-1,i+1)];
    let dx=b.x-a.x,dy=b.y-a.y;const L=Math.hypot(dx,dy)||1;
    out.push({x:pts[i].x-dy/L*d,y:pts[i].y+dx/L*d});
  }
  return out;
}
function v200Stroke(pts,color,width,ox=0,oy=0,dash=null,cap="round"){
  if(!pts||pts.length<2||width<=0)return;
  ctx.save();ctx.strokeStyle=color;ctx.lineWidth=width;ctx.lineCap=cap;ctx.lineJoin="round";if(dash)ctx.setLineDash(dash);
  ctx.beginPath();
  for(let i=0;i<pts.length;i++){const p=w2s(pts[i].x,pts[i].y);if(i===0)ctx.moveTo(p.x+ox,p.y+oy);else ctx.lineTo(p.x+ox,p.y+oy);}
  ctx.stroke();ctx.restore();
}
function v200RoundRect(x,y,w,h,r){
  ctx.beginPath();
  if(ctx.roundRect)ctx.roundRect(x,y,w,h,r);else ctx.rect(x,y,w,h);
  ctx.fill();
}
function v200NonBridgeRuns(r){
  const P=roadSmoothPts(r);
  if(!r.br||!r.br.some(Boolean))return[P];
  const runs=[];let cur=null;
  for(const sgm of roadSegsFor(r)){
    if(sgm.br){cur=null;continue;}
    if(!cur){cur=[{x:sgm.a.x,y:sgm.a.y},{x:sgm.b.x,y:sgm.b.y}];runs.push(cur);}
    else cur.push({x:sgm.b.x,y:sgm.b.y});
  }
  return runs;
}
// ---- 地铁派生站：有命名站用命名站（01=4 站原样）；无命名站自动 n=ceil(L/900)+1 均匀布点（2.83km→5 站@705m） ----
function metroLineLen(pts){let L=0;for(let i=1;i<pts.length;i++)L+=Math.hypot(pts[i].x-pts[i-1].x,pts[i].y-pts[i-1].y);return L;}
function metroPointAt(pts,s){
  let acc=0;
  for(let i=1;i<pts.length;i++){
    const a=pts[i-1],b=pts[i],L=Math.hypot(b.x-a.x,b.y-a.y);
    if(L<1e-6)continue;
    if(acc+L>=s||i===pts.length-1){const t=L<1e-6?0:Math.max(0,Math.min(1,(s-acc)/L));return{x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t};}
    acc+=L;
  }
  return{x:pts[0].x,y:pts[0].y};
}
function metroAutoStations(pts,loop){
  if(!pts||pts.length<2)return[];
  const L=metroLineLen(pts);const out=[];
  if(loop){ // v218：环线：闭合一圈均匀布站，首尾不重复
    const n=Math.max(4,Math.min(14,Math.round(L/850)));
    for(let i=0;i<n;i++){const s=L*i/n;const q=metroPointAt(pts,s);out.push({x:q.x,y:q.y,name:null,auto:true,kind:"auto",s});}
    return out;
  }
  const n=Math.max(2,Math.min(12,Math.ceil(L/900)+1));
  for(let i=0;i<n;i++){const s=L*i/(n-1);const q=metroPointAt(pts,s);out.push({x:q.x,y:q.y,name:null,auto:true,kind:"auto",s});}
  return out;
}
function metroLineChain(pts,wx,wy){
  let acc=0,best={d:Infinity,s:0};
  for(let i=1;i<pts.length;i++){
    const a=pts[i-1],b=pts[i],dx=b.x-a.x,dy=b.y-a.y,L2=dx*dx+dy*dy||1;let t=((wx-a.x)*dx+(wy-a.y)*dy)/L2;t=Math.max(0,Math.min(1,t));
    const qx=a.x+dx*t,qy=a.y+dy*t,d=Math.hypot(wx-qx,wy-qy);
    if(d<best.d){const L=Math.sqrt(L2);best={d,s:acc+L*t};}
    acc+=Math.sqrt(L2);
  }
  return best.s;
}
function metroNetworkData(){
  const namedAll=Array.isArray(window.__bcityMetroStations)?window.__bcityMetroStations:[];
  const namedBy=metro.map(()=>[]);
  for(const st of namedAll){
    if(!st||!Number.isFinite(+st.x)||!Number.isFinite(+st.y))continue;
    let best=-1,bd=Infinity;
    for(let i=0;i<metro.length;i++){const m=metro[i];if(!m.pts||m.pts.length<2)continue;const n=nearestMetroPoint(+st.x,+st.y,i);if(n&&n.dist<bd){bd=n.dist;best=i;}}
    if(best>=0)namedBy[best].push(st);
  }
  return metro.map((m,i)=>{
    const pts=m.pts||[],loop=!!m.loop;
    const named=namedBy[i].map(st=>({x:+st.x,y:+st.y,name:st.name||"",auto:false,kind:"named",s:metroLineChain(pts,+st.x,+st.y)})).sort((a,b)=>a.s-b.s);
    // 自动线（新线 m.auto=true / 无命名站）/ 旧命名线（01：无 auto 且有命名站 → 只用命名站，原样 4 站）
    const autoMode=!!m.auto||named.length===0;
    let stations;
    if(autoMode){
      let merged=metroAutoStations(pts,loop);
      // 删站：抑制自动站（160m 内）
      const drops=Array.isArray(m.dropStations)?m.dropStations:[];
      if(drops.length)merged=merged.filter(a=>!drops.some(d=>Math.hypot((+d.x||0)-a.x,(+d.y||0)-a.y)<160));
      // 手动加站（extraStations）：就近替换自动站（≤160m），否则追加
      const extras=Array.isArray(m.extraStations)?m.extraStations:[];
      for(const ex of extras){
        const x=+ex.x,y=+ex.y;if(!Number.isFinite(x)||!Number.isFinite(y))continue;
        const st0={x,y,name:(typeof ex.name==="string"?ex.name:""),auto:false,manual:true,kind:"manual",s:metroLineChain(pts,x,y)};
        let best=-1,bd=160;for(let k=0;k<merged.length;k++){const d=Math.hypot(merged[k].x-st0.x,merged[k].y-st0.y);if(d<bd){bd=d;best=k;}}
        if(best>=0)merged[best]=st0;else merged.push(st0);
      }
      // 命名站：替换最近自动站（≤340m），其余追加
      for(const st of named){
        let best=-1,bd=340;
        for(let k=0;k<merged.length;k++){const d=Math.hypot(merged[k].x-st.x,merged[k].y-st.y);if(d<bd){bd=d;best=k;}}
        if(best>=0)merged[best]={...st,s:metroLineChain(pts,st.x,st.y)};
        else merged.push({...st,s:metroLineChain(pts,st.x,st.y)});
      }
      merged.sort((a,b)=>a.s-b.s);
      stations=merged;
    }else stations=named;
    return {i,id:"M"+(i+1),name:(typeof m.name==="string"?m.name:""),color:m.color||METRO_COLORS[i%METRO_COLORS.length],loop,pts,stations,autoMode};
  });
}
// ===== v218：独立地铁系统（线路/站点/覆盖/画线/延长/环线/加删站/改名换色/拆线；可撤销；01 旧线只读兼容） =====
try{metroCoverOn=localStorage.getItem("bcity-metro-cover")!=="0";}catch(e){}
function mpEsc(v){return String(v==null?"":v).replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));}
function metroLineName(i){const m=metro[i];if(!m)return "地铁 "+(i+1)+" 号线";return (typeof m.name==="string"&&m.name.trim())?m.name.trim():("地铁 "+(i+1)+" 号线");}
function metroDLine(i){return "M"+(i+1);}
function metroLineLenOf(m){return m&&m.pts?metroLineLen(m.pts):0;}
function metroDemandPts(){
  const out=[];
  for(const [k,v] of land){
    if(!v)continue;const use=v.use||v.type;if(use!=="res"&&use!=="com")continue;
    const dem=(Number(v.population)||0)+(use==="com"?(Number(v.jobs)||0):0);
    if(dem<=0)continue;const [i,j]=k.split(",").map(Number);out.push({x:(i+.5)*LAND_CELL,y:(j+.5)*LAND_CELL});
  }
  return out;
}
function metroCoverageEstimate(net){
  const d=metroDemandPts();if(!d.length)return null;
  let n=0;for(const c of d){if(net.some(L=>L.stations.some(st=>Math.hypot(st.x-c.x,st.y-c.y)<=800)))n++;}
  return n/d.length;
}
function metroPanelSummary(net){
  const st=simState&&simState.source==="sim"&&simState.summary?simState.summary.stats:null;
  const ms=st&&st.metro?st.metro:null;
  let stations=0,km=0;for(const L of net){stations+=L.stations.length;km+=metroLineLen(L.pts)/1000;}
  let cov=null,share=null,ride=null;
  if(ms&&Number.isFinite(Number(ms.coverage))){cov=Number(ms.coverage);share=Number(ms.share)||0;ride=Number(ms.ridership)||0;}
  else cov=metroCoverageEstimate(net);
  return{lines:net.length,stations,km:+km.toFixed(1),coverage:cov,share,ridership:ride,sim:!!ms};
}
function metroModeInfo(){
  if(metroMode==="draw")return{t:"画新线",d:"点起点 → 点拐点 → 双击/回车完成；按住拖 = 直线；靠近站点/线路会自动吸附；首尾靠近 = 环线；Esc 取消"};
  if(metroMode==="extend")return{t:"延长线路",d:"从选中的端点继续点/拖；双击/回车完成；Esc 取消"};
  if(metroMode==="add")return{t:"加站",d:"点选中线路附近（≤500m）→ 自动吸到线上成手动站；可连续加；Esc 结束"};
  if(metroMode==="del")return{t:"删站",d:"点选中线路上的站点删除；可连续删；Esc 结束"};
  return{t:"选择/查看",d:"点地图上的线路或站点可选中；左拖平移；右侧列表也可选线"};
}
function renderMetroPanel(force){
  if(tool!=="metro")return;
  const body=document.getElementById("metroBody");if(!body)return;
  const net=metroNetworkData();
  if(metroSel>=net.length)metroSel=net.length?net.length-1:-1;
  const sum=metroPanelSummary(net);
  const selL=metroSel>=0?net.find(L=>L.i===metroSel):null;
  const m=metroSel>=0?metro[metroSel]:null;
  const sig=JSON.stringify([metroSel,metroMode,metroPending.length,metroCoverOn,sum,net.map(L=>[L.id,L.name,L.color,L.loop,L.stations.length,L.stations.map(s=>[s.kind,s.name||"",Math.round(s.x),Math.round(s.y)]),Math.round(metroLineLen(L.pts))])]);
  if(!force&&sig===metroPanelSig)return;
  if(!force&&body.contains(document.activeElement)&&/INPUT|TEXTAREA/.test(document.activeElement.tagName||""))return;
  metroPanelSig=sig;
  const covTxt=(sum.coverage==null?"覆盖 —":("覆盖约 "+Math.round(sum.coverage*100)+"%"+(sum.sim?"":"（估算）")));
  const shareTxt=sum.sim?(" · 分担 "+Math.round((sum.share||0)*100)+"% · 客流 "+Math.round(sum.ridership||0).toLocaleString("en-US")):" · 客流 —（播放后由 sim 计算）";
  const mi=metroModeInfo();
  const linesHtml=net.map(L=>`<button type="button" class="mp-line${metroSel===L.i?" on":""}" data-mp-line="${L.i}"><i class="mp-swatch" style="background:${mpEsc(L.color)}"></i><b class="mp-badge">${L.id}</b><span class="mp-line-nm">${mpEsc(L.name||("地铁 "+(L.i+1)+" 号线"))}</span><span class="mp-line-meta">${L.stations.length} 站 · ${(metroLineLen(L.pts)/1000).toFixed(1)} km${L.loop?" · 环线":""}</span></button>`).join("");
  let editor="";
  if(selL&&m){
    const colors=METRO_COLORS.map(c=>`<button type="button" class="mp-color${(m.color||METRO_COLORS[metroSel%METRO_COLORS.length])===c?" on":""}" data-mp-color="${c}" title="${c}" style="background:${c}"></button>`).join("");
    const stHtml=selL.stations.length?selL.stations.map((st,idx)=>{
      const kindCn=st.kind==="auto"?"自动":st.kind==="manual"?"手动":"命名";
      const nm=st.kind==="auto"?`<span class="mp-st-auto">自动站 ${idx+1}</span>`:`<input class="mp-st-inp" type="text" maxlength="20" value="${mpEsc(st.name||("站 "+(idx+1)))}" data-mp-stn="${idx}" placeholder="站名">`;
      return `<div class="mp-st"><span class="mp-st-no">${idx+1}</span>${nm}<span class="mp-st-kind k-${st.kind||"auto"}">${kindCn}</span><button type="button" class="mp-st-x" data-mp-stdel="${idx}" title="删除该站">×</button></div>`;
    }).join(""):`<div class="mp-note">这条线还没有站：点「加站」在线上加一个。</div>`;
    editor=`<div class="mp-sec"><div class="mp-sec-h"><b>选中线路 · ${selL.id}</b><span>${selL.loop?"环线":(m.auto?"自动站":"命名站")}</span></div>`+
      `<div class="mp-name-row"><input id="mpNameInput" class="mp-inp" type="text" maxlength="16" value="${mpEsc(m.name||"")}" placeholder="地铁 ${metroSel+1} 号线"><button type="button" class="mp-btn" data-mp="rename">改名</button></div>`+
      `<div class="mp-colors">${colors}</div>`+
      `<div class="mp-acts"><button type="button" class="mp-btn ghost" data-mp="ext-start">从起点续画</button><button type="button" class="mp-btn ghost" data-mp="ext-end">从终点续画</button><button type="button" class="mp-btn ghost" data-mp-mode="add">加站</button><button type="button" class="mp-btn ghost" data-mp-mode="del">删站</button><button type="button" class="mp-btn danger" data-mp="del-line">拆掉这条线</button></div>`+
      `<div class="mp-sec-h"><b>站点（${selL.stations.length}）</b><span>站名可改；× 删除；命名站不撤销</span></div><div class="mp-stations">${stHtml}</div>`+
      `<div class="mp-note">自动站由线长/站距生成（约 700–900m）；手动站、删站、延长、拆线、改名、换色都可 Ctrl+Z；命名站改名/删除沿用命名层（不撤销）。</div></div>`;
  } else {
    editor=`<div class="mp-sec"><div class="mp-note">从上方选一条线路查看/管理，或点「新建线路」开始画：点起点 → 点拐点 → 双击/回车完成；拖拽 = 直线。</div></div>`;
  }
  body.innerHTML=
    `<div class="mp-sum"><div class="mp-sumrow"><b>${sum.lines} 条线 · ${sum.stations} 站 · ${sum.km} km</b><span>${covTxt}${shareTxt}</span></div></div>`+
    `<div class="mp-mode"><b>当前：${mi.t}</b><span>${mi.d}</span></div>`+
    `<div class="mp-sec"><div class="mp-sec-h"><b>线路</b><span>点线路=选中</span></div><div class="mp-lines">${linesHtml||'<div class="mp-note">还没有地铁线：点「新建线路」画第一条。</div>'}</div><div class="mp-acts"><button type="button" class="mp-btn${metroMode==="draw"?" on":""}" data-mp-mode="draw">＋ 新建线路</button><button type="button" class="mp-btn ghost${metroMode==="select"?" on":""}" data-mp-mode="select">选择/查看</button><button type="button" class="mp-btn ghost${metroCoverOn?" on":""}" data-mp="cover">覆盖圈：${metroCoverOn?"开":"关"}</button></div></div>`+
    editor+
    `<div class="mp-note mp-foot">独立地铁系统：线路/站点/覆盖/客流都归这里管；站名与挂牌面板互通；覆盖圈半径 800m；改动写存档并进撤销（命名站改名/删除除外）。</div>`;
}
function metroSelectLine(i){
  if(i<0||i>=metro.length)return;
  metroSel=i;metroMode="select";metroPending=[];metroExtend=null;path=[];drawing=false;metroDrag=null;metroSnap=null;
  renderMetroPanel(true);requestPreview();requestRender();
}
function metroSetMode(mode){
  if(mode!=="draw"&&mode!=="select"&&mode!=="add"&&mode!=="del"&&mode!=="extend")return;
  if((mode==="add"||mode==="del"||mode==="extend")&&metroSel<0){toast("先在列表/地图上选一条线路");return;}
  metroPending=[];metroExtend=null;metroDrag=null;path=[];drawing=false;metroSnap=null;
  if(mode==="extend"){metroStartExtend(1);return;}
  metroMode=mode;renderMetroPanel(true);requestPreview();requestRender();
  toast(mode==="draw"?"画新线：点起点→拐点→双击/回车完成":mode==="add"?"加站：点选中线路附近（Esc 结束）":mode==="del"?"删站：点站点（Esc 结束）":"选择/查看：点线路或站点");
}
function metroStartExtend(end){
  if(metroSel<0||!metro[metroSel]){toast("先选一条线路");return;}
  const m=metro[metroSel],pts=m.pts||[];if(pts.length<2){toast("这条线还没画完");return;}
  const ep=end?pts[pts.length-1]:pts[0];
  metroMode="extend";metroExtend={line:metroSel,end:end?1:0};metroPending=[{x:ep.x,y:ep.y}];metroSnap={x:ep.x,y:ep.y,kind:"endpoint",label:end?"终点":"起点"};path=[{x:ep.x,y:ep.y}];metroDrag=null;drawing=false;
  renderMetroPanel(true);requestPreview();requestRender();
  toast("延长 "+metroLineName(metroSel)+"：从"+(end?"终点":"起点")+"继续点/拖（双击/回车完成，Esc 取消）");
}
function metroStationsOnLine(i){const net=metroNetworkData();const L=net.find(x=>x.i===i);return L?L.stations:[];}
function metroDrawSnap(wx,wy,forStart){
  // 1) 站点吸附（跨线换乘/同线接站）：≤260m
  let best=null;
  for(let i=0;i<metro.length;i++){
    for(const st of metroStationsOnLine(i)){
      const d=Math.hypot(st.x-wx,st.y-wy);
      if(d<=260&&(!best||d<best.d))best={d,kind:"station",line:i,st};
    }
  }
  if(best)return{x:+best.st.x.toFixed(1),y:+best.st.y.toFixed(1),kind:"station",line:best.line,label:"站点"+(best.st.name?("「"+best.st.name+"」"):"")};
  // 2) 起笔吸附已有线路（接驳/共线起点）：≤120m
  if(forStart){
    for(let i=0;i<metro.length;i++){
      const p=metro[i]&&metro[i].pts;if(!p||p.length<2)continue;
      for(let k=1;k<p.length;k++){
        const a=p[k-1],b=p[k],dx=b.x-a.x,dy=b.y-a.y,L2=dx*dx+dy*dy||1;let t=((wx-a.x)*dx+(wy-a.y)*dy)/L2;t=Math.max(0,Math.min(1,t));
        const qx=a.x+dx*t,qy=a.y+dy*t,d=Math.hypot(wx-qx,wy-qy);
        if(d<=120&&(!best||d<best.d))best={d,kind:"line",line:i,x:qx,y:qy};
      }
    }
    if(best)return{x:+best.x.toFixed(1),y:+best.y.toFixed(1),kind:"line",line:best.line,label:"线路 M"+(best.line+1)};
  }
  return{x:+wx.toFixed(1),y:+wy.toFixed(1),kind:null,label:""};
}
function metroHitAt(cx,cy){
  const net=metroNetworkData();let best=null;
  for(const L of net){
    for(let k=0;k<L.stations.length;k++){
      const st=L.stations[k],p=w2s(st.x,st.y),d=Math.hypot(cx-p.x,cy-p.y);
      if(d<=13&&(!best||d<best.d))best={d,kind:"station",line:L.i,st,idx:k};
    }
    const pts=L.pts||[];
    for(let k=1;k<pts.length;k++){
      const a=w2s(pts[k-1].x,pts[k-1].y),b=w2s(pts[k].x,pts[k].y),dx=b.x-a.x,dy=b.y-a.y,L2=dx*dx+dy*dy||1;
      let t=((cx-a.x)*dx+(cy-a.y)*dy)/L2;t=Math.max(0,Math.min(1,t));
      const d=Math.hypot(cx-(a.x+dx*t),cy-(a.y+dy*t));
      if(d<=9&&(!best||d<best.d-3))best={d,kind:"line",line:L.i};
    }
  }
  return best;
}
function metroSelectAt(cx,cy){
  const hit=metroHitAt(cx,cy);
  if(hit){metroSel=hit.line;metroMode="select";metroPending=[];metroExtend=null;path=[];metroSnap=hit.kind==="station"?{x:hit.st.x,y:hit.st.y,kind:"station",line:hit.line,label:"站点"}:null;toast("已选中 "+(metroLineName(hit.line)));renderMetroPanel(true);requestPreview();requestRender();return;}
  metroSel=-1;metroSnap=null;renderMetroPanel(true);requestPreview();requestRender();
}
function metroDown(e,w){
  if(metroMode==="add"){metroAddStationAt(w);return;}
  if(metroMode==="del"){metroDeleteStationAt(w);return;}
  if(metroMode!=="draw"&&metroMode!=="extend")return;
  if(metroMode==="extend"&&!metroExtend)return;
  const start=metroDrawSnap(w.x,w.y,true);
  if(!metroPending.length)metroPending=[start];
  else{const last=metroPending[metroPending.length-1];if(Math.hypot(last.x-start.x,last.y-start.y)>10)metroPending.push(start);}
  metroDrag={x:e.clientX,y:e.clientY,raw:w};drawing=true;metroHover={x:w.x,y:w.y};metroSnap=start;
  path=metroPending.slice();requestPreview();requestRender();
}
function metroMove(e){
  const w=s2w(e.clientX,e.clientY);metroHover={x:w.x,y:w.y};
  if(metroMode==="draw"||metroMode==="extend"){
    if(!metroPending.length){metroSnap=null;path=[];requestPreview();return;}
    const snap=metroDrawSnap(w.x,w.y,metroPending.length===0);
    metroSnap=snap;path=metroPending.concat([snap]);requestPreview();return;
  }
  if(metroMode==="add"){
    if(metroSel<0){metroSnap=null;requestPreview();return;}
    const sp=nearestMetroPoint(w.x,w.y,metroSel);
    metroSnap=sp?{x:sp.x,y:sp.y,kind:"line",line:metroSel,label:"加站（偏移 "+Math.round(sp.dist)+"m）"}:null;
    requestPreview();return;
  }
  if(metroMode==="del"){
    if(metroSel<0){metroSnap=null;requestPreview();return;}
    let best=null;
    for(const st of metroStationsOnLine(metroSel)){const d=Math.hypot(st.x-w.x,st.y-w.y);if(d<=Math.max(80,15/cam.scale)&&(!best||d<best.d))best={d,st};}
    metroSnap=best?{x:best.st.x,y:best.st.y,kind:"del",line:metroSel,label:"删站"}:null;
    requestPreview();return;
  }
  if(metroMode==="select"){
    const hit=metroHitAt(e.clientX,e.clientY);
    if(hit){const st=hit.kind==="station"?hit.st:null;metroSnap=st?{x:st.x,y:st.y,kind:"station",line:hit.line,label:"点选线路"}:null;cv.style.cursor="pointer";}
    else{metroSnap=null;cv.style.cursor="";}
    requestPreview();
  }
}
function metroUp(e){
  if(!drawing||!metroDrag)return;
  const dn=metroDrag;metroDrag=null;drawing=false;
  if(metroMode!=="draw"&&metroMode!=="extend"){path=[];return;}
  const w=s2w(e.clientX,e.clientY);
  const moved=Math.hypot(e.clientX-dn.x,e.clientY-dn.y)>7;
  const end=metroDrawSnap(w.x,w.y,false);
  if(moved){
    const last=metroPending[metroPending.length-1];
    if(!last||Math.hypot(last.x-end.x,last.y-end.y)>8)metroPending.push(end);
    metroFinish();
  }else{
    metroSnap=end;path=metroPending.slice();requestPreview();renderMetroPanel();
  }
}
function metroFinish(){
  if(metroMode!=="draw"&&metroMode!=="extend")return;
  const pend=metroPending.map(p=>({x:p.x,y:p.y}));
  if(pend.length<2){toast("至少需要两个点：点起点再点终点，或直接拖一条线");return;}
  if(metroMode==="extend"){
    if(!metroExtend||!metro[metroExtend.line]){metroPending=[];path=[];metroMode="select";return;}
    const ex=metroExtend,line=metro[ex.line],old=JSON.parse(JSON.stringify(line));
    let addLen=0;for(let i=1;i<pend.length;i++)addLen+=Math.hypot(pend[i].x-pend[i-1].x,pend[i].y-pend[i-1].y);
    if(addLen<180){toast("延长太短（至少 180m）");return;}
    const ext=pend.slice(1).map(p=>({x:+p.x.toFixed(1),y:+p.y.toFixed(1)}));
    const oldPts=(line.pts||[]).map(p=>({x:p.x,y:p.y}));
    line.pts=ex.end===1?oldPts.concat(ext):ext.slice().reverse().concat(oldPts);
    line.auto=true; // 旧命名线延长后启用自动站（命名站保留并合并）
    recMetroMod(line,old);commitEdit("延长地铁");saveWorld();
    metroPending=[];metroExtend=null;metroSnap=null;metroMode="select";path=[];drawing=false;
    const net=metroNetworkData(),L=net.find(x=>x.i===ex.line);
    const msg="已延长 "+metroLineName(ex.line)+" · 现 "+(L?L.stations.length:0)+" 站 · "+(metroLineLenOf(line)/1000).toFixed(2)+" km（Ctrl+Z 可撤销）";
    toast(msg);renderMetroPanel(true);requestPreview();requestRender();return;
  }
  let len=0;for(let i=1;i<pend.length;i++)len+=Math.hypot(pend[i].x-pend[i-1].x,pend[i].y-pend[i-1].y);
  if(len<400){toast("地铁线太短（至少 400m）");return;}
  let loop=false;
  if(pend.length>=3&&Math.hypot(pend[0].x-pend[pend.length-1].x,pend[0].y-pend[pend.length-1].y)<=160&&len>=900){
    pend[pend.length-1]={x:pend[0].x,y:pend[0].y};loop=true;
    len=0;for(let i=1;i<pend.length;i++)len+=Math.hypot(pend[i].x-pend[i-1].x,pend[i].y-pend[i-1].y);
  }
  const used=new Set(metro.map((m,i)=>m&&(m.color||METRO_COLORS[i%METRO_COLORS.length])).filter(Boolean));
  const color=METRO_COLORS.find(c=>!used.has(c))||METRO_COLORS[metro.length%METRO_COLORS.length];
  const pts=pend.map(p=>({x:+p.x.toFixed(1),y:+p.y.toFixed(1)}));
  const m={pts,auto:true,color};if(loop)m.loop=true;
  metro.push(m);recMetroAdd(m);commitEdit("地铁");saveWorld();
  metroSel=metro.length-1;metroMode="select";metroPending=[];metroSnap=null;metroExtend=null;path=[];drawing=false;
  const net=metroNetworkData(),L=net.find(x=>x.i===metroSel);
  const msg="已新建 "+metroDLine(metroSel)+" · "+(L?L.stations.length:0)+" 站 · "+(len/1000).toFixed(2)+" km"+(loop?"（环线）":"")+"（Ctrl+Z 可撤销）";
  toast(msg);renderMetroPanel(true);requestPreview();requestRender();
}
function metroAddStationAt(w){
  if(metroSel<0||!metro[metroSel]){toast("先在列表里选一条线路，再点「加站」");return;}
  const line=metro[metroSel],snap=nearestMetroPoint(w.x,w.y,metroSel);
  if(!snap||snap.dist>500){toast("点选中线路附近（≤500m）才能加站");return;}
  const cur=metroStationsOnLine(metroSel);
  if(cur.some(st=>Math.hypot(st.x-snap.x,st.y-snap.y)<110)){toast("这里已有站（≤110m）");return;}
  const legacy=!line.auto&&Array.isArray(window.__bcityMetroStations)&&window.__bcityMetroStations.length>0;
  if(legacy){
    const arr=(window.__bcityMetroStations||[]).slice();
    const nm="地铁站 "+(arr.length+1);
    arr.push({name:nm,x:Math.round(snap.x),y:Math.round(snap.y)});
    window.__bcityMetroStations=arr;saveWorld();invalidateRoads();requestRender();
    toast("已加站："+nm+"（吸附偏移 "+Math.round(snap.dist)+"m · 命名层）");renderMetroPanel(true);return;
  }
  const old=JSON.parse(JSON.stringify(line));
  line.extraStations=(Array.isArray(line.extraStations)?line.extraStations:[]).concat([{x:Math.round(snap.x),y:Math.round(snap.y),name:"手动站 "+((line.extraStations||[]).length+1)}]);
  recMetroMod(line,old);commitEdit("地铁加站");saveWorld();
  toast("已加站：手动站 "+line.extraStations.length+"（吸附偏移 "+Math.round(snap.dist)+"m · Ctrl+Z 可撤销）");renderMetroPanel(true);requestPreview();requestRender();
}
function metroDeleteStationObj(st){
  if(!st||metroSel<0||!metro[metroSel])return;
  if(st.kind==="named"){
    const arr=(window.__bcityMetroStations||[]).slice();let bi=-1,bd=Infinity;
    for(let i=0;i<arr.length;i++){const d=Math.hypot((+arr[i].x||0)-st.x,(+arr[i].y||0)-st.y);if(d<bd){bd=d;bi=i;}}
    if(bi>=0){const nm=arr[bi].name||"站点";arr.splice(bi,1);if(arr.length)window.__bcityMetroStations=arr;else delete window.__bcityMetroStations;saveWorld();requestRender();toast("已删除站点："+nm+"（命名层，不撤销）");renderMetroPanel(true);}return;
  }
  const line=metro[metroSel],old=JSON.parse(JSON.stringify(line));
  if(st.kind==="manual"){
    const ex=Array.isArray(line.extraStations)?line.extraStations.slice():[];let bi=-1,bd=Infinity;
    for(let i=0;i<ex.length;i++){const d=Math.hypot((+ex[i].x||0)-st.x,(+ex[i].y||0)-st.y);if(d<bd){bd=d;bi=i;}}
    if(bi>=0)ex.splice(bi,1);
    if(ex.length)line.extraStations=ex;else delete line.extraStations;
    recMetroMod(line,old);commitEdit("地铁删站");saveWorld();toast("已删除手动站（Ctrl+Z 可撤销）");renderMetroPanel(true);requestPreview();requestRender();return;
  }
  // auto
  line.dropStations=(Array.isArray(line.dropStations)?line.dropStations:[]).concat([{x:Math.round(st.x),y:Math.round(st.y)}]);
  recMetroMod(line,old);commitEdit("地铁删站");saveWorld();toast("已删除自动站（Ctrl+Z 可撤销）");renderMetroPanel(true);requestPreview();requestRender();
}
function metroDeleteStationAt(w){
  if(metroSel<0||!metro[metroSel]){toast("先选一条线路");return;}
  let best=null;const rad=Math.max(80,15/cam.scale);
  for(const st of metroStationsOnLine(metroSel)){const d=Math.hypot(st.x-w.x,st.y-w.y);if(d<=rad&&(!best||d<best.d))best={d,st};}
  if(!best){toast("点站点附近（≤"+Math.round(rad)+"m）删站");return;}
  metroDeleteStationObj(best.st);
}
function metroDeleteStationByIndex(idx){
  if(metroSel<0)return;
  const st=metroStationsOnLine(metroSel)[idx];if(st)metroDeleteStationObj(st);
}
function metroStationRename(idx,val){
  if(metroSel<0)return;
  const st=metroStationsOnLine(metroSel)[idx];if(!st)return;
  const nm=(val||"").trim();if(!nm){toast("站名不能为空");renderMetroPanel(true);return;}
  if(st.kind==="auto"){toast("自动站不可改名；可先加手动站");renderMetroPanel(true);return;}
  if(st.kind==="named"){
    const arr=(window.__bcityMetroStations||[]).slice();let bi=-1,bd=Infinity;
    for(let i=0;i<arr.length;i++){const d=Math.hypot((+arr[i].x||0)-st.x,(+arr[i].y||0)-st.y);if(d<bd){bd=d;bi=i;}}
    if(bi>=0){arr[bi].name=nm;window.__bcityMetroStations=arr;saveWorld();requestRender();toast("已改名："+nm);renderMetroPanel(true);}
    return;
  }
  const line=metro[metroSel],old=JSON.parse(JSON.stringify(line));const ex=Array.isArray(line.extraStations)?line.extraStations.slice():[];let bi=-1,bd=Infinity;
  for(let i=0;i<ex.length;i++){const d=Math.hypot((+ex[i].x||0)-st.x,(+ex[i].y||0)-st.y);if(d<bd){bd=d;bi=i;}}
  if(bi>=0){ex[bi].name=nm;line.extraStations=ex;recMetroMod(line,old);commitEdit("地铁站改名");saveWorld();requestRender();toast("已改名："+nm+"（Ctrl+Z 可撤销）");renderMetroPanel(true);}
}
function metroLineRename(val){
  if(metroSel<0||!metro[metroSel])return;
  const nm=(val||"").trim().slice(0,16),line=metro[metroSel],old=JSON.parse(JSON.stringify(line));
  if((line.name||"")===nm){renderMetroPanel(true);return;}
  if(nm)line.name=nm;else delete line.name;
  recMetroMod(line,old);commitEdit("地铁改名");saveWorld();renderMetroPanel(true);requestRender();toast("已改名："+(nm||("地铁 "+(metroSel+1)+" 号线")));
}
function metroLineColor(color){
  if(metroSel<0||!metro[metroSel]||!METRO_COLORS.includes(color))return;
  const line=metro[metroSel],old=JSON.parse(JSON.stringify(line));
  if(line.color===color)return;
  line.color=color;recMetroMod(line,old);commitEdit("地铁换色");saveWorld();renderMetroPanel(true);requestRender();toast("已换色："+color);
}
function metroDeleteLine(){
  if(metroSel<0||!metro[metroSel]){toast("先选一条线路");return;}
  const i=metroSel,name=metroLineName(i),line=metro[i];
  recMetroDrop(line);metro.splice(i,1);commitEdit("拆地铁");saveWorld();
  metroSel=-1;metroMode="select";metroPending=[];metroExtend=null;path=[];drawing=false;
  toast("已拆掉 "+name+"（Ctrl+Z 可撤销）");renderMetroPanel(true);requestPreview();requestRender();
}
function metroEsc(){
  if(metroPending.length){metroPending=[];metroDrag=null;drawing=false;path=[];metroSnap=null;if(metroMode==="extend"){metroMode="select";metroExtend=null;}requestPreview();renderMetroPanel(true);toast("已取消当前画线");return true;}
  if(metroMode==="add"||metroMode==="del"||metroMode==="extend"){metroMode="select";metroExtend=null;metroSnap=null;path=[];requestPreview();renderMetroPanel(true);toast("已结束当前操作");return true;}
  return false;
}
function metroPanelClick(ev){
  const t=ev.target.closest("[data-mp],[data-mp-line],[data-mp-mode],[data-mp-color],[data-mp-stdel]");if(!t)return;
  ev.stopPropagation();
  if(t.dataset.mpLine!==undefined){metroSelectLine(+t.dataset.mpLine);return;}
  if(t.dataset.mpMode){metroSetMode(t.dataset.mpMode);return;}
  if(t.dataset.mpColor){metroLineColor(t.dataset.mpColor);return;}
  if(t.dataset.mpStdel!==undefined){metroDeleteStationByIndex(+t.dataset.mpStdel);return;}
  const a=t.dataset.mp;
  if(a==="rename"){const inp=document.querySelector("#mpNameInput");metroLineRename(inp?inp.value:"");return;}
  if(a==="ext-start"){metroStartExtend(0);return;}
  if(a==="ext-end"){metroStartExtend(1);return;}
  if(a==="del-line"){metroDeleteLine();return;}
  if(a==="cover"){metroCoverOn=!metroCoverOn;try{localStorage.setItem("bcity-metro-cover",metroCoverOn?"1":"0");}catch(e){}renderMetroPanel(true);requestRender();toast("地铁覆盖圈："+(metroCoverOn?"开":"关"));return;}
  if(a==="close"){const cb=document.querySelector('.tool[data-tool="cursor"]');if(cb)cb.click();return;}
}
function metroPanelChange(ev){
  const t=ev.target;
  if(t&&t.id==="mpNameInput"){metroLineRename(t.value);return;}
  if(t&&t.dataset&&t.dataset.mpStn!==undefined){metroStationRename(+t.dataset.mpStn,t.value);return;}
}
function metroPanelKey(ev){
  if(ev.key!=="Enter")return;
  const t=ev.target;
  if(t&&(t.id==="mpNameInput"||(t.dataset&&t.dataset.mpStn!==undefined))){ev.preventDefault();t.blur();}
}
function syncMetroUI(){
  const on=tool==="metro";
  if(on!==metroUIOn){
    metroUIOn=on;
    const p=document.getElementById("metroPanel");
    if(on){
      metroMode="draw";metroPending=[];metroExtend=null;metroDrag=null;metroSnap=null;metroHover=null;metroPress=null;path=[];drawing=false;
      metroSel=metro.length?metro.length-1:-1;
      if(p)p.classList.add("on");document.body.classList.add("metro-mode");
      metroPanelSig="";renderMetroPanel(true);
      clearInterval(metroPanelTimer);metroPanelTimer=setInterval(()=>{if(tool==="metro"){try{renderMetroPanel();}catch(e){}}},900);
    }else{
      metroPending=[];metroExtend=null;metroDrag=null;metroSnap=null;metroHover=null;metroPress=null;path=[];drawing=false;
      if(p)p.classList.remove("on");document.body.classList.remove("metro-mode");
      clearInterval(metroPanelTimer);metroPanelTimer=0;
    }
  }
  if(on&&!metroPanelSig)renderMetroPanel(true);
}

// ---- 道路美术 P0 ----
// ===== v201 路口/连接：按臂构造路口多边形（转角圆滑、人行道/路缘包角、标线止于路口）=====
function v200RoadRank(l){return l==="express"?3:l==="avenue"?2:l==="street"?1:0;}
// ===== v201 路口/连接渲染（缓存版）=====
// 思路：每个路口 = 圆盘 + 各臂圆角矩形并集（非零环绕一次填充）；同层与道路带同宽、对齐；
// 路口几何（臂/锚点/斑马线位置）按 roadRevision+scale 缓存，平移不再重算；斑马线仅大道路口、街×街/快速路/匝道汇入不画。
// 相邻 20m 的旧匝道汇入/主路 T 口各自成小路口（两遍绘制：先边后路，避免边线压住邻居路面）。
let v200JCache=new Map();
const v200JKey=()=>String(roadRevision)+"|"+cam.scale.toFixed(3);
function v200LayerHalf(a,layer){
  if(layer==="surface")return a.surfHalf;
  if(layer==="casing")return a.surfHalf+a.caseHalf;
  const curb=a.surfHalf+a.caseHalf+(a.sw>0?0.55*Math.min(1.6,v200ScaleGrow(cam.scale)):0);
  if(layer==="curb")return curb;
  return curb+(a.sw>0?a.sw:0);
}
function v200SidewalkRadius(info){let R=0;for(const a of info.arms)R=Math.max(R,a.d0*cam.scale+v200LayerHalf(a,"side"));return R;}
function v200JunctionInfo(cx,cy,gvis,scale){
  const arms=[];
  for(const r of gvis){
    if(!r.pts||r.pts.length<2)continue;
    const bb=roadBB(r);
    if(cx<bb.x0-24||cx>bb.x1+24||cy<bb.y0-24||cy>bb.y1+24)continue;
    const P=roadSmoothPts(r),lvl=r.level||"street";
    const surfHalf=roadWidthPx(lvl,scale)*(r.ramp?0.8:1)/2;
    const caseHalf=roadCasePx(lvl,scale)/2;
    const g=v200ScaleGrow(scale),sw=(!r.ramp&&lvl==="avenue")?1.5*g:(!r.ramp&&lvl==="street")?1.0*g:0;
    let ad0=Infinity,ax=0,ay=0,ai=1,at=0;
    for(let i=1;i<P.length;i++){
      const A=P[i-1],B=P[i],dx=B.x-A.x,dy=B.y-A.y,L2=dx*dx+dy*dy;if(L2<1e-6)continue;
      let t=((cx-A.x)*dx+(cy-A.y)*dy)/L2;t=Math.max(0,Math.min(1,t));
      const qx=A.x+dx*t,qy=A.y+dy*t,d=Math.hypot(cx-qx,cy-qy);
      if(d<ad0){ad0=d;ax=qx;ay=qy;ai=i;at=t;}
    }
    if(ad0>15)continue;
    const cand=[ai];if(at<0.25&&ai>1)cand.push(ai-1);if(at>0.75&&ai<P.length-1)cand.push(ai+1);
    const done=new Set();
    for(const si of cand){
      const A=P[si-1],B=P[si],dx=B.x-A.x,dy=B.y-A.y,L2=dx*dx+dy*dy;if(L2<1e-6)continue;
      let t=((ax-A.x)*dx+(ay-A.y)*dy)/L2;t=Math.max(0,Math.min(1,t));
      if(Math.hypot(ax-(A.x+dx*t),ay-(A.y+dy*t))>4)continue;
      const len=Math.sqrt(L2),ux=dx/len,uy=dy/len;
      // 一次遍历求两向延伸；方向键去重（同路多段）
      let pmax=-1e9,pmin=1e9;
      for(const q of P){const pr=(q.x-ax)*ux+(q.y-ay)*uy;if(pr>pmax)pmax=pr;if(pr<pmin)pmin=pr;}
      for(const sgn of [1,-1]){
        if(sgn>0?pmax<=1.5:pmin>=-1.5)continue;
        const vx=ux*sgn,vy=uy*sgn,ang=Math.atan2(vy,vx);
        const dk=r.level+"|"+Math.round(ang*10);
        if(done.has(dk))continue;done.add(dk);
        let merged=false;
        for(const a of arms){
          const da=Math.abs(Math.atan2(Math.sin(a.ang-ang),Math.cos(a.ang-ang)));
          if((a.road===r&&da<0.55)||(a.road!==r&&da<0.12)){
            const rk=v200RoadRank(lvl),ak=v200RoadRank(a.level);
            if(rk>ak||(rk===ak&&surfHalf>a.surfHalf)){a.ang=ang;a.ux=vx;a.uy=vy;a.level=lvl;a.road=r;a.surfHalf=surfHalf;a.caseHalf=caseHalf;a.ramp=!!r.ramp;a.sw=sw;a.rank=rk;a.d0=ad0;a.ax=ax;a.ay=ay;}
            merged=true;break;
          }
        }
        if(!merged)arms.push({ang,ux:vx,uy:vy,level:lvl,road:r,surfHalf,caseHalf,ramp:!!r.ramp,sw,rank:v200RoadRank(lvl),d0:ad0,ax,ay});
      }
    }
  }
  if(arms.length<2)return null;
  arms.sort((a,b)=>a.ang-b.ang);
  let majorArm=arms[0];
  for(const a of arms)if(a.rank>majorArm.rank||(a.rank===majorArm.rank&&a.surfHalf>majorArm.surfHalf))majorArm=a;
  const swMax=Math.max(...arms.map(a=>a.sw+0.55));
  return {cx,cy,arms,majorArm,major:majorArm.level,hasRamp:arms.some(a=>a.ramp),swMax};
}
function v200BuildJunctions(junc,gvis){
  const raw=[];
  for(const j of junc){if(raw.some(q=>Math.hypot(q.x-j.x,q.y-j.y)<6))continue;raw.push({x:j.x,y:j.y});}
  const infos=[];const scale=cam.scale;
  for(const n of raw){const info=v200JunctionInfo(n.x,n.y,gvis,scale);if(info)infos.push(info);}
  // 预计算斑马线（世界坐标 + 像素长宽），避免每帧 O(n²) 邻居检查
  for(const info of infos){
    info.cwList=[];
    if(info.major!=="avenue"||info.hasRamp||info.arms.length<3)continue;
    const Rside=v200SidewalkRadius(info);
    for(const arm of info.arms){
      if(arm.ramp||arm.level==="express"||(arm.level!=="avenue"&&arm.level!=="street"))continue;
      const half=arm.surfHalf*0.88;if(half<2.4)continue;
      const len=(arm.level==="avenue"?7.0:5.6)*Math.min(1.5,v200ScaleGrow(scale));
      const fromAnchor=Rside+6+2.2+len/2;
      let tooClose=false;
      for(const o of infos){
        if(o===info)continue;
        const dx=o.cx-arm.ax,dy=o.cy-arm.ay;
        const proj=dx*arm.ux+dy*arm.uy,perp=Math.abs(dx*(-arm.uy)+dy*arm.ux);
        if(proj>0&&perp*scale<45&&proj*scale<fromAnchor+len+14){tooClose=true;break;}
      }
      if(tooClose)continue;
      const d=fromAnchor/scale;
      info.cwList.push({x:arm.ax+arm.ux*d,y:arm.ay+arm.uy*d,ux:arm.ux,uy:arm.uy,len,half,surf:(V200[arm.level]||V200.street).surf,level:arm.level});
    }
  }
  return infos;
}
function v200JunctionShape(info,layer,ctx){
  const {c,arms}=info;let R=0;
  for(const a of arms){const hw=v200LayerHalf(a,layer);R=Math.max(R,a.d0*cam.scale+hw);}
  ctx.beginPath();ctx.arc(c.x,c.y,R,0,Math.PI*2);
  for(const a of arms){
    const hw=v200LayerHalf(a,layer);
    const back=a.d0*cam.scale+5,fwd=R+6;
    ctx.save();ctx.translate(a.axs,a.ays);ctx.rotate(Math.atan2(a.uy,a.ux));ctx.rect(-back,-hw,fwd+back,hw*2);ctx.restore();
  }
}
function drawJunctionsV200(junc,gvis,alphaOf){
  const fine=cam.scale>=0.42;
  const key=v200JKey()+"|"+junc.length;
  let all=v200JCache.get(key);
  if(!all){all=v200BuildJunctions(junc,gvis);if(v200JCache.size>6)v200JCache.clear();v200JCache.set(key,all);}
  // 只画视野内；屏幕坐标每帧更新（平移只做这一层）
  const infos=[];
  for(const info of all){
    const q=w2s(info.cx,info.cy);if(q.x<-180||q.x>W+180||q.y<-180||q.y>H+180)continue;
    info.c=q;for(const a of info.arms){const p=w2s(a.ax,a.ay);a.axs=p.x;a.ays=p.y;}
    infos.push(info);
  }
  const al=info=>alphaOf(info.majorArm.road.level);
  // Pass 1：人行道/路缘/边
  for(const info of infos){
    const a=al(info);if(a<=0.02)continue;ctx.globalAlpha=a;
    if(fine&&info.swMax>0){
      ctx.fillStyle=V200.avenue.side;v200JunctionShape(info,"side",ctx);ctx.fill();
      ctx.fillStyle=V200.avenue.curb;v200JunctionShape(info,"curb",ctx);ctx.fill();
    }
    const col=V200[info.majorArm.level]||V200.street;
    ctx.fillStyle=col.edge;v200JunctionShape(info,"casing",ctx);ctx.fill();
    ctx.globalAlpha=1;
  }
  // Pass 2：路面（等级高的后画）
  const order=[...infos].sort((x,y)=>x.majorArm.rank-y.majorArm.rank);
  for(const info of order){
    const a=al(info);if(a<=0.02)continue;ctx.globalAlpha=a;
    const col=V200[info.majorArm.level]||V200.street;
    ctx.fillStyle=col.surf;v200JunctionShape(info,"surface",ctx);ctx.fill();ctx.globalAlpha=1;
  }
  // Pass 3：斑马线（预计算位置）
  if(fine)for(const info of infos){
    if(!info.cwList||!info.cwList.length)continue;
    for(const cw of info.cwList){
      const p=w2s(cw.x,cw.y);
      ctx.save();ctx.translate(p.x,p.y);ctx.rotate(Math.atan2(cw.uy,cw.ux));
      ctx.fillStyle=cw.surf;ctx.fillRect(-(cw.len/2+0.8),-(cw.half/0.88+0.6),cw.len+1.6,(cw.half/0.88+0.6)*2);
      ctx.fillStyle="rgba(251,245,231,.84)";
      const nS=cw.level==="avenue"?4:3,pitch=(cw.half*2)/nS,sw=Math.max(1.2,Math.min(2.0,pitch*0.46));
      for(let i=0;i<nS;i++){const yy=-cw.half+(i+.5)*pitch;ctx.fillRect(-cw.len/2,yy-sw/2,cw.len,sw);}
      // 停止线：斑马线外侧、进口半幅（右侧）；宽 1.8px、低对比
      ctx.fillStyle="rgba(251,245,231,.78)";ctx.fillRect(cw.len/2+4,-cw.half*0.82,1.8,cw.half*0.82);
      ctx.restore();
    }
  }
  return infos;
}
let v200OverCache={key:"",map:new Map()};
function v200OverpassCrossings(){
  const key=String(roadRevision);
  if(v200OverCache.key===key)return v200OverCache.map;
  const map=new Map();
  const elevs=roads.filter(r=>r.elev&&r.pts&&r.pts.length>1);
  const grounds=roads.filter(r=>!r.elev&&!r.ramp&&r.pts&&r.pts.length>1);
  for(const er of elevs){
    const E=roadSmoothPts(er),cs=[];
    for(const gr of grounds){
      const G=roadSmoothPts(gr);
      for(let i=1;i<E.length;i++)for(let j=1;j<G.length;j++){
        const h=segIntersect(E[i-1],E[i],G[j-1],G[j]);if(!h)continue;
        if(cs.some(q=>Math.hypot(q.x-h.x,q.y-h.y)<24))continue;
        cs.push({x:h.x,y:h.y,w:ROAD_W[gr.level]||17});
      }
    }
    cs.sort((a,b)=>b.w-a.w);map.set(er,cs);
  }
  v200OverCache={key,map};return map;
}
function drawRoadsV200(junc,orderedRoads,inView,alphaOf){
  const V=V200;const fine=cam.scale>=0.42,mid=cam.scale>=0.30;
  let roadsDrawn=0;
  const vis=[];
  for(const r of orderedRoads){if(!r.pts||r.pts.length<2)continue;const a=alphaOf(r.level);if(a<=0.02)continue;if(!inView(roadBB(r)))continue;vis.push(r);}
  const gvis=vis.filter(r=>!r.elev),evis=vis.filter(r=>r.elev);roadsDrawn=vis.length;
  const aOf=r=>alphaOf(r.level);
  // A. 桥下：重影 + 水面桥墩
  for(const r of gvis){
    const runs=roadBridgeRuns(r);if(!runs.length)continue;
    const wpx=roadWidthPx(r.level,cam.scale),casePx=roadCasePx(r.level,cam.scale),a=aOf(r);
    ctx.globalAlpha=a;
    for(const run of runs){
      const ra=Math.max(0,run.i0),rb=Math.min(r.pts.length-1,run.i1+1);
      const runPts=r.pts.slice(ra,rb+1);
      if(mid)v200Stroke(runPts,V.bridge.shadow,wpx+casePx+Math.max(3,5*cam.scale),2.4,3.6,null,'butt');
      if(fine){
        let acc=0,next=75;
        for(let i=ra+1;i<=rb;i++){
          const A=r.pts[i-1],B=r.pts[i],L=Math.hypot(B.x-A.x,B.y-A.y);if(L<1e-6)continue;
          while(acc+L>=next){const t=(next-acc)/L;const q=w2s(A.x+(B.x-A.x)*t,A.y+(B.y-A.y)*t);const pr=Math.max(2.2,2.8*cam.scale+1.2);
            ctx.fillStyle="rgba(60,80,80,.22)";ctx.beginPath();ctx.ellipse(q.x+1.8,q.y+2.8,pr*1.7,pr,0,0,Math.PI*2);ctx.fill();
            ctx.fillStyle=V.bridge.pier;ctx.beginPath();ctx.ellipse(q.x,q.y,pr*1.5,pr*.86,0,0,Math.PI*2);ctx.fill();next+=95;}
          acc+=L;
        }
      }
    }
    ctx.globalAlpha=1;
  }
  // B. 人行道 + 路缘（2km，大道/主街；整条折线画，桥段跳过，避免圆头“串珠”）
  if(fine)for(const r of gvis){
    if(r.ramp||(r.level!=="avenue"&&r.level!=="street"))continue;
    const wpx=roadWidthPx(r.level,cam.scale),casePx=roadCasePx(r.level,cam.scale),a=aOf(r);
    const g=v200ScaleGrow(cam.scale),sw=(r.level==="avenue"?1.5:1.0)*g,curbW=0.55*Math.min(1.6,g);ctx.globalAlpha=a;
    for(const run of v200NonBridgeRuns(r)){
      v200Stroke(run,V[r.level].side,wpx+casePx+2*(sw+curbW),0,0,null,'round');
      v200Stroke(run,V[r.level].curb,wpx+casePx+2*curbW,0,0,null,'round');
    }
    ctx.globalAlpha=1;
  }
  // C. casing + surface：整条折线（连续、无串珠）；桥段再以桥面覆盖；匝道轻影
  for(const r of gvis){
    const a=aOf(r);const ff=r.ramp?0.8:1;const wpx=roadWidthPx(r.level,cam.scale)*ff,casePx=roadCasePx(r.level,cam.scale),rib=roadRibbonSpec(r.level,wpx);
    const offs=rib.dual?[-rib.off,rib.off]:[0],P=roadSmoothPts(r);
    const edge=r.ramp?V.avenue.edge:(V[r.level]||V.street).edge;
    const surf=r.ramp?V.avenue.surf:(V[r.level]||V.street).surf;
    ctx.globalAlpha=a*((r.ramp&&!fine)?0.86:1);
    if(r.ramp&&mid){for(const o of offs)v200Stroke(v200OffsetWorld(P,o),"rgba(42,52,60,.17)",(rib.dual?rib.laneW:wpx)+casePx+3,1.6,2.4,null,'round');}
    for(const o of offs){const Q=v200OffsetWorld(P,o);v200Stroke(Q,edge,(rib.dual?rib.laneW:wpx)+casePx,0,0,null,'round');v200Stroke(Q,surf,rib.dual?rib.laneW:wpx,0,0,null,'round');}
    // 桥段：深边+桥面覆盖
    const runs=roadBridgeRuns(r);
    for(const run of runs){
      const ra=Math.max(0,run.i0),rb=Math.min(r.pts.length-1,run.i1+1);
      const RP=r.pts.slice(ra,rb+1);
      for(const o of offs){const Q=v200OffsetWorld(RP,o);v200Stroke(Q,V.bridge.edge,(rib.dual?rib.laneW:wpx)+casePx+2.0,0,0,null,'butt');v200Stroke(Q,V.bridge.deck,rib.dual?rib.laneW:wpx,0,0,null,'butt');}
    }
    ctx.globalAlpha=1;
  }
  // D. 标线（按整条折线画，路口白盘会盖住；桥段由桥面覆盖后再补——这里全画，桥段标记与桥面相同风格）
  for(const r of gvis){
    if(r.level==="lane")continue;const a=aOf(r),wpx=roadWidthPx(r.level,cam.scale),P=roadSmoothPts(r),C=V[r.level]||V.street;
    ctx.globalAlpha=a;
    if(r.ramp){if(fine){ctx.globalAlpha=a*.78;v200Stroke(P,V.avenue.mark,Math.max(.9,1.0*cam.scale+.25),0,0,[7,8],'round');}ctx.globalAlpha=1;continue;}
    if(r.level==="express"){
      const rib=roadRibbonSpec(r.level,wpx),offs=rib.dual?[-rib.off,rib.off]:[0];
      if(fine){
        ctx.globalAlpha=a*.78;
        for(const o of offs)v200Stroke(v200OffsetWorld(P,o),C.mark,Math.max(.9,1.05*cam.scale+.25),0,0,[7,8],'butt');
        ctx.globalAlpha=a;
      }else{
        ctx.globalAlpha=a*.85;
        for(const s of [-1,1])v200Stroke(v200OffsetWorld(P,s*(wpx*.5-1.1)),C.mark,1.0,0,0,null,'butt');
        ctx.globalAlpha=a;
      }
    }else if(r.level==="avenue"){
      if(fine){
        ctx.globalAlpha=a*.94;
        for(const s of [-1,1])v200Stroke(v200OffsetWorld(P,s*1.15),C.yellow,Math.max(1.05,1.25*cam.scale+.25),0,0,null,'butt');
        ctx.globalAlpha=a*.78;
        for(const s of [-1,1])v200Stroke(v200OffsetWorld(P,s*wpx*.25),C.mark,Math.max(.85,1.0*cam.scale+.22),0,0,[7,8],'butt');
        ctx.globalAlpha=a;
      }else{
        ctx.globalAlpha=a*.9;v200Stroke(P,C.yellow,1.25,0,0,null,'butt');ctx.globalAlpha=a;
      }
    }else if(r.level==="street"){
      if(fine){ctx.globalAlpha=a*.72;v200Stroke(P,C.mark,Math.max(.85,1.0*cam.scale+.22),0,0,[7,8],'butt');ctx.globalAlpha=a;}
    }
    ctx.globalAlpha=1;
  }
  // E. 路口：按臂多边形（人行道/路缘/边/面）+ 规则斑马线（v201）
  drawJunctionsV200(junc,gvis,alphaOf);
  // F. 桥面护栏（细线）+ 桥面中线风格由 D 已画
  for(const r of gvis){
    const runs=roadBridgeRuns(r);if(!runs.length)continue;const wpx=roadWidthPx(r.level,cam.scale),a=aOf(r);
    ctx.globalAlpha=a;
    for(const run of runs){
      const ra=Math.max(0,run.i0),rb=Math.min(r.pts.length-1,run.i1+1);const pts=r.pts.slice(ra,rb+1);
      for(const s of [-1,1]){const o=s*(wpx/2+1.3);v200Stroke(v200OffsetWorld(pts,o),V.bridge.railDark,fine?2.2:1.5,0,0,null,'butt');v200Stroke(v200OffsetWorld(pts,o),V.bridge.rail,fine?1.0:.7,0,0,null,'butt');}
    }
    ctx.globalAlpha=1;
  }
  // H. 高架（重影→墩→边→面→中分/护栏/车道）
  for(const r of evis){
    const a=aOf(r),wpx=roadWidthPx(r.level,cam.scale),casePx=roadCasePx(r.level,cam.scale),rib=roadRibbonSpec(r.level,wpx);
    const offs=rib.dual?[-rib.off,rib.off]:[0],P=roadSmoothPts(r),C=V[r.level]||V.express;
    const ox=2.6+1.2*cam.scale,oy=3.8+1.8*cam.scale;
    ctx.globalAlpha=a;
    for(const o of offs)v200Stroke(v200OffsetWorld(P,o),V.shadow,(rib.dual?rib.laneW:wpx)+casePx+Math.max(3.5,5.5*cam.scale),ox,oy,null,'round');
    if(fine){
      let acc=0,next=65;
      for(let i=1;i<P.length;i++){
        const A=P[i-1],B=P[i],L=Math.hypot(B.x-A.x,B.y-A.y);if(L<1e-6)continue;
        while(acc+L>=next){const t=(next-acc)/L;const q=w2s(A.x+(B.x-A.x)*t,A.y+(B.y-A.y)*t);const pr=Math.max(2.2,2.8*cam.scale+1.1);
          ctx.fillStyle="rgba(50,48,42,.2)";ctx.beginPath();ctx.ellipse(q.x+1.6,q.y+2.6,pr*1.7,pr,0,0,Math.PI*2);ctx.fill();
          ctx.fillStyle=V.pier;ctx.beginPath();ctx.ellipse(q.x,q.y,pr*1.3,pr*.85,0,0,Math.PI*2);ctx.fill();next+=95;}
        acc+=L;
      }
    }
    for(const o of offs)v200Stroke(v200OffsetWorld(P,o),C.edge,(rib.dual?rib.laneW:wpx)+casePx,0,0,null,'butt');
    for(const o of offs)v200Stroke(v200OffsetWorld(P,o),C.surf,rib.dual?rib.laneW:wpx,0,0,null,'butt');
    if(r.level==="express")v200Stroke(P,C.median,Math.max(1.6,wpx*.15),0,0,null,'butt');
    for(const s of [-1,1]){v200Stroke(v200OffsetWorld(P,s*(wpx*.5+0.8)),C.rail,fine?1.3:1.0,0,0,null,'butt');v200Stroke(v200OffsetWorld(P,s*(wpx*.5+0.8)),"rgba(70,80,90,.5)",.6,0,0,null,'butt');}
    if(fine){
      if(r.level==="express"){
        ctx.globalAlpha=a*.8;for(const o of offs)for(const s of [-1,1])v200Stroke(v200OffsetWorld(P,o+s*(rib.laneW/6)),C.mark,Math.max(.9,1.05*cam.scale+.25),0,0,[7,8],'butt');ctx.globalAlpha=a;
      }else{
        ctx.globalAlpha=a*.78;for(const s of [-1,1])v200Stroke(v200OffsetWorld(P,s*wpx*.25),C.mark,Math.max(.85,1.0*cam.scale+.22),0,0,[7,8],'butt');ctx.globalAlpha=a;
      }
    }
    ctx.globalAlpha=1;
  }
  // I. 上跨注释：每条高架只标 1 处（优先跨最宽地面路），避开上一帧标签与已放注释；交点按 roadRevision 缓存
  if(fine&&!CLEAN){
    const prev=(window.__bcityLabels&&window.__bcityLabels.boxes)||[];
    const placed=[];let total=0;
    const xmap=v200OverpassCrossings();
    for(const er of evis){
      if(total>=5)break;
      const cands=xmap.get(er)||[];
      let done=false;
      for(const cand of cands.slice(0,3)){
        const p=w2s(cand.x,cand.y);if(p.x<-30||p.x>W+30||p.y<-30||p.y>H+30)continue;
        for(const [ox,oy] of [[10,-10],[10,13],[-70,-10],[-70,13],[16,-22],[-76,22]]){
          const bx=p.x+ox,by=p.y+oy,bw=62,bh=13;
          if(bx<10||by<10||bx+bw>W-10||by+bh>H-10)continue;
          if(prev.some(q=>bx<q.x+q.w+4&&bx+bw>q.x-4&&by<q.y+q.h+4&&by+bh>q.y-4))continue;
          if(placed.some(q=>bx<q.x+q.w+5&&bx+bw>q.x-5&&by<q.y+q.h+5&&by+bh>q.y-5))continue;
          ctx.save();ctx.font='9px "PingFang SC",system-ui';ctx.textAlign="left";ctx.textBaseline="top";
          ctx.lineWidth=3;ctx.strokeStyle="rgba(251,248,239,.95)";ctx.strokeText("上跨·不互通",bx,by);
          ctx.fillStyle="#40525f";ctx.fillText("上跨·不互通",bx,by);ctx.restore();
          placed.push({x:bx,y:by,w:bw,h:bh});done=true;total++;break;
        }
        if(done)break;
      }
    }
  }
  return roadsDrawn;
}
function drawMetroV200(){
  if(!metro.length)return;
  const net=metroNetworkData();if(!net.length)return;
  const lowz=cam.scale<0.34,fine=cam.scale>=0.42;
  // 覆盖圈：地铁工具激活（可关）或 ?metrocover=1
  if((tool==="metro"&&metroCoverOn)||qs.has("metrocover")){
    const seen=[];
    for(const L of net)for(const st of L.stations){
      if(seen.some(q=>Math.hypot(q.x-st.x,q.y-st.y)<25))continue;seen.push({x:st.x,y:st.y});
      const p=w2s(st.x,st.y);const R=800*cam.scale;ctx.save();ctx.fillStyle=L.color;ctx.strokeStyle=L.color;ctx.lineWidth=1.3;ctx.setLineDash([4,6]);ctx.globalAlpha=.035;ctx.beginPath();ctx.arc(p.x,p.y,R,0,Math.PI*2);ctx.fill();ctx.globalAlpha=.34;ctx.stroke();ctx.restore();
    }
  }
  // 线路：白 casing + 线色（01 首线 #BD5F58 原样）；地铁模式下选中线加粗高亮、其余线淡出
  for(const L of net){
    if(!L.pts||L.pts.length<2)continue;const lw=Math.max(2.0,lowz?4.6*cam.scale+1.2:5.0*cam.scale+1.2);
    const inMetro=tool==="metro",sel=inMetro&&metroSel===L.i,dim=inMetro&&metroSel>=0&&!sel;
    ctx.save();ctx.globalAlpha=dim?.42:1;
    if(sel){
      v200Stroke(L.pts,"rgba(255,253,247,.96)",lw+Math.max(4,5.0*cam.scale+2),0,0,null,'round');
      v200Stroke(L.pts,L.color,lw+2.2,0,0,null,'round');
    }else{
      v200Stroke(L.pts,"rgba(251,248,239,.82)",lw+Math.max(2,3.0*cam.scale+1.2),0,0,null,'round');
      v200Stroke(L.pts,L.color,lw,0,0,null,'round');
    }
    ctx.restore();
  }
  // 站点：自动站画圆环（命名站仍由 drawMapLabels 画名/点，01 不变）；共位站（≤90m，另一条线）画双环；步行换乘 P1
  const all=[];for(const L of net)for(const st of L.stations)all.push({x:st.x,y:st.y,auto:st.auto,manual:!!st.manual,kind:st.kind||(st.auto?"auto":"named"),color:L.color,line:L.i});
  for(const st of all){
    const others=all.filter(q=>q.line!==st.line&&Math.hypot(q.x-st.x,q.y-st.y)<90);
    const tr=others.length>0;
    if(st.auto&&others.some(q=>!q.auto))continue; // 与命名/手动站共位：由非自动站画换乘双环，避免叠两圈
    if(st.auto&&others.some(q=>q.auto&&q.line<st.line))continue; // 自动-自动共位只画一次
    if(st.kind==="named"&&!tr)continue; // 命名站单独时由标签层画点/名；换乘时由双环接管
    if(st.manual&&others.some(q=>q.manual&&q.line<st.line)&&!tr)continue;
    const p=w2s(st.x,st.y);const rad=fine?4.2:2.9;ctx.save();
    if(tr){
      ctx.fillStyle="rgba(251,249,242,.97)";ctx.beginPath();ctx.arc(p.x,p.y,rad+2.2,0,Math.PI*2);ctx.fill();ctx.strokeStyle="#2b3a32";ctx.lineWidth=1.5;ctx.stroke();
      const cols=[...new Set([st.color,...others.map(o=>o.color)])];
      ctx.strokeStyle=cols[0];ctx.lineWidth=1.9;ctx.beginPath();ctx.arc(p.x,p.y,rad+.7,0,Math.PI*2);ctx.stroke();
      if(cols[1]){ctx.strokeStyle=cols[1];ctx.beginPath();ctx.arc(p.x,p.y,rad-1.2,0,Math.PI*2);ctx.stroke();}
      ctx.fillStyle=cols[0];ctx.beginPath();ctx.arc(p.x,p.y,Math.max(1.2,rad*.32),0,Math.PI*2);ctx.fill();
    }else{
      ctx.beginPath();ctx.arc(p.x,p.y,rad+1.3,0,Math.PI*2);ctx.fillStyle="rgba(251,249,242,.96)";ctx.fill();
      ctx.beginPath();ctx.arc(p.x,p.y,rad,0,Math.PI*2);ctx.fillStyle="#fffef9";ctx.fill();ctx.strokeStyle=st.color;ctx.lineWidth=1.7;ctx.stroke();
      if(fine){ctx.beginPath();ctx.arc(p.x,p.y,1.3,0,Math.PI*2);ctx.fillStyle=st.color;ctx.fill();}
    }
    ctx.restore();
  }
  // v218：地铁模式选中线路的站点编号/手动站名（命名站由标签层画名）
  if(!CLEAN&&tool==="metro"&&metroSel>=0){
    const L=net.find(x=>x.i===metroSel);
    if(L){
      ctx.save();ctx.font="9px 'PingFang SC',system-ui,sans-serif";ctx.textAlign="center";ctx.textBaseline="middle";
      for(let k=0;k<L.stations.length;k++){
        const st=L.stations[k];if(st.kind==="named")continue;
        const p=w2s(st.x,st.y);if(p.x<20||p.x>W-20||p.y<30||p.y>H-40)continue;
        const txt=L.id+"-"+(k+1)+(st.name?(" "+st.name):"");
        const tw=ctx.measureText(txt).width;let lx=p.x,ly=p.y-17;if(ly<58)ly=p.y+17;lx=Math.max(tw/2+10,Math.min(W-tw/2-10,lx));
        ctx.beginPath();ctx.roundRect(lx-tw/2-5,ly-8,tw+10,16,5);ctx.fillStyle="rgba(255,253,247,.95)";ctx.fill();ctx.strokeStyle=L.color;ctx.lineWidth=1;ctx.stroke();
        ctx.fillStyle="#1f2f26";ctx.fillText(txt,lx,ly);
      }
      ctx.restore();
    }
  }
  // 线号 badge（不进 labels.boxes；01 仍 22 标签；优先放在线中段、避开上一帧标签与已放 badge）
  if(!CLEAN){
    const prev=(window.__bcityLabels&&window.__bcityLabels.boxes)||[];const placed=[];
    for(const L of net){
      if(!L.pts||L.pts.length<2)continue;
      const Ln=metroLineLen(L.pts);
      let best=null;
      for(const t of [.5,.38,.62,.26,.74,.14,.86,.08,.92]){
        const q=metroPointAt(L.pts,Ln*t),q1=metroPointAt(L.pts,Math.max(0,Ln*t-40)),q2=metroPointAt(L.pts,Math.min(Ln,Ln*t+40));
        const dx=q2.x-q1.x,dy=q2.y-q1.y,dl=Math.hypot(dx,dy)||1;const nx=-dy/dl,ny=dx/dl;
        for(const sgn of [1,-1])for(const dist of [18,24]){
          const p=w2s(q.x+nx*dist*sgn,q.y+ny*dist*sgn);
          const bx=p.x,by=p.y;
          if(bx<20||by<24||bx>W-20||by>H-40)continue;
          const hit=prev.some(r=>bx-12<r.x+r.w+4&&bx+12>r.x-4&&by-7<r.y+r.h+4&&by+7>r.y-4)||placed.some(r=>Math.abs(bx-r.x)<22&&Math.abs(by-r.y)<16);
          const score=Math.hypot(bx-W/2,by-H/2)+(hit?999:0);
          if(!best||score<best.score)best={bx,by,score,hit};
        }
      }
      if(!best){const p=w2s(L.pts[0].x,L.pts[0].y);best={bx:Math.max(32,Math.min(W-36,p.x-20)),by:Math.max(42,Math.min(H-64,p.y-12)),hit:true};}
      const bx=best.bx,by=best.by;
      ctx.save();ctx.fillStyle=L.color;v200RoundRect(bx-12,by-7,24,14,4);ctx.fillStyle="#fff";ctx.font="700 9px system-ui";ctx.textAlign="center";ctx.textBaseline="alphabetic";ctx.fillText(L.id,bx,by+3.2);ctx.restore();
      placed.push({x:bx,y:by});
    }
  }
}

// v203：≤12km 视野优先用预烘焙底图（超出 [-5,5]² 的边缘由动态瓦片补）；20km+ 总览统一动态瓦片，
// 避免 50/100km 视野里出现一块 10km“高清方补丁”；也避免 7km 视野（01 content-fit）整屏退化成动态瓦片重算。
function VIEW_BASE_FIT(){
  if(!W||!cam.scale)return false;
  return W/cam.scale<=12000;
}
function render(){
  baseFrames++;
  const t0=performance.now();
  clampCamera();
  ctx.clearRect(0,0,W,H);ctx.fillStyle=MODERN?"#f3efe4":"#fbf7ea";ctx.fillRect(0,0,W,H);
  const hw=W/2/cam.scale,hh=H/2/cam.scale;
  const x0=cam.x-hw,x1=cam.x+hw,y0=cam.y-hh,y1=cam.y+hh;
  const tx0=Math.max(-20,Math.floor(x0/TILE)),tx1=Math.min(19,Math.floor(x1/TILE));
  const ty0=Math.max(-20,Math.floor(y0/TILE)),ty1=Math.min(19,Math.floor(y1/TILE));
  const viewKm=W/cam.scale/1000;
  const wantZ=demZFor(viewKm);
  if(wantZ!==demZ){demZ=wantZ;refreshFallback();demCacheTrim();}
  // v203：≤18km 视野用 0.85×；20km+ 总览用 0.65×（避免拉远时每档生成数百张大瓦片卡顿；200km 仍 32px）
  const farMul=(W/cam.scale/1000)>18?0.65:0.85;
  const baseRes=Math.max(32,Math.min(512,2**Math.round(Math.log2(Math.max(1,TILE*cam.scale*farMul))))); // 封顶 512
  // 拖动降清：瓦片分辨率降一档；松手 setLowQuality(false) 恢复
  const res=lowQ?Math.max(32,baseRes/2):baseRes;
  let tilesDrawn=0;
  const tilePx=Math.ceil(TILE*cam.scale)+1;
  for(let ty=ty0;ty<=ty1;ty++)for(let tx=tx0;tx<=tx1;tx++){
    const p=w2s(tx*TILE,ty*TILE);
    // v203：预烘焙底图只覆盖 [-5km,5km]²；只有视野完全落在其中时才用底图（10km/5km/2km），
    // 拉远到 20km+ 全走统一动态瓦片，避免 50/100km 视野里出现一块“高清方补丁”
    const bt=BASE_ON&&waterVec&&VIEW_BASE_FIT()?baseTileFor(tx,ty):null;
    if(bt)ctx.drawImage(bt,Math.floor(p.x),Math.floor(p.y),tilePx,tilePx);
    else ctx.drawImage(tile(tx,ty,res),Math.floor(p.x),Math.floor(p.y),tilePx,tilePx);
    tilesDrawn++;
    visited.add(tx+","+ty);
  }
  renderTerrainLayer();
  drawWaterVector();
  drawWaterRipples();
  if(CONCEPT){ctx.save();ctx.fillStyle="rgba(244,240,231,.44)";ctx.fillRect(0,0,W,H);ctx.restore();}
  drawTraceUnderlay();
  // prep：圆/轴矩形/旋转矩形；先画外扩边色，再画填充 → 并集轮廓
  // M3.20：concept 正常浏览不画整地圆斑（目标图干净）；prepare 工具/?ugb/?prep=1 时仍显示
  if(prep.length&&(!CONCEPT||rangeOn||tool==="prepare"||qs.has("ugb")||qs.has("prep"))){
    for(const c of prep){
      if(c.cx!==undefined){
        const p=w2s(c.cx,c.cy),w=c.w*cam.scale,h=c.h*cam.scale;
        const rr=Math.min(16,Math.max(2,w*.16),Math.max(2,h*.16));
        ctx.save();ctx.translate(p.x,p.y);ctx.rotate(c.ang);
        ctx.fillStyle=PREP_EDGE;ctx.beginPath();ctx.roundRect(-w/2-1,-h/2-1,w+2,h+2,rr+1);ctx.fill();
        ctx.restore();
      }else{
        const p=w2s(c.x,c.y);
        if(c.cell){const w=c.w*cam.scale;ctx.fillStyle=PREP_EDGE;ctx.fillRect(p.x-1,p.y-1,w+2,w+2);}
        else{ctx.beginPath();ctx.arc(p.x,p.y,c.r*cam.scale+1,0,Math.PI*2);ctx.fillStyle=PREP_EDGE;ctx.fill();}
      }
    }
    for(const c of prep){
      if(c.cx!==undefined){
        const p=w2s(c.cx,c.cy),w=c.w*cam.scale,h=c.h*cam.scale;
        const rr=Math.min(16,Math.max(2,w*.16),Math.max(2,h*.16));
        ctx.save();ctx.translate(p.x,p.y);ctx.rotate(c.ang);
        ctx.fillStyle=PREP_FILL;ctx.beginPath();ctx.roundRect(-w/2,-h/2,w,h,rr);ctx.fill();
        ctx.restore();
      }else{
        const p=w2s(c.x,c.y);
        if(c.cell){const w=c.w*cam.scale;ctx.fillStyle=PREP_FILL;ctx.fillRect(p.x,p.y,w,w);}
        else{ctx.beginPath();ctx.arc(p.x,p.y,c.r*cam.scale,0,Math.PI*2);ctx.fillStyle=PREP_FILL;ctx.fill();}
      }
    }
  }
  // land cells：5km/20km 成片；200km 不画逐格（区域层留给 C10）
  if(cam.scale>=0.02){
    const cell=LAND_CELL;
    const dim=dataLayer?0.55:0;
    const i0=Math.floor(x0/cell),i1=Math.floor(x1/cell),j0=Math.floor(y0/cell),j1=Math.floor(y1/cell);
    for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
      const v=land.get(i+","+j);if(!v)continue;
      const p=w2s(i*cell,j*cell);
      // M3.16 苹果风：区域底色（住宅红/商业紫/学校棕/公园绿/医院浅灰）始终铺在建筑/路之下
      if(APPLE){const zt=v.zoneType||v.use;if(zt){ctx.fillStyle=APPLE_ZONE_FILL[zt]||v.color;ctx.fillRect(p.x,p.y,cell*cam.scale+.6,cell*cam.scale+.6);}}
      // A5：zone 模式不铺用地色块，真实地形/水为底；只画区界
      if(!ZONES){
        const zt=v.zoneType||v.use;
        ctx.fillStyle=APPLE?(APPLE_ZONE_FILL[zt]||v.color):(dim?mixHex(v.color,PAPER,dim):v.color);
        ctx.fillRect(p.x,p.y,cell*cam.scale+.6,cell*cam.scale+.6);
      }
    }
    if(ZONES&&cam.scale>=ZONE_OUTLINE_MIN_SCALE&&!lowQ){
      // E12：区=淡填 + E21 区界；M3.1：已建成区改用“建筑贴合有机形状”，未建成区保留轻量临时边界
      const cw=LAND_CELL*cam.scale;
      const zs=zoneShapeData();
      if(ZONE_ORGANIC){
        // M3.1：全部区用建筑贴合/空区圆角有机形状；不画 120m 方格填充与 E21 方格界
        const showEmpty=(tool==="zone"||tool==="landuse"||tool==="prepare"); // 仅规划工具显示空区临时范围；浏览时不画空方格/空圆
        for(const sh of zs.shapes){
          if(!sh.built&&!showEmpty)continue; // 浏览时只显示已建成区（贴合建筑）；画区/整地时显示空区临时范围
          const p=sh.pts;if(!p.length)continue;
          ctx.beginPath();const q0=w2s(p[0].x,p[0].y);ctx.moveTo(q0.x,q0.y);
          for(let k=1;k<p.length;k++){const q=w2s(p[k].x,p[k].y);ctx.lineTo(q.x,q.y);}
          ctx.closePath();
          ctx.save();
          ctx.fillStyle=(MODERN&&MODERN_ZONE_FILL[sh.type])||ZONE_FILL[sh.type]||"#8a9a7a";ctx.globalAlpha=sh.built?(APPLE?.94:(MODERN?.22:.14)):.16;ctx.fill();
          ctx.strokeStyle=APPLE?(CONCEPT?(ZONE_EDGE[sh.type]||"rgba(120,108,96,.35)"):"rgba(120,108,96,.35)"):(MODERN?"rgb(92,106,124)":"rgb(56,68,56)");ctx.lineWidth=1.15;ctx.lineJoin="round";
          ctx.globalAlpha=sh.built?.30:.13;
          if(!sh.built)ctx.setLineDash([5,4]);
          ctx.stroke();
          ctx.restore();
        }
        drawZoneOutline(); // 有机模式下 E21 仅空链（已建成/空区都已转 shape）；保留以兼容 ?zone=cells
      }else{
      // A5-M2：未建成区铺一层极淡纸色（不是用地色块）
      ctx.save();ctx.globalAlpha=.32;ctx.fillStyle=PAPER;ctx.beginPath();
      for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
        const v=land.get(i+","+j);if(!v||!v.zoneId)continue;
        if(zs.built.has(v.zoneId))continue;
        const zt=v.zoneType||v.use;if(zt==="park")continue;
        const p=w2s(i*LAND_CELL,j*LAND_CELL);
        ctx.rect(p.x,p.y,cw,cw);
      }
      ctx.fill();ctx.restore();
      // 1) 未建成区淡填（按密度）
      for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
        const v=land.get(i+","+j);if(!v||!v.zoneId)continue;
        if(zs.built.has(v.zoneId))continue;
        const p=w2s(i*LAND_CELL,j*LAND_CELL);
        ctx.globalAlpha=APPLE?.72:(ZONE_ALPHA[zoneDepthOf(v)]||.06);
        ctx.fillStyle=(APPLE&&APPLE_ZONE_FILL[v.zoneType||v.use])||ZONE_FILL[v.zoneType||v.use]||"#8a9a7a";
        ctx.fillRect(p.x,p.y,cw+.6,cw+.6);
      }
      ctx.globalAlpha=1;
      // 2) 已建成区：建筑贴合有机片区（30m 外扩 + 圆角平滑）
      for(const sh of zs.shapes){
        const p=sh.pts;if(!p.length)continue;
        ctx.beginPath();const q0=w2s(p[0].x,p[0].y);ctx.moveTo(q0.x,q0.y);
        for(let k=1;k<p.length;k++){const q=w2s(p[k].x,p[k].y);ctx.lineTo(q.x,q.y);}
        ctx.closePath();
        ctx.save();
        ctx.fillStyle=(CONCEPT&&MODERN_ZONE_FILL[sh.type])||ZONE_FILL[sh.type]||"#8a9a7a";ctx.globalAlpha=.13;ctx.fill();
        ctx.globalAlpha=.30;ctx.strokeStyle=(CONCEPT&&ZONE_EDGE[sh.type])||"rgb(56,68,56)";ctx.lineWidth=1.2;ctx.lineJoin="round";ctx.stroke();
        ctx.restore();
      }
      // 3) 未建成区 E21 区界（合并同向边/圆角/水·路断）；已建成区已由有机形状替代
      drawZoneOutline();
      }
    }
  }
  renderDataLayer(x0,x1,y0,y1);
  if(serviceView&&cam.scale>=0.05){
    const col=serviceView==="school"?"#d6a84b":"#c94d4d";
    const cell=LAND_CELL;
    const i0=Math.floor(x0/cell),i1=Math.floor(x1/cell),j0=Math.floor(y0/cell),j1=Math.floor(y1/cell);
    for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
      const v=land.get(i+","+j);
      if(!v||!v.service||typeof v.service!=="object")continue;
      const sv=v.service[serviceView]||0;if(sv<=0)continue;
      const p=w2s(i*cell,j*cell);
      ctx.globalAlpha=Math.min(.6,sv*.55);ctx.fillStyle=col;
      ctx.fillRect(p.x,p.y,cell*cam.scale+.6,cell*cam.scale+.6);
    }
    ctx.globalAlpha=1;
  }
  // 60m 网格（吸附开着且够近时显示）
  if(snapGrid&&!lowQ&&cam.scale>=.05){
    // A5：可开网格压到构图线级别；5km 用 120m，近景才显示 60m
    const gstep=cam.scale>=0.7?GRID:GRID*2;
    ctx.strokeStyle="rgba(110,125,105,.07)";ctx.lineWidth=1;ctx.beginPath();
    for(let gx=Math.ceil(x0/gstep)*gstep;gx<=x1;gx+=gstep){const a=w2s(gx,y0),b=w2s(gx,y1);ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);}
    for(let gy=Math.ceil(y0/gstep)*gstep;gy<=y1;gy+=gstep){const a=w2s(x0,gy),b=w2s(x1,gy);ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);}
    ctx.stroke();
  }
  // M3.18：道路切块——先沿路切出走廊（底色），区域色/公园只留在路网围合的街区里；桥段不切，避免割水
  if(APPLE){
    ctx.save();ctx.strokeStyle=CONCEPT?"#f4efe4":"#f3eee3";ctx.lineCap="round";ctx.lineJoin="round";ctx.globalAlpha=1;
    for(const r of roads){
      if(r.elev||r.ramp)continue;
      const wpx=roadWidthPx(r.level,cam.scale),casePx=roadCasePx(r.level,cam.scale),rib=roadRibbonSpec(r.level,wpx);
      const offs=rib.dual?[-rib.off,rib.off]:[0];
      const extra=Math.max(5,Math.min(10,7*(cam.scale/.32)));
      for(const sgm of roadSegsFor(r)){
        if(sgm.br)continue;
        const A=w2s(sgm.a.x,sgm.a.y),B=w2s(sgm.b.x,sgm.b.y),dx=B.x-A.x,dy=B.y-A.y,L=Math.hypot(dx,dy)||1,nx=-dy/L,ny=dx/L;
        ctx.lineWidth=(rib.dual?rib.laneW:wpx)+casePx+extra*2;
        for(const o of offs){ctx.beginPath();ctx.moveTo(A.x+nx*o,A.y+ny*o);ctx.lineTo(B.x+nx*o,B.y+ny*o);ctx.stroke();}
      }
    }
    ctx.restore();
  }
  // amenities（概念/苹果风不画设施矩形，只用标签）
  if(!APPLE)for(const a of amenities){
    const p=w2s(a.x,a.y),w=420*cam.scale,h=300*cam.scale;
    ctx.fillStyle=a.type==="park"?"#a8c97f":a.type==="school"?"#e8d6ae":"#e8e2d4";
    ctx.fillRect(p.x-w/2,p.y-h/2,w,h);
    if(a.type==="school"){ctx.fillStyle="#d6a84b";ctx.fillRect(p.x-w*.3,p.y-h*.25,w*.6,h*.45);}
    if(a.type==="hospital"){ctx.fillStyle="#c94d4d";ctx.fillRect(p.x-4,p.y-16,8,32);ctx.fillRect(p.x-16,p.y-4,32,8);}
  }
  drawParkDetail(); // concept：公园/广场树阵（纯视觉层，在建筑/道路之下）
  drawFacilityGrounds(); // B：学校/医院院区铺装 + 体育场跑道（concept；纯视觉层，在建筑/道路之下）
  drawFabric();
  drawCommunityBounds(); // v220：小区边界（gen4；在楼之下）
  drawBuildings();
  if(!CLEAN&&!POSTER&&rangeOn)drawRangeOverlay();
  if(!CLEAN&&!POSTER&&(qs.has("ugb")||rangeOn||tool==="prepare"||tool==="landuse"||tool==="zone"||tool==="amenity"))drawUGB();
  // C10：区域层（≤50km）+ 语义 LOD + 视口裁剪；不把所有路压到 1.2px
  drawRoadRegion();
  ctx.lineCap="round";ctx.lineJoin="round";
  const junc=roadJunctions().slice();
  for(const gj of getRoadGraph().junctions){if(!junc.some(j=>Math.hypot(j.x-gj.x,j.y-gj.y)<2))junc.push({x:gj.x,y:gj.y,lvl:gj.level,n:gj.degree,t:false});}
  const alphaOf=lvl=>roadLodAlpha(lvl);
  const inView=bb=>!(bb.x1<x0-300||bb.x0>x1+300||bb.y1<y0-300||bb.y0>y1+300);
  let roadsDrawn=0;
  const orderedRoads=[...roads].sort((a,b)=>(ROAD_ORDER[a.level]??1)-(ROAD_ORDER[b.level]??1));
  if(ROADART){
    roadsDrawn=drawRoadsV200(junc,orderedRoads,inView,alphaOf);
  }else{
  // casing（按等级排序：支路→主街→大道→快速路，高等级压在上层）
  for(const r of orderedRoads){
    if(r.pts.length<2)continue;
    const a=alphaOf(r.level);if(a<=0.02)continue;
    const bb=roadBB(r);if(!inView(bb))continue;
    roadsDrawn++;
    ctx.globalAlpha=a*((r.ramp&&CONCEPT&&cam.scale<0.34)?0.62:1);
    const wpx=roadWidthPx(r.level,cam.scale);
    const casePx=roadCasePx(r.level,cam.scale);
    const caseCol=MODERN?(MODERN_ROAD[r.level]||MODERN_ROAD.street)[1]:(ROAD_CASE_COLOR[r.level]||ROAD_CASE_COLOR.street);
    const rib=roadRibbonSpec(r.level,wpx);
    const offs=rib.dual?[-rib.off,rib.off]:[0];
    for(const sgm of roadSegsFor(r)){
      const A=w2s(sgm.a.x,sgm.a.y),B=w2s(sgm.b.x,sgm.b.y);
      const dx=B.x-A.x,dy=B.y-A.y,L=Math.hypot(dx,dy)||1,nx=-dy/L,ny=dx/L;
      if(MODERN){
        // 现代风：道路落影（1.2/1.6px），再 casing
        ctx.strokeStyle="rgba(60,52,38,.16)";ctx.lineWidth=(rib.dual?rib.laneW:wpx)+casePx+(sgm.br?2:0)+1.5;
        for(const o of offs){ctx.beginPath();ctx.moveTo(A.x+nx*o+1.1,A.y+ny*o+1.5);ctx.lineTo(B.x+nx*o+1.1,B.y+ny*o+1.5);ctx.stroke();}
      }
      ctx.strokeStyle=sgm.br?(MODERN?"#b7a37e":"#c7bba4"):caseCol;
      ctx.lineWidth=(rib.dual?rib.laneW:wpx)+casePx+(sgm.br?2:0);
      for(const o of offs){ctx.beginPath();ctx.moveTo(A.x+nx*o,A.y+ny*o);ctx.lineTo(B.x+nx*o,B.y+ny*o);ctx.stroke();}
    }
  }
  ctx.globalAlpha=1;
  for(const e of junc){
    const lvl=e.lvl||"street",a=alphaOf(lvl);if(a<=0.02)continue;
    if(e.x<x0-300||e.x>x1+300||e.y<y0-300||e.y>y1+300)continue;
    ctx.globalAlpha=a;
    const wpx=roadWidthPx(lvl,cam.scale),p=w2s(e.x,e.y),rad=Math.max(1.2,(wpx+roadCasePx(lvl,cam.scale))/2);
    ctx.beginPath();ctx.arc(p.x,p.y,rad,0,Math.PI*2);ctx.fillStyle=MODERN?(MODERN_ROAD[lvl]||MODERN_ROAD.street)[1]:(ROAD_CASE_COLOR[lvl]||ROAD_CASE_COLOR.street);ctx.fill();
  }
  ctx.globalAlpha=1;
  // surface（按等级；快速路双幅，中间留中分带）
  for(const r of orderedRoads){
    if(r.pts.length<2)continue;
    const a=alphaOf(r.level);if(a<=0.02)continue;
    const bb=roadBB(r);if(!inView(bb))continue;
    ctx.globalAlpha=a*((r.ramp&&CONCEPT&&cam.scale<0.34)?0.62:1);
    const wpx=roadWidthPx(r.level,cam.scale);
    const rib=roadRibbonSpec(r.level,wpx);
    const offs=rib.dual?[-rib.off,rib.off]:[0];
    ctx.strokeStyle=MODERN?(MODERN_ROAD[r.level]||MODERN_ROAD.street)[0]:ROAD_COLOR;ctx.lineWidth=rib.dual?rib.laneW:wpx;
    for(const sgm of roadSegsFor(r)){
      const A=w2s(sgm.a.x,sgm.a.y),B=w2s(sgm.b.x,sgm.b.y);
      const dx=B.x-A.x,dy=B.y-A.y,L=Math.hypot(dx,dy)||1,nx=-dy/L,ny=dx/L;
      for(const o of offs){ctx.beginPath();ctx.moveTo(A.x+nx*o,A.y+ny*o);ctx.lineTo(B.x+nx*o,B.y+ny*o);ctx.stroke();}
    }
  }
  ctx.globalAlpha=1;
  // 中分带（快速路绿色/大道灰带；2km/1km 展开，5km 只留色带）
  for(const r of orderedRoads){
    if(CONCEPT)continue;
    if(r.pts.length<2)continue;
    const a=alphaOf(r.level);if(a<=0.02)continue;
    const wpx=roadWidthPx(r.level,cam.scale);const rib=roadRibbonSpec(r.level,wpx);
    if(!rib.medianW)continue;
    const bb=roadBB(r);if(!inView(bb))continue;
    ctx.globalAlpha=a*.95;ctx.strokeStyle=MODERN?(r.level==="express"?"#8f9f7c":"#d8c48e"):(ROAD_MEDIAN[r.level]||ROAD_MEDIAN.avenue);ctx.lineWidth=rib.medianW;
    for(const sgm of roadSegsFor(r)){
      if(sgm.br)continue;
      const A=w2s(sgm.a.x,sgm.a.y),B=w2s(sgm.b.x,sgm.b.y);
      ctx.beginPath();ctx.moveTo(A.x,A.y);ctx.lineTo(B.x,B.y);ctx.stroke();
    }
  }
  ctx.globalAlpha=1;
  // centerlines（快速路/大道；够宽才画）
  for(const r of orderedRoads){
    if(CONCEPT)continue;
    const lvl=r.level;
    if(lvl!=="express"&&lvl!=="avenue")continue;
    if(cam.scale<0.55)continue; // A5：5km 不画中心虚线，白路更干净
    const a=alphaOf(lvl);if(a<=0.02)continue;
    const wpxMid=roadWidthPx(lvl,cam.scale);const rib=roadRibbonSpec(lvl,wpxMid);
    const midA=Math.max(0,Math.min(1,(wpxMid-6)/8));
    if(midA<=0.02)continue;
    const bb=roadBB(r);if(!inView(bb))continue;
    ctx.globalAlpha=a*midA;
    ctx.strokeStyle=ROAD_MID;ctx.lineWidth=1;ctx.setLineDash([7,7]);
    for(const sgm of roadSegsFor(r)){
      if(sgm.br)continue;
      const A=w2s(sgm.a.x,sgm.a.y),B=w2s(sgm.b.x,sgm.b.y);
      const dx=B.x-A.x,dy=B.y-A.y,L=Math.hypot(dx,dy)||1,nx=-dy/L,ny=dx/L;
      for(const o of (rib.dual?[-rib.off,rib.off]:[0])){
        ctx.beginPath();ctx.moveTo(A.x+nx*o,A.y+ny*o);ctx.lineTo(B.x+nx*o,B.y+ny*o);ctx.stroke();
      }
    }
    ctx.setLineDash([]);
  }
  ctx.globalAlpha=1;
  for(const e of junc){
    const lvl=e.lvl||"street",a=alphaOf(lvl);if(a<=0.02)continue;
    if(e.x<x0-300||e.x>x1+300||e.y<y0-300||e.y>y1+300)continue;
    ctx.globalAlpha=a;
    const p=w2s(e.x,e.y),rad=Math.max(.8,roadWidthPx(lvl,cam.scale)/2);
    ctx.beginPath();ctx.arc(p.x,p.y,rad,0,Math.PI*2);ctx.fillStyle=ROAD_COLOR;ctx.fill();
  }
  ctx.globalAlpha=1;
  // M3.5：高架路（elev）——后画：重落影 → casing → 桥面 → 护栏/中分带；2km 加桥墩
  const elevated=[...orderedRoads].filter(r=>r.elev);
  if(elevated.length){
    for(const r of elevated){
      if(r.pts.length<2)continue;
      const a=alphaOf(r.level);if(a<=0.02)continue;
      const wpx=roadWidthPx(r.level,cam.scale),casePx=roadCasePx(r.level,cam.scale),rib=roadRibbonSpec(r.level,wpx);
      const offs=rib.dual?[-rib.off,rib.off]:[0];
      const caseCol=MODERN?(MODERN_ROAD[r.level]||MODERN_ROAD.street)[1]:(ROAD_CASE_COLOR[r.level]||ROAD_CASE_COLOR.street);
      const fillCol=MODERN?(MODERN_ROAD[r.level]||MODERN_ROAD.street)[0]:ROAD_COLOR;
      if(CONCEPT){
        // M3.20：concept 高架改“细双线白桥”：轻影 + 白桥面 + 暖灰细边；不画灰长条/重中分带
        const lw2=Math.max(2.2,wpx*(cam.scale<0.34?.28:.34)), off2=Math.max(1.7,wpx*(cam.scale<0.34?.19:.24)), lowz=cam.scale<0.34;
        // 桥墩：小而淡
        if(cam.scale>=.45){
          for(let k=1;k<r.pts.length-1;k+=3){const q=w2s(r.pts[k].x,r.pts[k].y);ctx.globalAlpha=a*.28;ctx.fillStyle="rgba(120,108,92,.55)";ctx.beginPath();ctx.ellipse(q.x+.8,q.y+4.2,2.6,1.4,0,0,Math.PI*2);ctx.fill();}
        }
        ctx.globalAlpha=a;
        for(const sgm of roadSegsFor(r)){
          const A=w2s(sgm.a.x,sgm.a.y),B=w2s(sgm.b.x,sgm.b.y),dx=B.x-A.x,dy=B.y-A.y,L=Math.hypot(dx,dy)||1,nx=-dy/L,ny=dx/L;
          // 轻影
          ctx.globalAlpha=a*(lowz?.10:.20);ctx.strokeStyle="rgba(96,86,70,.7)";ctx.lineWidth=lw2+1.8;
          for(const o of [-off2,off2]){ctx.beginPath();ctx.moveTo(A.x+nx*o+1.0,A.y+ny*o+1.4);ctx.lineTo(B.x+nx*o+1.0,B.y+ny*o+1.4);ctx.stroke();}
          // 细边 + 白桥面（两幅）
          ctx.globalAlpha=a*(lowz?.82:1);
          ctx.strokeStyle="#d8d2c4";ctx.lineWidth=lw2+1.8;
          for(const o of [-off2,off2]){ctx.beginPath();ctx.moveTo(A.x+nx*o,A.y+ny*o);ctx.lineTo(B.x+nx*o,B.y+ny*o);ctx.stroke();}
          ctx.strokeStyle="#fffef9";ctx.lineWidth=lw2;
          for(const o of [-off2,off2]){ctx.beginPath();ctx.moveTo(A.x+nx*o,A.y+ny*o);ctx.lineTo(B.x+nx*o,B.y+ny*o);ctx.stroke();}
          // 细栏（2km）
          if(cam.scale>=.45){ctx.strokeStyle="rgba(150,142,126,.45)";ctx.lineWidth=.8;for(const o of [-off2,off2]){ctx.beginPath();ctx.moveTo(A.x+nx*(o+lw2*.55),A.y+ny*(o+lw2*.55));ctx.lineTo(B.x+nx*(o+lw2*.55),B.y+ny*(o+lw2*.55));ctx.stroke();}}
        }
        continue;
      }
      // 桥墩（2km 细节）
      if(cam.scale>=.45){
        for(let k=1;k<r.pts.length-1;k+=3){const q=w2s(r.pts[k].x,r.pts[k].y);ctx.globalAlpha=a*.55;ctx.fillStyle="rgba(70,82,98,.45)";ctx.beginPath();ctx.ellipse(q.x+1.5,q.y+5,4.5,2.2,0,0,Math.PI*2);ctx.fill();}
      }
      ctx.globalAlpha=a;
      for(const sgm of roadSegsFor(r)){
        const A=w2s(sgm.a.x,sgm.a.y),B=w2s(sgm.b.x,sgm.b.y),dx=B.x-A.x,dy=B.y-A.y,L=Math.hypot(dx,dy)||1,nx=-dy/L,ny=dx/L;
        // 重落影
        ctx.strokeStyle=MODERN?"rgba(54,62,76,.26)":"rgba(96,84,64,.20)";ctx.lineWidth=(rib.dual?rib.laneW:wpx)+casePx+5;
        for(const o of offs){ctx.beginPath();ctx.moveTo(A.x+nx*o+2.2,A.y+ny*o+3.2);ctx.lineTo(B.x+nx*o+2.2,B.y+ny*o+3.2);ctx.stroke();}
        // casing + 路面
        ctx.strokeStyle=caseCol;ctx.lineWidth=(rib.dual?rib.laneW:wpx)+casePx;
        for(const o of offs){ctx.beginPath();ctx.moveTo(A.x+nx*o,A.y+ny*o);ctx.lineTo(B.x+nx*o,B.y+ny*o);ctx.stroke();}
        ctx.strokeStyle=fillCol;ctx.lineWidth=rib.dual?rib.laneW:wpx;
        for(const o of offs){ctx.beginPath();ctx.moveTo(A.x+nx*o,A.y+ny*o);ctx.lineTo(B.x+nx*o,B.y+ny*o);ctx.stroke();}
        // 2km 护栏线
        if(cam.scale>=.45){
          ctx.strokeStyle="rgba(255,255,255,.65)";ctx.lineWidth=1;
          for(const o of offs){const oo=o+(rib.dual?rib.laneW*.5:wpx*.46);ctx.beginPath();ctx.moveTo(A.x+nx*oo,A.y+ny*oo);ctx.lineTo(B.x+nx*oo,B.y+ny*oo);ctx.stroke();}
        }
      }
      // 中分带
      if(rib.medianW){
        ctx.globalAlpha=a*.95;ctx.strokeStyle=MODERN?(MODERN_ROAD[r.level]||MODERN_ROAD.street)[1]:"#e4dfd3";ctx.lineWidth=rib.medianW;
        for(const sgm of roadSegsFor(r)){const A=w2s(sgm.a.x,sgm.a.y),B=w2s(sgm.b.x,sgm.b.y);ctx.beginPath();ctx.moveTo(A.x,A.y);ctx.lineTo(B.x,B.y);ctx.stroke();}
      }
    }
    ctx.globalAlpha=1;
  }
  }
  // v200 地铁 P0：线路色/自动站/换乘/覆盖（命名站名/点仍由 drawMapLabels 画，保 01 标签）
  drawMetroV200();
  drawMapLabels();
  drawCommunityLabels(); // v220：小区名牌（gen4；避让既有标签）
  drawBlockLabels(); // v222：复合体/街区名牌
  drawCityOverviewMarker();
  scheduleCityWatermark();
  window.__bcityPerf={roadCount:roads.length,roadsDrawn,lod:{express:+alphaOf("express").toFixed(2),avenue:+alphaOf("avenue").toFixed(2),street:+alphaOf("street").toFixed(2),lane:+alphaOf("lane").toFixed(2)},scale:+cam.scale.toFixed(4),frameMs:+(PERF.avg||0).toFixed(2),labelsDrawn:window.__bcityLabels?.drawn||0};
  // 起步点标记：首条路须从 2km 内起笔（C7）
  if(!CLEAN&&!POSTER){
    const sp=w2s(SEED.x,SEED.y),sr=SEED_R*cam.scale;
    if(sr>18){
      ctx.save();ctx.strokeStyle="rgba(47,127,74,.42)";ctx.lineWidth=1.2;ctx.setLineDash([5,7]);
      ctx.beginPath();ctx.arc(sp.x,sp.y,sr,0,Math.PI*2);ctx.stroke();ctx.setLineDash([]);
      ctx.fillStyle="rgba(47,127,74,.85)";ctx.beginPath();ctx.arc(sp.x,sp.y,3,0,Math.PI*2);ctx.fill();
      ctx.font="10px PingFang SC, sans-serif";ctx.fillStyle="rgba(47,93,58,.8)";ctx.textAlign="center";
      const reportOpen=report&&!report.classList.contains("collapsed")&&getComputedStyle(report).display!=="none";
      const maxX=W-(reportOpen?350:20)-95;
      const tx=Math.max(20,Math.min(sp.x,maxX));
      // 2km 开局时 2km 起步圈比屏高还大：标签不再放到圈顶（会飞出屏外），改贴在圆点旁
      let ty=sp.y-sr-6;
      if(ty<56){ty=sp.y-12;if(ty<56)ty=sp.y+24;}
      ty=Math.max(56,Math.min(H-20,ty));
      // 避让本帧标签（如 01 的「起步站」「起步大道」）：依次尝试圆点下方/右侧/上方，仍重叠则只留圆点
      const lb=window.__bcityLabels&&window.__bcityLabels.boxes?window.__bcityLabels.boxes:[];
      const tw=Math.min(150,Math.max(96,ctx.measureText("起步点 · 从这里开始").width+8)),th=16;
      const cands=[[tx,ty],[sp.x,sp.y+28],[sp.x+20,sp.y-14],[sp.x-20,sp.y+40]];
      let chosen=null;
      for(const [cx,cy] of cands){
        const x0=cx-tw/2,x1=cx+tw/2,y0=cy-th,y1=cy+3;
        if(x0<8||x1>W-8||y0<52||y1>H-8)continue;
        if(lb.some(r=>x0<r.x+r.w+4&&x1>r.x-4&&y0<r.y+r.h+4&&y1>r.y-4))continue;
        chosen=[cx,cy];break;
      }
      // 已有内容的城（≥5 个标签，如 01）不再显示长提示，避免压站名/路名；空新档保留引导
      if(chosen&&!((window.__bcityLabels&&window.__bcityLabels.drawn)>=5))ctx.fillText("起步点 · 从这里开始",chosen[0],chosen[1]);
      ctx.restore();
    }
  }
  const b0=w2s(-HALF,-HALF),b1=w2s(HALF,HALF);
  ctx.strokeStyle="rgba(70,80,65,.30)";ctx.lineWidth=1;ctx.strokeRect(b0.x,b0.y,b1.x-b0.x,b1.y-b0.y);
  // 边界内 2km 纸色渐隐
  const fade=Math.min(2000*cam.scale,Math.min(b1.x-b0.x,b1.y-b0.y)*0.25);
  if(fade>1){
    const gL=ctx.createLinearGradient(b0.x,0,b0.x+fade,0);
    gL.addColorStop(0,"rgba(251,247,234,.85)");gL.addColorStop(1,"rgba(251,247,234,0)");
    const gR=ctx.createLinearGradient(b1.x,0,b1.x-fade,0);
    gR.addColorStop(0,"rgba(251,247,234,.85)");gR.addColorStop(1,"rgba(251,247,234,0)");
    const gT=ctx.createLinearGradient(0,b0.y,0,b0.y+fade);
    gT.addColorStop(0,"rgba(251,247,234,.85)");gT.addColorStop(1,"rgba(251,247,234,0)");
    const gB=ctx.createLinearGradient(0,b1.y,0,b1.y-fade);
    gB.addColorStop(0,"rgba(251,247,234,.85)");gB.addColorStop(1,"rgba(251,247,234,0)");
    ctx.save();
    ctx.beginPath();ctx.rect(b0.x,b0.y,b1.x-b0.x,b1.y-b0.y);ctx.clip();
    ctx.fillStyle=gL;ctx.fillRect(b0.x,b0.y,fade,b1.y-b0.y);
    ctx.fillStyle=gR;ctx.fillRect(b1.x-fade,b0.y,fade,b1.y-b0.y);
    ctx.fillStyle=gT;ctx.fillRect(b0.x,b0.y,b1.x-b0.x,fade);
    ctx.fillStyle=gB;ctx.fillRect(b0.x,b1.y-fade,b1.x-b0.x,fade);
    ctx.restore();
  }
  if(window.__bcityZoneOverlay&&window.__bcityZoneOverlay.draw)window.__bcityZoneOverlay.draw(ctx);
  drawCityCard();
  updateHUD(lowQ);
  refreshLoadState();
  const ts=performance.now(),ms=ts-t0;
  perfSample(ms,ts);
  window.__bcityPerf=Object.assign(window.__bcityPerf||{},{ms:+ms.toFixed(1),avg:+PERF.avg.toFixed(1),fps:(performance.now()-(PERF.lastT||0)<400?Math.round(PERF.fps):0),slow:PERF.slow,tiles:tilesDrawn,res,demZ,scale:+cam.scale.toFixed(4),demCache:demCache.size,demCacheMax:DEM_CACHE_MAX,lowQ});
  drawPreview();
  window.__bcityPerf=Object.assign(window.__bcityPerf||{},{baseFrames,previewFrames});
  if(window.__bcDebug){const L=window.__bcFrames||(window.__bcFrames=[]);L.push({t:+performance.now().toFixed(0),ms:+ms.toFixed(1),lowQ,res,scale:+cam.scale.toFixed(3),demZ,tiles:tilesDrawn});if(L.length>1200)L.shift();}
  if(DBG){if(!FIRST)FIRST=ms;DBG.textContent=`${BUILD} · ${ms.toFixed(1)}ms · avg ${PERF.avg.toFixed(1)} · fps ${PERF.fps.toFixed(0)} · slow ${PERF.slow} · ${lowQ?"低清":"全清"} · ${tilesDrawn} tiles · ${res}px · demZ ${demZ} · dem ${demCache.size}/${DEM_CACHE_MAX} · scale ${cam.scale.toFixed(4)}`;}
}
function updatePrepRadiusLabel(){
  const el=document.getElementById("prepRadius");
  if(el){
    let label;
    if(prepSize===3)label="整地 · 拖框 / 点一下 "+PREP_CLICK_SIZE+"m（松手成块）";
    else{const pr=Math.round(prepRadiusWorld());label=pr>=1000?(pr/1000).toFixed(1)+" km":pr+" m";}
    if(el.dataset.v!==label){el.dataset.v=label;el.textContent=label;}
  }
  const bg=document.getElementById("prepBudget");
  if(bg){
    const a=prepAreaKm2(),txt="已整 "+a.toFixed(2)+" / 7.8 km²";
    if(bg.dataset.v!==txt){bg.dataset.v=txt;bg.textContent=txt;}
    bg.classList.toggle("near",a>=7.0);
  }
}
// A8：所有未提交的笔刷/道路/整地矩形/hover 预览只画在 overlay
function drawPreview(){
  if(!pctx)return;
  const c=pctx,pt0=performance.now();
  previewFrames++;
  c.clearRect(0,0,W,H);
  c.lineCap="round";c.lineJoin="round";
  if(hoverProbe&&!lowQ&&cam.scale>=.05){
    const p=w2s(hoverProbe.i*LAND_CELL,hoverProbe.j*LAND_CELL),cw=LAND_CELL*cam.scale;
    c.save();c.globalAlpha=.11;c.fillStyle=hoverProbe.ok?"#2f7f4a":"#be4634";c.fillRect(p.x,p.y,cw+.6,cw+.6);
    c.globalAlpha=.9;c.strokeStyle=hoverProbe.ok?"rgba(47,127,74,.75)":"rgba(190,70,52,.8)";c.lineWidth=1.5;c.strokeRect(p.x+.5,p.y+.5,cw-1,cw-1);c.restore();
  }
  if(zoneBadCells.length&&performance.now()<zoneBadUntil){
    c.save();const cw=LAND_CELL*cam.scale;
    for(const q of zoneBadCells){const p=w2s((+q.k.split(",")[0])*LAND_CELL,(+q.k.split(",")[1])*LAND_CELL);
      c.globalAlpha=.16;c.fillStyle="#be4634";c.fillRect(p.x,p.y,cw+.5,cw+.5);
      c.globalAlpha=.8;c.strokeStyle="rgba(190,70,52,.55)";c.lineWidth=1;c.strokeRect(p.x+.5,p.y+.5,cw-1,cw-1);
    }
    c.restore();
  }
  if(!CLEAN&&tool==="zone"&&blockModeOn()&&blockHover&&!drawing&&!zoneRectDrag&&!zoneRectMode&&!zoneErase){
    const b=blockHover,comp=blockComposition(b);
    const fill=comp.mix?"#b5764a":(comp.res>0&&comp.res>=comp.com&&comp.res>=comp.park?"#e98a4b":comp.com>0?"#2e86ab":comp.park>0?"#8fb86a":"#5f8f66");
    c.save();c.beginPath();
    for(const ring of b.rings||[]){if(!ring||ring.length<3)continue;for(let i=0;i<ring.length;i++){const p=w2s(ring[i].x,ring[i].y);i?c.lineTo(p.x,p.y):c.moveTo(p.x,p.y);}c.closePath();}
    c.globalAlpha=.17;c.fillStyle=fill;c.fill("evenodd");
    c.globalAlpha=.95;c.lineWidth=2.2;c.strokeStyle=comp.mix?"#9a5c2f":"#2f6f4a";c.setLineDash(comp.designated?[]:[6,4]);c.stroke();c.setLineDash([]);
    if(!comp.designated){
      const p=w2s(b.cx,b.cy);
      const txt="街区 "+(b.areaM2/1e6).toFixed(2)+" km² · 未设区";
      c.font="600 10px 'PingFang SC',system-ui,sans-serif";const tw=c.measureText(txt).width+16,th=19;
      let lx=Math.max(tw/2+12,Math.min(W-tw/2-12,p.x)),ly=Math.max(60,Math.min(H-70,p.y-34));
      c.globalAlpha=1;c.beginPath();c.roundRect(lx-tw/2,ly-th/2,tw,th,8);c.fillStyle="rgba(255,252,244,.97)";c.fill();c.strokeStyle="rgba(47,93,58,.30)";c.lineWidth=1;c.stroke();c.fillStyle="#1f3d2b";c.textAlign="center";c.textBaseline="middle";c.fillText(txt,lx,ly+.5);
    }
    c.restore();
  }
  if(!CLEAN&&tool==="zone"&&zoneRectDrag){
    const d=zoneRectDrag;
    const a=w2s(Math.min(d.x0,d.x1),Math.min(d.y0,d.y1)),b=w2s(Math.max(d.x0,d.x1),Math.max(d.y0,d.y1));
    c.save();
    c.globalAlpha=.16;c.fillStyle=d.erase?"#be4634":(ZONE_FILL[zoneType]||"#e98a4b");c.fillRect(a.x,a.y,b.x-a.x,b.y-a.y);
    c.globalAlpha=.92;c.strokeStyle=d.erase?"#be4634":"#2f6f4a";c.lineWidth=1.5;c.setLineDash([7,5]);c.strokeRect(a.x+.5,a.y+.5,Math.max(1,b.x-a.x-1),Math.max(1,b.y-a.y-1));c.setLineDash([]);
    c.restore();
  }
  if(!CLEAN&&tool==="prepare"&&mx>=0&&!prepBox){
    // v221：悬停=点一下会落下的 240m 标准块（所见即所得），不再画一个跟手旋转的大方块；拖动时不再叠画
    if(prepSize===3){
      const wp=s2w(mx,my);
      const pv=computePrepBox({x0:wp.x,y0:wp.y,x1:wp.x,y1:wp.y,dx:mx,dy:my,moved:false});
      const it=pv.ok?pv.item:(pv.raw||{cx:wp.x,cy:wp.y,w:PREP_CLICK_SIZE,h:PREP_CLICK_SIZE,ang:0});
      const p=w2s(it.cx,it.cy),w=it.w*cam.scale,h=it.h*cam.scale;
      c.save();c.translate(p.x,p.y);c.rotate(it.ang);
      const rr=Math.min(10,Math.max(2,w*.14));
      c.globalAlpha=pv.ok?.20:.16;c.fillStyle=pv.ok?PREP_FILL:"#e8b3aa";c.beginPath();c.roundRect(-w/2,-h/2,w,h,rr);c.fill();
      c.globalAlpha=.85;c.setLineDash([5,4]);c.strokeStyle=pv.ok?"rgba(47,127,74,.85)":"rgba(176,80,70,.8)";c.lineWidth=1.2;c.beginPath();c.roundRect(-w/2,-h/2,w,h,rr);c.stroke();c.setLineDash([]);
      c.restore();
      c.save();c.strokeStyle="rgba(31,77,54,.88)";c.fillStyle="rgba(255,253,247,.92)";c.lineWidth=1.4;c.beginPath();c.arc(mx,my,4.2,0,Math.PI*2);c.fill();c.stroke();c.restore();
    }else{
      const rw=prepRadiusWorld(),r=Math.max(6,rw*cam.scale);
      c.strokeStyle=PREP_EDGE;c.lineWidth=1.5;c.beginPath();c.arc(mx,my,r,0,Math.PI*2);c.stroke();
    }
  }
  if(!CLEAN&&tool==="prepare"&&prepSize===3&&prepBox){
    // 原始拖拽框（严格跟手，细虚线不填充）
    {const a=w2s(Math.min(prepBox.x0,prepBox.x1),Math.min(prepBox.y0,prepBox.y1)),b=w2s(Math.max(prepBox.x0,prepBox.x1),Math.max(prepBox.y0,prepBox.y1));
      c.save();c.globalAlpha=.9;c.strokeStyle="rgba(150,110,70,.9)";c.lineWidth=1.3;c.setLineDash([4,4]);c.strokeRect(a.x+.5,a.y+.5,Math.max(1,b.x-a.x-1),Math.max(1,b.y-a.y-1));c.setLineDash([]);c.restore();}
    const pv=computePrepBox(prepBox);prepBoxLast=pv;
    const drawBox=(it,ok)=>{
      const p=w2s(it.cx,it.cy),w=it.w*cam.scale,h=it.h*cam.scale;
      c.save();c.translate(p.x,p.y);c.rotate(it.ang);
      const rr=Math.min(14,Math.max(3,w*.16),Math.max(3,h*.16));
      c.globalAlpha=ok?.58:.34;c.fillStyle=ok?PREP_FILL:"#e8b3aa";
      c.beginPath();c.roundRect(-w/2,-h/2,w,h,rr);c.fill();
      c.globalAlpha=1;c.setLineDash([6,4]);c.strokeStyle=ok?"#2f7f4a":"#b05046";c.lineWidth=1.6;
      c.beginPath();c.roundRect(-w/2,-h/2,w,h,rr);c.stroke();c.setLineDash([]);
      let txt;
      if(ok){txt="整地 "+(pv.areaKm2).toFixed(2)+" km² · 余 "+(pv.remainingKm2!==undefined?pv.remainingKm2:Math.max(0,7.8-prepAreaKm2())).toFixed(2)+" km²"+(pv.click?" · "+PREP_CLICK_SIZE+"m 块":"")+(pv.aligned?" · 对齐道路":"")+(pv.budgetClip?" · 按预算缩小":(pv.clipped?" · 自动修边":""));}
      else txt=pv.reason||"这里不能整地";
      c.font="10px PingFang SC, system-ui, sans-serif";
      const tw=Math.min(260,c.measureText(txt).width+18),th=18;
      let by=h/2+16;if(p.y+by>H-60)by=-h/2-16;
      c.fillStyle="rgba(251,249,242,.96)";c.strokeStyle=ok?"rgba(47,93,58,.28)":"rgba(150,60,50,.35)";c.lineWidth=1;
      c.beginPath();c.roundRect(-tw/2,by-th/2,tw,th,8);c.fill();c.stroke();
      c.fillStyle=ok?"#1f4d36":"#7a3430";c.textAlign="center";c.textBaseline="middle";c.fillText(txt,0,by+.5);
      c.restore();
    };
    if(pv.ok)drawBox(pv.item,true);
    else{const raw=pv.raw||{cx:prepBox.x0,cy:prepBox.y0,w:Math.max(60,Math.abs(prepBox.x1-prepBox.x0)),h:Math.max(60,Math.abs(prepBox.y1-prepBox.y0)),ang:0};drawBox(raw,false);}
    c.save();c.strokeStyle="rgba(31,77,54,.9)";c.fillStyle="rgba(255,253,247,.94)";c.lineWidth=1.4;c.beginPath();c.arc(mx,my,4.2,0,Math.PI*2);c.fill();c.stroke();c.restore();
  }
  if(roadBad.length&&performance.now()<roadBadUntil){
    c.save();c.strokeStyle="rgba(205,60,45,.95)";c.lineWidth=Math.max(4,5*cam.scale);c.setLineDash([7,5]);
    for(const r of roadBad){if(!r||!r.pts||r.pts.length<2)continue;c.beginPath();r.pts.forEach((q,i)=>{const p=w2s(q.x,q.y);i?c.lineTo(p.x,p.y):c.moveTo(p.x,p.y);});c.stroke();}
    c.setLineDash([]);c.restore();
  }
  if(!CLEAN&&tool==="interchange"&&r1Hover){
    const ops=r1Geometry(r1Hover.x,r1Hover.y,r1Rot,r1Template);
    const ok=r1Validate(r1Hover.x,r1Hover.y,r1Rot,r1Template).ok;
    c.save();c.lineCap="round";c.lineJoin="round";c.globalAlpha=ok?.62:.32;
    for(const spec of ops){
      const wpx=roadWidthPx(spec.level,cam.scale)+4;
      const pts=spec.pts.map(q=>w2s(q.x,q.y));
      c.strokeStyle=ok?(spec.elev?"rgba(86,102,122,.95)":"rgba(170,184,200,.95)"):"rgba(190,70,60,.95)";
      c.lineWidth=wpx;c.beginPath();pts.forEach((q,i)=>i?c.lineTo(q.x,q.y):c.moveTo(q.x,q.y));c.stroke();
      c.strokeStyle=ok?"rgba(255,253,246,.92)":"rgba(255,240,236,.9)";c.lineWidth=Math.max(2,wpx-5);c.beginPath();pts.forEach((q,i)=>i?c.lineTo(q.x,q.y):c.moveTo(q.x,q.y));c.stroke();
    }
    c.restore();
  }
  if(!CLEAN&&path.length>1){
    const prev=tool==="road"?roadCurvePts(path,36,roadLevel):path;
    c.strokeStyle=tool==="metro"?"#c44d4d":"#8a7a62";c.lineWidth=3;c.setLineDash([8,8]);
    c.beginPath();prev.forEach((q,k)=>{const p=w2s(q.x,q.y);k?c.lineTo(p.x,p.y):c.moveTo(p.x,p.y);});c.stroke();c.setLineDash([]);
  }
  // 命名/挂牌：待落点标记 + 选点光标提示（只视觉层）
  if(!CLEAN&&tool==="naming"){
    if(namingPoiPos){
      const p=w2s(namingPoiPos.x,namingPoiPos.y);
      c.save();
      c.beginPath();c.arc(p.x,p.y,11,0,Math.PI*2);c.fillStyle="rgba(47,127,74,.13)";c.fill();c.strokeStyle="rgba(47,127,74,.95)";c.lineWidth=1.6;c.stroke();
      c.beginPath();c.moveTo(p.x-16,p.y);c.lineTo(p.x-6,p.y);c.moveTo(p.x+6,p.y);c.lineTo(p.x+16,p.y);c.moveTo(p.x,p.y-16);c.lineTo(p.x,p.y-6);c.moveTo(p.x,p.y+6);c.lineTo(p.x,p.y+16);c.stroke();
      const txt=(namingPick&&namingPick.type==="poi")?"点击地图落点":"挂牌位置";
      c.font="9px 'PingFang SC',system-ui,sans-serif";const tw=c.measureText(txt).width;
      c.beginPath();c.roundRect(p.x-tw/2-5,p.y-36,tw+10,16,5);c.fillStyle="rgba(255,253,247,.96)";c.fill();c.strokeStyle="rgba(47,93,58,.25)";c.lineWidth=1;c.stroke();
      c.fillStyle="#1f4d36";c.textAlign="center";c.textBaseline="middle";c.fillText(txt,p.x,p.y-27.5);
      c.restore();
    }
    if(namingPick&&mx>=0&&my>=0){
      c.save();
      c.strokeStyle="rgba(47,127,74,.9)";c.lineWidth=1.2;c.setLineDash([4,4]);
      c.beginPath();c.arc(mx,my,13,0,Math.PI*2);c.stroke();c.setLineDash([]);
      c.beginPath();c.moveTo(mx-7,my);c.lineTo(mx+7,my);c.moveTo(mx,my-7);c.lineTo(mx,my+7);c.stroke();
      c.restore();
    }
  }
  // v213：设施覆盖圈（放置预览 / 点选设施 / 刚放下的轻脉冲）
  if(!CLEAN){
    const drawRing=(ax,ay,rad,type,o)=>{
      const p=w2s(ax,ay),r=Math.max(8,rad*cam.scale),col=facilityRingColor(type);
      c.save();
      c.beginPath();c.arc(p.x,p.y,r,0,Math.PI*2);c.fillStyle=col;c.globalAlpha=(o&&o.fill!=null)?o.fill:.065;c.fill();
      c.globalAlpha=(o&&o.alpha!=null)?o.alpha:.6;c.strokeStyle=col;c.lineWidth=(o&&o.lw)||1.4;c.setLineDash((o&&o.dash)||[]);c.stroke();c.setLineDash([]);
      c.restore();
      return {p,r,col};
    };
    const drawTag=(txt,lx,ly)=>{
      c.save();c.font="9px 'PingFang SC',system-ui,sans-serif";const tw=c.measureText(txt).width;
      lx=Math.max(tw/2+10,Math.min(W-tw/2-10,lx));
      c.beginPath();c.roundRect(lx-tw/2-6,ly-9,tw+12,18,6);c.fillStyle="rgba(255,253,247,.96)";c.fill();c.strokeStyle="rgba(47,93,58,.24)";c.lineWidth=1;c.stroke();
      c.fillStyle="#1f4d36";c.textAlign="center";c.textBaseline="middle";c.fillText(txt,lx,ly);c.restore();
    };
    if(tool==="amenity"&&amenityHover&&mx>=0&&my>=0){
      const pv=amenityHover,def=facilityDef(amenityType);
      if(pv.ok){
        if(pv.plot){const x0=pv.plot.x0,y0=pv.plot.y0,x1=pv.plot.x1,y1=pv.plot.y1;const q0=w2s(x0,y0),q1=w2s(x1,y1);c.save();c.fillStyle=amenityType==="school"?"rgba(214,168,75,.16)":"rgba(201,77,77,.14)";c.strokeStyle=amenityType==="school"?"rgba(160,120,40,.8)":"rgba(170,60,60,.8)";c.lineWidth=1.6;c.setLineDash([7,5]);c.beginPath();c.roundRect(q0.x,q0.y,q1.x-q0.x,q1.y-q0.y,6);c.fill();c.stroke();c.setLineDash([]);c.restore();}
        const g=drawRing(pv.x,pv.y,def.radius||800,amenityType,{dash:[6,5],fill:.055,alpha:.66});
        if(pv.snap){c.save();c.strokeStyle="rgba(47,93,58,.62)";c.lineWidth=1.2;c.setLineDash([4,4]);c.beginPath();c.moveTo(mx,my);c.lineTo(g.p.x,g.p.y);c.stroke();c.setLineDash([]);c.restore();}
        c.save();c.beginPath();c.arc(g.p.x,g.p.y,7,0,Math.PI*2);c.fillStyle="rgba(255,253,247,.96)";c.fill();c.strokeStyle=g.col;c.lineWidth=2;c.stroke();c.beginPath();c.arc(g.p.x,g.p.y,2,0,Math.PI*2);c.fillStyle=g.col;c.fill();c.restore();
        let ly=g.p.y-g.r-13;if(ly<60)ly=g.p.y+g.r+17;
        drawTag((pv.snap?("会自动放到这里 · 偏移约 "+pv.off+"m · "):"点一下放置 · ")+"独立校园 240×240m · 覆盖 "+Math.round(def.radius||800)+"m",g.p.x,ly);
      }
    }
    if(amenityBubble&&amenityBubble.a){
      const a=amenityBubble.a,def=facilityDef(a.type);
      const g=drawRing(a.x,a.y,a.radius||def.radius,a.type,{fill:.07,alpha:.8,lw:1.8});
      let ly=g.p.y-g.r-13;if(ly<60)ly=g.p.y+g.r+17;
      drawTag((amenityDisplayName(a)||FAC_CN[a.type]||"设施")+" · 覆盖 "+Math.round(a.radius||def.radius)+"m",g.p.x,ly);
    }
    if(amenityPulse&&performance.now()<amenityPulse.until){
      const left=Math.max(0,(amenityPulse.until-performance.now())/2200),k=1-left,def=facilityDef(amenityPulse.type);
      const rad=(amenityPulse.radius||def.radius||800)*(0.35+0.65*k);
      drawRing(amenityPulse.x,amenityPulse.y,rad,amenityPulse.type,{fill:.015,alpha:Math.max(0,left*.8),lw:2.2});
      const p=w2s(amenityPulse.x,amenityPulse.y);c.save();c.globalAlpha=Math.max(0,left);c.beginPath();c.arc(p.x,p.y,8+10*k,0,Math.PI*2);c.strokeStyle=facilityRingColor(amenityPulse.type);c.lineWidth=2;c.stroke();c.restore();
    }
  }
  // v218：地铁叠层（已选点/吸附点/环线提示/删站目标）
  if(!CLEAN&&tool==="metro"){
    for(const q of metroPending){
      const p=w2s(q.x,q.y);c.save();c.beginPath();c.arc(p.x,p.y,4,0,Math.PI*2);c.fillStyle="#fffdf7";c.fill();c.strokeStyle="#BD5F58";c.lineWidth=1.8;c.stroke();c.restore();
    }
    if(metroSnap){
      const p=w2s(metroSnap.x,metroSnap.y),del=metroMode==="del",add=metroMode==="add";
      const col=del?"#be4634":(metroSnap.kind==="station"?"#BD5F58":(metroSnap.kind==="line"?"#2f7d6e":"#BD5F58"));
      c.save();c.beginPath();c.arc(p.x,p.y,add?13:(metroSnap.kind==="station"?11:9),0,Math.PI*2);c.strokeStyle=col;c.lineWidth=2;c.setLineDash(del?[3,3]:[]);c.stroke();c.setLineDash([]);
      if(metroSnap.kind==="line"&&!del){const q=w2s(metroHover?metroHover.x:metroSnap.x,metroHover?metroHover.y:metroSnap.y);c.setLineDash([4,4]);c.beginPath();c.moveTo(q.x,q.y);c.lineTo(p.x,p.y);c.stroke();c.setLineDash([]);}
      const txt=add?("加站（吸附偏移 "+Math.round(Math.hypot((metroHover?metroHover.x:metroSnap.x)-metroSnap.x,(metroHover?metroHover.y:metroSnap.y)-metroSnap.y))+"m）"):del?"点此删站":(metroSnap.kind==="station"?"吸附站点"+(metroSnap.label?(" "+metroSnap.label):""):metroSnap.kind==="line"?"吸附线路":"");
      if(txt){c.font="9px 'PingFang SC',system-ui,sans-serif";const tw=c.measureText(txt).width;let lx=p.x,ly=p.y-22;if(ly<58)ly=p.y+26;lx=Math.max(tw/2+10,Math.min(W-tw/2-10,lx));
        c.beginPath();c.roundRect(lx-tw/2-6,ly-9,tw+12,18,6);c.fillStyle="rgba(255,253,247,.96)";c.fill();c.strokeStyle="rgba(47,93,58,.24)";c.lineWidth=1;c.stroke();c.fillStyle="#1f4d36";c.textAlign="center";c.textBaseline="middle";c.fillText(txt,lx,ly);}
      c.restore();
    }
    // 环线提示：末点靠近起点且≥3点
    if((metroMode==="draw")&&metroPending.length>=3){
      const a=w2s(metroPending[0].x,metroPending[0].y),b=w2s((metroHover||metroPending[metroPending.length-1]).x,(metroHover||metroPending[metroPending.length-1]).y);
      const d=Math.hypot(a.x-b.x,a.y-b.y);
      if(d<=160*cam.scale){const txt="首尾靠近 · 完成即成环线";c.save();c.font="9px 'PingFang SC',system-ui,sans-serif";const tw=c.measureText(txt).width;let lx=a.x,ly=a.y-24;if(ly<58)ly=a.y+26;lx=Math.max(tw/2+10,Math.min(W-tw/2-10,lx));c.beginPath();c.roundRect(lx-tw/2-6,ly-9,tw+12,18,6);c.fillStyle="rgba(255,253,247,.96)";c.fill();c.strokeStyle="rgba(47,93,58,.24)";c.lineWidth=1;c.stroke();c.fillStyle="#1f4d36";c.textAlign="center";c.textBaseline="middle";c.fillText(txt,lx,ly);c.restore();}
    }
  }
  drawCenters();
  drawRoadLatchHint(c);
  updatePrepRadiusLabel();
  window.__bcityPerf=Object.assign(window.__bcityPerf||{},{baseFrames,previewFrames,previewMs:+(performance.now()-pt0).toFixed(2)});
}
// ---- 城市概况 / 描述性城市等级 ----
// 等级只描述“现在有什么”，不是任务/进度/评分；规则见 docs/DEV_REQUIREMENTS.md §3.1。
// 不显示下一级需求、还差多少、完成百分比、奖励。
const START_TILE=5000;      // 5km 起步区块 [0,START_TILE]²（相机复位点 2500,2500）
const TIER_COM_AREA=.2;     // 商业片区：≥0.2 km²
const TIER_CLUSTER_MIN=4;   // 商业连通片 ≥4 格（约 0.058 km²）才算一片
const TIER_CENTERS=2;       // 城市：多中心（≥2 片）
const TIER_CITY_CENTERS=3;  // 大都市：多个城市中心（≥3 片）
const TIER_METRO_NET_KM=10; // 大都市：地铁网（≥2 条线或 ≥10 km）
const TIERS={
  big:{name:"大都市",desc:"区域连接 + 地铁网 + 多个城市中心"},
  city:{name:"城市",desc:"快速路/大道 + 地铁/枢纽 + 多中心 + 完整服务"},
  small:{name:"小城",desc:"多级道路 + 商业片区 + 医院/学校 + 公园"},
  town:{name:"村镇",desc:"住宅 + 商业 + 至少 1 个学校/公园"},
  village:{name:"聚落",desc:"住宅 + 主街 + 整地；还没有公共服务"},
  empty:{name:"空地",desc:"还没有整地 / 道路 / 住宅"}
};
let roadStatsCache=null,roadStatsRev=-1;
function roadStats(){
  if(roadStatsCache&&roadStatsRev===roadRevision)return roadStatsCache;
  const levels=new Set();let km=0,regional=false;
  for(const r of roads){
    levels.add(r.level);
    const pts=r.pts||[];
    for(let i=0;i<pts.length;i++){
      const p=pts[i];
      if(!regional&&(p.x<0||p.x>START_TILE||p.y<0||p.y>START_TILE))regional=true; // 道路离开 5km 起步区块 = 区域连接
      if(i)km+=Math.hypot(p.x-pts[i-1].x,p.y-pts[i-1].y)/1000;
    }
  }
  roadStatsCache={km,levels,regional};roadStatsRev=roadRevision;return roadStatsCache;
}
function metroStats(){
  let km=0,lines=0;
  for(const m of metro){
    const pts=m.pts||[];
    if(pts.length>1)lines++;
    for(let i=1;i<pts.length;i++)km+=Math.hypot(pts[i].x-pts[i-1].x,pts[i].y-pts[i-1].y)/1000;
  }
  return{km,lines};
}
let comClustersCache=0,comClustersRev=-1;
function comClusters(){
  // 商业用地连通片（4 邻接），只数够大的片；用于“多中心”的描述
  if(comClustersRev===landRevision)return comClustersCache;
  const seen=new Set();let n=0;
  for(const k of land.keys()){
    if(seen.has(k))continue;
    const v0=land.get(k);if(!v0||v0.type!=="com")continue;
    let size=0;const stack=[k];seen.add(k);
    while(stack.length){
      const c=stack.pop();size++;
      const [i,j]=c.split(",").map(Number);
      for(const [di,dj] of [[1,0],[-1,0],[0,1],[0,-1]]){
        const nk=(i+di)+","+(j+dj);
        if(seen.has(nk))continue;
        const v=land.get(nk);if(!v||v.type!=="com")continue;
        seen.add(nk);stack.push(nk);
      }
    }
    if(size>=TIER_CLUSTER_MIN)n++;
  }
  comClustersCache=n;comClustersRev=landRevision;return n;
}
function cityTier(s){
  const built=s.prepKm2>0||s.roadKm>0||s.resKm2>0||s.comKm2>0||s.parkKm2>0||s.schools>0||s.hospitals>0||s.metroLines>0;
  if(!built)return TIERS.empty;
  const major=s.levels.has("express")||s.levels.has("avenue");
  const fullService=s.schools>0&&s.hospitals>0&&s.parkKm2>0;
  const metroNet=s.metroLines>=2||s.metroKm>=TIER_METRO_NET_KM;
  if(s.regional&&metroNet&&s.centers>=TIER_CITY_CENTERS)return TIERS.big;
  if(major&&s.metroLines>=1&&s.centers>=TIER_CENTERS&&fullService)return TIERS.city;
  if(s.levels.size>=2&&s.comKm2>=TIER_COM_AREA&&(s.schools>0||s.hospitals>0)&&s.parkKm2>0)return TIERS.small;
  if(s.resKm2>0&&s.comKm2>0&&(s.schools>0||s.parkKm2>0))return TIERS.town;
  return TIERS.village;
}
// E11：图层开关 + 图例 + 数据区（报告/图例只读 sim 快照或 C 层估算，二者同源）
function setDataLayer(v){
  dataLayer=(v==="landvalue"||v==="population"||v==="traffic"||v==="school"||v==="hospital")?v:"";
  updateLayerUI(simState&&simState.source==="sim"?simState:null);
  requestRender();
}
function renderTerrainLegend(){
  const legend=document.getElementById("dataLegend");if(!legend)return;
  const title=document.getElementById("lgTitle"),body=document.getElementById("lgBody"),src=document.getElementById("lgSrc");
  const sw=(c,t)=>`<span class="lg-item"><i class="lg-sw" style="background:${c}"></i>${t}</span>`;
  const swg=(c,t)=>`<span class="lg-item"><i class="lg-sw" style="background:linear-gradient(90deg,#4a463c,${c},#f6efe2)"></i>${t}</span>`;
  let bodyHtml="";
  if(terrainLayer==="elev"){
    if(title)title.textContent="高程（真实 DEM · 米）";
    bodyHtml=[["#f3ecd0","<30 低地"],["#e6e3c0","30–80"],["#cfe0a8","80–160"],["#b3cd8b","160–280"],["#93b573","280–450"],["#7a9a5f","450–700"],["#66804f",">700 山地"],["#7fafc4","水面"]].map(([c,t])=>sw(c,t)).join("");
    if(src)src.textContent="Terrarium 真实高程 · 16m 底图 + 坡向晕渲 · T 切下一层";
  }else if(terrainLayer==="slope"){
    if(title)title.textContent="坡度（高差 / 水平距）";
    bodyHtml=[["#f6f2e4","<2% 平缓"],["#f6e2a0","2–8%"],["#efbf6a","8–20%"],["#e59a52","20–35%"],["#d0743f","35–50%"],["#a84f3a",">50% 陡坡"]].map(([c,t])=>sw(c,t)).join("");
    if(src)src.textContent="真实 DEM 60m 局部坡度 · 与整地/可建规则同源";
  }else if(terrainLayer==="water"){
    if(title)title.textContent="距水面（米）";
    bodyHtml=[["#7fafc4","水面"],["#a8c8d6","<120"],["#d6e6ec","<360"],["#eef5f7","<800"],["#f8fbfc","<1500"],["#fbf7ea","更远"]].map(([c,t])=>sw(c,t)).join("");
    if(src)src.textContent="真实水系遮罩距离场 · T 切下一层";
  }else if(terrainLayer==="flood"){
    if(title)title.textContent="洪泛风险（低洼 + 近水）";
    bodyHtml=[["#f6e296","较轻"],["#f0b964","中等"],["#e07e50","较高"],["#be503e","高"]].map(([c,t])=>sw(c,t)).join("");
    if(src)src.textContent="真实 DEM 低洼 + 水距综合 · 软约束参考";
  }else if(terrainLayer==="shade"){
    if(title)title.textContent="山影（真实 DEM 坡向晕渲）";
    bodyHtml=swg("#8a8270","背光坡")+swg("#c9c0aa","平缓")+swg("#f6efe2","迎光坡");
    if(src)src.textContent="西北光晕渲 · 16m 底图 · T 切下一层";
  }else if(terrainLayer==="contour"){
    if(title)title.textContent="等高线 + 高程";
    bodyHtml=sw("#7c6f5e","每 50m 等高线")+sw("#cfe0a8","80–160m")+sw("#93b573","280–450m")+sw("#7fafc4","水面");
    if(src)src.textContent="真实 DEM 等高线 · 16m 底图 · T 切下一层";
  }
  if(body)body.innerHTML=bodyHtml;
  legend.classList.add("on");
}
function updateLayerUI(sim){
  const bar=document.getElementById("layerBar");
  if(bar)bar.querySelectorAll("[data-layer]").forEach(b=>b.classList.toggle("on",(b.dataset.layer||"")===dataLayer));
  const legend=document.getElementById("dataLegend");
  if(!legend)return;
  legend.classList.toggle("on",!!dataLayer||!!terrainLayer);
  if(!dataLayer){if(terrainLayer)renderTerrainLegend();return;}
  const title=document.getElementById("lgTitle"),body=document.getElementById("lgBody"),src=document.getElementById("lgSrc");
  if(dataLayer==="landvalue"){
    if(title)title.textContent="地价（相对值 0–100）";
    if(body)body.innerHTML=LV_BANDS.map((t,i)=>`<span class="lg-item"><i class="lg-sw" style="background:${LV_COLORS[i]}"></i>${t}</span>`).join("");
  }else if(dataLayer==="traffic"){
    if(title)title.textContent="交通拥堵（sim 快照）";
    if(body)body.innerHTML='<span class="lg-item"><i class="lg-sw" style="background:#a9c79a"></i>畅通</span><span class="lg-item"><i class="lg-sw" style="background:#d9d18c"></i>缓行</span><span class="lg-item"><i class="lg-sw" style="background:#e8b271"></i>拥堵</span><span class="lg-item"><i class="lg-sw" style="background:#d98a62"></i>严重</span><span class="lg-item"><i class="lg-sw" style="background:#bf5d54"></i>瘫痪</span>';
  }else if(dataLayer==="school"||dataLayer==="hospital"){
    if(title)title.textContent=(dataLayer==="school"?"学校覆盖":"医院覆盖")+"（0–1，格内覆盖强度）";
    if(body)body.innerHTML=SVC_COLORS.map((c,i)=>`<span class="lg-item"><i class="lg-sw" style="background:${c}"></i>${SVC_LABELS[i]}</span>`).join("");
  }else{
    if(title)title.textContent="人口密度（点/格）";
    if(body)body.innerHTML="<span class='lg-item'><i class='lg-dot'></i>低</span><span class='lg-item'><i class='lg-dot'></i><i class='lg-dot'></i>中</span><span class='lg-item'><i class='lg-dot'></i><i class='lg-dot'></i><i class='lg-dot'></i>高</span>";
  }
  if(src)src.textContent="数据源："+timeSourceLabel()+(cam.scale<0.08?" · 拉到 5km 查看":"");
}
function syncDataHUD(estVals,estCoverage){
  const set=(id,v)=>{const e=document.getElementById(id);if(e)e.textContent=v;};
  const sim=simState&&simState.source==="sim"?simState:null;
  const stats=sim&&sim.summary?sim.summary.stats:null;
  let lv={avg:null,median:null,pct:[0,0,0,0,0]};
  if(sim&&sim.summary&&sim.summary.landValue)lv=sim.summary.landValue;
  else if(estVals&&estVals.length){
    const v=estVals.slice().sort((a,b)=>a-b);
    lv={avg:v.reduce((a,b)=>a+b,0)/v.length,median:v[Math.floor((v.length-1)/2)],pct:[0,0,0,0,0]};
    const d=[0,0,0,0,0];for(const x of v)d[lvBin(x)]++;lv.pct=d.map(n=>n/v.length);
  }
  set("dLvAvg",lv.avg==null?"—":Math.round(lv.avg)+" / 100");
  set("dLvMed",lv.median==null?"—":Math.round(lv.median)+" / 100");
  const bar=document.getElementById("lvBar");
  if(bar){const cols=bar.children;for(let i=0;i<5;i++){const col=cols[i];if(!col)continue;const fill=col.querySelector("b");if(fill){const h=lv.pct[i]>0?Math.max(2,lv.pct[i]*100):0;fill.style.height=h.toFixed(1)+"%";fill.style.background=LV_COLORS[i];}}}
  const cov=stats&&stats.serviceCoverage?stats.serviceCoverage:(estCoverage||{school:0,hospital:0});
  // E7 口径：HUD 不出现“%”（覆盖率/容量用 0–1 与“倍”表示，避免像进度条）
  set("dSvcSchool",cov.school==null?"—":Number(cov.school).toFixed(2));
  set("dSvcHospital",cov.hospital==null?"—":Number(cov.hospital).toFixed(2));
  const util=stats&&stats.utilization?stats.utilization:null;
  if(util){
    const s1=Number(util.school||0),h1=Number(util.hospital||0);
    set("dUtil","学校 "+s1.toFixed(2)+"× · 医院 "+h1.toFixed(2)+"×"+(s1>1||h1>1?" · 超容":""));
  }else{try{const ps2=populationStats();set("dUtil","住 "+ps2.occupancyPop.toFixed(2)+"× · 就业 "+ps2.occupancyJobs.toFixed(2)+"×");}catch(e){set("dUtil","—");}}
  // v197 骨架：交通 / 地铁 / 需求 / 财政（sim 快照；sim 未就绪时保留 —）
  const tr=stats&&stats.traffic?stats.traffic:null;
  set("dTraffic",tr?("均 "+Number(tr.avgCongestion||0).toFixed(2)+" · 峰 "+Number(tr.maxCongestion||0).toFixed(2)):"—");
  const mt=stats&&stats.metro?stats.metro:null;
  set("dMetro",mt?((Number(mt.stations)||0)+" 站 · 客流 "+Math.round(Number(mt.ridership)||0).toLocaleString()+" · 覆盖 "+Number(mt.coverage||0).toFixed(2)):"—");
  const dm=stats&&stats.demand?stats.demand:null;
  set("dDemandRes",dm?Number(dm.res||0).toFixed(2):"—");
  set("dDemandCom",dm?Number(dm.com||0).toFixed(2):"—");
  const fi=stats&&stats.fiscal?stats.fiscal:null;
  set("dFiscal",fi?("收 "+Number(fi.revenue||0).toFixed(1)+" · 支 "+Number(fi.cost||0).toFixed(1)+" · 余 "+(Number(fi.balance||0)>=0?"+":"")+Number(fi.balance||0).toFixed(1)):"—");
  set("dataSrc","数据源："+timeSourceLabel());
  updateLayerUI(sim);
}
// P0-2：人口/就业/容量口径统一入口（HUD、报告、城市名片、调试 API 同源）
// 口径：
//  - 用地容量：住宅/商业用地格容量（280/480/1150 人·格；120/300/900 岗·格）——规划上限，不是现状人口；
//  - sim 快照：人口 = 用地容量 × 入住率（sim-core 按可达性/服务/地价算）；
//  - 实时估算（sim 不可用/无 sim 快照）：人口 = 用地容量 × 已建成住宅楼容量 / 满建住宅楼容量；就业同理（商业楼）；
//    若当前世界没有可生成楼栋（旧档/纯用地无 zoneId），回退为“用地容量 = 人口/就业”，保持旧字段语义；
//  - 建筑容量（栋容量）：buildingStats().capacity，是每栋楼 8/24/60 等建筑规模指数，用于规则/生长/证据，不是人口口径。
function populationStats(){
  let resCap=0,comCap=0,estPop=0,estJobs=0;
  for(const v of land.values()){
    const use=v.use||v.type;
    if(use==="res"){const p=Number(v.population)||0;resCap+=p;estPop+=p;}
    else if(use==="com"){const j=Number(v.jobs)||0;comCap+=j;estJobs+=j;}
  }
  const bst=buildingStats();
  // 全城统一建成度口径（与 buildCoverage 同源）：Σ 已建容量 / Σ 候选容量；无候选时 null
  let gBuilt=0,gFull=0,gBuiltCount=0,gCandCount=0,gBuiltRes=0,gFullRes=0,gBuiltCom=0,gFullCom=0;
  try{
    if(GROWTH){
      getBuildings();
      if(growthState){
        for(const b of growthState.active||[]){if(!b)continue;const c=Number(b.capacity)||0;gBuilt+=c;gBuiltCount++;if(b.type==="res")gBuiltRes+=c;else if(b.type==="com")gBuiltCom+=c;}
        for(const b of growthState.candidates||[]){if(!b)continue;const c=Number(b.capacity)||0;gFull+=c;gCandCount++;if(b.type==="res")gFullRes+=c;else if(b.type==="com")gFullCom+=c;}
      }
    }else{
      const all=getBuildings();
      for(const b of all){if(!b)continue;const c=Number(b.capacity)||0;gBuilt+=c;gFull+=c;gBuiltCount++;gCandCount++;if(b.type==="res"){gBuiltRes+=c;gFullRes+=c;}else if(b.type==="com"){gBuiltCom+=c;gFullCom+=c;}}
    }
  }catch(e){}
  const builtRatio=(GROWTH&&gFull>0)?Math.max(0,Math.min(1,gBuilt/gFull)):null;
  const sim=simState&&simState.source==="sim"?simState:null;
  const st=sim&&sim.summary?sim.summary.stats:null;
  if(st){
    const pop=Math.round(st.population||0),jobs=Math.round(st.jobs||0);
    const capPop=Math.round(st.capacityPop||0),capJobs=Math.round(st.capacityJobs||0);
    const simBR=st.builtRatioAvg!=null&&Number.isFinite(Number(st.builtRatioAvg))?Number(st.builtRatioAvg):builtRatio;
    return {source:"sim",population:pop,jobs,capacityPop:capPop,capacityJobs:capJobs,
      occupancyPop:capPop?+(pop/capPop).toFixed(2):0,occupancyJobs:capJobs?+(jobs/capJobs).toFixed(2):0,
      buildingCapacity:bst.capacity,buildingCount:bst.count,
      builtRatio:simBR==null?null:+Number(simBR).toFixed(2),builtRatioRaw:builtRatio,
      builtCount:gBuiltCount,candidateCount:gCandCount,builtCapacity:Math.round(gBuilt),fullCapacity:Math.round(gFull),
      legacy:false};
  }
  const capPop=Math.round(resCap),capJobs=Math.round(comCap);
  const builtRes=gBuiltRes,fullRes=gFullRes,builtCom=gBuiltCom,fullCom=gFullCom;
  const hasBuildout=fullRes>0||fullCom>0;
  const occPop=hasBuildout?(fullRes>0?Math.max(0,Math.min(1,builtRes/fullRes)):1):1;
  const occJobs=hasBuildout?(fullCom>0?Math.max(0,Math.min(1,builtCom/fullCom)):1):1;
  const pop=Math.round(estPop*occPop),jobs=Math.round(estJobs*occJobs);
  return {source:"estimate",population:pop,jobs,capacityPop:capPop,capacityJobs:capJobs,
    occupancyPop:+occPop.toFixed(2),occupancyJobs:+occJobs.toFixed(2),
    buildingCapacity:bst.capacity,buildingCount:bst.count,
    builtRatio:builtRatio==null?null:+builtRatio.toFixed(2),builtRatioRaw:builtRatio,
    builtCount:gBuiltCount,candidateCount:gCandCount,builtCapacity:Math.round(gBuilt),fullCapacity:Math.round(gFull),
    builtResCapacity:Math.round(builtRes),fullResCapacity:Math.round(fullRes),
    builtComCapacity:Math.round(builtCom),fullComCapacity:Math.round(fullCom),
    legacy:!hasBuildout};
}
window.__bcityPopStats=populationStats;
// ===== FIX-LIFE：10h 生命周期（阶段/设计小时、运行简报、近 12 月趋势、城市年表）=====
// 红线：只读现有 sim/世界数据；不改 tick/时间语义；不改 journal 13 字段/stateHash；趋势只在内存；旧档不补造历史。
let _lcTier=null;                          // 当前等级（updateHUD 计算后供简报复用，避免二次全量扫描）
const LIFECYCLE_TREND_MAX=12;
let lifecycleTrend=[];                     // 近 12-tick 环形采样（不落盘；读档重置）
const _lcDomCache={};                      // 轻量 DOM 写缓存：值不变不写
let chronicle=[];                          // save 顶层 chronicle（旧档无 → []；不补造历史；不进 journal）
let chronicleSeen=new Set();               // 已记录的一次性事件 kind（first*/pop*/simEra）
let chronicleFrom=0;                       // 载入时 tick（用于“旧档自第 N 年起记录”提示）
let chronicleSnap=null;                    // 上次快照（比较式事件检测）
let chronicleOldHistory=false;             // 载入的旧档已有内容（人口里程碑基线未知；同 tick 快照抖动不补造）
let simEraToasted=false;
let chronicleReformLast="";
function chronicleYear(tick){return Math.floor(Math.max(0,Number(tick)||0)/12)+1;}
function chroniclePush(kind,text){
  const tick=Math.max(0,Math.floor(Number(time.tick)||0));
  chronicle.push({tick,year:chronicleYear(tick),kind:String(kind||"event"),text:String(text||"")});
  if(chronicle.length>60)chronicle.splice(0,chronicle.length-60);
}
function chroniclePushOnce(kind,text){
  if(chronicleSeen.has(kind))return false;
  chronicleSeen.add(kind);chroniclePush(kind,text);return true;
}
function lifecycleTrendReset(){lifecycleTrend=[];}
// 12-tick 环形采样：在 advanceTimeTick 每 tick 推进后 & bcity:sim 发布后调用（同 tick 去重）。
// 字段：tick,pop,jobs,trafficAvg,fiscalBalance,demandRes,demandCom,coverageSchool,coverageHospital,builtRatioAvg,activeCount,candidateCount,placeable
function lifecycleTrendPush(){
  const ss=window.__bcitySimState;
  if(!ss||ss.source!=="sim"||!ss.summary||!ss.summary.stats)return false;
  const st=ss.summary.stats;
  const tick=Number.isFinite(Number(ss.tick))?Math.max(0,Math.floor(Number(ss.tick))):Math.max(0,Math.floor(time.tick));
  if(lifecycleTrend.length&&lifecycleTrend[lifecycleTrend.length-1].tick===tick)return false;
  let gi=null;try{gi=growthPlacementInfo();}catch(e){}
  const tr=st.traffic||{},fi=st.fiscal||{},dm=st.demand||{},cv=st.serviceCoverage||{};
  const sample={
    tick,
    pop:Math.round(Number(st.population)||0),
    jobs:Math.round(Number(st.jobs)||0),
    trafficAvg:Number(tr.avgCongestion)||0,
    fiscalBalance:Number(fi.balance)||0,
    demandRes:Number(dm.res)||0,
    demandCom:Number(dm.com)||0,
    coverageSchool:Number(cv.school)||0,
    coverageHospital:Number(cv.hospital)||0,
    builtRatioAvg:st.builtRatioAvg!=null&&Number.isFinite(Number(st.builtRatioAvg))?Number(st.builtRatioAvg):null,
    activeCount:gi?gi.active:0,
    candidateCount:gi?gi.candidates:0,
    placeable:gi?gi.placeable:0,
  };
  lifecycleTrend.push(sample);
  if(lifecycleTrend.length>LIFECYCLE_TREND_MAX)lifecycleTrend.splice(0,lifecycleTrend.length-LIFECYCLE_TREND_MAX);
  return true;
}
function lifecycleTrendText(){
  const n=lifecycleTrend.length;
  if(n<2)return "—（本次运行；载入后采样中 "+n+"/"+LIFECYCLE_TREND_MAX+"）";
  const a=lifecycleTrend[0],b=lifecycleTrend[n-1];
  const fmt=(v,d=0)=>Number(v).toLocaleString("en-US",{minimumFractionDigits:d,maximumFractionDigits:d});
  const signed=(v,d=0)=>(v>0?"+":v<0?"−":"±")+fmt(Math.abs(v),d);
  const pct=(v,base)=>base?(" / "+(v/base*100>=0?"+":"−")+Math.abs(v/base*100).toFixed(1)+"%"):"";
  const dPop=b.pop-a.pop,dJobs=b.jobs-a.jobs;
  return "本次运行近 12 月（"+n+"/"+LIFECYCLE_TREND_MAX+" 样本）：人口 "+fmt(b.pop)+"（"+signed(dPop)+pct(dPop,a.pop)+"）· 就业 "+fmt(b.jobs)+"（"+signed(dJobs)+pct(dJobs,a.jobs)+"）· 拥堵均 "+b.trafficAvg.toFixed(2)+"（"+signed(b.trafficAvg-a.trafficAvg,2)+"）· 财政结余 "+signed(b.fiscalBalance,1)+"（Δ "+signed(b.fiscalBalance-a.fiscalBalance,1)+"）· 需求 住 "+b.demandRes.toFixed(2)+"（"+signed(b.demandRes-a.demandRes,2)+"）/ 商 "+b.demandCom.toFixed(2)+"（"+signed(b.demandCom-a.demandCom,2)+"）";
}
function lifecycleStable(){
  const n=lifecycleTrend.length;
  if(n<6)return false;
  const a=lifecycleTrend[n-6],b=lifecycleTrend[n-1];
  const popChg=a.pop?Math.abs(b.pop-a.pop)/a.pop:0;
  const jobChg=a.jobs?Math.abs(b.jobs-a.jobs)/a.jobs:0;
  return popChg<0.001&&jobChg<0.01&&b.placeable===0;
}
// 运行简报：固定顺序 items（warn/note/ok）+ 1–3 条诚实建议；所有数字来自现有 stats/世界状态，不新增模型。
function lifecycleBrief(){
  const ph=lifecyclePhase(time.tick);
  const items=[],advice=[];
  const ss=window.__bcitySimState;
  const st=ss&&ss.source==="sim"&&ss.summary?ss.summary.stats:null;
  const zs=zoneStats();
  let gi=null;try{gi=growthPlacementInfo();}catch(e){}
  const cst=centerStats();
  if(!st){
    items.push({key:"data",level:"note",text:zs.count>0||(gi&&gi.candidates>0)?"— 暂无 sim 快照（待模拟刷新）":"— 暂无运行数据（先整地/画路/画区，再播放时间）"});
  }else{
    const util=st.utilization||{},cov=st.serviceCoverage||{},tr=st.traffic||{},fi=st.fiscal||{},dm=st.demand||{};
    const su=Number(util.school||0),hu=Number(util.hospital||0),cs=Number(cov.school||0),ch=Number(cov.hospital||0);
    const popN=Number(st.population||0);
    const svcWarn=su>1.5||hu>1.5,svcNote=su>1||hu>1||(popN>=2000&&(cs<0.45||ch<0.45));
    const svcParts=["学校利用 "+su.toFixed(2)+"×"+(su>1?"（超容）":"")+" · 医院利用 "+hu.toFixed(2)+"×"+(hu>1?"（超容）":"")];
    if(cs>0||ch>0||su>0||hu>0)svcParts.push("覆盖 校 "+cs.toFixed(2)+" / 医 "+ch.toFixed(2));
    items.push({key:"service",level:svcWarn?"warn":svcNote?"note":"ok",text:"服务："+svcParts.join(" · ")});
    const avg=Number(tr.avgCongestion||0),mx=Number(tr.maxCongestion||0);
    items.push({key:"traffic",level:mx>0.7?"warn":avg>0.5?"note":"ok",text:"交通：拥堵均 "+avg.toFixed(2)+" · 峰 "+mx.toFixed(2)});
    const bal=Number(fi.balance||0);
    items.push({key:"fiscal",level:bal<0?"warn":"ok",text:"财政：月结余 "+(bal>=0?"+":"−")+Math.abs(bal).toFixed(1)+(bal<0?"（为负不触发失败）":"")});
    const demRes=Number(dm.res||0),demCom=Number(dm.com||0);
    let growthAdvice="";
    if(gi&&gi.candidates>0){
      const full=gi.placeable===0;
      items.push({key:"growth",level:(full||gi.active===0)?"note":"ok",text:"增长：候选 "+gi.candidates+" · 可落位 "+gi.placeable+" · 已建 "+gi.active+" · 需求 住 "+demRes.toFixed(2)+" / 商 "+demCom.toFixed(2)});
      if(gi.active===0)growthAdvice="有区但暂无楼：候选 "+gi.candidates+" 栋、可落位 "+gi.placeable+" 栋（区太窄/离路不足/地形受限，或候选受阻）";
      else if(full&&(demRes>0.6||demCom>0.6))growthAdvice="候选已建满（需求 住 "+demRes.toFixed(2)+" / 商 "+demCom.toFixed(2)+"）：可加密/扩区，或清区再开发（改革）";
    }else{
      items.push({key:"growth",level:"note",text:"增长：—（暂无区/候选）"});
    }
    const cen=cst.main?("主中心 · "+(CENTER_ROLES[cst.main.role]?.name||"")):cst.sub?("副中心 "+cst.sub+" 处；可设主中心（不设也能继续）"):"尚未形成中心";
    items.push({key:"center",level:"ok",text:"中心："+cen+" · 当前等级："+(_lcTier?_lcTier.name:"—")});
    // 建议（按关注度排序；最多 3 条；只基于现有数据）
    const over=[];
    if(su>1.5)over.push("学校 "+su.toFixed(2)+"× 超容");
    if(hu>1.5)over.push("医院 "+hu.toFixed(2)+"× 超容");
    if(over.length)advice.push(over.join(" / ")+"：可补建对应设施");
    if(growthAdvice)advice.push(growthAdvice);
    if(mx>0.7)advice.push("峰值拥堵 "+mx.toFixed(2)+"：可加密路网/考虑地铁");
    if(bal<0)advice.push("财政月结余 "+bal.toFixed(1)+"（为负不触发失败）：可继续观察或调整");
    if(ph.inSim)advice.push("模拟/改革期：城市趋稳后可观察/微调/改革（无强制结束）");
    const covLow=[];
    if(popN>=2000&&cs<0.45&&su<=1.5)covLow.push("学校覆盖 "+cs.toFixed(2));
    if(popN>=2000&&ch<0.45&&hu<=1.5)covLow.push("医院覆盖 "+ch.toFixed(2));
    if(covLow.length)advice.push(covLow.join(" / ")+" 偏低：可补建对应设施");
    if(!svcWarn&&mx<=0.7&&bal>=0)items.push({key:"ok",level:"ok",text:"运行平稳：服务/交通/财政均无异常"});
  }
  const stable=zs.count>0&&lifecycleStable();
  if(stable)items.push({key:"stable",level:"note",text:"近 6 月人口/就业基本不变：城市运行趋稳；继续增长靠加密/扩区/改革"});
  if(!st&&ph.inSim)advice.push("模拟/改革期：城市趋稳后可观察/微调/改革（无强制结束）");
  return {phase:ph,phaseText:lifecyclePhaseText(time.tick),items,advice:advice.slice(0,3),stable,trend:lifecycleTrendText()};
}
function renderLifecycle(){
  const setText=(id,v)=>{if(_lcDomCache[id]===v)return;const e=document.getElementById(id);if(e){e.textContent=v;_lcDomCache[id]=v;}};
  const lifeTxt=time.disabled?"—":lifecyclePhaseText(time.tick);
  setText("rLife",lifeTxt);
  let b=null;try{b=lifecycleBrief();}catch(e){b=null;}
  if(!b){setText("rLifeBrief","—");setText("rBrief","—");setText("rAdvice","—");setText("rTrend","—");return;}
  setText("rLifeBrief",time.disabled?"设计节奏 —（模拟未启用）":"阶段："+lifeTxt);
  const briefEl=document.getElementById("rBrief");
  if(briefEl){
    const sig=b.items.map(it=>it.level+"|"+it.text).join("\n");
    if(_lcDomCache.briefSig!==sig){
      _lcDomCache.briefSig=sig;briefEl.textContent="";
      for(const it of b.items){const d=document.createElement("div");d.className="brief-item "+(it.level||"note");d.textContent=it.text;briefEl.appendChild(d);}
    }
  }
  const advEl=document.getElementById("rAdvice");
  if(advEl){
    const list=b.advice&&b.advice.length?b.advice:["暂无紧急建议：可继续观察/建设"];
    const sig=list.join("\n");
    if(_lcDomCache.adviceSig!==sig){
      _lcDomCache.adviceSig=sig;advEl.textContent="";
      for(const a of list){const d=document.createElement("div");d.className="brief-item advice";d.textContent="建议："+a;advEl.appendChild(d);}
    }
  }
  setText("rTrend",b.trend);
  const chronEl=document.getElementById("rChron");
  if(chronEl){
    const list=chronicle.slice(-6);
    const sig=list.map(e=>e.tick+"|"+e.kind+"|"+e.text).join("\n")+"|"+chronicleFrom;
    if(_lcDomCache.chronSig!==sig){
      _lcDomCache.chronSig=sig;chronEl.textContent="";
      if(!list.length){
        const d=document.createElement("div");d.className="chron-empty";d.textContent="—（旧档不补造历史；新事件会记录）";chronEl.appendChild(d);
      }else{
        for(const e of list){const d=document.createElement("div");d.className="chron-item";d.textContent="第 "+e.year+" 年 · "+e.text;chronEl.appendChild(d);}
      }
    }
  }
}
// 事件快照：比较上次快照→记一次新事件（first*/founded/pop 里程碑/学校医院/副中心）；只在真实变化时记录，旧档基线不补造。
function chronicleStateNow(){
  let gi=null;try{gi=growthPlacementInfo();}catch(e){}
  let cst={main:null,sub:0};try{cst=centerStats();}catch(e){}
  const ss=window.__bcitySimState;
  const hasSim=!!(ss&&ss.source==="sim"&&ss.summary&&ss.summary.stats);
  const pop=hasSim?Math.round(Number(ss.summary.stats.population)||0):-1;
  const simTick=hasSim&&Number.isFinite(Number(ss.tick))?Math.max(0,Math.floor(Number(ss.tick))):-1;
  let school=0,hospital=0;
  for(const a of amenities){if(a.type==="school")school++;else if(a.type==="hospital")hospital++;}
  return {
    prep:prep.length,roads:roads.length,land:land.size,amenities:amenities.length,
    school,hospital,metro:metro.length,sub:cst.sub||0,main:!!cst.main,
    active:gi?gi.active:0,candidates:gi?gi.candidates:0,placeable:gi?gi.placeable:0,pop,simTick,
    firstRoad:roads.length?((ROAD_NAME[roads[0].level]||"道路")+" "+((roadLenOf(roads[0])||0)/1000).toFixed(2)+" km"):"",
  };
}
function chronicleTick(){
  let cur=null;try{cur=chronicleStateNow();}catch(e){return false;}
  const prev=chronicleSnap;
  if(!prev){chronicleSnap=cur;return false;}
  // 新档 sim 未就绪时保持基线 pop（0），避免第一次 sim 快照把 0→13k 的 1 万里程碑跳过；无 sim 快照时保持 -1（未知）。
  if(cur.pop<0&&prev.pop>=0)cur.pop=prev.pop;
  let added=false;
  // 建城（首次出现整地/路/用地/设施/地铁）
  if(prev.prep===0&&prev.roads===0&&prev.land===0&&prev.amenities===0&&prev.metro===0&&(cur.prep>0||cur.roads>0||cur.land>0||cur.amenities>0||cur.metro>0)){
    if(chroniclePushOnce("founded","建城：在江汇起步"))added=true;
  }
  // 第一片用地
  if(prev.land===0&&cur.land>0){
    const cnt={res:0,com:0,park:0,school:0,hospital:0};for(const [,v] of land){const t=(v&&(v.zoneType||v.use||v.type))||"";if(cnt[t]!=null)cnt[t]++;}
    const top=Object.entries(cnt).sort((a,b)=>b[1]-a[1])[0]||["res",cur.land];
    if(chroniclePushOnce("firstZone","第一片用地："+(ZONE_NAMES[top[0]]||"用地")+" "+cur.land+" 格"))added=true;
  }
  // 第一条路
  if(prev.roads===0&&cur.roads>0){
    if(chroniclePushOnce("firstRoad","第一条路建成"+(cur.firstRoad?("："+cur.firstRoad.split(" ")[0]):"")))added=true;
  }
  // 首条地铁
  if(prev.metro===0&&cur.metro>0){if(chroniclePushOnce("firstMetro","首条地铁开通"))added=true;}
  // 首个副中心
  if(prev.sub===0&&cur.sub>=1){if(chroniclePushOnce("firstCenter","首个副中心形成（副中心 "+cur.sub+" 处）"))added=true;}
  // 人口里程碑（按 sim pop；只在“真实跨越”时记）：
  //  - 旧档/未知基线（prev.pop<0）：首个 sim 快照只把已达里程碑预置进 seen（不补造历史）；
  //  - 同一 sim tick 内的快照重建/抖动（如 01 载入首帧 13,626 → 58,409）：只补种已达里程碑，不算跨越；
  //  - 跨 tick 且 prev.pop < 阈值 ≤ cur.pop：记一次（去重）。
  if(cur.pop>=0&&cur.simTick>=0){
    const MILESTONES=[[10000,"pop10k","1 万"],[30000,"pop30k","3 万"],[50000,"pop50k","5 万"]];
    if(prev.pop<0||(chronicleOldHistory&&prev.simTick===cur.simTick)){
      for(const [th,kind] of MILESTONES)if(cur.pop>=th)chronicleSeen.add(kind);
    }else{
      for(const [th,kind,label] of MILESTONES){
        if(prev.pop<th&&cur.pop>=th){if(chroniclePushOnce(kind,"人口突破 "+label+"（"+cur.pop.toLocaleString()+" 人）"))added=true;}
      }
    }
  }
  // 学校/医院：第一所记 firstSchool/firstHospital，其后记 新建学校/新建医院（G10 改革里放学校也能留下年表）
  if(cur.school>prev.school){
    const list=amenities.filter(a=>a.type==="school");const from=Math.max(0,list.length-(cur.school-prev.school));
    for(const a of list.slice(from)){
      const nm=amenityDisplayName(a);
      if(prev.school===0&&!chronicleSeen.has("firstSchool")){if(chroniclePushOnce("firstSchool","第一所学校落成"+(nm?("："+nm):"")))added=true;}
      else{chroniclePush("school","新建学校"+(nm?("："+nm):""));added=true;}
    }
  }
  if(cur.hospital>prev.hospital){
    const list=amenities.filter(a=>a.type==="hospital");const from=Math.max(0,list.length-(cur.hospital-prev.hospital));
    for(const a of list.slice(from)){
      const nm=amenityDisplayName(a);
      if(prev.hospital===0&&!chronicleSeen.has("firstHospital")){if(chroniclePushOnce("firstHospital","第一所医院落成"+(nm?("："+nm):"")))added=true;}
      else{chroniclePush("hospital","新建医院"+(nm?("："+nm):""));added=true;}
    }
  }
  chronicleSnap=cur;
  return added;
}
// 拆改（reform）：清区/拆除一次减少 ≥9 格用地时记；小编辑不记；撤销/重做不记（不走 commitEdit）。
function chronicleNoteReformEdit(e){
  if(!e||!e.land||!e.land.size)return;
  let removed=0;
  for(const [,chg] of e.land){if(chg&&chg.before!=null&&chg.after==null)removed++;}
  if(removed<9)return;
  const tick=Math.max(0,Math.floor(Number(time.tick)||0));
  const key=tick+"|clear|"+removed;
  if(chronicleReformLast===key)return;
  chronicleReformLast=key;
  const label=String(e.label||"");
  chroniclePush("reform",/拆除/.test(label)?("拆改：拆除 "+removed+" 格用地"):("拆改：清区 "+removed+" 格"));
  try{renderLifecycle();}catch(err){}
}
function chronicleReformActive(drop){
  if(!(drop>=9))return;
  const tick=Math.max(0,Math.floor(Number(time.tick)||0));
  const last=chronicle[chronicle.length-1];
  if(last&&last.kind==="reform"&&last.tick===tick&&/^拆改：清区/.test(last.text)&&!/减少/.test(last.text)){last.text+=" / 减少 "+drop+" 栋";}
  else{chroniclePush("reform","拆改：减少 "+drop+" 栋");}
  try{renderLifecycle();}catch(err){}
}
// 读档/新档初始化年表：读取顶层 chronicle；旧档无字段→空数组、不补造历史；基线=当前状态（后续只在真实变化时记事件）。
function chronicleInitFromSave(s){
  chronicle=[];chronicleSeen=new Set();
  const arr=s&&Array.isArray(s.chronicle)?s.chronicle:[];
  for(const e of arr){
    if(!e||typeof e!=="object")continue;
    const tick=Math.max(0,Math.floor(Number(e.tick)||0));
    const text=String(e.text||"");if(!text)continue;
    const kind=String(e.kind||"event");
    chronicle.push({tick,year:Number.isFinite(Number(e.year))?Math.floor(Number(e.year)):chronicleYear(tick),kind,text});
  }
  if(chronicle.length>60)chronicle=chronicle.slice(-60);
  for(const e of chronicle)chronicleSeen.add(e.kind);
  chronicleFrom=Math.max(0,Math.floor(Number(time.tick)||0));
  chronicleSnap=chronicleStateNow();
  // 新档/空档：人口基线=0（首个人口里程碑可被记录）；旧档（已有内容）pop=-1 未知 → 首个 sim 快照只做基线，不补造历史
  const hasHistory=!!(s&&((Array.isArray(s.land)&&s.land.length)||(Array.isArray(s.roads)&&s.roads.length)||(Array.isArray(s.buildings)&&s.buildings.length)||(Array.isArray(s.amenities)&&s.amenities.length)||(Array.isArray(s.prep)&&s.prep.length)||(Array.isArray(s.metro)&&s.metro.length)));
  if(!hasHistory&&chronicleSnap.pop<0)chronicleSnap.pop=0;
  // 旧档（已有内容）：人口基线未知（pop=-1 / simTick=-1）；首个 sim 快照只补种已达里程碑，不补造历史；同 tick 抖动亦不算跨越。
  chronicleOldHistory=hasHistory;
  _lcDomCache.briefSig="";_lcDomCache.adviceSig="";_lcDomCache.chronSig="";_lcDomCache.rLife="";_lcDomCache.rLifeBrief="";_lcDomCache.rTrend="";
}
// 跨 tick 1800：一次性 toast + 年表事件（仅现场跨过触发；重载在 ≥1800 不弹、不补造）
function enterSimEra(){
  chroniclePush("simEra","进入模拟/改革期：城市继续运行；可观察、微调或改革（无强制结束）");
  if(!simEraToasted){
    simEraToasted=true;
    try{toast("第 "+timeYear()+" 年 · 进入模拟/改革期：城市继续运行；可观察、微调或改革（无强制结束）");}catch(e){}
  }
  try{renderLifecycle();}catch(e){}
}
// 每 tick 推进后（advanceTimeTick）：跨 1800 提示 + 采样 + 年表 + 报告刷新
function lifecycleAfterTimeTick(prevTick){
  if(prevTick<LIFECYCLE_SIM_TICK&&time.tick>=LIFECYCLE_SIM_TICK)enterSimEra();
  try{lifecycleTrendPush();}catch(e){}
  try{chronicleTick();}catch(e){}
  try{renderLifecycle();}catch(e){}
}
function updateHUD(quick){
  const set=(id,v)=>{const e=document.getElementById(id);if(e)e.textContent=v;};
  // 拖动时只更新坐标/比例尺，跳过用地/道路全量统计，避免每帧扫一遍数据
  if(!quick){
    let res=0,com=0,park=0;
    const estVals=[];
    for(const v of land.values()){
      const use=v.use||v.type;
      if(use==="res")res++;else if(use==="com")com++;else if(use==="park")park++;
      if(Number.isFinite(v.landValue))estVals.push(v.landValue);
    }
    const cellKm2=.0144,prepKm2=prepAreaKm2();
    const rs=roadStats(),ms=metroStats();
    const resKm2=res*cellKm2,comKm2=com*cellKm2,parkKm2=park*cellKm2;
    const sim=simState&&simState.source==="sim"?simState:null;
    const stats=sim&&sim.summary?sim.summary.stats:null;
    // P0-2：人口/就业 = 容量×入住率（sim 快照或已建楼栋折算估算；统一口径见 populationStats）
    const ps=populationStats();
    const pop=ps.population,jobs=ps.jobs;
    const schools=amenities.filter(a=>a.type==="school").length,hospitals=amenities.filter(a=>a.type==="hospital").length;
    // 只写当前已有值，不做目标百分比
    set("sPop",pop.toLocaleString());set("sJobs",jobs.toLocaleString());set("sPrep",prepKm2.toFixed(1));set("sRoad",rs.km.toFixed(1));
    set("rPrep",prepKm2.toFixed(1)+" km²");set("rRoad",rs.km.toFixed(1)+" km");
    set("rPop",pop.toLocaleString());set("rJobs",jobs.toLocaleString());
    const popEl=document.getElementById("sPop");
    if(popEl)popEl.title=ps.source==="sim"?"人口 = 住宅用地容量 × 入住率（sim 快照）":"人口 = 住宅用地容量 × 已建成楼栋容量占比（实时估算）";
    const jobsEl=document.getElementById("sJobs");
    if(jobsEl)jobsEl.title=ps.source==="sim"?"就业 = 商业用地容量 × 就业率（sim 快照）":"就业 = 商业用地容量 × 已建成楼栋容量占比（实时估算）";
    set("rRes",resKm2.toFixed(1)+" km²");set("rCom",comKm2.toFixed(1)+" km²");set("rPark",parkKm2.toFixed(1)+" km²");
    set("rFac","学校 "+schools+" · 医院 "+hospitals+" · 地铁 "+ms.lines);
    const ug=ugbStats();set("rUgb",ug.pieces+" 片 · "+ug.areaKm2.toFixed(1)+" km²");
    const bst=buildingStats();set("rBld",bst.count+" 栋 · 校"+bst.byType.school+" · 栋容量 "+bst.capacity);set("rBldType","住"+bst.byType.res+" · 商"+bst.byType.com+" · 校"+bst.byType.school+" · 医"+bst.byType.hospital+" · 园"+bst.byType.park);
    // P1：可长楼（候选 / 可落位 / 已建）——细区候选全不合规或满格时，报告能直接看出“为什么没长楼”
    try{
      const gi=growthPlacementInfo();
      if(GROWTH&&growthState&&zoneStats().count>0&&gi)set("rGrow","候选 "+gi.candidates+" · 可落位 "+gi.placeable+" · 已建 "+gi.active);
      else set("rGrow","—");
    }catch(e){set("rGrow","—");}
    // 口径行：用地容量 / 建成度 / 入住率 / 服务需求（与栋容量分开，避免 88,470 vs 3,892 的误读）
    set("rLandCap","住宅 "+ps.capacityPop.toLocaleString()+" 人 · 就业 "+ps.capacityJobs.toLocaleString()+" 岗");
    const occNote=ps.source==="sim"?"sim":"估算"+(ps.legacy?"=用地容量":"=已建楼栋占比");
    // 建成度（FIX-B）：rOcc 前置「建成 0.61」（与 rBuilt 同源，全城统一建成度=已建/候选容量比）；
    // rBuilt 单独列出：0.71（已建 155 栋 / 候选 254 栋 容量比）
    const brShown=ps.builtRatioRaw!=null?ps.builtRatioRaw:ps.builtRatio;
    set("rOcc",(brShown!=null?("建成 "+Number(brShown).toFixed(2)+" · "):"")+"住 "+ps.occupancyPop.toFixed(2)+"× · 就业 "+ps.occupancyJobs.toFixed(2)+"× · "+occNote);
    set("rBuilt",ps.builtRatioRaw!=null?((ps.builtCount>ps.candidateCount)
      ?(Number(ps.builtRatioRaw).toFixed(2)+"（已建 "+ps.builtCount+" 栋 ≥ 候选 "+ps.candidateCount+" 栋；候选按当前分区重算）")
      :(Number(ps.builtRatioRaw).toFixed(2)+"（已建 "+ps.builtCount+" 栋 / 候选 "+ps.candidateCount+" 栋 容量比）")):"—");
    // 服务需求：sim 用快照需求；估算按“人口/就业估算”折算（与 HUD 人口同口径；C4 覆盖/容量仍按用地容量，不改既有规则）
    let demS,demH;
    if(stats&&stats.serviceDemand){demS=Number(stats.serviceDemand.school)||0;demH=Number(stats.serviceDemand.hospital)||0;}
    else{demS=ps.population;demH=ps.population+0.5*ps.jobs;}
    const cS=stats&&stats.serviceCapacity?stats.serviceCapacity:serviceStats.capacity;
    set("rDemand","学校 "+(Math.round(demS)).toLocaleString()+"/"+(Math.round(Number(cS&&cS.school)||0)).toLocaleString()+" · 医院 "+(Math.round(demH)).toLocaleString()+"/"+(Math.round(Number(cS&&cS.hospital)||0)).toLocaleString());
    const cst=centerStats();
    set("rCenter",cst.main?("主中心 · "+(CENTER_ROLES[cst.main.role]?.name||"")+" · cap "+cst.main.cap):cst.sub?("副中心 "+cst.sub+" 处"):"—");
    const zs=zoneStats();
    set("rZones",zs.count+" 片 · "+zs.areaKm2.toFixed(1)+" km²");
    set("rDens","低 "+zs.densKm2[0].toFixed(1)+" · 中 "+zs.densKm2[1].toFixed(1)+" · 高 "+zs.densKm2[2].toFixed(1)+" km²");
    set("rZoneOff",zs.offRoad+" 片");
    const tier=cityTier({prepKm2,roadKm:rs.km,levels:rs.levels,regional:rs.regional,resKm2,comKm2,parkKm2,schools,hospitals,metroLines:ms.lines,metroKm:ms.km,centers:comClusters()});
    set("tierName",tier.name);set("tierDesc",tier.desc);
    set("cityName",PRESETS[preset]||"自定义");
    _lcTier=tier;
    try{if(typeof noteTier==="function")noteTier(tier);}catch(e){}
    syncDataHUD(estVals,{school:serviceStats.coverage.school||0,hospital:serviceStats.coverage.hospital||0});
    // FIX-LIFE：运行简报/近 12 月/年表（只写变动元素；轻量）
    try{renderLifecycle();}catch(e){}
  }
  set("coord",Math.round(cam.x/1000)+", "+Math.round(cam.y/1000)+" km");
  updateScaleBar();
}
function updateScaleBar(){
  const tag=document.getElementById("viewTag");
  if(tag){
    const city=(PRESETS[preset]||"江汇").split(" · ")[0];
    const km=W/cam.scale/1000,steps=[1,2,5,10,20,50,100,200];
    let best=steps[0];
    for(const q of steps)if(Math.abs(Math.log(km/q))<Math.abs(Math.log(km/best)))best=q;
    const label=best+" km";
    if(tag.dataset.v!==label+city){tag.dataset.v=label+city;tag.textContent=city+" · "+label;}
  }
  const el=document.getElementById("scalebar");if(!el)return;
  const want=160/cam.scale; // A5：目标图比例尺更接近 160px，5km 时落到 500m
  const pow=10**Math.floor(Math.log10(want));
  let L=pow;for(const m of [1,2,5,10])if(pow*m<=want)L=pow*m;
  const i=el.querySelector("i"),s=el.querySelector("span");
  if(i)i.style.width=Math.round(L*cam.scale)+"px";
  if(s)s.textContent=L>=1000?(L/1000)+" km":L+" m";
  updateZoomUI();
}
// ---- E12：画区/密度（M1；区=120m 格掩码 + 类型 + 密度）----
// ===== v222：街区设区（道路围合成街区 → 点街区设住宅/商业/公园/学校/医院/复合体 → 加小区）=====
// 设计：街区由道路实时推导（不写存档实体）；设区仍写现有 land 格（blk=1 标记 + 独立 zoneId，避免跨路合并）。
// 这样建筑生成/生长/sim/journal/旧档兼容几乎不动；01/旧档不进入 block 模式。
const BLOCK_STEP=24, BLOCK_GAP=60, BLOCK_MARGIN=420, BLOCK_MIN_AREA=2600, BLOCK_MAX_WIN=15000;
let blockCache=null;
function invalidateBlocks(){blockCache=null;}
function blockGroundRoads(){return roads.filter(r=>r&&r.pts&&r.pts.length>1&&!r.over&&!r.ramp);}
function blockClosestOnSeg(px,py,ax,ay,bx,by){
  const dx=bx-ax,dy=by-ay,L2=dx*dx+dy*dy||1;
  let t=((px-ax)*dx+(py-ay)*dy)/L2;t=Math.max(0,Math.min(1,t));
  return {x:ax+dx*t,y:ay+dy*t,d:Math.hypot(px-(ax+dx*t),py-(ay+dy*t))};
}
function blockMakeRings(cells,nx,lab,bid,step,ox,oy){
  const W1=nx+1;
  const key=(i,j)=>j*W1+i;
  const adj=new Map();
  const link=(a,b)=>{let A=adj.get(a);if(!A)adj.set(a,A=[]);A.push(b);let B=adj.get(b);if(!B)adj.set(b,B=[]);B.push(a);};
  const inComp=(i,j)=>{if(i<0||j<0||i>=nx)return false;const idx=j*nx+i;return idx>=0&&idx<lab.length&&lab[idx]===bid;};
  for(const idx of cells){
    const i=idx%nx,j=Math.floor(idx/nx);
    if(!inComp(i,j-1))link(key(i,j),key(i+1,j));
    if(!inComp(i+1,j))link(key(i+1,j),key(i+1,j+1));
    if(!inComp(i,j+1))link(key(i+1,j+1),key(i,j+1));
    if(!inComp(i-1,j))link(key(i,j+1),key(i,j));
  }
  const rings=[],seen=new Set();
  for(const start of adj.keys()){
    if(seen.has(start))continue;
    let prev=-1,cur=start;const pts=[];
    for(let guard=0;guard<200000;guard++){
      const nb=adj.get(cur);if(!nb)break;seen.add(cur);
      const i=cur%W1,j=Math.floor(cur/W1);
      pts.push({x:ox+i*step,y:oy+j*step});
      let next=nb[0]===prev?nb[1]:nb[0];
      if(next===undefined||next===start)break;
      prev=cur;cur=next;
    }
    if(pts.length>=4){
      let sp=rdpSimplify(pts,6);
      for(let it=0;it<2;it++){
        const n=sp.length,out=[];
        for(let i=0;i<n;i++){const a=sp[i],b=sp[(i+1)%n];out.push({x:a.x*.75+b.x*.25,y:a.y*.75+b.y*.25},{x:a.x*.25+b.x*.75,y:a.y*.25+b.y*.75});}
        sp=out;
      }
      rings.push(sp);
    }
  }
  return rings;
}
function blockMap(){
  if(blockCache)return blockCache;
  const rs=blockGroundRoads();
  if(!rs.length){blockCache={blocks:[],empty:true,nx:0,ny:0,ox:0,oy:0,step:BLOCK_STEP,lab:null};return blockCache;}
  let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;
  for(const r of rs)for(const q of r.pts){if(q.x<x0)x0=q.x;if(q.x>x1)x1=q.x;if(q.y<y0)y0=q.y;if(q.y>y1)y1=q.y;}
  x0-=BLOCK_MARGIN;y0-=BLOCK_MARGIN;x1+=BLOCK_MARGIN;y1+=BLOCK_MARGIN;
  if(x1-x0>BLOCK_MAX_WIN){const cx=(x0+x1)/2;x0=cx-BLOCK_MAX_WIN/2;x1=cx+BLOCK_MAX_WIN/2;}
  if(y1-y0>BLOCK_MAX_WIN){const cy=(y0+y1)/2;y0=cy-BLOCK_MAX_WIN/2;y1=cy+BLOCK_MAX_WIN/2;}
  const step=BLOCK_STEP,ox=Math.floor(x0/step)*step,oy=Math.floor(y0/step)*step;
  const nx=Math.ceil((x1-ox)/step)+1,ny=Math.ceil((y1-oy)/step)+1;
  if(nx<3||ny<3||nx*ny>900000){blockCache={blocks:[],empty:true,nx:0,ny:0,ox:0,oy:0,step,lab:null};return blockCache;}
  const mask=new Uint8Array(nx*ny);
  const markSeg=(a,b,half)=>{
    const L=Math.hypot(b.x-a.x,b.y-a.y),n=Math.max(1,Math.ceil(L/(step*0.6))),r=Math.ceil(half/step)+1;
    for(let k=0;k<=n;k++){
      const t=k/n,px=a.x+(b.x-a.x)*t,py=a.y+(b.y-a.y)*t;
      const ci=Math.floor((px-ox)/step),cj=Math.floor((py-oy)/step);
      for(let j=Math.max(0,cj-r);j<=Math.min(ny-1,cj+r);j++)for(let i=Math.max(0,ci-r);i<=Math.min(nx-1,ci+r);i++){
        const cx=ox+(i+.5)*step,cy=oy+(j+.5)*step;
        if(Math.hypot(cx-px,cy-py)<=half+step*0.5)mask[j*nx+i]=1;
      }
    }
  };
  for(const r of rs){
    const half=(ROAD_W[r.level]||ROAD_W.street)/2+8;
    for(let i=1;i<r.pts.length;i++)markSeg(r.pts[i-1],r.pts[i],half);
  }
  // 缺口容差：端点互连/接到邻近道路（≤60m）→ 小缺口也自动成街区（“不用卡那么死”）
  const ends=[];
  for(let ri=0;ri<rs.length;ri++){const r=rs[ri];ends.push({ri,which:0,x:r.pts[0].x,y:r.pts[0].y},{ri,which:1,x:r.pts[r.pts.length-1].x,y:r.pts[r.pts.length-1].y});}
  for(let i=0;i<ends.length;i++)for(let j=i+1;j<ends.length;j++){
    const a=ends[i],b=ends[j];const d=Math.hypot(a.x-b.x,a.y-b.y);
    if(d>1&&d<=BLOCK_GAP)markSeg(a,b,7);
  }
  for(const e of ends)for(let ri=0;ri<rs.length;ri++){
    if(ri===e.ri)continue;const r=rs[ri];let best=null;
    for(let i=1;i<r.pts.length;i++){const q=blockClosestOnSeg(e.x,e.y,r.pts[i-1].x,r.pts[i-1].y,r.pts[i].x,r.pts[i].y);if(!best||q.d<best.d)best=q;}
    if(best&&best.d>1&&best.d<=BLOCK_GAP*0.75)markSeg(e,{x:best.x,y:best.y},7);
  }
  // 外部泛洪：从栅格边界灌；灌不到的非路区域 = 被路围合的街区
  const ext=new Uint8Array(nx*ny);const q=new Int32Array(nx*ny);let qh=0,qt=0;
  const push=(idx)=>{if(qt<q.length)q[qt++]=idx;};
  const seedExt=(idx)=>{if(!mask[idx]&&!ext[idx]){ext[idx]=1;push(idx);}};
  for(let i=0;i<nx;i++){seedExt(i);seedExt((ny-1)*nx+i);}
  for(let j=0;j<ny;j++){seedExt(j*nx);seedExt(j*nx+nx-1);}
  while(qh<qt){
    const idx=q[qh++],i=idx%nx,j=Math.floor(idx/nx);
    if(i>0&&!mask[idx-1]&&!ext[idx-1]){ext[idx-1]=1;push(idx-1);}
    if(i<nx-1&&!mask[idx+1]&&!ext[idx+1]){ext[idx+1]=1;push(idx+1);}
    if(j>0&&!mask[idx-nx]&&!ext[idx-nx]){ext[idx-nx]=1;push(idx-nx);}
    if(j<ny-1&&!mask[idx+nx]&&!ext[idx+nx]){ext[idx+nx]=1;push(idx+nx);}
  }
  const lab=new Int32Array(nx*ny);const blocks=[];const cellToBlock=new Map();
  for(let idx=0;idx<nx*ny;idx++){
    if(mask[idx]||ext[idx]||lab[idx])continue;
    const comp=[];const st=[idx];ext[idx]=1; // 复用 ext 作 visited
    while(st.length){
      const cur=st.pop();comp.push(cur);
      const i=cur%nx,j=Math.floor(cur/nx);
      const nb=[];
      if(i>0)nb.push(cur-1);if(i<nx-1)nb.push(cur+1);if(j>0)nb.push(cur-nx);if(j<ny-1)nb.push(cur+nx);
      for(const n2 of nb){if(mask[n2]||ext[n2]||lab[n2])continue;ext[n2]=1;st.push(n2);}
    }
    if(comp.length*step*step<BLOCK_MIN_AREA)continue;
    const bid=blocks.length+1;
    let minI=nx,maxI=-1,minJ=ny,maxJ=-1,sx=0,sy=0;
    for(const c of comp){lab[c]=bid;const i=c%nx,j=Math.floor(c/nx);if(i<minI)minI=i;if(i>maxI)maxI=i;if(j<minJ)minJ=j;if(j>maxJ)maxJ=j;sx+=ox+(i+.5)*step;sy+=oy+(j+.5)*step;}
    const bx0=ox+minI*step,bx1=ox+(maxI+1)*step,by0=oy+minJ*step,by1=oy+(maxJ+1)*step;
    const cells=[];
    for(let j=Math.floor(by0/LAND_CELL);j<=Math.floor((by1-1)/LAND_CELL);j++)for(let i=Math.floor(bx0/LAND_CELL);i<=Math.floor((bx1-1)/LAND_CELL);i++){
      const cx=(i+.5)*LAND_CELL,cy=(j+.5)*LAND_CELL;
      const ri=Math.floor((cx-ox)/step),rj=Math.floor((cy-oy)/step);
      if(ri<0||rj<0||ri>=nx||rj>=ny)continue;
      if(lab[rj*nx+ri]===bid)cells.push(i+","+j);
    }
    if(!cells.length)continue;
    let connected=false,minRd=Infinity;
    for(const k of cells){const c=cellCenterOf(k);const d=connectedRoadDist(c.x,c.y);if(d<minRd)minRd=d;if(d<=170){connected=true;break;}}
    const rings=blockMakeRings(comp,nx,lab,bid,step,ox,oy);
    const b={id:bid,cx:sx/comp.length,cy:sy/comp.length,areaM2:comp.length*step*step,x0:bx0,y0:by0,x1:bx1,y1:by1,cells,rings,connected,minRd:Math.round(minRd)};
    blocks.push(b);
    for(const k of cells)cellToBlock.set(k,b);
  }
  blockCache={blocks,empty:!blocks.length,nx,ny,ox,oy,step,lab,cellToBlock};
  return blockCache;
}
function blockAtPoint(x,y){
  const bm=blockMap();if(bm.empty||!bm.lab)return null;
  const i=Math.floor((x-bm.ox)/bm.step),j=Math.floor((y-bm.oy)/bm.step);
  if(i<0||j<0||i>=bm.nx||j>=bm.ny)return null;
  const bid=bm.lab[j*bm.nx+i];return bid?bm.blocks[bid-1]||null:null;
}
function blockAtCell(k){const bm=blockMap();return (bm.cellToBlock&&bm.cellToBlock.get(k))||null;}
function blockBuildings(b){
  if(!b||!b.cells||!b.cells.length)return [];
  const set=new Set(b.cells);const out=[];
  try{for(const x of getBuildings())if(set.has(x.cell))out.push(x);}catch(e){}
  return out;
}
function blockBuildable(b){
  const out=[];
  if(!b)return out;
  for(const k of b.cells){
    const [i,j]=k.split(",").map(Number),cx=(i+.5)*LAND_CELL,cy=(j+.5)*LAND_CELL;
    if(!zoneCellWhy(cx,cy))out.push({k,i,j,cx,cy});
  }
  return out;
}
function blockComposition(b){
  const o={res:0,com:0,park:0,school:0,hospital:0,mix:0,zids:new Set(),resZids:new Set(),comms:[]};
  if(!b)return o;
  for(const k of b.cells){
    const v=land.get(k);if(!v||!v.zoneId)continue;
    const t=v.zoneType||v.use||v.type;
    if(t==="res")o.res++;else if(t==="com")o.com++;else if(t==="park")o.park++;else if(t==="school")o.school++;else if(t==="hospital")o.hospital++;
    if(v.mix)o.mix++;
    o.zids.add(v.zoneId);if(t==="res")o.resZids.add(v.zoneId);
  }
  try{const cm=communityMap();for(const z of o.resZids){const c=cm.get(z);if(c)o.comms.push(c.name);}}catch(e){}
  o.total=b.cells.length;o.buildable=blockBuildable(b).length;
  o.hasBuildings=blockBuildings(b).length;
  o.designated=o.zids.size>0;
  if(o.mix>0&&o.res>0&&o.com>0)o.label="复合体";
  else if(o.designated){
    if(o.res>=o.com&&o.res>=o.park&&o.res>0)o.label="住宅区";
    else if(o.com>=o.park&&o.com>0)o.label="商业区";
    else if(o.park>0)o.label="公园区";
    else o.label="街区";
    if(o.school>0)o.label+="·含学校";
    if(o.hospital>0)o.label+="·含医院";
  }else o.label="未设区";
  o.density=0;
  if(o.designated){let sum=0,n=0;for(const k of b.cells){const v=land.get(k);if(v&&v.density){sum+=v.density;n++;}}if(n)o.density=Math.round(sum/n);}
  return o;
}
function blockMixedPartition(cells){
  const n=cells.length;
  if(n<3)return null;
  let nCom=n>=30?Math.min(15,Math.round(n*0.30)):(n>=15?Math.max(3,Math.round(n*0.25)):(n>=10?3:n>=6?2:1));
  let nPark=n>=24?2:(n>=4?1:0);
  while(n-nCom-nPark<2){if(nPark>0)nPark--;else if(nCom>1)nCom--;else break;}
  if(n-nCom-nPark<2)return null;
  const infos=cells.map(c=>{
    let hit=nearestRoadSeg(c.cx,c.cy,true)||nearestRoadSeg(c.cx,c.cy,false);
    const key=hit?[hit.sg.a.x,hit.sg.a.y,hit.sg.b.x,hit.sg.b.y].map(v=>Math.round(v/10)).join(","):"none";
    return {...c,d:hit?hit.d:9999,key};
  });
  const groups=new Map();
  for(const q of infos){let g=groups.get(q.key);if(!g)groups.set(q.key,g={key:q.key,n:0,sum:0,cells:[]});g.n++;g.sum+=q.d;g.cells.push(q);}
  const gs=[...groups.values()].sort((a,b)=>(b.n-a.n)||((a.sum/a.n)-(b.sum/b.n)));
  const front=gs[0]?gs[0].cells.slice():[];
  front.sort((a,b)=>(a.d-b.d)||(a.k<b.k?-1:1));
  const comCells=[];
  for(const q of front){if(comCells.length>=nCom)break;comCells.push(q);}
  if(comCells.length<nCom){
    const rest=infos.filter(q=>!comCells.includes(q)).sort((a,b)=>(a.d-b.d)||(a.k<b.k?-1:1));
    for(const q of rest){if(comCells.length>=nCom)break;comCells.push(q);}
  }
  const comKeys=new Set(comCells.map(q=>q.k));
  const rest=infos.filter(q=>!comKeys.has(q.k)).sort((a,b)=>(b.d-a.d)||(a.k<b.k?-1:1));
  const parkCells=rest.slice(0,nPark);
  const parkKeys=new Set(parkCells.map(q=>q.k));
  let resCells=rest.filter(q=>!parkKeys.has(q.k));
  const resGroups=[];
  if(resCells.length>=4){
    resCells=resCells.slice().sort((a,b)=>(a.cx-b.cx)||(a.cy-b.cy)||(a.k<b.k?-1:1));
    const half=Math.ceil(resCells.length/2);
    resGroups.push(resCells.slice(0,half),resCells.slice(half));
  }else resGroups.push(resCells);
  return {comCells,parkCells,resGroups};
}
function blockAccessAt(x,y){
  if(!blockModeOn())return false;
  const k=Math.floor(x/LAND_CELL)+","+Math.floor(y/LAND_CELL);
  const v=land.get(k);if(!v||!v.blk)return false;
  const b=blockAtPoint(x,y);
  return !!(b&&b.connected);
}
function blockRollbackPrep(newPrep){
  for(const item of newPrep){const ix=prep.lastIndexOf(item);if(ix>=0)prep.splice(ix,1);prepCells.delete(item.x+","+item.y);}
}
function designateBlock(block,type,density,opts){
  if(!block||!blockModeOn())return false;
  type=type||"res";density=Math.max(1,Math.min(3,+density||zoneDensity||2));
  const buildable=blockBuildable(block);
  if(!buildable.length){toast("这块街区里没有可建地（水面/陡坡），换一块试试");showReason("街区","这块街区里没有可建地（水面/陡坡）；往平地街区走");return false;}
  if(type==="mixed"&&buildable.length<3){toast("复合体至少需要 3 格可建地（约 0.04km²）；换一块大点的街区");showReason("街区","复合体 = 小区+沿街商业+小公园，至少 3 格可建地");return false;}
  const comp=blockComposition(block);
  const blds=blockBuildings(block);
  if(blds.length&&comp.designated&&comp.mix===0&&type!=="mixed"&&comp.label===ZONE_NAMES[type]){
    toast("这里已经是"+comp.label+"了 · 点「加小区」或换一块空街区");return false;
  }
  if(blds.length&&comp.designated&&!(comp.mix===0&&type!=="mixed"&&comp.label===ZONE_NAMES[type])){
    toast("这里已有 "+blds.length+" 栋楼：先拆除，或换一块空街区再改设（已有街区可加小区）");
    showReason("街区","改设/复合体会重排区格；已有楼栋的街区先拆除或换一块空街区；加小区不受影响");return false;
  }
  // 先算：预算/自动整地计划 + UGB 校验（通过后才真正修改）
  ugbBeginOp();
  let budgetLeft=Math.max(0,7.8-prepAreaKm2());
  const needPrep=[];const use=[];let clipped=0;
  for(const c of buildable){
    if(isPrepared(c.cx,c.cy)){use.push(c);continue;}
    if(!canPrep(c.cx,c.cy)){clipped++;continue;}
    if(budgetLeft<(LAND_CELL*LAND_CELL)/1e6-1e-9){clipped++;continue;}
    budgetLeft-=(LAND_CELL*LAND_CELL)/1e6;
    needPrep.push(c);use.push(c);
  }
  if(!use.length){ugbEndOp();toast("整地预算已满（7.8km²）：先拆旧或缩小街区");showReason("街区","整地预算已满 7.8km²；先拆旧或缩小街区");return false;}
  const anchorCell=use.slice().sort((a,b)=>connectedRoadDist(a.cx,a.cy)-connectedRoadDist(b.cx,b.cy))[0];
  const chk=ugbValidateOp(use.map(c=>c.k),{x:anchorCell.cx,y:anchorCell.cy},"land");
  if(!chk.ok){ugbEndOp();toast("这块街区还不能设区："+chk.why);showReason("街区",chk.why);return false;}
  editStarted();
  for(const c of needPrep){
    const item={x:c.i*LAND_CELL,y:c.j*LAND_CELL,w:LAND_CELL,h:LAND_CELL,cell:1};
    prep.push(item);prepCells.add(item.x+","+item.y);recPrepAdd(item);
  }
  let msg="",label="";
  if(type==="mixed"){
    const parts=blockMixedPartition(use);
    if(!parts){ugbEndOp();toast("这块街区的可建格不够分复合体（至少 3 格）");return false;}
    const comZ=applyZonePaint(parts.comCells,"com",density,{noMerge:true,block:true,mix:true});
    let parkZ=null;
    if(parts.parkCells.length)parkZ=applyZonePaint(parts.parkCells,"park",density,{noMerge:true,block:true,mix:true});
    for(const g of parts.resGroups)if(g.length)applyZonePaint(g,"res",density,{community:true,noMerge:true,block:true,mix:true});
    label="复合体";
    msg="已设复合体：小区×"+parts.resGroups.filter(g=>g.length).length+" + 商业"+(parts.parkCells.length?" + 小公园":"")+(clipped?"（裁掉 "+clipped+" 格）":"");
  }else{
    applyZonePaint(use,type,density,{noMerge:true,block:true});
    label=ZONE_NAMES[type]||"街区";
    msg="已把街区设为"+label+" · "+ZONE_DENSITY_NAMES[density-1]+"密度"+(clipped?"（裁掉 "+clipped+" 格）":"");
    if(type==="res"&&buildingGen>=4)msg+=" · 自动成小区";
  }
  ugbAbsorb(use.map(c=>c.k),{x:anchorCell.cx,y:anchorCell.cy});
  ugbEndOp();
  invalidateZones();recomputeService();commitEdit("街区："+label);saveWorld();
  const fresh=blockAtPoint(block.cx,block.cy)||block;
  const conn=fresh.connected;
  if(!conn)msg+=" · 接上城市路网后开始长楼";
  toast(msg+(conn?" · 自动播放中（空格暂停）":""));
  if(!time.playing&&!time.disabled){try{timePlay();}catch(e){}}
  try{renderGuide(true);}catch(e){}
  try{updateHUD(false);}catch(e){}
  requestRender();
  if(fresh&&!fresh.connected){showReason("街区","街区已设区，但还没接上城市路网：修一条路连到已连通路，楼就会长出来");}
  return true;
}
function addCommunityToBlock(block){
  if(!block||!blockModeOn())return false;
  const resCells=[];for(const k of block.cells){const v=land.get(k);if(v&&v.zoneId&&(v.zoneType||v.use)==="res")resCells.push(k);}
  if(!resCells.length){toast("先把街区设成住宅（或复合体），再加小区");showReason("街区","先点街区设成住宅区，再点「加小区」");return false;}
  const zids=new Set(resCells.map(k=>land.get(k).zoneId));
  if(zids.size>=4){toast("这个街区已经有 4 个小区了");return false;}
  const occ=new Set();try{for(const b of getBuildings())occ.add(b.cell);}catch(e){}
  const empty=resCells.filter(k=>!occ.has(k));
  if(!empty.length){toast("住宅格都长满楼了：先拆一栋，或换一块街区加小区");showReason("街区","加小区会在空住宅格里分出新的小区；这里已长满楼，可先拆一栋或换街区");return false;}
  if(resCells.length<2){toast("住宅区只有 1 格：换一块大点的街区，或设成复合体");return false;}
  const sorted=empty.slice().sort((a,b)=>{const [ai,aj]=a.split(",").map(Number),[bi,bj]=b.split(",").map(Number);return (ai-bi)||(aj-bj);});
  let take=sorted.slice(0,Math.max(1,Math.ceil(sorted.length/2)));
  if(take.length>=resCells.length)take=resCells.slice(0,resCells.length-1);
  if(!take.length)return false;
  const takeSet=new Set(take);
  const densCount={};let mix=false;
  for(const k of take){const v=land.get(k);const d=Math.max(1,Math.min(3,v.density||v.level||2));densCount[d]=(densCount[d]||0)+1;if(v.mix)mix=true;}
  const density=Number(Object.keys(densCount).sort((a,b)=>densCount[b]-densCount[a])[0])||2;
  ugbBeginOp();editStarted();
  const zid=applyZonePaint(take.map(k=>{const [i,j]=k.split(",").map(Number);return {k,cx:(i+.5)*LAND_CELL,cy:(j+.5)*LAND_CELL};}),"res",density,{community:true,noMerge:true,block:true,mix});
  ugbEndOp();commitEdit("加小区");invalidateZones();recomputeService();saveWorld();
  let nm="";try{const c=communityMap().get(zid);if(c)nm=c.name+" · "+c.style;}catch(e){}
  toast("已加小区"+(nm?("「"+nm+"」"):"")+" · "+density+" 密度");
  try{renderGuide(true);}catch(e){}try{updateHUD(false);}catch(e){}
  if(!time.playing&&!time.disabled&&block.connected){try{timePlay();}catch(e){}}
  requestRender();return true;
}
function clearBlock(block){
  if(!block||!blockModeOn())return false;
  const blds=blockBuildings(block);
  if(blds.length){toast("街区内已有 "+blds.length+" 栋楼：先用「拆除」清掉，再清街区");showReason("街区","清除街区只清区格/整地；有楼请先拆除");return false;}
  const cells=block.cells.filter(k=>{const v=land.get(k);return v&&v.zoneId;});
  if(!cells.length){toast("这里还没有设区");return false;}
  ugbBeginOp();editStarted();
  for(const k of cells){const before=cloneLand(land.get(k));land.delete(k);recLand(k,before,null);}
  ugbEndOp();commitEdit("清除街区");invalidateZones();recomputeService();saveWorld();
  toast("已清除街区设区（整地保留 · Ctrl+Z 可撤销）");requestRender();return true;
}
function blockBubbleHTML(block){
  const comp=blockComposition(block);
  const label=comp.label||"";
  const area=(block.areaM2/1e6).toFixed(2);
  const conn=block.connected;
  const dens=comp.density||zoneDensity||2;
  const blds=comp.hasBuildings;
  const locked=blds>0;
  const typeBtns=[
    ["res","住宅区"],["com","商业区"],["park","公园区"]
  ].map(([t,n])=>{
    const on=comp.mix===0&&comp.label===ZONE_NAMES[t]&&comp.designated?" on":"";
    return `<button class="cb-btn${on}" data-btype="${t}"${locked?" disabled":""}>${n}</button>`;
  }).join("");
  const mixOn=comp.mix>0?" on":"";
  const mixBtn=`<button class="cb-btn${mixOn}" data-btype="mixed"${locked||comp.buildable<3?" disabled":""}>复合体 <span style="font-weight:400">小区+商业+公园</span></button>`;
  const densRow=[1,2,3].map(d=>`<button class="cb-btn ghost${dens===d?" on":""}" data-bdens="${d}">${ZONE_DENSITY_NAMES[d-1]}</button>`).join("");
  let state="";
  if(!conn)state=`<div class="cb-note">还没接上城市路网：修一条路连到已连通路，楼才会长。</div>`;
  else if(comp.buildable<1)state=`<div class="cb-note">这里没有可建地（水面/陡坡）。</div>`;
  else state=`<div class="cb-note">点类型 = 整块自动整地并设区；也可以拖框/画笔自由补边。</div>`;
  const cur=comp.designated?`当前：<b>${label}</b>${comp.mix?`（小区×${comp.comms.length} + 商业 + 公园）`:""}${blds?` · 已有 ${blds} 栋楼`:""}`:"还没设区";
  const commBtn=comp.res>0?`<button class="cb-btn ghost" data-bact="comm"${blds&&comp.res<2?" disabled":""}>＋ 加小区</button>`:"";
  const clearBtn=comp.designated?`<button class="cb-btn ghost" data-bact="clear"${locked?" disabled":""}>清除街区</button>`:"";
  const lockNote=locked?`<div class="cb-note">已有 ${blds} 栋楼：可「加小区」，改设/清除请先拆除或换空街区。</div>`:"";
  return `<div class="cb-head"><b>街区 · ${area} km² · ${block.cells.length} 格</b><button class="cb-x" data-close title="关闭">×</button></div>`+
    `<div class="cb-sub">${cur}</div>`+
    `<div class="cb-row"><span class="cb-lab">密度</span>${densRow}</div>`+
    `<div class="cb-row">${typeBtns}</div>`+
    `<div class="cb-row">${mixBtn}</div>`+
    `<div class="cb-row">${commBtn}${clearBtn}<button class="cb-btn ghost" data-close2="1">先不设</button></div>`+
    state+lockNote;
}
function openBlockBubble(block,cx,cy){
  if(!block)return;
  const keepX=cx,keepY=cy;
  closeCtxBubbles();
  const el=document.getElementById("blockBubble");if(!el)return;
  el.innerHTML=blockBubbleHTML(block);
  el.classList.add("on");blockBubble={block,x:keepX,y:keepY,el};
  placeCtxBubble(el,keepX,keepY);
  el.onclick=(ev)=>{
    const t=ev.target.closest("button");if(!t)return;
    if(t.hasAttribute("data-close")||t.hasAttribute("data-close2")){closeCtxBubbles();requestRender();return;}
    if(t.hasAttribute("data-bdens")){
      const d=+t.getAttribute("data-bdens");setZoneDensity(d);
      openBlockBubble(block,keepX,keepY);return;
    }
    if(t.hasAttribute("data-btype")){
      const ok=designateBlock(block,t.getAttribute("data-btype"),zoneDensity);
      if(ok)closeCtxBubbles();
      return;
    }
    if(t.hasAttribute("data-bact")){
      const act=t.getAttribute("data-bact");
      if(act==="comm"){const ok=addCommunityToBlock(block);if(ok)closeCtxBubbles();}
      else if(act==="clear"){const ok=clearBlock(block);if(ok)closeCtxBubbles();}
      return;
    }
  };
  requestPreview();
}

function zoneCellWhy(cx,cy){
  if(waterAt(cx,cy))return "水域";
  if(!canBuild(cx,cy))return "不可建/水域";
  const t=terrainAt(cx,cy);
  if(t&&t.elev!==null&&!t.buildable)return "山体/水域不可建";
  return "";
}
function zoneCellOk(cx,cy){return !zoneCellWhy(cx,cy);}
function invalidateZones(){landRevision++;fabricDeferUntil=performance.now()+180;zoneCache=null;zoneStatsCache=null;zoneOutlineCache=null;if(growthState)growthState.stale=true;try{scheduleGrowthStaleRefresh();}catch(e){}}
function zoneCacheGet(){
  if(zoneCache)return zoneCache;
  const byId=new Map();
  for(const [k,v] of land){
    if(!v||!v.zoneId)continue;
    let z=byId.get(v.zoneId);
    if(!z){z={id:v.zoneId,type:v.zoneType||v.use,density:Math.max(1,Math.min(3,v.density||v.level||1)),cells:[]};byId.set(v.zoneId,z);}
    z.cells.push(k);
  }
  zoneCache={byId,list:[...byId.values()]};
  return zoneCache;
}
function zoneCellCenter(k){const [i,j]=k.split(",").map(Number);return {x:(i+.5)*LAND_CELL,y:(j+.5)*LAND_CELL};}
function zoneConnected(z){
  for(const k of z.cells){const c=zoneCellCenter(k);if(connectedRoadDist(c.x,c.y)<=150)return true;}
  return false;
}
function zoneStats(){
  if(zoneStatsCache)return zoneStatsCache;
  const c=zoneCacheGet();
  const cellKm2=(LAND_CELL*LAND_CELL)/1e6;
  const dens=[0,0,0];let area=0,offRoad=0;
  for(const z of c.list){
    const a=z.cells.length*cellKm2;area+=a;
    dens[Math.max(1,Math.min(3,z.density))-1]+=a;
    z.connected=zoneConnected(z);
    if(!z.connected)offRoad++;
  }
  zoneStatsCache={count:c.list.length,areaKm2:area,densKm2:dens,offRoad,zones:c.list};
  return zoneStatsCache;
}
function zoneIdNum(id){const m=/^z(\d+)$/.exec(String(id||""));return m?+m[1]:0;}
function zoneCellFor(cx,cy,type,density,zid,depth){
  const lvl=Math.max(1,Math.min(3,density));
  const f=landFields(cx,cy,type==="res"||type==="com"||type==="park"?type:"park");
  // W1：density 仍是玩家选的基础密度；depth 是累加后的层级（同用途重叠 +1，上限 3）
  return {type,use:type,level:lvl,density:lvl,depth:Math.max(1,Math.min(3,depth||lvl)),zoneId:zid,zoneType:type,color:ZONE_FILL[type],
    landValue:f.landValue,
    population:type==="res"?LAND_POP[lvl]:0,
    jobs:type==="com"?LAND_JOBS[lvl]:0,
    service:{school:0,hospital:0},terrain:f.terrain};
}
function markZoneBad(list){
  zoneBadCells=list.slice(0,700);zoneBadUntil=performance.now()+2800;requestPreview();
}
// P0-3：矩形/成片画区——拖一个矩形，一次完成：自动整地（仅未整地且合法的格）+ 画区（同类合并）；
// 规则保持：临路 ≤150m、UGB/桥头 ≤120m 新片、7.8km² 预算、地形/水面；超出自动剪裁并提示；整笔一次 commitEdit 可撤销。
function zoneRectCells(d){
  const x0=Math.min(d.x0,d.x1),x1=Math.max(d.x0,d.x1),y0=Math.min(d.y0,d.y1),y1=Math.max(d.y0,d.y1);
  const out=[];
  const i0=Math.floor(x0/LAND_CELL),i1=Math.floor(x1/LAND_CELL),j0=Math.floor(y0/LAND_CELL),j1=Math.floor(y1/LAND_CELL);
  for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
    const cx=(i+.5)*LAND_CELL,cy=(j+.5)*LAND_CELL;
    if(cx<x0||cx>x1||cy<y0||cy>y1)continue;
    out.push({k:i+","+j,i,j,cx,cy});
  }
  if(!out.length){
    const i=Math.floor(((x0+x1)/2)/LAND_CELL),j=Math.floor(((y0+y1)/2)/LAND_CELL);
    out.push({k:i+","+j,i,j,cx:(i+.5)*LAND_CELL,cy:(j+.5)*LAND_CELL});
  }
  return out;
}
function commitZoneRect(d){
  if(!d)return false;
  const erase=!!d.erase||zoneErase;
  const rectCells=zoneRectCells(d);
  if(erase){
    let n=0;
    for(const c of rectCells){const v=land.get(c.k);if(!v||!v.zoneId)continue;const before=cloneLand(v);land.delete(c.k);recLand(c.k,before,null);n++;}
    if(!n){toast("矩形清区：矩形内没有区格");return false;}
    invalidateZones();recomputeService();commitEdit("清区");
    toast("矩形清区 "+n+" 格 · 可撤销");
    return true;
  }
  const first=ugb.length===0;
  const set=ugbSet();
  const inUgb=k=>set.has(k)||cellAdjacentToSet(k,set);
  // 1) 地形/水面/临路≤150m 预筛
  const terrainOk=[],invalid=[];
  for(const c of rectCells){
    const why=zoneCellWhy(c.cx,c.cy);
    if(why){invalid.push({...c,why});continue;}
    const rd=connectedRoadDist(c.cx,c.cy);
    if(rd>150){invalid.push({...c,why:"离路太远（需 ≤150m）"});continue;}
    terrainOk.push({...c,rd});
  }
  if(!terrainOk.length){
    markZoneBad(invalid);
    const why=invalid[0]?invalid[0].why:"没有可画格";
    toast("矩形画区：不可画 · "+why+"（往已连通道路/桥头方向拖，或先修一条接上的路）");
    showReason("区","矩形画区不可画："+why+"；需在已连通道路 ≤150m、非水/陡坡范围内；往路边/桥头方向拖，或先修一条接上的路");
    return false;
  }
  // 2) anchor：矩形中心贴路则用中心；否则取最近路的合法格（新片区须贴已连通道路/桥头 ≤120m）
  const midX=(Math.min(d.x0,d.x1)+Math.max(d.x0,d.x1))/2,midY=(Math.min(d.y0,d.y1)+Math.max(d.y0,d.y1))/2;
  let anchor={x:midX,y:midY};
  let roadNear=connectedRoadDist(midX,midY)<=UGB_NEW_PIECE_R;
  if(!roadNear){
    let best=null;
    for(const c of terrainOk)if(!best||c.rd<best.rd)best=c;
    if(best&&best.rd<=UGB_NEW_PIECE_R){anchor={x:best.cx,y:best.cy};roadNear=true;}
  }
  // 3) UGB：首片内；已有 UGB 邻接；或贴已连通道路 ≤120m 开新片/沿路成片
  const valid=[];
  for(const c of terrainOk){
    if(first){
      if(Math.hypot(c.cx-SEED.x,c.cy-SEED.y)<=SEED_R+UGB_CELL)valid.push(c);
      else invalid.push({...c,why:"这里离起步点太远"});
    }else if(inUgb(c.k)||roadNear){
      valid.push(c);
    }else invalid.push({...c,why:"超出可建范围"});
  }
  if(!valid.length){
    markZoneBad(invalid);
    const why=first?"这里离起步点太远":"先修一条接上的路（新片区要贴已连通道路/桥头 ≤120m）";
    toast("矩形画区：不可画 · "+why+"；或往已整地/道路方向拖");
    showReason("区","矩形画区不可画："+why+"；往已整地/道路方向拖，或先修桥/路（桥头 ≤120m 可开新片）");
    return false;
  }
  if(first){
    // 首片：anchor 取合法格质心，避免大矩形中心落到起步点 2km 外
    let sx=0,sy=0;for(const c of valid){sx+=c.cx;sy+=c.cy;}
    anchor={x:sx/valid.length,y:sy/valid.length};
  }
  // 4) 7.8km² 预算：仅为尚未整地的格补整地；超预算/不可整地的格裁掉
  const cellKm2=(LAND_CELL*LAND_CELL)/1e6;
  let budgetLeft=Math.max(0,7.8-prepAreaKm2());
  const fresh=[],newPrep=[];
  for(const c of valid){
    if(isPrepared(c.cx,c.cy)){fresh.push(c);continue;}
    if(!canPrep(c.cx,c.cy)){invalid.push({...c,why:"地形不可整地"});continue;}
    if(budgetLeft<cellKm2-1e-9){invalid.push({...c,why:"城市范围已满 7.8 km²"});continue;}
    budgetLeft-=cellKm2;
    const item={x:c.i*LAND_CELL,y:c.j*LAND_CELL,w:LAND_CELL,h:LAND_CELL,cell:1};
    prep.push(item);prepCells.add(item.x+","+item.y);recPrepAdd(item);newPrep.push(item);
    fresh.push(c);
  }
  if(!fresh.length){
    for(const item of newPrep){const idx=prep.lastIndexOf(item);if(idx>=0)prep.splice(idx,1);prepCells.delete(item.x+","+item.y);}
    markZoneBad(invalid);
    const why=(invalid.find(x=>/范围已满/.test(x.why))||invalid[0]||{}).why||"没有可画格";
    toast("矩形画区：不可画 · "+why+"；往已整地/道路方向拖，或缩小矩形");
    showReason("区","矩形画区不可画："+why+"；城市整地预算 7.8 km²，可先拆旧/缩小矩形");
    return false;
  }
  // 5) UGB 校验 + 落盘（整地与画区同一次 commitEdit → 一次撤销）
  const validKeys=fresh.map(c=>c.k);
  const chk=ugbValidateOp(validKeys,anchor,"land");
  if(!chk.ok){
    for(const item of newPrep){const idx=prep.lastIndexOf(item);if(idx>=0)prep.splice(idx,1);prepCells.delete(item.x+","+item.y);}
    markZoneBad(fresh.map(c=>({k:c.k,why:chk.why})));
    toast("矩形画区：不可画 · "+chk.why);showReason("区",chk.why);
    return false;
  }
  const zidNew=applyZonePaint(fresh.map(c=>({k:c.k,cx:c.cx,cy:c.cy})),zoneType,zoneDensity,{community:zoneCommMode});
  invalidateZones();ugbAbsorb(validKeys,anchor);recomputeService();
  commitEdit("矩形画区");
  const cmNew=(zoneCommMode&&zoneType==="res"&&buildingGen>=4)?communityMap().get(zidNew):null;
  const cmTxt=cmNew?("小区「"+cmNew.name+"」· "+cmNew.style+" · "):"";
  if(invalid.length){
    const kinds=[...new Set(invalid.map(x=>x.why))].slice(0,2).join(" / ");
    markZoneBad(invalid);
    showReason("区","矩形画区：已画 "+fresh.length+" 格"+(newPrep.length?"（自动整地 "+newPrep.length+" 格）":"")+"；裁掉 "+invalid.length+" 格："+kinds);
    toast("矩形画区：已画 "+cmTxt+fresh.length+" 格 · 裁掉 "+invalid.length+" 格（"+kinds+"）");
  }else{
    toast("矩形画区：已画 "+cmTxt+fresh.length+" 格"+(newPrep.length?" · 自动整地 "+newPrep.length+" 格":"")+" · 可撤销");
  }
  return true;
}
function paintZone(wx,wy){
  if(!zoneErase){
    const cd0=connectedRoadDist(wx,wy);
    if(cd0>120){
      const np=nearestConnectedRoadPoint(wx,wy);
      if(np&&np.d<=650){wx=np.x;wy=np.y;toast("区已自动吸附到路边");}
    }
  }
  const r=zoneBrushRadius(),candidates=[],invalid=[];
  const i0=Math.floor((wx-r)/LAND_CELL),i1=Math.floor((wx+r)/LAND_CELL);
  const j0=Math.floor((wy-r)/LAND_CELL),j1=Math.floor((wy+r)/LAND_CELL);
  for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
    const cx=(i+.5)*LAND_CELL,cy=(j+.5)*LAND_CELL;
    if(Math.hypot(cx-wx,cy-wy)>r)continue;
    const k=i+","+j,why=zoneCellWhy(cx,cy);
    if(why){invalid.push({k,why});continue;}
    // U4：只保留临街 ≤150m 的格，远处自动裁掉，不再整片区无临街
    if(roads.length&&connectedRoadDist(cx,cy)>150){invalid.push({k,why:"房子要沿路"});continue;}
    candidates.push({k,cx,cy});
  }
  if(zoneErase){
    let n=0;
    for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
      const cx=(i+.5)*LAND_CELL,cy=(j+.5)*LAND_CELL;
      if(Math.hypot(cx-wx,cy-wy)>r)continue;
      const k=i+","+j,v=land.get(k);if(!v||!v.zoneId)continue;
      const before=cloneLand(v);land.delete(k);recLand(k,before,null);n++;
    }
    if(!n)return false;
    invalidateZones();recomputeService();requestRender();return true;
  }
  if(!candidates.length){
    markZoneBad(invalid);
    const why=invalid[0]?invalid[0].why:"没有可画格";
    const hint=why==="房子要沿路"||/沿路/.test(why)
      ?"（需在已连通道路 ≤150m 内；往路边/桥头方向画，或先修一条接上的路）"
      :"（往已整地/已连通道路方向画，或先修一条接上的路）";
    toast("区：不可画 · "+why+hint);showReason("区","画区不可画："+why+"；"+hint);return false;
  }
  const set=ugbSnapSet(),first=ugbOpSnapshot?ugbOpSnapshot.first:(ugb.length===0);
  const roadNearAnchor=connectedRoadDist(wx,wy)<=UGB_NEW_PIECE_R; // 飞地/新片：贴已连通道路（含桥头）
  const valid=[];
  for(const c of candidates){
    if(first){
      if(Math.hypot(c.cx-SEED.x,c.cy-SEED.y)<=SEED_R+UGB_CELL)valid.push(c);
      else invalid.push({k:c.k,why:"这里离起步点太远"});
    }else if(set.has(c.k)||cellAdjacentToSet(c.k,set)||roadNearAnchor){
      // 贴已连通道路时允许开新片/沿路成片（含西岸桥头）；否则保持 UGB 邻接
      valid.push(c);
    }else invalid.push({k:c.k,why:"超出可建范围"});
  }
  if(!valid.length){
    markZoneBad(invalid);
    const why=first?"这里离起步点太远":"先修一条接上的路（新片区要贴已连通道路/桥头 ≤120m）";
    toast("区：不可画 · "+why+"；或往已整地/道路方向画");showReason("区","画区不可画："+why+"；往已整地/道路方向画，或先修桥/路（桥头 ≤120m 可开新片）");return false;
  }
  let sx=0,sy=0;for(const c of valid){sx+=c.cx;sy+=c.cy;}
  const anchor={x:sx/valid.length,y:sy/valid.length};
  const chk=ugbValidateOp(valid.map(c=>c.k),anchor,"land");
  if(!chk.ok){
    markZoneBad(valid.map(c=>({k:c.k,why:chk.why})));
    toast("区：不可画 · "+chk.why);showReason("区",chk.why);return false;
  }
  applyZonePaint(valid,zoneType,zoneDensity,{community:zoneCommMode});
  invalidateZones();ugbAbsorb(valid.map(c=>c.k),anchor);recomputeService();requestRender();
  if(invalid.length){
    markZoneBad(invalid);
    const kinds=[...new Set(invalid.map(x=>x.why))].slice(0,2).join(" / ");
    showReason("区",`已画 ${valid.length} 格；裁掉 ${invalid.length} 格：${kinds}`);
  }
  return true;
}
// W1：画区落盘（paintZone 与 w1 测试共用）；同用途重叠 depth+1（上限 3）
function applyZonePaint(valid,zoneType,zoneDensity,opts){
  // v220 小区模式：住宅区里单独画一个小的小区 → 不并入大区、不因重叠加深；同密度也独立成 new zoneId
  const solo=!!(opts&&opts.community&&zoneType==="res"&&buildingGen>=4);
  const noMerge=!!(opts&&opts.noMerge);
  // 同类型+密度的相邻区合并成一片（避免一笔一个区的碎块）
  const near=new Set();
  if(!solo&&!noMerge)for(const {k} of valid){
    const [i,j]=k.split(",").map(Number);
    for(let di=-1;di<=1;di++)for(let dj=-1;dj<=1;dj++){
      const nv=land.get((i+di)+","+(j+dj));
      if(nv&&nv.zoneId&&nv.zoneType===zoneType&&(nv.density||nv.level)===zoneDensity)near.add(nv.zoneId);
    }
  }
  let zid;
  if(!solo&&!noMerge&&near.size){
    zid=[...near].sort((a,b)=>zoneIdNum(a)-zoneIdNum(b))[0];
    for(const other of near){
      if(other===zid)continue;
      for(const [k,v] of land){
        if(!v||v.zoneId!==other)continue;
        const before=cloneLand(v);
        v.zoneId=zid;
        recLand(k,before,cloneLand(v));
      }
    }
  }else zid="z"+(++zoneSeq);
  for(const {k,cx,cy} of valid){
    const before=cloneLand(land.get(k));
    const prev=land.get(k);
    const sameUse=!!(prev&&prev.zoneId&&(prev.zoneType||prev.use)===zoneType);
    const depth=solo?Math.max(1,Math.min(3,zoneDensity)):(sameUse?Math.min(3,zoneDepthOf(prev)+1):Math.max(1,Math.min(3,zoneDensity)));
    const cell=zoneCellFor(cx,cy,zoneType,zoneDensity,zid,depth);
    if((opts&&opts.block)||(prev&&prev.blk))cell.blk=1;
    if((opts&&opts.mix)||(prev&&prev.mix))cell.mix=1;
    land.set(k,cell);
    recLand(k,before,cloneLand(cell));
  }
  return zid;
}
function paintLand(wx,wy){
  if(!isPrepared(wx,wy)){toast("先整地，再刷用地");return;}
  const rdLand=connectedRoadDist(wx,wy);if(rdLand>90){toast(`用地必须贴已连通道路（最近 ${Math.round(rdLand)}m，需 ≤90m）`);return;}
  const r=260,touched=[];
  const i0=Math.floor((wx-r)/LAND_CELL),i1=Math.floor((wx+r)/LAND_CELL);
  const j0=Math.floor((wy-r)/LAND_CELL),j1=Math.floor((wy+r)/LAND_CELL);
  for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
    const cx=(i+.5)*LAND_CELL,cy=(j+.5)*LAND_CELL;if(Math.hypot(cx-wx,cy-wy)>r)continue;
    if(!isPrepared(cx,cy)||!landCellOk(cx,cy))continue;
    if(connectedRoadDist(cx,cy)>90)continue;
    touched.push(i+","+j);
  }
  if(!touched.length)return;
  const chk=ugbValidateOp(touched,{x:wx,y:wy},"land");
  if(!chk.ok){toast(chk.why);return;}
  const before=new Map();
  for(const k of touched){before.set(k,cloneLand(land.get(k)));land.set(k,{type:landUse});}
  const cells=collectLandDistrict(touched,landUse);
  for(const k of cells)if(!before.has(k))before.set(k,cloneLand(land.get(k)));
  applyLandDistrict(cells,landUse);
  for(const k of cells)recLand(k,before.get(k)||null,cloneLand(land.get(k)));
  invalidateZones();
  ugbAbsorb(touched,{x:wx,y:wy});
  recomputeService();
}
function demolishAt(wx,wy){
  // v205：点在道路上 → 只拆这一条（不再用 280m 刷子连带删掉附近多条路）
  {
    const near=nearestRoadSpot(wx,wy);
    if(near){
      const tol=Math.max(roadWidthPx(near.road.level,cam.scale)*0.5+6,10)/Math.max(cam.scale||1,1e-6);
      if(near.d<=tol){
        const rd=near.road,i=roads.indexOf(rd);
        if(i>=0){
          recRoadDrop(rd);roads.splice(i,1);invalidateRoads();invalidateZones();recomputeService();saveWorld();requestRender();
          toast("已拆除 "+(ROAD_NAME[rd.level]||"道路")+"（Ctrl+Z 撤销）");
          showReason("拆除","已拆除一条"+(ROAD_NAME[rd.level]||"道路")+"；Ctrl+Z 可撤销");
        }
        return;
      }
    }
  }
  // v208：点在“空整地块”内 → 只移除这一块（有道路/用地/设施/建筑则仍走 280m 拆除刷，避免误删周边）
  {
    const pi=prepBlockAt(wx,wy);
    if(pi>=0){
      const c=prep[pi];
      if(!prepBlockHasContents(c)){
        demolishConfirm=null;
        recPrepDrop(c);if(c.cell)prepCells.delete(c.x+","+c.y);prep.splice(pi,1);
        invalidateZones();recomputeService();saveWorld();requestRender();
        toast("已移除整地块（Ctrl+Z 撤销）");showReason("拆除","已移除一块空整地；Ctrl+Z 可撤销");
        return;
      }
      // v210：有内容的整地块不“一点就铲 280m”——先警告，3 秒内再点一次才清；防误删
      const now=performance.now();
      if(!(demolishConfirm&&demolishConfirm.c===c&&now<demolishConfirm.until)){
        demolishConfirm={c,until:now+3200};
        toast("这块地上有道路/用地/设施：3 秒内再点一次，清理 280m 范围");
        showReason("拆除","整地块上有内容：再点一次（3 秒内）按 280m 拆除刷清理；只拆路请直接点路");
        return;
      }
      demolishConfirm=null;
    } else demolishConfirm=null;
  }
  const r=280;
  let changed=false,landRemoved=0;
  for(let i=prep.length-1;i>=0;i--){
    const c=prep[i];
    let hit;
    if(c.cx!==undefined)hit=Math.hypot(c.cx-wx,c.cy-wy)<r+Math.hypot(c.w,c.h)/2;
    else if(c.cell)hit=Math.hypot(c.x+c.w/2-wx,c.y+c.h/2-wy)<r+Math.hypot(c.w,c.h)/2;
    else hit=Math.hypot(c.x-wx,c.y-wy)<r+c.r;
    if(hit){recPrepDrop(c);if(c.cell)prepCells.delete(c.x+","+c.y);prep.splice(i,1);changed=true;}
  }
  for(let i=roads.length-1;i>=0;i--){if(roads[i].pts.some(q=>Math.hypot(q.x-wx,q.y-wy)<r)){recRoadDrop(roads[i]);roads.splice(i,1);changed=true;}}
  for(let i=metro.length-1;i>=0;i--){if(metro[i].pts.some(q=>Math.hypot(q.x-wx,q.y-wy)<r)){recMetroDrop(metro[i]);metro.splice(i,1);changed=true;}}
  for(let i=amenities.length-1;i>=0;i--){if(Math.hypot(amenities[i].x-wx,amenities[i].y-wy)<r){recAmenDrop(amenities[i]);amenities.splice(i,1);changed=true;}}
  const cell=120,i0=Math.floor((wx-r)/cell),i1=Math.floor((wx+r)/cell),j0=Math.floor((wy-r)/cell),j1=Math.floor((wy+r)/cell);
  for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
    const key=i+","+j;if(!land.has(key))continue;
    if(Math.hypot((i+.5)*cell-wx,(j+.5)*cell-wy)<r){recLand(key,land.get(key),null);land.delete(key);changed=true;landRemoved++;}
  }
  if(changed){
    invalidateRoads();invalidateZones();recomputeService();
    // FIX-LIFE：拆除一次清掉 ≥9 格用地 → 记拆改年表（小范围拆除不记）
    if(landRemoved>=9){try{chroniclePush("reform","拆改：拆除 "+landRemoved+" 格用地");}catch(e){}}
    saveWorld();requestRender();
  }
}
// ---- 撤销/重做（E5）----
// 每条历史只记差异：新增/删除的对象引用 + 用地格 before/after；不存全量快照，不写存档。
const UNDO_MAX=50;
const undoStack=[],redoStack=[];
let curEdit=null;
function newEdit(){return{label:"",prepAdd:[],prepDrop:[],roadAdd:[],roadDrop:[],roadSnaps:[],roadLevels:[],metroAdd:[],metroDrop:[],metroMods:[],amenAdd:[],amenDrop:[],land:new Map()};}
function editStarted(){if(!curEdit){curEdit=newEdit();curEdit.ugbBefore=cloneUGB();}return curEdit;}
function editEmpty(e){
  return !e||(!e.prepAdd.length&&!e.prepDrop.length&&!e.roadAdd.length&&!e.roadDrop.length&&!e.roadSnaps.length&&!e.roadLevels.length&&
    !e.metroAdd.length&&!e.metroDrop.length&&!(e.metroMods&&e.metroMods.length)&&!e.amenAdd.length&&!e.amenDrop.length&&!e.land.size);
}
function commitEdit(label){
  if(!curEdit)return;
  const e=curEdit;curEdit=null;
  if(editEmpty(e))return;
  e.label=label||"编辑";
  e.ugbAfter=cloneUGB();
  undoStack.push(e);
  while(undoStack.length>UNDO_MAX)undoStack.shift();
  redoStack.length=0;
  syncUndoUI();
  // FIX-LIFE：拆改（清区/拆除一次减少 ≥9 格用地）记年表；小编辑不记；撤销/重做不走这里
  try{chronicleNoteReformEdit(e);}catch(err){}
}
function recPrepAdd(c){editStarted().prepAdd.push(c);}
function recPrepDrop(c){editStarted().prepDrop.push(c);}
function recRoadAdd(r){editStarted().roadAdd.push(r);}
function recRoadSnaps(r){const a=roadSnapMeta.get(r);if(a&&a.length)editStarted().roadSnaps.push(...a);}
function recRoadDrop(r){editStarted().roadDrop.push(r);}
function recRoadLevel(r,before,after){editStarted().roadLevels.push({road:r,before,after});}
function recMetroAdd(m){editStarted().metroAdd.push(m);}
function recMetroDrop(m){editStarted().metroDrop.push(m);}
function recMetroMod(m,before){editStarted().metroMods.push({line:m,before:JSON.parse(JSON.stringify(before)),after:JSON.parse(JSON.stringify(m))});}
function recAmenAdd(a){editStarted().amenAdd.push(a);}
function recAmenDrop(a){editStarted().amenDrop.push(a);}
function recLand(key,before,after){
  const m=editStarted().land,v=m.get(key);
  if(v)v.after=after;else m.set(key,{before:before===undefined?null:before,after});
}
function prepAddItem(c){prep.push(c);if(c.cell)prepCells.add(c.x+","+c.y);}
function prepDropItem(c){const i=prep.lastIndexOf(c);if(i>=0)prep.splice(i,1);if(c.cell)prepCells.delete(c.x+","+c.y);}
function arrDrop(arr,x){const i=arr.lastIndexOf(x);if(i>=0)arr.splice(i,1);}
function applyEdit(e,dir){
  const pA=dir>0?e.prepAdd:e.prepDrop,pD=dir>0?e.prepDrop:e.prepAdd;
  for(const c of pD)prepDropItem(c);
  for(const c of pA)prepAddItem(c);
  const rA=dir>0?e.roadAdd:e.roadDrop,rD=dir>0?e.roadDrop:e.roadAdd;
  for(const r of rD)arrDrop(roads,r);
  for(const r of rA)roads.push(r);
  for(const sn of e.roadSnaps||[]){
    const pts=dir>0?sn.afterPts:sn.beforePts;
    const br=dir>0?sn.afterBr:sn.beforeBr;
    if(pts)sn.road.pts=pts.map(q=>({x:q.x,y:q.y}));
    if(br)sn.road.br=br.slice();
  }
  for(const c of e.roadLevels||[])c.road.level=dir>0?c.after:c.before;
  const mA=dir>0?e.metroAdd:e.metroDrop,mD=dir>0?e.metroDrop:e.metroAdd;
  for(const m of mD)arrDrop(metro,m);
  for(const m of mA)metro.push(m);
  for(const md of e.metroMods||[]){
    const src=dir>0?md.after:md.before;
    for(const k of Object.keys(md.line))delete md.line[k];
    Object.assign(md.line,JSON.parse(JSON.stringify(src)));
  }
  const aA=dir>0?e.amenAdd:e.amenDrop,aD=dir>0?e.amenDrop:e.amenAdd;
  for(const a of aD)arrDrop(amenities,a);
  for(const a of aA)amenities.push(a);
  for(const [key,chg] of e.land){
    const v=dir>0?chg.after:chg.before;
    if(v===null||v===undefined)land.delete(key);else land.set(key,v);
  }
  ugbRestore(dir>0?(e.ugbAfter||e.ugbBefore):e.ugbBefore||[]);ugbInvalidate();
  invalidateRoads();invalidateZones();recomputeService();saveWorld();requestRender();
}
function toolLabel(){const m={cursor:"浏览",prepare:"整地",road:"道路",interchange:"立交",landuse:"用地",zone:zoneErase?"清区":"画区",amenity:"设施",metro:"地铁",naming:"挂牌",demolish:"拆除"};return m[tool]||"编辑";}
function undo(){
  closeCtxBubbles();
  if(drawing)return toast("先松手，再撤销");
  const e=undoStack.pop();
  if(!e)return toast("没有可撤销的操作");
  applyEdit(e,-1);redoStack.push(e);syncUndoUI();toast("撤销："+e.label);
}
function redo(){
  closeCtxBubbles();
  if(drawing)return toast("先松手，再重做");
  const e=redoStack.pop();
  if(!e)return toast("没有可重做的操作");
  applyEdit(e,1);undoStack.push(e);syncUndoUI();toast("重做："+e.label);
}
function clearUndo(){undoStack.length=0;redoStack.length=0;curEdit=null;syncUndoUI();}
function syncUndoUI(){
  const u=document.getElementById("undoBtn"),r=document.getElementById("redoBtn");
  if(u){u.disabled=!undoStack.length;u.title=undoStack.length?"撤销："+undoStack[undoStack.length-1].label+"（Ctrl+Z）":"没有可撤销的操作";}
  if(r){r.disabled=!redoStack.length;r.title=redoStack.length?"重做："+redoStack[redoStack.length-1].label+"（Ctrl+Shift+Z / Ctrl+Y）":"没有可重做的操作";}
}
function down(e){
  metroPress=null;
  if(roadBubble||prepBubble||amenityBubble||blockBubble){
    if(e.button===0)bubbleDismissAt=performance.now();
    closeCtxBubbles();
  }
  if(e.button===1||e.button===2){
    // v210：任意工具下按住右键（或中键）拖动都能平移地图——普通玩家不用先切回“光标”
    panning=true;panStart={x:e.clientX+cam.x*cam.scale,y:e.clientY+cam.y*cam.scale};
    try{cv.setPointerCapture(e.pointerId);}catch(err){}
    cv.style.cursor="grabbing";
    e.preventDefault();return;
  }
  if(e.button!==0)return;
  // v223（审查 Q10）：所有左键绘制/拖拽都捕获指针，移出画布在工具栏上松手也能收到 pointerup，不再粘滞绘制。
  try{cv.setPointerCapture(e.pointerId);}catch(err){}
  if(tool==="cursor"){
    // 光标平移不让画布抢走键盘焦点：清掉工具按钮焦点，Space 等快捷键仍可用
    if(document.activeElement&&document.activeElement.tagName==="BUTTON")document.activeElement.blur();
    cityMarkerPress=farCityHit(e.clientX,e.clientY)?{x:e.clientX,y:e.clientY}:null;
    const _am=amenityAtScreen(e.clientX,e.clientY);amenityPress=_am?{a:_am,x:e.clientX,y:e.clientY}:null;
    panning=true;panStart={x:e.clientX+cam.x*cam.scale,y:e.clientY+cam.y*cam.scale};
    cv.style.cursor="grabbing";
    try{cv.setPointerCapture(e.pointerId);}catch(err){}
    e.preventDefault();return;
  }
  const w=s2w(e.clientX,e.clientY);
  if(tool==="metro"&&metroMode==="select"){
    metroPress={x:e.clientX,y:e.clientY};
    panning=true;panStart={x:e.clientX+cam.x*cam.scale,y:e.clientY+cam.y*cam.scale};
    cv.style.cursor="grabbing";try{cv.setPointerCapture(e.pointerId);}catch(err){}
    e.preventDefault();return;
  }
  if(tool==="naming"){
    // 挂牌/命名：选点模式点地图落点；否则左拖平移（和光标一致）
    if(namingPick){namingHandlePick(w.x,w.y);e.preventDefault();return;}
    panning=true;panStart={x:e.clientX+cam.x*cam.scale,y:e.clientY+cam.y*cam.scale};
    cv.style.cursor="grabbing";
    try{cv.setPointerCapture(e.pointerId);}catch(err){}
    e.preventDefault();return;
  }
  if(tool==="interchange"){const res=placeR1Interchange(w.x,w.y,{rot:r1Rot,template:r1Template,tool:true});r1Hover=null;requestPreview();return;}
  if(tool==="demolish"){editStarted();drawing=true;demolishAt(w.x,w.y);return;}
  if(tool==="prepare"){
    ugbBeginOp();
    const r=prepRadiusWorld();
    if(prepSize===3){
      // v206 框选：拖框（或点一下=240m 标准块）→ 松手自动对齐/修边/成块；不再需要拖角/旋转/确认
      if(W/cam.scale>12000){ugbEndOp();toast("先拉近到 10km 内再整地（当前 "+Math.round(W/cam.scale/1000)+" km 总览）");return;}
      prepBox={x0:w.x,y0:w.y,x1:w.x,y1:w.y,dx:e.clientX,dy:e.clientY,moved:false};
      drawing=true;requestPreview();return;
    }
    let px=Math.round(w.x/GRID)*GRID,py=Math.round(w.y/GRID)*GRID;
    // E19：网格吸附点可能落在 25% 边界外；原始指针点可整时优先保留（起点 2500 可整）
    if(!canPrep(px,py)&&canPrep(w.x,w.y)){px=w.x;py=w.y;}
    if(!canPrep(px,py)){ugbEndOp();toast("不能整地："+(prepWhy(px,py)||"地面不可操作"));showReason("整地","不能整地："+(prepWhy(px,py)||"地面不可操作"));return;}
    if(prepAreaKm2()+Math.PI*r*r/1e6>7.8){ugbEndOp();toast("城市范围已满");showReason("整地","城市范围已满");return;}
    const cells=cellsCircle(px,py,r);
    const chk=ugbValidateOp(cells,{x:px,y:py},"prep");
    if(!chk.ok){ugbEndOp();toast(chk.why);return;}
    const item={x:px,y:py,r};prep.push(item);recPrepAdd(item);ugbAbsorb(chk.clip||cells,{x:px,y:py});drawing=true;requestRender();return;
  }
  if(tool==="landuse"){ugbBeginOp();editStarted();paintLand(w.x,w.y);drawing=true;requestRender();return;}
  if(tool==="zone"){
    if(blockModeOn()&&!zoneRectMode&&!zoneErase){
      const b=blockAtPoint(w.x,w.y);
      if(b){blockPress={block:b,x:e.clientX,y:e.clientY};drawing=false;requestPreview();return;}
    }
    ugbBeginOp();editStarted();
    if(zoneRectMode){zoneRectDrag={x0:w.x,y0:w.y,x1:w.x,y1:w.y,erase:zoneErase};drawing=true;requestPreview();return;}
    paintZone(w.x,w.y);drawing=true;requestRender();return;
  }
  if(tool==="amenity"){
    // v213：先按悬停同一套“预览/吸附”落点，再放；成功给一句人话 + 覆盖圈轻脉冲
    const pv=facilityPreviewAt(amenityType,w.x,w.y);
    if(!pv.ok){toast(pv.why);showReason("设施",pv.why);requestPreview();drawing=false;return;}
    ugbBeginOp();const res=addFacility(amenityType,pv.x,pv.y,{plot:pv.plot});ugbEndOp();drawing=false;
    if(res&&res.ok){
      const d=facilityDef(amenityType);
      const prefix=pv.snap?("已自动选到附近空地（偏移约 "+pv.off+"m）· "):"";
      const msg=prefix+"已放好 "+FAC_CN[amenityType]+"（独立校园 240×240m） · 覆盖 "+d.radius+"m · 容量 "+d.capacity.toLocaleString("en-US")+" 人（Ctrl+Z 撤销）";
      toast(msg);showReason("设施",msg);
      amenityPulse={x:res.facility.x,y:res.facility.y,type:amenityType,radius:d.radius,until:performance.now()+2200};
      requestPreview();startAmenityPulseFx();
    }
    return;
  }
  if(tool==="road"){
    // v210：刚修完/刚升级后的紧接一击（双击第二下）直接在按下时忽略，不抢原因/不落路
    if(performance.now()<roadSuppressClickUntil)return;
    // v204：总览（>12km 视野）禁止修路——避免在 200km 视图一拖就画出几十公里长路/跨江桥
    if(W/cam.scale>12000){toast("先拉近到 10km 内再修路（当前 "+Math.round(W/cam.scale/1000)+" km 总览）");return;}
    const raw={x:w.x,y:w.y};
    roadDown={x:e.clientX,y:e.clientY,raw};
    roadRaw=[raw];
    let st=roadMagnet(raw.x,raw.y);
    if(roads.length===0&&Math.hypot(st.x-SEED.x,st.y-SEED.y)>400){st={x:SEED.x,y:SEED.y,hit:false,road:null};toast("首条路从起点开始");}
    path=[st];drawing=true;roadLatch=null;roadOverlapLatch=false;pendingRoadInserts=[];
    const nm=ROAD_NAME[roadLevel]||"主街";
    showReason("道路",roadClick?(nm+" · 点终点完成（Esc 取消）"):(nm+" · 拖到终点松手（自动对齐/接路/圆角）"));
    requestPreview();return;
  }
  if(tool==="metro"){metroDown(e,w);return;}
  path=[{x:w.x,y:w.y}];drawing=true;
}
function move(e){
  mx=e.clientX;my=e.clientY;
  // v223（审查 Q10）：鼠标已无按键却仍在绘制（例如 pointerup 丢失）→ 立即取消，避免粘滞绘制。
  if(drawing&&e.pointerType==="mouse"&&(e.buttons&1)===0){cancelActivePointer();return;}
  if(tool==="prepare"&&!drawing)requestPreview();
  if(panning){try{advProbeHide();}catch(err){}cam.x=(panStart.x-e.clientX)/cam.scale;cam.y=(panStart.y-e.clientY)/cam.scale;requestRender();return;}
  if(tool==="metro"){metroMove(e);return;}
  if(tool==="cursor"&&!drawing){const over=(farCityBox&&farCityHit(e.clientX,e.clientY))||!!amenityAtScreen(e.clientX,e.clientY);cv.style.cursor=over?"pointer":"grab";}
  if(tool==="interchange"&&!drawing){const q=s2w(e.clientX,e.clientY);r1Hover={x:q.x,y:q.y};requestPreview();return;}
  if(!drawing&&tool==="road"&&roadClick){
    // v209：已选起点（点击-点击模式）→ 悬停实时预览到光标；点击落路，Esc/再点起点取消
    const q=s2w(e.clientX,e.clientY);
    const raw=[roadClick.raw,{x:q.x,y:q.y}];
    const anchors=roadAutoAnchors(raw);
    path=anchors;
    const endP=anchors[anchors.length-1];
    const em=roadMagnet(q.x,q.y);
    const overlap=roadOverlapFor(anchors);
    const len=roadLenAnchors(anchors);
    roadOverlapLatch=overlap;
    if(em.hit||overlap){const near=nearestRoadSpot(endP.x,endP.y);roadLatch={x:endP.x,y:endP.y,at:performance.now(),lastMove:performance.now(),road:(near&&near.road)||em.road,overlap};}else roadLatch=null;
    const nm=ROAD_NAME[roadLevel]||"主街";
    showReason("道路",overlap?"与已有道路重叠：点击不画":(nm+" · "+(len/1000).toFixed(2)+" km"+(em.hit?" · 点击接入已有路":" · 点击终点完成")));
    requestPreview();return;
  }
  if(!drawing)return;const w=s2w(e.clientX,e.clientY);
  if(tool==="demolish"){demolishAt(w.x,w.y);return;}
  if(tool==="prepare"){
    if(prepSize===3){
      if(prepBox){
        prepBox.x1=w.x;prepBox.y1=w.y;
        if(Math.hypot(e.clientX-prepBox.dx,e.clientY-prepBox.dy)>7)prepBox.moved=true;
        requestPreview();
      }
      return;
    }
    const px=Math.round(w.x/GRID)*GRID,py=Math.round(w.y/GRID)*GRID;
    const l=prep[prep.length-1];
    const r=prepRadiusWorld();
    if(!l||Math.hypot(px-l.x,py-l.y)>Math.max(50,r*0.42)){
      if(!canPrep(px,py)){requestRender();return;}
      const cells=cellsCircle(px,py,r);
      const chk=ugbValidateOp(cells,{x:px,y:py},"prep");
      if(!chk.ok){toast(chk.why);requestRender();return;}
      if(prepAreaKm2()+Math.PI*r*r/1e6<=7.8){const item={x:px,y:py,r};prep.push(item);recPrepAdd(item);ugbAbsorb(cells,{x:px,y:py});}
      requestRender();
    }
    return;
  }
  if(tool==="landuse"){paintLand(w.x,w.y);requestRender();return;}
  if(tool==="zone"){
    if(blockPress){
      if(Math.hypot(e.clientX-blockPress.x,e.clientY-blockPress.y)>8){
        blockPress=null;ugbBeginOp();editStarted();drawing=true;paintZone(w.x,w.y);requestRender();
      }
      return;
    }
    if(zoneRectMode&&zoneRectDrag){zoneRectDrag.x1=w.x;zoneRectDrag.y1=w.y;requestPreview();return;}
    paintZone(w.x,w.y);requestRender();return;
  }
  if(tool==="road"){
    // v205：只收原始轨迹 → 自动简化/对齐/磁吸；预览用“处理后的干净路径”
    const q=s2w(e.clientX,e.clientY);
    if(!roadRaw.length)roadRaw=[{x:q.x,y:q.y}];
    const lr=roadRaw[roadRaw.length-1];
    if(Math.hypot(q.x-lr.x,q.y-lr.y)>6)roadRaw.push({x:q.x,y:q.y});
    const anchors=roadAutoAnchors(roadRaw);
    path=anchors;
    const endP=anchors[anchors.length-1];
    const em=roadMagnet(q.x,q.y);
    const overlap=roadOverlapFor(anchors);
    const len=roadLenAnchors(anchors);
    roadOverlapLatch=overlap;
    if(em.hit||overlap){
      const near=nearestRoadSpot(endP.x,endP.y);
      roadLatch={x:endP.x,y:endP.y,at:performance.now(),lastMove:performance.now(),road:(near&&near.road)||em.road,overlap:overlap};
    }else roadLatch=null;
    const nm=ROAD_NAME[roadLevel]||"主街";
    showReason("道路",overlap?"与已有道路重叠：松手不画":(nm+" · "+(len/1000).toFixed(2)+" km"+(em.hit?" · 将接入已有路":" · 松手完成")));
    requestPreview();return;
  }
  const last=path[path.length-1];if(last&&Math.hypot(w.x-last.x,w.y-last.y)>12){path.push({x:w.x,y:w.y});requestPreview();}
}
function roadUnconnectedList(){
  const g=getRoadGraph();
  return roads.map((r,idx)=>({r,idx,segs:g.segments.filter(s=>s.road===idx)})).filter(x=>x.segs.length&&!x.segs.some(s=>s.connected));
}
function refreshRoadConnectionFeedback(){
  const bad=roadUnconnectedList();
  if(!bad.length){roadBad=[];return;}
  roadBad=bad.map(x=>x.r);roadBadUntil=performance.now()+4200;
  showReason("道路","有路还没接上，已尝试自动接入");
  requestPreview();
}
function up(e){
  if(panning){
    try{cv.releasePointerCapture(e.pointerId);}catch(err){}
    const mp=cityMarkerPress;cityMarkerPress=null;
    const ap=amenityPress;amenityPress=null;
    const mpr=metroPress;metroPress=null;
    endPan();
    if(mp&&Math.hypot(e.clientX-mp.x,e.clientY-mp.y)<7){goCityView("已回到城市视野");return;}
    if(ap&&Math.hypot(e.clientX-ap.x,e.clientY-ap.y)<7){openAmenityBubble(ap.a,ap.x,ap.y);requestPreview();return;}
    if(mpr&&Math.hypot(e.clientX-mpr.x,e.clientY-mpr.y)<7){metroSelectAt(e.clientX,e.clientY);return;}
    return;
  }
  if(e.button===1||e.button===2){
    try{cv.releasePointerCapture(e.pointerId);}catch(err){}
    endPan();return;
  }
  if(tool==="metro"){metroUp(e);return;}
  if(blockPress){
    const bp=blockPress;blockPress=null;
    if(Math.hypot(e.clientX-bp.x,e.clientY-bp.y)<=8){
      if(zoneCommMode){addCommunityToBlock(bp.block);}
      else{openBlockBubble(bp.block,e.clientX,e.clientY);}
    }
    requestPreview();requestRender();return;
  }
  if(!drawing)return;drawing=false;ugbEndOp();
  if(tool==="road"&&roadRaw.length){
    const q=s2w(e.clientX,e.clientY);
    const lr=roadRaw[roadRaw.length-1];
    if(Math.hypot(q.x-lr.x,q.y-lr.y)>1)roadRaw.push({x:q.x,y:q.y});
    const dn=roadDown;roadDown=null;
    const moved=roadRaw.length>1||(dn&&Math.hypot(e.clientX-dn.x,e.clientY-dn.y)>7);
    if(!moved){
      // ---- 点击（未拖动）----
      roadRaw=[];roadLatch=null;roadOverlapLatch=false;pendingRoadInserts=[];path=[];
      const raw=dn?dn.raw:{x:q.x,y:q.y};
      // v210：刚修完/刚升级后的紧接一击（双击的第二下）不再误起“待定起点”
      if(performance.now()<roadSuppressClickUntil){requestRender();return;}
      const pending=roadClick;
      if(pending){
        // 已有待定起点：第二击落路；快速双击起点=保留起点（不误取消）；稍后再点起点=取消
        if(Math.hypot(raw.x-pending.raw.x,raw.y-pending.raw.y)<24){
          if(performance.now()-(pending.t||0)<380){
            showReason("道路",(ROAD_NAME[roadLevel]||"主街")+" · 已选起点 · 再点终点完成（Esc 取消）");
            refreshToolCursor();requestRender();return;
          }
          roadClick=null;requestPreview();toast("已取消修路");showReason("道路","已取消待定起点");refreshToolCursor();requestRender();return;
        }
        roadClick=null;
        commitRoadFromRaw([pending.raw,{x:raw.x,y:raw.y}]);
        requestRender();return;
      }
      // v211：点已有路 → 弹小气泡（升级/接路，不用先选路型）；点空地 → 选起点（刚点空白关掉气泡时不误起起点）
      const m=roadMagnet(raw.x,raw.y);
      if(m&&m.hit&&m.road){openRoadBubble(m.road,raw,e.clientX,e.clientY);requestRender();return;}
      if(performance.now()-bubbleDismissAt<350){requestRender();return;}
      roadClickStart(raw);
      requestRender();return;
    }
    // ---- 拖拽（与旧一致；若之前有待定起点则本次拖拽重新起笔）----
    roadClick=null;
    roadLatch=null;roadOverlapLatch=false;pendingRoadInserts=[];
    commitRoadFromRaw(roadRaw);
    roadRaw=[];path=[];requestRender();return;
  }
  if(tool==="prepare"&&prepSize===3){
    const bx=prepBox;prepBox=null;
    if(bx){
      // v211：点已整好的空块 → 弹“画成区”气泡（一步画区，不用切工具）；点空白关气泡时不误落块
      const now=performance.now();
      if(!bx.moved&&isPrepared(bx.x0,bx.y0)){
        const pi=prepBlockAt(bx.x0,bx.y0),c=pi>=0?prep[pi]:null;
        if(c&&!prepBlockHasContents(c))openPrepBubble(c,bx.dx,bx.dy);
        else{const r="这里有道路/用地/设施了 · 去「画区」可继续细画；要拆去「拆除」";toast(r);showReason("整地",r);}
        drawing=false;path=[];requestRender();return;
      }
      if(!bx.moved&&performance.now()-bubbleDismissAt<350){drawing=false;path=[];requestRender();return;}
      // v208：双击防抖——同一位置 380ms 内的第二次点击不重复落块
      if(!bx.moved&&lastPrepClick&&now-lastPrepClick.t<380&&Math.hypot(bx.x0-lastPrepClick.x,bx.y0-lastPrepClick.y)<24){
        drawing=false;path=[];requestRender();return;
      }
      const pv=computePrepBox(bx);prepBoxLast=pv;
      if(pv.ok){commitPrepBoxAuto(pv);if(!bx.moved)lastPrepClick={t:now,x:bx.x0,y:bx.y0};maybeOpenPrepBubble(pv.item,e.clientX,e.clientY);}
      else{toast(pv.reason);showReason("整地",pv.reason);}
    }
    drawing=false;path=[];requestRender();return;
  }
  if(tool==="road"&&path.length&&!roadLatch){
    // 终点补一个网格点，避免短于控制点间距的路直接消失
    const q=snapRoad(s2w(mx,my)),last=path[path.length-1];
    if(Math.hypot(q.x-last.x,q.y-last.y)>1)path.push(q);
  }
  if(tool==="road"&&roadOverlapLatch){
    toast("与已有道路重叠：不重复画，只保留原路");
    showReason("道路","与已有道路重叠：不重复画，只保留原路");
    path=[];roadLatch=null;roadOverlapLatch=false;pendingRoadInserts=[];requestRender();return;
  }
  if(tool==="road"&&path.length>1){
    const ins=pendingRoadInserts.splice(0);
    const rd=commitRoadPath(path,roadLevel,ins);
    if(rd){recRoadAdd(rd);recRoadSnaps(rd);refreshRoadConnectionFeedback();}
  }
  roadLatch=null;roadOverlapLatch=false;pendingRoadInserts=[];
  if(tool==="zone"&&zoneRectDrag){
    const d=zoneRectDrag;zoneRectDrag=null;
    commitZoneRect(d);
    path=[];saveWorld();requestRender();return;
  }
  if(tool==="metro"&&path.length>1){const m={pts:path,auto:true};metro.push(m);recMetroAdd(m);}
  if(tool==="road")commitEdit("道路");
  else if(tool==="metro")commitEdit("地铁");
  else if(tool==="landuse")commitEdit("用地");
  else if(tool==="zone")commitEdit(zoneErase?"清区":"画区");
  else if(tool==="demolish")commitEdit("拆除");
  else if(tool==="prepare"&&prepSize!==3){
    const had=!!curEdit;
    commitEdit("整地");
    if(had)hidePrepBrush();
  }
  path=[];saveWorld();requestRender();
}
function zoomBy(f){
  // v204：+/- 也走快照缩放预览（与滚轮/⤢ 一致），避免远景观一次卡一下
  const ns=Math.max(minScale,Math.min(.9,cam.scale*f));
  previewZoomTo(cam.x,cam.y,ns,140);
}
// E17：开场自动取景（只在首次进入/读档时调用，不每帧抢相机）
let _ccbKey="",_ccbVal=null;
function cityContentBounds(){
  const _k=roadRevision+"|"+landRevision+"|"+prep.length+"|"+amenities.length+"|"+ugb.length;
  if(_k===_ccbKey)return _ccbVal;
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity,has=false;
  const add=(x,y,r=0)=>{if(!Number.isFinite(x)||!Number.isFinite(y))return;has=true;minX=Math.min(minX,x-r);minY=Math.min(minY,y-r);maxX=Math.max(maxX,x+r);maxY=Math.max(maxY,y+r);};
  for(const c of prep){
    if(c.cx!==undefined)add(c.cx,c.cy,Math.hypot(c.w,c.h)/2);
    else if(c.cell)add(c.x+c.w/2,c.y+c.h/2,Math.hypot(c.w,c.h)/2);
    else add(c.x,c.y,c.r||0);
  }
  for(const k of land.keys()){const [i,j]=k.split(",").map(Number);add((i+.5)*LAND_CELL,(j+.5)*LAND_CELL,LAND_CELL/2);}
  for(const r of roads)for(const q of r.pts||[])add(q.x,q.y,0);
  for(const a of amenities)add(a.x,a.y,0);
  for(const p of ugb)for(const k of p.cells){const [i,j]=k.split(",").map(Number);add((i+.5)*UGB_CELL,(j+.5)*UGB_CELL,UGB_CELL/2);}
  _ccbKey=_k;_ccbVal=has?{minX,minY,maxX,maxY,cx:(minX+maxX)/2,cy:(minY+maxY)/2,w:maxX-minX,h:maxY-minY}:null;
  return _ccbVal;
}
function cityViewTarget(padding=.15){
  const b=cityContentBounds();
  if(!b){
    // 空新档（无整地/道路/用地/设施/存档建筑）：约 2km 起步视野——起步带（可建平地）居中、
    // 起步点落在画面中右（不再贴右缘），让玩家第一屏就能看到从哪下手；有存档建筑的空图仍用 5km。
    // 有内容的城（01）走下方 content-fit 路径，保持原开局不变。
    const hasBld=!!(typeof growthState!=="undefined"&&growthState&&Array.isArray(growthState.active)&&growthState.active.length);
    if(preset==="jianghui"){
      if(hasBld)return {x:600,y:2500,scale:Math.max(minScale,.30)};
      return {x:1900,y:2700,scale:Math.max(minScale,.50)};
    }
    return {x:SEED.x,y:SEED.y,scale:Math.max(minScale,.18)};
  }
  const w=Math.max(600,b.w),h=Math.max(600,b.h);
  const want=Math.min(W/(w*(1+2*padding)),H/(h*(1+2*padding)));
  return {x:b.cx,y:b.cy,scale:Math.max(minScale,Math.min(.9,want))};
}
function fitOpeningView(padding=.15){
  const b=cityContentBounds();
  const t=cityViewTarget(padding);
  cam.x=t.x;cam.y=t.y;cam.scale=t.scale;
  clampCamera();
  requestRender();updateZoomUI();return !!b;
}
// v207：当前是否 200km 总览/远观（视野 >12km，与修路/整地保护阈值一致）
function isFarView(){return W/cam.scale>12000;}
function goCityView(msg){
  const t=cityViewTarget();
  lastCityViewAt=performance.now();
  if(isFarView()||Math.abs(Math.log(cam.scale/t.scale))>0.12)previewZoomTo(t.x,t.y,t.scale,160);
  else{cam.x=t.x;cam.y=t.y;cam.scale=t.scale;clampCamera();requestRender();updateZoomUI();}
  if(msg!==false)toast(msg||"已回到城市视野");
}
function updateZoomUI(){
  const fit=document.getElementById("zoomFit"),rst=document.getElementById("zoomReset");
  const far=isFarView();
  if(fit){
    const t=far?"回到城市视野（点击看全 200km 世界）":"看全 200km 世界";
    const lab=far?"城市":"全图";
    if(fit.title!==t)fit.title=t;
    if(fit.textContent!==lab)fit.textContent=lab;
  }
  if(rst){
    if(rst.title!=="回到城市视野（0）")rst.title="回到城市视野（0）";
    if(rst.textContent!=="回城")rst.textContent="回城";
  }
  const el=document.getElementById("viewScope");
  if(el){
    const vw=W/cam.scale;let tag;
    if(cam.scale<=minScale*1.03)tag="200 km 世界总览";
    else if(far)tag="总览 · "+Math.round(vw/1000)+" km 视野";
    else if(vw>=2500)tag="城市 · "+(vw/1000).toFixed(1)+" km 视野";
    else tag="街区 · "+Math.round(vw)+" m 视野";
    if(el.dataset.v!==tag){el.dataset.v=tag;el.textContent=tag;}
  }
}
window.__bcityView={bounds:cityContentBounds,fit:fitOpeningView};
window.__bcityPrepAPI={
  state:()=>({prepSize,areaKm2:+prepAreaKm2().toFixed(3),prepBox:prepBox?{x0:+prepBox.x0.toFixed(0),y0:+prepBox.y0.toFixed(0),x1:+prepBox.x1.toFixed(0),y1:+prepBox.y1.toFixed(0)}:null,prep:prep.map(c=>c.cx!==undefined?{kind:"rect",cx:+c.cx.toFixed(0),cy:+c.cy.toFixed(0),w:c.w,h:c.h,ang:+(c.ang*180/Math.PI).toFixed(1)}:{kind:"circle",x:c.x,y:c.y,r:+c.r.toFixed(0)}),prepBox:prepBox?{...prepBox}:null,last:prepBoxLast&&{ok:prepBoxLast.ok,click:prepBoxLast.click,aligned:prepBoxLast.aligned,clipped:prepBoxLast.clipped,budgetClip:prepBoxLast.budgetClip,item:prepBoxLast.item,areaKm2:prepBoxLast.areaKm2,remainingKm2:prepBoxLast.remainingKm2,reason:prepBoxLast.reason}}),
  view:(x,y,s)=>{cam.x=x;cam.y=y;if(s)cam.scale=s;requestRender();},
  validAt:(x,y)=>prepOkPt(x,y),waterAt:(x,y)=>!!waterAt(x,y),why:(x,y)=>prepWhy(x,y)
};
window.__bcityRoadDebug={
  state:()=>{let g=null;try{g=getRoadGraph();}catch(e){}
    return{level:roadLevel,pending:roadClick?{x:+roadClick.raw.x.toFixed(0),y:+roadClick.raw.y.toFixed(0)}:null,roads:roads.map((r,i)=>({i,level:r.level,ramp:!!r.ramp,elev:!!r.elev,pts:(r.pts||[]).length,len:+(function(){let L=0;for(let k=1;k<(r.pts||[]).length;k++)L+=Math.hypot(r.pts[k].x-r.pts[k-1].x,r.pts[k].y-r.pts[k-1].y);return L/1000;})().toFixed(3),br:(r.br||[]).filter(Boolean).length})),graph:g?{segments:g.segments.length,connected:g.segments.filter(s=>s.connected).length,components:(g.components||[]).length,junctions:(g.junctions||[]).length}:null,toast:document.getElementById('toast')?.textContent||'',reason:document.getElementById('reasonText')?.textContent||'',hint:document.querySelector('#roadBar .road-hint')?.textContent||'',tip:document.getElementById('tip')?.textContent||'',journal:(window.__bcityJournal&&window.__bcityJournal.info)?window.__bcityJournal.info():null,undo:(window.__bcityUndo&&window.__bcityUndo.labels)?window.__bcityUndo.labels():[]};},
  view:(x,y,s)=>{cam.x=x;cam.y=y;if(s)cam.scale=s;requestRender();},
  // v226（Q8 证据，只读）：平滑线命中/控制点；不改状态
  hit:(x,y)=>{const h=nearestRoadSpot(x,y);return h?{x:+h.x.toFixed(1),y:+h.y.toFixed(1),d:+h.d.toFixed(2),road:roads.indexOf(h.road),i:h.i,t:+h.t.toFixed(3)}:null;},
  smooth:(i)=>{const r=roads[i];return r?roadSmoothPts(r).map(p=>({x:+p.x.toFixed(1),y:+p.y.toFixed(1)})):null;},
  raw:(i)=>{const r=roads[i];return r?r.pts.map(p=>({x:p.x,y:p.y})):null;}
};
function resetView(){
  // 缩放重置：空城回到 2km 起步视野（与开局一致，方便找回起步点）；已有内容的城按内容取景
  goCityView("已回到城市视野");
}
document.getElementById("zoomIn").onclick=()=>zoomBy(1.25);
document.getElementById("zoomOut").onclick=()=>zoomBy(.8);
document.getElementById("zoomFit").onclick=()=>{
  if(isFarView()){goCityView("已回到城市视野");return;}
  previewZoomTo(0,0,minScale,160);
  toast("看全 200km 世界 · 点「江汇 · 5km 起步城」或「回城」返回");
};
{const zf=document.getElementById("zoomFit");if(zf)zf.title="看全 200km 世界";}
document.getElementById("zoomReset").onclick=resetView;
cv.addEventListener("dblclick",(e)=>{
  if(tool==="metro"){if(metroMode==="draw"||metroMode==="extend"){e.preventDefault();metroFinish();}return;}
  if(tool!=="cursor")return; // 编辑工具下不触发双击缩放/回城（避免误触/重复落块）
  if(amenityAtScreen(e.clientX,e.clientY))return; // v213：双击设施不缩放（点它=看覆盖）
  if(performance.now()-lastCityViewAt<500)return;
  if(farCityHit(e.clientX,e.clientY)){goCityView("已回到城市视野");return;}
  // v207：双击以鼠标为锚点放大（200km→100km→…→街区）；回城用 ⟲ / 0 / 点城市标记 / ⤢
  const cx=e.clientX,cy=e.clientY;
  const relX=(cx-W/2)/W,relY=(cy-H/2)/H;
  const wx=cam.x+relX*W/cam.scale,wy=cam.y+relY*H/cam.scale;
  const ns=Math.min(.9,Math.max(minScale,cam.scale*1.85));
  const nx=wx-relX*W/ns,ny=wy-relY*H/ns;
  previewZoomTo(nx,ny,ns,160);
});
cv.addEventListener("pointerdown",down);cv.addEventListener("pointermove",move);cv.addEventListener("pointerup",up);
cv.addEventListener("contextmenu",e=>e.preventDefault());
document.addEventListener("pointerdown",e=>{const t=e.target;if(t&&t.closest&&(t.closest(".roadbar")||t.closest(".zoomctl")||t.closest(".tool")||t.closest(".act")||t.closest(".top")||t.closest(".use"))){if(roadBubble||prepBubble||amenityBubble)closeCtxBubbles();}},true);
// E6a 操作光标：按工具显示实际作用范围（整地/用地/拆除圆，道路十字，设施小方块）
const ROAD_NAMES=window.__bcityNames?.road||{express:"快速路",avenue:"大道",street:"主街",lane:"支路"};
const LAND_NAMES={res:"住宅",com:"商业",park:"公园"};
const AMEN_NAMES={school:"学校",hospital:"医院"};
const toolCursorEl=document.getElementById("toolCursor");
function hideToolCursor(){if(toolCursorEl)toolCursorEl.style.display="none";cv.classList.remove("cursor-none");if(tool==="cursor"){const over=(farCityBox&&mx>=0&&farCityHit(mx,my))||(mx>=0&&!!amenityAtScreen(mx,my));cv.style.cursor=over?"pointer":"grab";}else cv.style.cursor="";}
function refreshToolCursor(){try{if(mx>=0&&my>=0)updateToolCursor({clientX:mx,clientY:my});}catch(e){}}
const cellHintEl=document.getElementById("cellHint");
const HOVER_HINT=qs.get("hover")==="1";
let hoverProbe=null;
function clearBuildHover(){const had=!!hoverProbe;hoverProbe=null;if(cellHintEl)cellHintEl.classList.remove("on","ok","bad");if(had)requestPreview();}
function updateBuildHover(e){
  if(!cellHintEl||!window.__bcityBuildings||!window.__bcityBuildings.probeCell)return;
  const rect=cv.getBoundingClientRect(),sx=e.clientX-rect.left,sy=e.clientY-rect.top;
  if(sx<0||sy<0||sx>rect.width||sy>rect.height){clearBuildHover();return;}
  const w=s2w(sx,sy),i=Math.floor(w.x/LAND_CELL),j=Math.floor(w.y/LAND_CELL),k=i+","+j;
  const v=land.get(k);
  if(!v||!v.zoneId){clearBuildHover();return;}
  const p=window.__bcityBuildings.probeCell(k);
  const changed=!hoverProbe||hoverProbe.k!==k||hoverProbe.ok!==!!p.ok||hoverProbe.reason!==p.reason;
  hoverProbe={k,i,j,ok:!!p.ok,reason:p.reason,type:p.type};
  cellHintEl.classList.add("on");cellHintEl.classList.toggle("ok",!!p.ok);cellHintEl.classList.toggle("bad",!p.ok);
  cellHintEl.style.left=e.clientX+"px";cellHintEl.style.top=e.clientY+"px";
  if(changed){
    const _chTitle=document.getElementById("cellHintTitle"),_chText=document.getElementById("cellHintText");
    if(_chTitle)_chTitle.textContent=p.ok?(p.existing?"已有建筑":"可长建筑"):"不满足："+(p.reason||"条件不足");
    if(_chText)_chText.textContent=p.ok?(p.existing?"现状":"可以建"):(p.reason||"");
    requestPreview();
  }
}
const reasonPanel=document.getElementById("reasonPanel"),reasonTitleEl=document.getElementById("reasonTitle"),reasonTextEl=document.getElementById("reasonText"),reasonFirstEl=document.getElementById("reasonFirst");
let reasonTimer=0;
function showReason(kind,why){
  if(!reasonPanel||!why)return;
  let first=false;
  try{const key="bcity-rule-seen-"+kind;first=!localStorage.getItem(key);if(first)localStorage.setItem(key,"1");}catch(e){}
  const keepFirst=reasonFirstEl&&reasonPanel.classList.contains("on")&&reasonFirstEl.style.display==="block"&&reasonPanel.dataset.kind===kind;
  if(reasonTitleEl)reasonTitleEl.textContent=kind+"限制";
  if(reasonTextEl)reasonTextEl.textContent=why;
  if(reasonFirstEl)reasonFirstEl.style.display=(first||keepFirst)?"block":"none";
  reasonPanel.dataset.kind=kind;
  reasonPanel.classList.add("on");
  clearTimeout(reasonTimer);reasonTimer=setTimeout(()=>reasonPanel.classList.remove("on"),9000);
}
const reasonCloseBtn=document.getElementById("reasonClose");
if(reasonCloseBtn&&reasonPanel)reasonCloseBtn.onclick=()=>reasonPanel.classList.remove("on");
function hidePrepBrush(){
  mx=-1;my=-1;
  prepBox=null;
  hideToolCursor();
  const t=document.getElementById("toast");if(t&&/回车确认/.test(t.textContent))t.classList.remove("on");
  requestRender();
}
// M3.20（审查#3）：画区悬停/落笔原因——接上 buildingChecks()，给出“为什么长不出来”的第一类原因
function zoneGrowWhy(x,y){
  const cell=Math.floor(x/LAND_CELL)+","+Math.floor(y/LAND_CELL);
  const v=land.get(cell);
  if(!v||!v.zoneId)return "这里还没画区";
  if(waterAt(x,y))return "水面不可建";
  if(!canPrep(x,y))return "地形不可建（水/山/陡坡）";
  const rd=connectedRoadDist(x,y);
  if(rd>150)return "离连通道路太远（"+Math.round(rd)+"m>150m，往路边/桥头方向画）";
  let n=0;try{for(const b of getBuildings()){if(Math.floor(b.footprint.x/LAND_CELL)+","+Math.floor(b.footprint.y/LAND_CELL)===cell)n++;}}catch(e){}
  if(n>=4)return "本格已满（最多 4 栋）";
  try{const ck=buildingChecks();if(ck&&ck.checks){for(const [k,arr] of Object.entries(ck.checks)){if(arr&&arr.length)return "已有建筑违规："+k+"×"+arr.length;}}}catch(e){}
  return "";
}
function updateToolCursor(e){
  if(tool==="cursor"){if(HOVER_HINT)updateBuildHover(e);else clearBuildHover();hideToolCursor();try{advProbeUpdate(e);}catch(err){}return;}
  if(tool!=="zone"&&blockHover){blockHover=null;requestPreview();}
  try{advProbeHide();}catch(err){}
  if(tool==="prepare"&&prepBox){hideToolCursor();return;}
  if(tool!=="amenity")amenityHover=null;
  if(!toolCursorEl)return;
  const rect=cv.getBoundingClientRect(),sx=e.clientX-rect.left,sy=e.clientY-rect.top;
  if(sx<0||sy<0||sx>rect.width||sy>rect.height){hideToolCursor();return;}
  const w=s2w(sx,sy);
  let radius=18,valid=true,label="",rectShape=false;
  if(tool==="prepare"){
    if(prepSize===3){
      radius=16;
      if(W/cam.scale>12000){valid=false;label="整地 · 先拉近到 10km 内再整地";}
      else{valid=true;label="整地 · 拖框 / 点一下（"+PREP_CLICK_SIZE+"m）";}
    }else{
      radius=prepRadiusWorld();valid=canPrep(w.x,w.y);label=`整地 · ${Math.round(radius)}m`;
      const why=valid?"":prepWhy(w.x,w.y);
      if(valid&&prepAreaKm2()+Math.PI*radius*radius/1e6>7.8){valid=false;label=`整地 · 已满 ${prepAreaKm2().toFixed(1)}/7.8 km²`;}
      if(!valid&&!why)label="整地 · 不可操作";
    }
  }else if(tool==="road"){
    if(roadClick){
      radius=20;
      if(W/cam.scale>12000){valid=false;label="道路 · 先拉近到 10km 内再修路";}
      else{valid=canRoad(w.x,w.y);label="道路 · "+(ROAD_NAMES[roadLevel]||"主街")+" · 点终点完成（Esc 取消）";}
      rectShape=false;
    }else if(W/cam.scale>12000){radius=34;valid=false;label="道路 · 先拉近到 10km 内再修路";rectShape=false;}
    else{
      const hm=roadMagnet(w.x,w.y);
      radius=34;valid=canRoad(w.x,w.y);rectShape=false;
      label=(hm&&hm.hit&&hm.road)?"道路 · 点已有路=升级 / 接路":("道路 · "+(ROAD_NAMES[roadLevel]||"主街")+" · 拖一条线 / 点起点");
    }
  }else if(tool==="interchange"){
    radius=46;valid=canRoad(w.x,w.y);label="立交 · "+(r1Template==="over"?"高架跨线+2落地引道":("高架+"+(r1Template==="4"?"4":"2")+"匝道"))+" · R 旋转";rectShape=false;
  }else if(tool==="landuse"){
    radius=260;valid=isPrepared(w.x,w.y);label="用地 · "+(LAND_NAMES[landUse]||"住宅");
  }else if(tool==="zone"){
    let bh=null;
    if(blockModeOn()&&!zoneRectMode&&!zoneErase){const q=blockAtPoint(w.x,w.y);if(q)bh=q;}
    if(bh!==blockHover){blockHover=bh;requestPreview();}
    if(blockHover&&!zoneRectMode&&!zoneErase){
      const comp=blockComposition(blockHover);
      const area=(blockHover.areaM2/1e6).toFixed(2);
      radius=18;valid=comp.buildable>0;rectShape=false;
      const connTxt=blockHover.connected?"":"（未接路网）";
      if(zoneCommMode)label=comp.res>0?"点一下加小区":"先设住宅再加小区";
      else if(!blockHover.connected)label="未接路网 · 点击设区";
      else if(comp.designated)label="点击改设 / 加小区";
      else label="点击设住宅/商业/公园/复合体";
    }else{
      radius=zoneBrushRadius();const why=zoneErase?"":zoneGrowWhy(w.x,w.y);valid=zoneErase||zoneRectMode||(!why&&zoneCellOk(w.x,w.y));
      label=zoneRectMode?("画区 · 矩形 · "+(zoneErase?"清区":(ZONE_NAMES[zoneType]+" · "+ZONE_DENSITY_NAMES[zoneDensity-1]))+" · 拖拽成片（自动整地）"):("画区 · "+(zoneErase?"清区":(ZONE_NAMES[zoneType]+" · "+ZONE_DENSITY_NAMES[zoneDensity-1]))+(why?" · ⚠ "+why:(blockModeOn()?" · 拖拽自由画/点街区整块设":" · 可长楼")));
      if(zoneRectMode)rectShape=true;
    }
  }else if(tool==="amenity"){
    radius=22;rectShape=true;
    const pv=facilityPreviewAt(amenityType,w.x,w.y);amenityHover=pv;valid=pv.ok;
    label="设施 · "+(FAC_CN[amenityType]||"学校")+(pv.ok?(pv.snap?" · 会自动放到这里（偏移约 "+pv.off+"m）":" · 点一下放置（覆盖 "+facilityDef(amenityType).radius+"m）"):(" · "+(pv.why||"不能放")));
    requestPreview();
  }else if(tool==="metro"){
    radius=18;valid=true;const pn=metroPending.length;
    if(metroMode==="draw")label=pn?("地铁 · 画新线 · 已选 "+pn+" 点 · 双击/回车完成（Esc 取消）"):"地铁 · 画新线 · 点起点（靠近站点/线路自动吸附；拖拽=直线）";
    else if(metroMode==="extend")label=pn?("地铁 · 延长 "+metroLineName(metroSel)+" · 已选 "+pn+" 点 · 双击/回车完成"):("地铁 · 延长 "+metroLineName(metroSel)+" · 从端点续画");
    else if(metroMode==="add")label="地铁 · 加站 · 点选中线路附近（Esc 结束）";
    else if(metroMode==="del")label="地铁 · 删站 · 点站点（Esc 结束）";
    else{const hit=metroHitAt(e.clientX,e.clientY);valid=!!hit;label=hit?("地铁 · 点选 "+metroLineName(hit.line)+"（"+(hit.kind==="station"?"站点":"线路")+"）"):"地铁 · 点线路/站点选中（或右侧列表）";}
  }else if(tool==="naming"){
    radius=16;valid=true;label=namingPick?(namingPick.type==="metro"?"选点 · 吸附最近地铁线":"选点 · 挂牌位置"):"挂牌 · 在左侧面板操作";
    requestPreview();
  }else if(tool==="demolish"){
    radius=280;valid=true;label="拆除 · 280m";
  }
  const px=Math.max(10,radius*2*cam.scale);
  toolCursorEl.style.display="block";
  toolCursorEl.style.left=e.clientX+"px";
  toolCursorEl.style.top=e.clientY+"px";
  toolCursorEl.classList.toggle("ok",valid);
  toolCursorEl.classList.toggle("bad",!valid);
  toolCursorEl.classList.toggle("rect",rectShape);
  toolCursorEl.classList.toggle("block",tool==="zone"&&!!blockHover&&!zoneRectMode&&!zoneErase);
  const ring=toolCursorEl.querySelector(".ring");
  if(ring){ring.style.width=px+"px";ring.style.height=px+"px";}
  const labEl=toolCursorEl.querySelector(".lab");
  if(labEl)labEl.textContent=label; // 快速切工具/重绘时 DOM 可能已换：不要对空节点写 textContent
  if(tool==="zone"){if(blockHover&&!zoneRectMode&&!zoneErase)clearBuildHover();else updateBuildHover(e);}else clearBuildHover();
  cv.classList.add("cursor-none");
}
cv.addEventListener("pointerleave",()=>{hidePrepBrush();clearBuildHover();try{advProbeHide();}catch(e){}if(tool==="amenity"){amenityHover=null;requestPreview();}if(tool==="interchange"){r1Hover=null;requestPreview();}if(tool==="metro"){metroHover=null;metroSnap=null;if(metroMode==="draw"||metroMode==="extend")path=[];requestPreview();}});
cv.addEventListener("pointerenter",e=>updateToolCursor(e));
cv.addEventListener("pointermove",e=>updateToolCursor(e));
// v223（审查 Q9/Q10）：pointercancel / blur 统一清理绘制状态并收口 UGB 快照；不留下 drawing/prepBox/roadRaw/latch。
function cancelActivePointer(){
  blockPress=null;
  drawing=false;path=[];zoneRectDrag=null;
  roadRaw=[];roadDown=null;roadClick=null;roadLatch=null;roadOverlapLatch=false;pendingRoadInserts=[];
  prepBox=null;prepBoxLast=null;
  metroDrag=null;metroSnap=null;
  endPan();
  try{ugbEndOp();}catch(e){}
  try{commitEdit(toolLabel());}catch(e){}
  requestPreview();requestRender();
}
cv.addEventListener("pointercancel",cancelActivePointer);
addEventListener("blur",cancelActivePointer);
// v203：滚轮/⤢ 缩放先用上一帧快照做“缩放预览”，停手 ~140ms 再全量重绘——
// 避免 5km→200km 连续滚轮时每一档都重新生成几十~上千张地形瓦片导致卡顿。
let zoomSnap=null,zoomSnapCam=null,zoomSnapTimer=0;
function captureZoomSnap(){try{const c=document.createElement("canvas");c.width=cv.width;c.height=cv.height;c.getContext("2d").drawImage(cv,0,0);return c;}catch(e){return null;}}
function drawZoomSnap(snap,from,to){
  if(!snap)return;
  const dpr=DPR,f=to.scale/from.scale;
  const tx=(from.x-to.x)*to.scale+W/2-f*W/2,ty=(from.y-to.y)*to.scale+H/2-f*H/2;
  ctx.save();ctx.setTransform(1,0,0,1,0,0);ctx.fillStyle=MODERN?"#f3efe4":"#fbf7ea";ctx.fillRect(0,0,cv.width,cv.height);
  ctx.setTransform(f,0,0,f,tx*dpr,ty*dpr);ctx.drawImage(snap,0,0);ctx.restore();
}
function previewZoomTo(nx,ny,ns,delay=140){
  if(roadBubble||prepBubble||amenityBubble||blockBubble)closeCtxBubbles();
  if(!zoomSnap){zoomSnap=captureZoomSnap();zoomSnapCam={x:cam.x,y:cam.y,scale:cam.scale};}
  cam.x=nx;cam.y=ny;cam.scale=ns;clampCamera();
  drawZoomSnap(zoomSnap,zoomSnapCam,{x:cam.x,y:cam.y,scale:cam.scale});
  updateZoomUI();
  clearTimeout(zoomSnapTimer);zoomSnapTimer=setTimeout(()=>{zoomSnap=null;zoomSnapCam=null;requestRender();},delay);
}
cv.addEventListener("wheel",e=>{
  e.preventDefault();closeCtxBubbles();
  // v210：按滚动量连续缩放（触控板小幅滚动不再一格一格跳）；越远跳得越大（少滚几下），越近越细
  const unit=e.deltaMode===1?33:e.deltaMode===2?300:1;
  const dy=e.deltaY*unit;
  if(!dy)return;
  const dir=dy<0?1:-1; // 上滚=放大；下滚=缩小
  const vw=W/cam.scale;
  const boost=vw>40000?2.2:vw>12000?1.6:1;
  const size=Math.min(300,Math.abs(dy));
  const f=Math.pow(1.20,(size/100)*boost);
  const ns=Math.max(minScale,Math.min(.9,cam.scale*(dir>0?f:1/f)));
  // 到限位时给一句人话（1.6s 内只提示一次），别让玩家以为滚轮坏了
  if(Math.abs(ns-cam.scale)<1e-9){
    const now=performance.now();
    if(now-lastZoomLimitToast>1600){
      lastZoomLimitToast=now;
      if(dir<0)toast("已看全 200km 世界 · 点「江汇 · 5km 起步城」或「回城」返回");
      else toast("已到最近街区视野 · 滚轮缩小可看更大范围");
    }
    return;
  }
  // 以鼠标为锚：先算新 cam；s2w 依赖 cam，故按公式直接推
  const relX=(e.clientX-W/2)/W,relY=(e.clientY-H/2)/H; // 屏幕归一化偏移（W/H 与 canvas 全屏一致）
  const wx=cam.x+relX*W/cam.scale,wy=cam.y+relY*H/cam.scale;
  const nx=wx-relX*W/ns,ny=wy-relY*H/ns;
  previewZoomTo(nx,ny,ns,140);
},{passive:false});
const roadBar=document.getElementById("roadBar");
const prepBar=document.getElementById("prepBar");
const zoneBar=document.getElementById("zoneBar");
function syncToolUI(){
  closeCtxBubbles();
  if(tool!=="zone")zoneCommMode=false;
  if(tool!=="prepare")prepBox=null;
  if(tool!=="road"){roadClick=null;roadDown=null;roadSuppressClickUntil=0;}
  cv.style.cursor=tool==="cursor"?"grab":"";
  document.querySelectorAll(".tool").forEach(x=>x.classList.toggle("on",x.dataset.tool===tool));
  roadBar.classList.toggle("on",tool==="road");
  prepBar.classList.toggle("on",tool==="prepare");
  if(zoneBar)zoneBar.classList.toggle("on",tool==="zone");
  {const zt=document.querySelector('.tool[data-tool="zone"]');if(zt)zt.textContent=blockModeOn()?"设区":"画区";
   const zl=document.querySelector('#zoneBar .prep-lab');if(zl)zl.textContent=blockModeOn()?"设区":"画区";
   }
  {const zc=document.getElementById("zoneComm");if(zc){zc.style.display=(buildingGen>=4&&tool==="zone"&&zoneType==="res")?"":"none";zc.classList.toggle("on",zoneCommMode&&zoneType==="res");}}
  const r1b=document.getElementById("interchangeBar");if(r1b)r1b.classList.toggle("on",tool==="interchange");
  const tip=document.getElementById("tip");
  if(tip)tip.textContent=tool==="cursor"?"拖拽平移 · 滚轮缩放 · 双击放大 · 0 回城 · 选择工具编辑":tool==="road"?"道路：拖一条线 / 点起点→点终点；点已有路=弹气泡升级或接路":tool==="prepare"?"整地：悬停=点一下会落的 "+PREP_CLICK_SIZE+"m 标准块；拖框=跟着手画、松手自动对齐/修边成块并弹「画成住宅/商业/公园」气泡；点已有空块也能弹":tool==="zone"?(blockModeOn()?"设区：点街区=整块自动整地并设住宅/商业/公园/复合体；拖拽/矩形=自由补边；点「小区」再点住宅街区=加小区":"画区：按住拖拽画一片（自动整地；临路≤150m）；或点「矩形」拖一片；点已整好的空块弹气泡"):tool==="metro"?"地铁：点起点→拐点→双击/回车完成；靠近站点/线路自动吸附；面板管理 · Esc 取消":tool==="naming"?"挂牌/命名：在左侧面板操作 · 选点后点击地图 · 左键拖拽平移 · Esc 关闭":"右键/中键拖拽平移 · 滚轮缩放 · 左键绘制 · Ctrl+Z 撤销 · Esc 浏览";
  document.querySelectorAll("#prepBar [data-prep]").forEach(x=>x.classList.toggle("on",+x.dataset.prep===prepSize));
  if(tool==="cursor"){hideToolCursor();if(!HOVER_HINT)clearBuildHover();}
  if(tool!=="zone")clearBuildHover();
  try{syncMetroUI();}catch(e){}
  requestRender();
}
// v223（审查 Q18）：点选工具/区栏/图层等按钮后归还焦点给地图，避免按钮焦点吞掉 T/L/数字等地图快捷键；
// 键盘 Tab 聚焦按钮时仍由 keydown 早退保护（不会误触地图快捷键）。
addEventListener("click",e=>{
  const b=e.target&&e.target.closest&&e.target.closest("button");
  if(!b)return;
  if(b.matches(".tool,[data-zone],[data-level],[data-prep],[data-layer],.use,#bldgToggle,#undoBtn,#redoBtn")){
    setTimeout(()=>{try{if(document.activeElement===b)b.blur();}catch(_){}} ,0);
  }
},true);
document.querySelectorAll(".tool").forEach(b=>b.onclick=()=>{
  const nt=b.dataset.tool;
  if(nt==="naming"){
    // 挂牌：打开/收起命名面板（不改变其他工具行为；再次点击=收起）
    if(namingOpen){namingClosePanel();}
    else{tool="naming";namingOpenPanel();}
    syncToolUI();
    return;
  }
  tool=nt;
  if(namingOpen)namingClosePanel(true); // 切到其他工具时收起命名面板（保留刚选的工具）
  syncToolUI();
});
function zoneInfoText(){
  const el=document.getElementById("zoneInfo");
  const solo=zoneCommMode&&zoneType==="res";
  if(el)el.textContent=(zoneErase?"清区":(ZONE_NAMES[zoneType]+" · "+(solo?"小区 · ":"")+ZONE_DENSITY_NAMES[zoneDensity-1]))+" · "+(zoneRectMode?"矩形（自动整地）":(Math.round(zoneBrushRadius())+" m"));
  const rb=document.getElementById("zoneRect");if(rb)rb.classList.toggle("on",zoneRectMode);
  const zc=document.getElementById("zoneComm");if(zc){zc.style.display=(buildingGen>=4&&zoneType==="res")?"":"none";zc.classList.toggle("on",solo);}
}
function setZoneDensity(d){
  zoneDensity=Math.max(1,Math.min(3,+d||2));
  document.querySelectorAll("#zoneBar [data-zdens]").forEach(x=>x.classList.toggle("on",+x.dataset.zdens===zoneDensity));
  zoneInfoText();toast("区密度："+ZONE_DENSITY_NAMES[zoneDensity-1]);requestRender();
}
document.querySelectorAll("#zoneBar [data-zone]").forEach(b=>b.onclick=()=>{
  zoneType=b.dataset.zone||"res";
  if(zoneType!=="res")zoneCommMode=false;
  document.querySelectorAll("#zoneBar [data-zone]").forEach(x=>x.classList.toggle("on",x===b));
  zoneInfoText();toast("画区："+ZONE_NAMES[zoneType]+(zoneType==="res"&&buildingGen>=4?"（在大住宅区里用「小区」可单独画小小区）":""));requestRender();
});
const zoneCommBtn=document.getElementById("zoneComm");
if(zoneCommBtn)zoneCommBtn.onclick=()=>{
  if(buildingGen<4){toast("小区模式只在新档（新建城市）开放");return;}
  zoneCommMode=!zoneCommMode;
  if(zoneCommMode){zoneType="res";document.querySelectorAll("#zoneBar [data-zone]").forEach(x=>x.classList.toggle("on",x.dataset.zone==="res"));}
  zoneInfoText();toast(zoneCommMode?"小区模式：在大住宅区里拖一个小矩形 → 单独成小区（不并入大区；低/中/高=洋房/小高层/高层）":"小区模式：关");requestRender();
};
document.querySelectorAll("#zoneBar [data-zdens]").forEach(b=>b.onclick=()=>setZoneDensity(b.dataset.zdens));
function setZoneBrush(n){
  const v=Number(n);zoneBrushSize=Math.max(0,Math.min(3,Number.isFinite(v)?v:1));
  document.querySelectorAll("#zoneBar [data-zbrush]").forEach(x=>x.classList.toggle("on",+x.dataset.zbrush===zoneBrushSize));
  zoneInfoText();
  toast("画区笔刷："+["小","中","大","自动"][zoneBrushSize]+" · "+Math.round(zoneBrushRadius())+"m");
  requestRender();
}
document.querySelectorAll("#zoneBar [data-zbrush]").forEach(b=>b.onclick=()=>setZoneBrush(b.dataset.zbrush));
const zoneEraseBtn=document.getElementById("zoneErase");
if(zoneEraseBtn)zoneEraseBtn.onclick=()=>{
  zoneErase=!zoneErase;
  zoneEraseBtn.classList.toggle("on",zoneErase);
  zoneInfoText();toast(zoneErase?"清区：拖拽擦掉区格（可撤销）":"画区：拖拽画区");requestRender();
};
const zoneGridBtn=document.getElementById("zoneGrid");
if(zoneGridBtn)zoneGridBtn.onclick=()=>{
  snapGrid=!snapGrid;zoneGridBtn.classList.toggle("on",snapGrid);
  const gb=document.getElementById("gridToggle");if(gb)gb.classList.toggle("on",snapGrid);
  toast(snapGrid?"构图网格：开":"构图网格：关");requestRender();
};
// P0-3：矩形/成片画区开关（保留笔刷；按钮在画区栏）
const zoneRectBtn=document.getElementById("zoneRect");
if(zoneRectBtn)zoneRectBtn.onclick=()=>{
  zoneRectMode=!zoneRectMode;zoneInfoText();
  toast(zoneRectMode?"矩形画区：拖一个矩形，自动整地+画区（临路≤150m / UGB ≤120m / 预算 7.8km²；超出剪裁并提示）":"画区：恢复圆形笔刷");
  requestPreview();
};
// P1-1：范围开关——城市范围（UGB）/已整地/临路 150m 可建带；默认关，不遮图（?ugb=1 等价）
const rangeBtn=document.getElementById("rangeToggle");
function syncRangeUI(){
  if(!rangeBtn)return;
  rangeBtn.classList.toggle("on",rangeOn);
  rangeBtn.style.background=rangeOn?"#172018":"";
  rangeBtn.style.color=rangeOn?"#fff":"";
  rangeBtn.setAttribute("aria-pressed",rangeOn?"true":"false");
}
if(rangeBtn)rangeBtn.onclick=()=>{
  rangeOn=!rangeOn;syncRangeUI();
  toast(rangeOn?"范围：显示城市范围（UGB）+ 已整地 + 临路 150m 可建带":"范围：关（不遮图）");
  requestRender();
};
syncRangeUI();
window.__bcityRange={enabled:()=>rangeOn,set(v){rangeOn=!!v;syncRangeUI();requestRender();return rangeOn;},toggle(){rangeOn=!rangeOn;syncRangeUI();requestRender();return rangeOn;}};
zoneBar.classList.toggle("on",tool==="zone");
document.querySelectorAll("#zoneBar [data-zbrush]").forEach(x=>x.classList.toggle("on",+x.dataset.zbrush===zoneBrushSize));
if(zoneGridBtn)zoneGridBtn.classList.toggle("on",snapGrid);
zoneInfoText();
document.querySelectorAll("#prepBar [data-prep]").forEach(b=>b.onclick=()=>{
  prepSize=+b.dataset.prep;
  document.querySelectorAll("#prepBar [data-prep]").forEach(x=>x.classList.toggle("on",x===b));
  toast(prepSize===3?"整地：拖一个框（或点一下="+PREP_CLICK_SIZE+"m 标准块）→ 自动对齐/修边/成块":"整地笔刷："+["小","中","大","框选"][prepSize]+" · "+Math.round(prepRadiusWorld())+"m");
  requestRender();
});
prepBar.classList.toggle("on",tool==="prepare");
document.querySelectorAll("#prepBar [data-prep]").forEach(x=>x.classList.toggle("on",+x.dataset.prep===prepSize));
syncToolUI();
document.querySelectorAll("#roadBar [data-level]").forEach(b=>b.onclick=()=>{
  roadLevel=b.dataset.level;
  document.querySelectorAll("#roadBar [data-level]").forEach(x=>x.classList.toggle("on",x===b));
  toast("道路："+ROAD_NAME[roadLevel]);
});
document.querySelectorAll("#interchangeBar [data-r1t]").forEach(b=>b.onclick=()=>{
  r1Template=b.dataset.r1t;
  document.querySelectorAll("#interchangeBar [data-r1t]").forEach(x=>x.classList.toggle("on",x===b));
  toast(r1Template==="over"?"立交模板：高架跨线+2 落地引道（v200 已接入路网；仅通行/景观层）":"立交模板：高架+"+(r1Template==="4"?4:2)+"匝道（仅通行/景观层，不计算立交收益）");
  requestPreview();
});
const r1RotBtn=document.getElementById("r1RotBtn");
if(r1RotBtn)r1RotBtn.onclick=()=>{r1Rot=(r1Rot+90)%360;r1RotBtn.textContent="旋转 "+r1Rot+"°（R）";toast("立交旋转："+r1Rot+"°");requestPreview();};
const gridBtn=document.getElementById("gridToggle");
if(gridBtn)gridBtn.onclick=()=>{snapGrid=!snapGrid;gridBtn.classList.toggle("on",snapGrid);requestRender();};
const roadSnapBtn=document.getElementById("roadSnap");
if(roadSnapBtn){
  roadSnapBtn.classList.toggle("on",roadSnap);
  roadSnapBtn.onclick=()=>{roadSnap=!roadSnap;roadSnapBtn.classList.toggle("on",roadSnap);toast(roadSnap?"道路吸附：控制点对齐 60m 网格（不必开网格显示）":"道路自由曲线：控制点不吸附");};
}
addEventListener("keydown",e=>{
  const kt=e.target;
  const typing=kt&&(kt.tagName==="INPUT"||kt.tagName==="TEXTAREA"||kt.tagName==="SELECT"||kt.tagName==="BUTTON"||kt.isContentEditable);
  if(typing){
    // v223（审查 Q18）：输入框/按钮聚焦时不触发地图快捷键（t/T/1-4/空格/撤销等）；命名面板内的 Esc 由面板自身处理
    return;
  }
  if(namingPick&&e.key==="Escape"){e.preventDefault();namingCancelPick();return;}
  if(!typing&&e.key===" "){
    e.preventDefault();
    timeToggle();
    return;
  }
  if((e.ctrlKey||e.metaKey)&&!e.altKey){
    const tg=e.target;
    if(tg&&(tg.tagName==="INPUT"||tg.tagName==="TEXTAREA"))return;
    const k=(e.key||"").toLowerCase();
    if(k==="z"){e.preventDefault();if(e.shiftKey)redo();else undo();return;}
    if(k==="y"){e.preventDefault();redo();return;}
  }
  if((e.key==="t"||e.key==="T")&&!e.ctrlKey&&!e.metaKey&&!e.altKey){e.preventDefault();cycleTerrainLayer();return;}
  if(!e.ctrlKey&&!e.metaKey&&!e.altKey){
    const f=e.target,fld=f&&(f.tagName==="INPUT"||f.tagName==="TEXTAREA"||f.tagName==="SELECT"||f.isContentEditable);
    if(!fld){
      if(e.key==="+"||e.key==="="){e.preventDefault();zoomBy(1.25);return;}
      if(e.key==="-"||e.key==="_"){e.preventDefault();zoomBy(.8);return;}
      if(e.key==="0"||e.key==="Home"){e.preventDefault();resetView();return;}
    }
  }
  if((e.key==="r"||e.key==="R")&&tool==="interchange"){e.preventDefault();r1Rot=(r1Rot+90)%360;const rb=document.getElementById("r1RotBtn");if(rb)rb.textContent="旋转 "+r1Rot+"°（R）";toast("立交旋转："+r1Rot+"°");requestPreview();return;}
  if((e.key==="v"||e.key==="V")&&!e.ctrlKey&&!e.metaKey&&!e.altKey){
    const f=e.target;
    const field=f&&(f.tagName==="INPUT"||f.tagName==="TEXTAREA"||f.tagName==="SELECT"||f.isContentEditable);
    if(!field){
      e.preventDefault();
      const cb=document.querySelector('.tool[data-tool="cursor"]');
      if(cb)cb.click();
      toast("浏览：拖拽平移 · 滚轮缩放 · 双击放大 · 0 回城");
      return;
    }
  }
  if(e.key==="Escape"){
    if(advOpen){advClosePanel();return;}
    if(tool==="metro"&&metroEsc())return;
    if(roadBubble||prepBubble||amenityBubble||blockBubble){closeCtxBubbles();requestPreview();requestRender();return;}
    if(tool==="road"&&roadClick){roadClick=null;roadRaw=[];roadDown=null;roadLatch=null;roadOverlapLatch=false;pendingRoadInserts=[];drawing=false;path=[];requestPreview();requestRender();toast("已取消修路");showReason("道路","已取消待定起点");refreshToolCursor();return;}
    roadLatch=null;roadOverlapLatch=false;pendingRoadInserts=[];roadRaw=[];roadDown=null;roadClick=null;drawing=false;path=[];zoneRectDrag=null;
    if(tool==="prepare"&&prepBox){prepBox=null;drawing=false;ugbEndOp();requestRender();toast("已取消整地 · 留在整地工具");return;}
    if(tool==="cursor"&&report&&!report.classList.contains("collapsed")){reportSetOpen(false);return;}
    if(tool!=="cursor"){
      const cb=document.querySelector('.tool[data-tool="cursor"]');
      if(cb)cb.click();
      toast("浏览：拖拽平移 · 滚轮缩放 · 双击放大 · 0 回城");
    }
    return;
  }
  if(e.key==="Enter"){if(tool==="metro"&&(metroMode==="draw"||metroMode==="extend")){e.preventDefault();metroFinish();return;}return;}
  if(prepSize===3&&(e.key===","||e.key===".")){
    e.preventDefault();
    prepAngle=normAng(prepAngle+(e.key==="."?5:-5)*Math.PI/180);
    toast("整地角度："+Math.round(prepAngle*180/Math.PI)+"°");
    requestRender();return;
  }
  if((e.key==="l"||e.key==="L")&&!e.ctrlKey&&!e.metaKey&&!e.altKey){
    e.preventDefault();
    setDataLayer(dataLayer===""?"landvalue":dataLayer==="landvalue"?"population":dataLayer==="population"?"traffic":"");
    toast("图层："+(dataLayer==="landvalue"?"地价":dataLayer==="population"?"人口":dataLayer==="traffic"?"交通拥堵":"关"));
    return;
  }
  if((e.key==="z"||e.key==="Z")&&!e.ctrlKey&&!e.metaKey&&!e.altKey){
    const zb=document.querySelector('.tool[data-tool="zone"]');
    if(zb){zb.click();toast("画区：拖拽画区 · 低/中/高密度 · 清区擦除");}
    return;
  }
  if(tool==="zone"&&(e.key==="1"||e.key==="2"||e.key==="3")){e.preventDefault();setZoneDensity(+e.key);return;}
  if(e.key==="["||e.key==="]"){
    e.preventDefault();
    prepSize=Math.max(0,Math.min(3,prepSize+(e.key==="]"?1:-1)));
    document.querySelectorAll("#prepBar [data-prep]").forEach(x=>x.classList.toggle("on",+x.dataset.prep===prepSize));
    toast(prepSize===3?"整地：拖一个框（或点一下="+PREP_CLICK_SIZE+"m 标准块）→ 自动对齐/修边/成块":"整地笔刷："+["小","中","大","框选"][prepSize]+" · "+Math.round(prepRadiusWorld())+"m");
    requestRender();return;
  }
  if(tool!=="road")return; // v223（审查 Q18）：数字键只在道路工具下改路型，整地/设施/拆除时不再误弹「道路」toast
  const m={"1":"express","2":"avenue","3":"street","4":"lane"};
  if(!m[e.key])return;
  roadLevel=m[e.key];
  document.querySelectorAll("#roadBar [data-level]").forEach(x=>x.classList.toggle("on",x.dataset.level===roadLevel));
  toast("道路："+ROAD_NAME[roadLevel]);
});
document.querySelectorAll(".use").forEach(b=>b.onclick=()=>{
  if(b.dataset.use){landUse=b.dataset.use;tool="landuse";}
  if(b.dataset.amenity){amenityType=b.dataset.amenity;tool="amenity";}
  document.querySelectorAll(".use").forEach(x=>x.classList.toggle("on",x===b));
  syncToolUI();
});
document.querySelectorAll("#layerBar [data-layer]").forEach(b=>b.onclick=()=>setDataLayer(b.dataset.layer||""));
window.__bcityDataUI={
  layer:()=>dataLayer,setLayer:setDataLayer,
  source:()=>simState?simState.source:"estimate",
  summary:()=>simState?simState.summary:null,
  snap:()=>simState?simState.snapshot:null,
  bin:lvBin,tier:popTier,colors:LV_COLORS.slice(),bands:LV_BANDS.slice(),
};
const undoBtn=document.getElementById("undoBtn"),redoBtn=document.getElementById("redoBtn");
if(undoBtn)undoBtn.onclick=()=>undo();
if(redoBtn)redoBtn.onclick=()=>redo();
syncUndoUI();
{
  const el=document.getElementById("tutorial");
  if(el){
    const _skip=document.getElementById("tutSkip"),_next=document.getElementById("tutNext");
    if(_skip)_skip.onclick=()=>tutorialHide(true);
    if(_next)_next.onclick=()=>tutorialNext();
  }
}
window.__bcityUndo={undo,redo,clear:clearUndo,size:()=>undoStack.length,redoSize:()=>redoStack.length,labels:()=>undoStack.map(e=>e.label)};
const backBtnEl=document.getElementById("back");
if(backBtnEl)backBtnEl.onclick=()=>location.href="saves.html?preset="+encodeURIComponent(preset)+(qs.has("single")?"&single=1":"")+(qs.has("hi")?"&hi=1":"");
{const _st=document.getElementById("slotTag");if(_st)_st.textContent="存档 0"+slot;}
// E9 起步 2km 上手提示：只做引导，不设任务/胜负/评分
const TUT_KEY="bcity-tutorial-done";
function tutKey(){return blockModeOn()?"bcity-tutorial-block-done":TUT_KEY;} // v222：新街区流程单独记一次（旧教程完成过也会看到新的 5 步）
const TUT_STEPS=[
  {title:"先看地图",text:"点「光标」：左拖平移、滚轮缩放、双击放大；滚轮连续缩放（越远跳得越大）。任何工具下按住右键拖动都能平移（不用切回光标）。右下按钮「全图」=看全 200km 世界，「回城」=回到城市；200km 总览时点「江汇 · 5km 起步城」标记、按 0 或点「全图（城市）」也能回城。先看地形和水系，不会修改任何东西；「范围」可看城市范围/已整地/临路 150m 可建带（默认关）。",btn:"看过了",tool:"cursor"},
  {title:"先整地",text:"点「整地」：在浅色平地拖一个矩形框（或直接点一下 = 240m 标准地块）→ 松手自动对齐道路/网格、自动避开陡坡水域、自动修边成块；小/中/大笔刷可补边。整地预算 7.8km²（栏上实时显示已整/余量，超了会自动缩并提示）；整好后会弹出「画成住宅/商业/公园」气泡，点一下直接画区（不用切工具）；点已有空地块也能再弹；空整地块可在「拆除」里点一下单块移除（有内容的地块会先警告、再点一次才清 280m）。太陡/水域/超范围会在左上角提示原因。",btn:"整好了",tool:"prepare"},
  {title:"画路接入",text:"点「道路」：拖一条线，或点起点再点终点（双击起点/终点也顺手；Esc 或稍后再点起点取消）——自动拉直/对齐/接路/圆角；点已有路会弹小气泡：可直接升级（更宽）或从这里接路，不用先选路型。从起步点附近起笔，接到已连通路或桥头才算连通；主干道至少一端要接入路口/桥头。跨河先修桥，桥头/桥面端点也算已连通道路，之后可在桥头 ≤120m 开新片区（飞地）。",btn:"路画好了",tool:"road"},
  {title:"画区",text:"整好地后，气泡里点「住宅区/商业区/公园区」就直接画区（不用切工具）；也可点「画区」沿路拖拽，或点画区栏「矩形」拖一片自动整地+画区并可一次撤销。需临路 ≤150m、在 UGB 或桥头 ≤120m 新片内；水面/超范围/预算满会剪裁并提示。",btn:"画好了",tool:"zone"},
  {title:"时间与报告",text:"顶部可播放/倍速；播放后新楼会长出来（时间旁「新楼 +N」），人口/就业随入住率上涨。放下学校/医院时会显示覆盖圈，点它可看覆盖/容量；报告里「用地容量 / 入住率 / 服务需求」与「栋容量」分开看口径。",btn:"下一步",tool:null},
  {title:"画一片住宅区",text:"在整好的地块上点气泡里的「住宅区」，或点「画区」沿路拖一笔；然后按空格播放（或点 ▶），看新楼慢慢长出来、人口上涨。左下角「起步清单」会自动打勾并提示下一步；可跳过。",btn:"开始画",tool:"zone"}
];
let tutStep=0,tutActive=false;
const TUT_STEPS_BLOCK=[
  {title:"先看地图",text:"左拖平移、滚轮缩放、双击放大；任何工具下按住右键拖也能平移；右下「回城」回到城市。先看地形和水系，不会改任何东西。",btn:"看过了",tool:"cursor"},
  {title:"修路围成街区",text:"点「道路」，从起步点附近起笔，沿着一个圈拖 4 条路（或点起点→点终点）；端点靠近会自动接上，小缺口也会自动补。四条路围起来，中间就是一块「街区」。",btn:"路修好了",tool:"road"},
  {title:"点街区设区",text:"点「设区」，再点街区里面：整块高亮 → 弹气泡 → 选住宅/商业/公园/复合体。整块自动整地、自动设区，不用一格格涂；想自己画也可以拖框/画笔补边。",btn:"知道了",tool:"zone"},
  {title:"加小区 / 复合体",text:"住宅街区会自动成小区（有名字和风格）；点街区还能「＋加小区」，或把空街区设成「复合体」= 小区 + 沿街商业 + 小公园。设好后自动播放，楼很快长出来；空格可暂停。",btn:"开始建",tool:"zone"},
  {title:"看城市目标",text:"左上「城市目标」会显示下一级要什么（聚落→村镇→小城→城市→大都市），完成就升级；不扣分、不失败。照着做或想怎么画就怎么画。",btn:"开始画",tool:null}
];
function tutSteps(){return blockModeOn()?TUT_STEPS_BLOCK:TUT_STEPS;}
const tutEl=()=>document.getElementById("tutorial");
function tutorialSelectTool(st){
  if(!st.tool)return;
  const b=document.querySelector('.tool[data-tool="'+st.tool+'"]');
  if(b)b.click();
  if(st.tool==="prepare"){
    const auto=document.querySelector('#prepBar [data-prep="3"]');
    if(auto)auto.click();
  }
}
function tutorialRender(){
  const el=tutEl();if(!el)return;
  const steps=tutSteps();
  const st=steps[tutStep]||steps[0];
  // 快速切工具/教程被关闭时节点可能已不在：逐项判空，避免 pageerror
  const _set=(id,v)=>{const n=document.getElementById(id);if(n)n.textContent=v;};
  _set("tutTitle",st.title);
  _set("tutText",st.text);
  _set("tutStep",(tutStep+1)+" / "+steps.length);
  _set("tutNext",st.btn);
  if(tutStep>0)tutorialSelectTool(st);
}
function tutorialShow(force){
  const el=tutEl();if(!el)return;
  let seen=false;try{seen=localStorage.getItem(tutKey())==="1";}catch(e){}
  const empty=!prep.length&&!roads.length&&!land.size&&!amenities.length;
  if(!force&&(seen||!empty)){el.style.display="none";return;}
  tutActive=true;tutStep=0;el.style.display="block";el.classList.remove("hide");tutorialRender();
  try{if(typeof renderGuide==="function")renderGuide(true);}catch(e){}
}
function tutorialHide(done){
  tutActive=false;const el=tutEl();if(!el)return;
  el.classList.add("hide");setTimeout(()=>{el.style.display="none";},200);
  if(done){try{localStorage.setItem(tutKey(),"1");}catch(e){}}
  try{if(typeof renderGuide==="function")renderGuide(true);}catch(e){}
}
function tutorialNext(){
  if(!tutActive)return;
  const steps=tutSteps();
  if(tutStep>=steps.length-1){tutorialHide(true);toast(blockModeOn()?"上手完成：点街区设区、加小区/复合体；按自己的节奏画":"上手完成；按自己的节奏画");return;}
  tutStep++;tutorialRender();
}

// ===== v212：普通玩家层 · 起步清单 / 下一步（全部从世界状态派生，不写存档） =====
const GUIDE_MIN_KEY="bcity-guide-min";
let guideInited=false,guideMin=false,guideWasComplete=null,guideCelebrated=false,guideSig="",guideTierKey="",guideTierRank=0,guideTierName="",guideTierHistory=[],guideCollapseTimer=0;
function guideCelebKey(){return "bcity-starter-celebrated-"+preset+"-"+slot;}
function guideReadMin(){try{const v=localStorage.getItem(GUIDE_MIN_KEY);return v===null?null:v==="1";}catch(e){return null;}}
function guideWriteMin(v){try{localStorage.setItem(GUIDE_MIN_KEY,v?"1":"0");}catch(e){}}
function guideReadCeleb(){try{return localStorage.getItem(guideCelebKey())==="1";}catch(e){return false;}}
function guideWriteCeleb(){try{localStorage.setItem(guideCelebKey(),"1");}catch(e){}}
function noteTier(tier){
  if(!guideInited||!tier)return;
  const key=preset+"|"+slot,rank={"空地":0,"聚落":1,"村镇":2,"小城":3,"城市":4,"大都市":5}[tier.name]||0;
  if(guideTierKey!==key){guideTierKey=key;guideTierRank=rank;guideTierName=tier.name;return;}
  if(rank>guideTierRank){
    guideTierRank=rank;guideTierName=tier.name;
    const tick=Number(time.tick)||0,yr=Math.floor(tick/12)+1;
    guideTierHistory.push({name:tier.name,tick,year:yr});
    if(!tutActive)toast("城市成长为「"+tier.name+"」· 第 "+yr+" 年");
  }else if(rank<guideTierRank){guideTierRank=rank;guideTierName=tier.name;}
}
function guideStats(){
  let res=0,com=0,park=0;
  for(const v of land.values()){const t=v.zoneType||v.use||v.type;if(t==="res")res++;else if(t==="com")com++;else if(t==="park")park++;}
  let school=0,hospital=0;for(const a of amenities){if(a.type==="school")school++;else if(a.type==="hospital")hospital++;}
  let roadConn=false;try{const g=getRoadGraph();roadConn=g.segments.some(x=>x.connected);}catch(e){}
  let blocks=0,desBlocks=0,mixedBlocks=0,commCount=0,bldCount=0;
  if(blockModeOn()){
    try{const bm=blockMap();blocks=bm.blocks.length;for(const b of bm.blocks){const c=blockComposition(b);if(c.designated)desBlocks++;if(c.mix>0)mixedBlocks++;}}catch(e){}
    try{commCount=resCommunityList().length;}catch(e){}
    try{bldCount=getBuildings().length;}catch(e){}
  }
  return{res,com,park,school,hospital,roadConn,prep:prep.length,tick:Math.max(Number(time.tick)||0,Number(growthState&&growthState.tick)||0),metro:metro.length,blocks,desBlocks,mixedBlocks,commCount,bldCount};
}
const TIER_LADDER=[["empty","空地"],["village","聚落"],["town","村镇"],["small","小城"],["city","城市"],["big","大都市"]];
function tierLadderHTML(info){
  return `<div class="g-tier">`+TIER_LADDER.map(([k,n],i)=>`${i?"<i>›</i>":""}<span class="${k===info.curKey?"cur":(i<info.tierIdx?"done":"")}">${n}</span>`).join("")+`</div>`;
}
function tierGoalInfo(){
  let res=0,com=0,park=0;for(const v of land.values()){const t=v.zoneType||v.use||v.type;if(t==="res")res++;else if(t==="com")com++;else if(t==="park")park++;}
  let school=0,hospital=0;for(const a of amenities){if(a.type==="school")school++;else if(a.type==="hospital")hospital++;}
  const rs=roadStats(),ms=metroStats();
  const st={prepKm2:prepAreaKm2(),roadKm:rs.km,levels:rs.levels,regional:rs.regional,resKm2:res*0.0144,comKm2:com*0.0144,parkKm2:park*0.0144,schools:school,hospitals:hospital,metroLines:ms.lines,metroKm:ms.km,centers:comClusters()};
  const cur=cityTier(st);
  let idx=TIER_LADDER.findIndex(([k])=>TIERS[k].name===cur.name);if(idx<0)idx=0;
  const next=idx+1<TIER_LADDER.length?TIER_LADDER[idx+1]:null;
  const major=st.levels.has("express")||st.levels.has("avenue");
  const svc=(st.schools>0?1:0)+(st.hospitals>0?1:0)+(st.parkKm2>0?1:0);
  const metroNet=st.metroLines>=2||st.metroKm>=TIER_METRO_NET_KM;
  let reqs=[];
  const nk=next?next[0]:"big";
  if(next&&nk==="village")reqs=[
    {done:st.roadKm>0,label:"修一条路（接入起步点）",prog:"",act:"road",btn:"去修路"},
    {done:st.resKm2>0,label:"围出并设一块住宅区",prog:"",act:"block-res",btn:"设住宅"}
  ];
  else if(next&&nk==="town")reqs=[
    {done:st.resKm2>0,label:"住宅区",prog:"",act:"block-res",btn:"设住宅"},
    {done:st.comKm2>0,label:"商业区",prog:"",act:"block-com",btn:"设商业"},
    {done:(st.schools>0||st.parkKm2>0),label:"学校或公园",prog:"",act:"serve",btn:"去配"}
  ];
  else if(next&&nk==="small")reqs=[
    {done:st.levels.size>=2,label:"两种道路等级（如主街+大道）",prog:st.levels.size+"/2 种",act:"avenue",btn:"修/升大道"},
    {done:st.comKm2>=TIER_COM_AREA-1e-9,label:"商业片区",prog:st.comKm2.toFixed(2)+"/"+TIER_COM_AREA.toFixed(2)+" km²",act:"block-com",btn:"设商业"},
    {done:(st.schools>0||st.hospitals>0),label:"学校或医院",prog:"",act:"serve",btn:"去配"},
    {done:st.parkKm2>0,label:"公园",prog:"",act:"serve",btn:"画公园"}
  ];
  else if(next&&nk==="city")reqs=[
    {done:major,label:"快速路或大道",prog:(major?1:0)+"/1",act:"avenue",btn:"修/升大道"},
    {done:st.metroLines>=1,label:"地铁 ≥ 1 条线",prog:st.metroLines+"/1 线",act:"metro",btn:"修地铁"},
    {done:st.centers>=TIER_CENTERS,label:"商业中心 ≥ 2 片（每片 ≥4 格）",prog:st.centers+"/2 片",act:"block-com",btn:"再设商业"},
    {done:svc>=3,label:"完整服务：学校 + 医院 + 公园",prog:svc+"/3",act:"serve",btn:"补服务"}
  ];
  else if(next&&nk==="big")reqs=[
    {done:st.regional,label:"区域连接（路修到起步 5km 外）",prog:"",act:"regional",btn:"修到城外"},
    {done:metroNet,label:"地铁网（≥2 线 或 ≥10km）",prog:st.metroLines+" 线 · "+st.metroKm.toFixed(1)+"km",act:"metro",btn:"修地铁"},
    {done:st.centers>=TIER_CITY_CENTERS,label:"城市中心 ≥ 3 片",prog:st.centers+"/3 片",act:"block-com",btn:"再设商业"}
  ];
  return{cur,curKey:TIER_LADDER[idx][0],curName:TIER_LADDER[idx][1],tierIdx:idx,nextKey:next?next[0]:null,nextName:next?next[1]:null,reqs,st};
}
function guideGoals(s){
  if(blockModeOn())return [
    {k:"road",label:"修路围出第一个街区",done:s.roadConn&&s.blocks>0,act:"road",btn:"去修路"},
    {k:"res",label:"点街区，设成住宅区（自动成小区）",done:s.res>0,act:"block-res",btn:"去设区"},
    {k:"extra",label:"加一个小区，或设一个复合体",done:s.commCount>=2||s.mixedBlocks>0,act:"block-extra",btn:"加小区/复合体"},
    {k:"play",label:"看新楼长出来（已自动播放）",done:s.bldCount>0,act:"play",btn:"看它长"},
    {k:"serve",label:"配一处学校/公园",done:(s.school+s.hospital+s.park)>0,act:"serve",btn:"去配"},
    {k:"com",label:"给城市添一片商业区",done:s.com>0,act:"block-com",btn:"设商业"}
  ];
  return [
    {k:"road",label:"修一条路，接入起步点",done:s.roadConn,act:"road",btn:"去修路"},
    {k:"prep",label:"整一块地（拖个框）",done:s.prep>0,act:"prep",btn:"去整地"},
    {k:"res",label:"画一片住宅区",done:s.res>0,act:"res",btn:"画住宅区"},
    {k:"play",label:"按空格播放，看新楼长出来",done:s.tick>0,act:"play",btn:"按空格播放"},
    {k:"serve",label:"配一处学校/公园",done:(s.school+s.hospital+s.park)>0,act:"park",btn:"画公园",extra:{act:"school",label:"建学校"}},
    {k:"com",label:"给城市添一片商业区",done:s.com>0,act:"com",btn:"画商业区"}
  ];
}
function guideServiceGaps(){
  const s=guideStats(),cs=serviceStats||{},count=cs.count||{},cov=cs.coverage||{},cap=cs.capacity||{};
  let ps={population:0,jobs:0};try{ps=populationStats()||ps;}catch(e){}
  const pop=Math.max(0,Math.round(Number(ps.population)||0)),jobs=Math.max(0,Math.round(Number(ps.jobs)||0));
  const km=n=>n>=10000?(n/10000).toFixed(1)+" 万":n.toLocaleString("en-US");
  const out=[];
  const sc=count.school||0,scCov=cov.school||0,scCap=cap.school||0;
  if(sc===0)out.push({act:"school",label:"建一所学校",why:"还没有学校"});
  else if(pop>0&&scCov>0&&scCov<0.55)out.push({act:"school",label:"再建一所学校",why:"学校覆盖约 "+Math.round(scCov*100)+"%（有些街区没覆盖到）"});
  else if(pop>0&&scCap>0&&pop>scCap)out.push({act:"school",label:"再建一所学校",why:"学校容量约 "+km(scCap)+" 人 < 人口约 "+km(pop)+" 人"});
  const hp=count.hospital||0,hCov=cov.hospital||0,hCap=cap.hospital||0,hDem=pop+jobs*0.5;
  if(hp===0)out.push({act:"hospital",label:"建一所医院",why:"还没有医院"});
  else if(hDem>0&&hCov>0&&hCov<0.5)out.push({act:"hospital",label:"再建一所医院",why:"医院覆盖约 "+Math.round(hCov*100)+"%（有些街区没覆盖到）"});
  else if(hDem>0&&hCap>0&&hDem>hCap)out.push({act:"hospital",label:"再建一所医院",why:"医院容量约 "+km(hCap)+" 人 < 需求约 "+km(hDem)+" 人"});
  if(s.park===0)out.push({act:"park",label:"画一片公园",why:"还没有公园"});
  if(s.com===0)out.push({act:"com",label:"画一片商业区",why:"还没有商业"});
  if(s.metro===0)out.push({act:"metro",label:"修一条地铁",why:"还没有地铁"});
  return out;
}
function guideContinueChips(s){
  const c=guideServiceGaps().map(g=>({act:g.act,label:g.label,why:g.why}));
  c.push({act:"report",label:"看城市报告"},{act:"advisor",label:"问城市顾问"},{act:"play2",label:"按空格播放"});
  return c.slice(0,5);
}
function guideAct(act){
  const clickTool=t=>{const b=document.querySelector('.tool[data-tool="'+t+'"]');if(b)b.click();};
  const clickZone=z=>{const b=document.querySelector('#zoneBar [data-zone="'+z+'"]');if(b)b.click();};
  const bm=blockModeOn();
  if(act==="road"){clickTool("road");toast(bm?"从起步点附近起笔，拖 4 条路围成一圈（端点靠近会自动接上；小缺口也会自动补）":"从起步点附近拖一条线（或点起点→点终点）");}
  else if(act==="block-res"){
    clickTool("zone");clickZone("res");
    let any=false;try{any=blockMap().blocks.length>0;}catch(e){}
    toast(any?"点任意一个被路围住的街区 → 弹气泡 → 点「住宅区」（整块自动整地设区）":"先修路围成一个街区：拖 4 条路围一圈，再点街区里面");
  }
  else if(act==="block-com"){
    clickTool("zone");clickZone("com");
    let any=false;try{any=blockMap().blocks.length>0;}catch(e){}
    toast(any?"点一个空街区 → 点「商业区」（整块自动设区；≥4 格算一个商业中心）":"先修路围出街区，再点街区设商业");
  }
  else if(act==="block-extra"){
    clickTool("zone");
    let bm2=null;try{bm2=blockMap();}catch(e){}
    if(!bm2||!bm2.blocks.length){toast("先修路围出街区，再给它加小区或设复合体");setTimeout(()=>{try{renderGuide(true);}catch(e){}},140);return;}
    const list=bm2.blocks.map(b=>({b,c:blockComposition(b)})).filter(x=>x.b.connected&&x.c.buildable>0);
    const pick=list.find(x=>x.c.designated&&x.c.res>0)||list.find(x=>!x.c.designated)||list[0];
    if(pick){const p=w2s(pick.b.cx,pick.b.cy);openBlockBubble(pick.b,Math.max(30,Math.min(W-30,p.x)),Math.max(90,Math.min(H-70,p.y)));toast(pick.c.designated?"点「＋加小区」；或把空街区设成「复合体」":"点「复合体」= 小区+沿街商业+小公园；或先设住宅再点「＋加小区」");}
    else toast("先修路围出街区，再给它加小区或设复合体");
  }
  else if(act==="serve"){clickTool("zone");toast(bm?"点空街区→「公园区」；或在底栏点「学校」/「医院」放学校/医院":"画一片公园，或建一所学校/医院");}
  else if(act==="prep"){clickTool("prepare");toast("在起步点附近拖一个框（或点一下）");}
  else if(act==="res"){
    if(bm){clickTool("zone");clickZone("res");toast("点街区 → 弹气泡 → 点「住宅区」");}
    else{
      const s=guideStats(),empty=prep.some(c=>!prepBlockHasContents(c));
      if(!s.prep||empty){clickTool("prepare");toast(empty?"点一块已整好的地 → 选「住宅区」":"在起步点附近拖一个框 → 弹气泡选「住宅区」");}
      else{clickTool("zone");clickZone("res");toast("沿路拖一笔画住宅区（或点「矩形」拖一片）");}
    }
  }else if(act==="play"||act==="play2"){if(!time.playing)timeToggle();if(act==="play")toast(time.playing?"播放中：看新楼长出来":"已暂停 · 再按空格/▶继续");}
  else if(act==="park"){clickTool("zone");clickZone("park");toast(bm?"点一个空街区 → 点「公园区」":"沿路拖一笔画公园（或点「矩形」拖一片）");}
  else if(act==="school"){const b=document.querySelector('.use[data-amenity="school"]');if(b)b.click();toast("点一块已整好的地 → 会自动贴到临路位置放学校");}
  else if(act==="hospital"){const b=document.querySelector('.use[data-amenity="hospital"]');if(b)b.click();toast("点一块已整好的地 → 会自动贴到临路位置放医院");}
  else if(act==="com"){clickTool("zone");clickZone("com");toast(bm?"点一个空街区 → 点「商业区」（整块自动设区）":"沿路拖一笔画商业区（或点「矩形」拖一片）");}
  else if(act==="metro"){clickTool("metro");toast("沿路拖一条地铁线（自动成站）");}
  else if(act==="avenue"){
    clickTool("road");const b=document.querySelector('#roadBar [data-level="avenue"]');if(b)b.click();
    toast("选「大道」拖一条，或点一条主街 → 气泡里升级为大道（也可选快速路）");
  }
  else if(act==="regional"){
    clickTool("road");const b=document.querySelector('#roadBar [data-level="avenue"]');if(b)b.click();
    toast("把大道/快速路修到起步 5km 外（区域连接；可点已有路升级）");
  }
  else if(act==="report"){reportSetOpen(true);toast("城市报告：看城市现在怎么样（右上角可收起）");}
  else if(act==="advisor"){const f=document.querySelector('.adv-fab');if(f)f.click();}
  setTimeout(()=>{try{renderGuide(true);}catch(e){}},140);
}
function guideClick(ev){
  const btn=ev.target.closest("button");
  if(btn){
    ev.stopPropagation();clearTimeout(guideCollapseTimer);
    if(btn.dataset.gmin!==undefined){guideMin=true;guideWriteMin(true);renderGuide(true);return;}
    if(btn.dataset.gchip){guideAct(btn.dataset.gchip);return;}
    if(btn.dataset.gact){guideAct(btn.dataset.gact);return;}
    return;
  }
  if(ev.target.closest("[data-gexpand]")){clearTimeout(guideCollapseTimer);guideMin=false;guideWriteMin(false);renderGuide(true);}
}
function renderGuide(force){
  if(!guideInited)return;
  const el=document.getElementById("guideCard");if(!el)return;
  const blk=blockModeOn();
  const s=guideStats(),gs=guideGoals(s),done=gs.filter(g=>g.done).length,complete=done===gs.length;
  const tier=blk?tierGoalInfo():null;
  // 完成庆祝：本局从“未完成”走到“完成”时一次；读档时已完成的城不响
  if(complete&&!guideCelebrated&&guideWasComplete===false){
    guideCelebrated=true;guideWriteCeleb();
    if(!tutActive)toast(blk?"起步完成 · 城市开始自己长":"起步完成 · 城市开始自己长（按空格播放）");
    guideMin=false;guideWriteMin(false);
    clearTimeout(guideCollapseTimer);guideCollapseTimer=setTimeout(()=>{try{const s2=guideStats();if(guideGoals(s2).every(g=>g.done)&&!tutActive){guideMin=true;guideWriteMin(true);renderGuide(true);}}catch(e){}},blk?9000:6500);
  }
  guideWasComplete=complete;
  const tierSig=tier?[tier.curKey,tier.nextKey||"",tier.reqs.map(r=>(r.done?1:0)+r.prog).join(",")].join(":"):"";
  const sig=[blk?1:0,done,complete,guideMin?1:0,tutActive?1:0,s.res,s.com,s.park,s.school,s.hospital,s.metro,s.roadConn?1:0,s.prep,s.tick>0?1:0,s.blocks,s.desBlocks,s.mixedBlocks,s.commCount,s.bldCount,tierSig].join("|");
  if(!force&&sig===guideSig&&el.classList.contains("hidden")===!!tutActive)return;
  guideSig=sig;
  el.className="guide"+(tutActive?" hidden":"");
  if(guideMin){
    el.className="guide min"+(tutActive?" hidden":"");
    const next=gs.find(g=>!g.done);
    if(blk&&complete&&tier){
      const hasNext=!!tier.nextKey;
      const first=hasNext?tier.reqs.find(r=>!r.done):null;
      const head=hasNext?(tier.curName+" → "+tier.nextName):"已是大都市";
      const tail=hasNext?(first?("下一步："+first.label):"继续玩"):"继续玩";
      el.innerHTML=`<div class="g-card" data-gexpand="1"><div class="g-pill"><span class="g-dot done"></span><b>${head}</b><span>${tail}</span></div></div>`;
    }else{
      el.innerHTML=`<div class="g-card" data-gexpand="1"><div class="g-pill"><span class="g-dot${complete?" done":""}"></span><b>${complete?"起步完成 ✓":"起步 "+done+" / "+gs.length}</b><span>${complete?"继续玩":("下一步："+next.label)}</span></div></div>`;
    }
    return;
  }
  if(complete){
    if(blk&&tier){
      const hasNext=!!tier.nextKey;
      if(!hasNext){
        const chips=guideContinueChips(s).map(c=>`<button class="g-chip" data-gchip="${c.act}"${c.why?` title="${facEsc(c.why)}"`:""}>${c.label}</button>`).join("");
        el.innerHTML=`<div class="g-card"><div class="g-head"><span class="g-kicker">城市目标</span><span class="g-title">已是大都市</span><button class="g-min" data-gmin="1" title="收起">–</button></div>${tierLadderHTML(tier)}<div class="g-done-note">所有等级都达成了。继续按自己的想法画：加小区、复合体、地铁、中心都可以。</div><div class="g-chips">${chips}</div></div>`;
        return;
      }
      const rdone=tier.reqs.filter(r=>r.done).length;
      const rows=tier.reqs.map(r=>`<div class="g-goal-row${r.done?" done":""}"><span class="gm">${r.done?"✓":"○"}</span><span class="gl">${facEsc(r.label)}</span>${r.prog?`<span class="gp">${facEsc(r.prog)}</span>`:""}${r.done?"":`<button class="gb" data-gact="${r.act}">${facEsc(r.btn)}</button>`}</div>`).join("");
      el.innerHTML=`<div class="g-card"><div class="g-head"><span class="g-kicker">城市目标</span><span class="g-title">${tier.curName} → ${tier.nextName}</span><span class="g-count">${rdone}/${tier.reqs.length}</span><button class="g-min" data-gmin="1" title="收起">–</button></div>${tierLadderHTML(tier)}<div class="g-target">把城市做成「${tier.nextName}」：下面几件完成就自动升级（不扣分、不失败）；想先干别的也行。</div><div class="g-rows">${rows}</div><div class="g-note">城市等级只看你现在有什么；也可以想怎么画就怎么画。</div></div>`;
      return;
    }
    const chips=guideContinueChips(s).map(c=>`<button class="g-chip" data-gchip="${c.act}"${c.why?` title="${facEsc(c.why)}"`:""}>${c.label}</button>`).join("");
    const gaps=guideServiceGaps();
    const whyLine=gaps.length?`<div class="g-why">为什么：${facEsc(gaps[0].why)}${gaps.length>1?" 等":""}</div>`:"";
    el.innerHTML=`<div class="g-card"><div class="g-head"><span class="g-kicker">起步完成</span><span class="g-title">城市开始自己长</span><button class="g-min" data-gmin="1" title="收起">–</button></div><div class="g-done-note">6 件小事都完成了。想继续的话：</div><div class="g-chips">${chips}</div>${whyLine}<div class="g-note">城市等级只是描述现状，不是任务；不用按顺序，想做什么都行。</div></div>`;
    return;
  }
  const curIdx=gs.findIndex(g=>!g.done);
  const rows=gs.map((g,i)=>{
    if(g.done)return `<div class="g-row done"><span class="g-mark">✓</span><span class="g-label">${g.label}</span></div>`;
    if(i===curIdx){
      const extra=g.extra?`<button class="g-link" data-gact="${g.extra.act}">${g.extra.label}</button>`:"";
      return `<div class="g-row cur"><span class="g-mark">${i+1}</span><span class="g-label">${g.label}</span><span class="g-acts"><button class="g-btn" data-gact="${g.act}">${g.btn}</button>${extra}</span></div>`;
    }
    return `<div class="g-row"><span class="g-mark">${i+1}</span><span class="g-label">${g.label}</span></div>`;
  }).join("");
  if(blk&&tier){
    const kick="起步清单 · "+tier.curName+(tier.nextKey?(" → "+tier.nextName):"");
    el.innerHTML=`<div class="g-card"><div class="g-head"><span class="g-kicker">${kick}</span><span class="g-title">先做这 6 件小事</span><span class="g-count">${done} / ${gs.length}</span><button class="g-min" data-gmin="1" title="收起">–</button></div><div class="g-bars">${gs.map(g=>`<i class="${g.done?"on":""}"></i>`).join("")}</div><div class="g-rows">${rows}</div><div class="g-note">点街区 = 整块自动整地设区；拖框/画笔 = 自由补边。完成后看城市目标。</div></div>`;
    return;
  }
  el.innerHTML=`<div class="g-card"><div class="g-head"><span class="g-kicker">起步清单</span><span class="g-title">先做这 6 件小事</span><span class="g-count">${done} / ${gs.length}</span><button class="g-min" data-gmin="1" title="收起">–</button></div><div class="g-bars">${gs.map(g=>`<i class="${g.done?"on":""}"></i>`).join("")}</div><div class="g-rows">${rows}</div><div class="g-note">不用按顺序，想做什么都行；完成后自动打勾。</div></div>`;
}
// ===== v214：进阶玩家层（一）· 规划师视角（只读：城市体检 / 数据图层 / 近 12 月对照 / 指标口径） =====
let advOpen=false,advTimer=0,advSig="";
function advReadTools(){try{return localStorage.getItem("bcity-adv-tools")==="1";}catch(e){return false;}}
function advWriteTools(v){try{localStorage.setItem("bcity-adv-tools",v?"1":"0");}catch(e){}}
const ADV_LAYERS=[["","关"],["landvalue","地价"],["population","人口"],["traffic","交通"],["school","学校覆盖"],["hospital","医院覆盖"]];
function advEsc(v){return String(v==null?"":v).replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));}
function advFmt(n){n=Number(n);if(!Number.isFinite(n))return "—";return Math.round(n).toLocaleString("en-US");}
function advKm(n){n=Number(n);if(!Number.isFinite(n))return "—";return n.toFixed(1);}
function advPct(v){v=Number(v);if(!Number.isFinite(v))return "—";return Math.round(v*100)+"%";}
function advCompute(){
  const m={hasSim:false,source:"estimate",tick:Number(time.tick)||0,pop:0,jobs:0,popCap:0,jobsCap:0,occPop:0,occJobs:0,built:null,builtCap:0,fullCap:0,cand:0,placeable:0,emptyPlaceable:0,active:0,
    res:0,com:0,park:0,prepKm2:0,roadKm:0,roadLevels:0,
    metroLines:0,metroKm:0,metroStations:0,metroCoverage:0,metroShare:0,metroRide:0,
    schoolN:0,hospN:0,schoolCov:0,hospCov:0,schoolCap:0,hospCap:0,schoolDem:0,hospDem:0,schoolUtil:null,hospUtil:null,
    trafficAvg:null,trafficMax:null,fiscalRev:null,fiscalCost:null,fiscalBal:null,demRes:null,demCom:null,
    centers:"—",tierName:"—",tierDesc:"",zones:0,offRoad:0,dens:[0,0,0],ugbPieces:0,ugbKm2:0,emptyPrep:0,
    lvAvg:null,lvMed:null};
  try{
    m.tick=Math.max(m.tick,Number(growthState&&growthState.tick)||0);
    const ps=populationStats()||{};
    m.pop=Math.max(0,Math.round(Number(ps.population)||0));m.jobs=Math.max(0,Math.round(Number(ps.jobs)||0));
    m.popCap=Math.max(0,Math.round(Number(ps.capacityPop)||0));m.jobsCap=Math.max(0,Math.round(Number(ps.capacityJobs)||0));
    m.occPop=Number(ps.occupancyPop)||0;m.occJobs=Number(ps.occupancyJobs)||0;
    m.built=ps.builtRatio==null?null:Number(ps.builtRatio);m.builtCap=Number(ps.builtCapacity)||0;m.fullCap=Number(ps.fullCapacity)||0;
    let res=0,com=0,park=0;const lvs=[];
    for(const v of land.values()){
      const use=v.use||v.type;if(use==="res")res++;else if(use==="com")com++;else if(use==="park")park++;
      if(Number.isFinite(v.landValue))lvs.push(v.landValue);
    }
    m.res=+(res*0.0144).toFixed(2);m.com=+(com*0.0144).toFixed(2);m.park=+(park*0.0144).toFixed(2);
    if(lvs.length){lvs.sort((a,b)=>a-b);m.lvAvg=Math.round(lvs.reduce((a,b)=>a+b,0)/lvs.length);m.lvMed=Math.round(lvs[Math.floor((lvs.length-1)/2)]);}
    m.prepKm2=Number(prepAreaKm2())||0;
    const rs=roadStats()||{};m.roadKm=Number(rs.km)||0;m.roadLevels=rs.levels?rs.levels.size:0;
    const ms=metroStats()||{};m.metroLines=ms.lines||0;m.metroKm=Number(ms.km)||0;
    const zs=zoneStats()||{};m.zones=zs.count||0;m.offRoad=zs.offRoad||0;m.dens=zs.densKm2||[0,0,0];
    const ug=ugbStats()||{};m.ugbPieces=ug.pieces||0;m.ugbKm2=Number(ug.areaKm2)||0;
    const gi=growthPlacementInfo()||{};m.cand=gi.candidates||0;m.placeable=gi.placeable||0;m.emptyPlaceable=gi.emptyPlaceable||0;m.active=gi.active||0;
    m.emptyPrep=prep.filter(c=>!prepBlockHasContents(c)).length;
    const sv=serviceStats||{},cnt=sv.count||{},cov=sv.coverage||{},cap=sv.capacity||{},dem=sv.demand||{};
    m.schoolN=cnt.school||0;m.hospN=cnt.hospital||0;m.schoolCov=Number(cov.school)||0;m.hospCov=Number(cov.hospital)||0;
    m.schoolCap=Number(cap.school)||0;m.hospCap=Number(cap.hospital)||0;m.schoolDem=Number(dem.school)||0;m.hospDem=Number(dem.hospital)||0;
    const sim=simState&&simState.source==="sim"?simState:null,st=sim&&sim.summary?sim.summary.stats:null;
    m.hasSim=!!st;m.source=sim?"sim":"estimate";
    if(st){
      const tr=st.traffic||{};m.trafficAvg=Number.isFinite(Number(tr.avgCongestion))?Number(tr.avgCongestion):0;m.trafficMax=Number.isFinite(Number(tr.maxCongestion))?Number(tr.maxCongestion):0;
      const fi=st.fiscal||{};m.fiscalRev=Number(fi.revenue)||0;m.fiscalCost=Number(fi.cost)||0;m.fiscalBal=Number(fi.balance)||0;
      const dm=st.demand||{};m.demRes=Number(dm.res)||0;m.demCom=Number(dm.com)||0;
      const mt=st.metro||{};m.metroStations=Number(mt.stations)||0;m.metroCoverage=Number(mt.coverage)||0;m.metroShare=Number(mt.share)||0;m.metroRide=Number(mt.ridership)||0;
      const ut=st.utilization||{};if(ut.school!=null)m.schoolUtil=Number(ut.school);if(ut.hospital!=null)m.hospUtil=Number(ut.hospital);
    }
    if(!m.metroStations&&Array.isArray(window.__bcityMetroStations))m.metroStations=window.__bcityMetroStations.length;
    if(m.schoolUtil==null&&m.schoolCap>0)m.schoolUtil=+(m.schoolDem/m.schoolCap).toFixed(2);
    if(m.hospUtil==null&&m.hospCap>0)m.hospUtil=+(m.hospDem/m.hospCap).toFixed(2);
    const tier=_lcTier||null;if(tier){m.tierName=tier.name;m.tierDesc=tier.desc||"";}
    try{const cs=centerStats()||{};const mn=cs.main?(CENTER_ROLES[cs.main.role]?.name||"主中心"):"";const sub=cs.sub?("副中心 "+cs.sub+" 处"):"";m.centers=[mn,sub].filter(Boolean).join(" · ")||"—";}catch(e){}
  }catch(e){}
  return m;
}
function advChecks(m){
  const out=[];
  // 学校
  if(m.schoolN===0)out.push({s:"bad",t:"学校：还没有",d:"住宅人口没有学校覆盖；切「学校覆盖」图层看盲区，再放一所学校",layer:"school"});
  else if(m.schoolCov<0.55)out.push({s:"warn",t:"学校：覆盖不足（约 "+advPct(m.schoolCov)+"）",d:"部分住宅不在 800m 覆盖内；切「学校覆盖」图层看盲区，再补学校",layer:"school"});
  else out.push({s:"ok",t:"学校：覆盖约 "+advPct(m.schoolCov),d:"容量 "+advFmt(m.schoolCap)+" 人 · 格口径需求 "+advFmt(m.schoolDem)+" 人 · 利用 "+(m.schoolUtil==null?"—":m.schoolUtil.toFixed(2)+"×"),layer:"school"});
  // 医院
  if(m.hospN===0)out.push({s:"bad",t:"医院：还没有",d:"住宅/商业人口没有医院覆盖；切「医院覆盖」图层看盲区，再放一所医院",layer:"hospital"});
  else if(m.hospCov<0.5)out.push({s:"warn",t:"医院：覆盖不足（约 "+advPct(m.hospCov)+"）",d:"部分人口不在 1500m 覆盖内；切「医院覆盖」图层看盲区，再补医院",layer:"hospital"});
  else out.push({s:"ok",t:"医院：覆盖约 "+advPct(m.hospCov),d:"容量 "+advFmt(m.hospCap)+" 人 · 格口径需求 "+advFmt(m.hospDem)+" 人 · 利用 "+(m.hospUtil==null?"—":m.hospUtil.toFixed(2)+"×"),layer:"hospital"});
  // 交通
  if(!m.hasSim)out.push({s:"info",t:"交通：模拟未就绪",d:"继续播放/等 sim-core 快照后显示拥堵与地铁分担",layer:null});
  else if(m.trafficAvg>0.6||m.trafficMax>0.85)out.push({s:"warn",t:"交通：拥堵偏高",d:"平均 "+m.trafficAvg.toFixed(2)+" · 峰值 "+m.trafficMax.toFixed(2)+"；切「交通」图层找红段",layer:"traffic"});
  else out.push({s:"ok",t:"交通：平均拥堵 "+m.trafficAvg.toFixed(2),d:"峰值 "+m.trafficMax.toFixed(2)+"（0–1，sim 快照）",layer:"traffic"});
  // 未接路
  if(m.offRoad>0)out.push({s:"warn",t:"有 "+m.offRoad+" 片未接路的区",d:"未接路区不增长/不服务；补一条接上的路",layer:null});
  else if(m.zones>0)out.push({s:"ok",t:"所有区都已接路",d:"共 "+m.zones+" 片 · 未接路 0 片",layer:null});
  // 空整地 / 可长楼
  if(m.emptyPrep>0)out.push({s:"info",t:"空整地 "+m.emptyPrep+" 块",d:"已整好但还没画区/放设施；点气泡或去画区",layer:null});
  out.push({s:"info",t:"可长楼："+advFmt(m.active)+" 已建 / "+advFmt(m.placeable)+" 可落位",d:"候选 "+advFmt(m.cand)+" 栋 · 空可落位 "+advFmt(m.emptyPlaceable)+" · 建成度 "+(m.built==null?"—":m.built.toFixed(2)),layer:null});
  // 财政
  if(m.hasSim)out.push({s:m.fiscalBal<0?"warn":"info",t:"财政：月结余 "+(m.fiscalBal>=0?"+":"")+advFmt(m.fiscalBal),d:"收入 "+advFmt(m.fiscalRev)+" · 支出 "+advFmt(m.fiscalCost)+"（只做数据，不触发失败）",layer:null});
  // 地铁
  if(m.metroLines>0||m.metroStations>0)out.push({s:m.metroCoverage>0&&m.metroCoverage<0.3?"warn":"ok",t:"地铁："+m.metroLines+" 条线 · "+m.metroStations+" 站",d:"覆盖 "+advPct(m.metroCoverage)+" · 分担 "+advPct(m.metroShare)+" · 客流 "+advFmt(m.metroRide),layer:null});
  else out.push({s:"info",t:"地铁：还没有",d:"修一条地铁可分担道路拥堵（覆盖/客流会进入 sim）",layer:null});
  return out.slice(0,8);
}
function advTrend(){
  const t=Array.isArray(lifecycleTrend)?lifecycleTrend:[],n=t.length;
  if(n<2)return{n,rows:null,from:null,to:null};
  const a=t[0],b=t[n-1];
  const intD=(d,unit)=>(d>0?"+":d<0?"−":"")+Math.abs(Math.round(d)).toLocaleString("en-US")+(unit||"");
  const numD=(d,dec)=>(d>0?"+":d<0?"−":"")+Math.abs(d).toFixed(dec);
  const ppD=d=>(d>0?"+":d<0?"−":"")+Math.abs(d*100).toFixed(0)+"pp";
  const tone=(d,inv)=>Math.abs(d)<1e-9?"flat":((d>0)!==!!inv?"good":"bad");
  const rows=[
    {l:"人口",v:advFmt(b.pop),d:intD(b.pop-a.pop," 人"),tone:tone(b.pop-a.pop)},
    {l:"就业",v:advFmt(b.jobs),d:intD(b.jobs-a.jobs," 人"),tone:tone(b.jobs-a.jobs)},
    {l:"平均拥堵",v:(Number(b.trafficAvg)||0).toFixed(2),d:numD((b.trafficAvg||0)-(a.trafficAvg||0),2),tone:tone((b.trafficAvg||0)-(a.trafficAvg||0),true)},
    {l:"月结余",v:advFmt(b.fiscalBalance),d:intD(b.fiscalBalance-a.fiscalBalance,""),tone:tone(b.fiscalBalance-a.fiscalBalance)},
    {l:"学校覆盖",v:(Number(b.coverageSchool)||0).toFixed(2),d:ppD((b.coverageSchool||0)-(a.coverageSchool||0)),tone:tone((b.coverageSchool||0)-(a.coverageSchool||0))},
    {l:"医院覆盖",v:(Number(b.coverageHospital)||0).toFixed(2),d:ppD((b.coverageHospital||0)-(a.coverageHospital||0)),tone:tone((b.coverageHospital||0)-(a.coverageHospital||0))},
    {l:"住宅需求",v:(Number(b.demandRes)||0).toFixed(2),d:numD((b.demandRes||0)-(a.demandRes||0),2),tone:"flat"},
    {l:"已建楼",v:advFmt(b.activeCount),d:intD((b.activeCount||0)-(a.activeCount||0)," 栋"),tone:tone((b.activeCount||0)-(a.activeCount||0))},
  ];
  return{n,from:a.tick,to:b.tick,rows};
}
function advGroups(m){
  const g=[];
  g.push({h:"人口 · 就业 · 建成",rows:[
    {k:"人口",v:advFmt(m.pop)+" 人",n:"容量 "+advFmt(m.popCap)+" 人 · 入住 "+m.occPop.toFixed(2)+"× · "+(m.source==="sim"?"sim 实住":"估算")},
    {k:"就业",v:advFmt(m.jobs)+" 人",n:"容量 "+advFmt(m.jobsCap)+" 人 · 就业 "+m.occJobs.toFixed(2)+"×"},
    {k:"建成度",v:m.built==null?"—":m.built.toFixed(2),n:"已建容量 "+advFmt(m.builtCap)+" / 候选容量 "+advFmt(m.fullCap)},
    {k:"可长楼",v:"已建 "+advFmt(m.active)+" · 可落位 "+advFmt(m.placeable),n:"候选 "+advFmt(m.cand)+" 栋 · 空可落位 "+advFmt(m.emptyPlaceable)},
  ]});
  g.push({h:"用地 · 形态 · 范围",rows:[
    {k:"住宅/商业/公园",v:advKm(m.res)+" / "+advKm(m.com)+" / "+advKm(m.park)+" km²"},
    {k:"整地 / 预算",v:advKm(m.prepKm2)+" / 7.8 km²",n:"UGB "+m.ugbPieces+" 片 · "+advKm(m.ugbKm2)+" km²"},
    {k:"区 / 未接路",v:m.zones+" 片 · "+m.offRoad+" 片未接路",n:"密度 低/中/高 "+advKm(m.dens[0])+" / "+advKm(m.dens[1])+" / "+advKm(m.dens[2])+" km²"},
    {k:"中心 / 等级",v:m.centers+" · "+m.tierName,n:m.tierDesc||"—"},
    {k:"地价",v:(m.lvAvg==null?"—":m.lvAvg+" / 100")+"（均）",n:"中位 "+(m.lvMed==null?"—":m.lvMed+" / 100")},
  ]});
  g.push({h:"设施 · 服务",rows:[
    {k:"学校",v:m.schoolN+" 所 · 覆盖 "+advPct(m.schoolCov),n:"容量 "+advFmt(m.schoolCap)+" 人 · 格口径需求 "+advFmt(m.schoolDem)+" 人 · 利用 "+(m.schoolUtil==null?"—":m.schoolUtil.toFixed(2)+"×")},
    {k:"医院",v:m.hospN+" 所 · 覆盖 "+advPct(m.hospCov),n:"容量 "+advFmt(m.hospCap)+" 人 · 格口径需求 "+advFmt(m.hospDem)+" 人 · 利用 "+(m.hospUtil==null?"—":m.hospUtil.toFixed(2)+"×")},
  ]});
  g.push({h:"交通 · 地铁 · 财政 · 需求",rows:[
    {k:"道路 / 拥堵",v:advKm(m.roadKm)+" km · "+(m.hasSim?("均 "+m.trafficAvg.toFixed(2)+" / 峰 "+m.trafficMax.toFixed(2)):"拥堵 —"),n:"道路等级 "+m.roadLevels+" 级 · 拥堵为 sim 快照 0–1"},
    {k:"地铁",v:m.metroLines+" 线 · "+m.metroStations+" 站 · "+advKm(m.metroKm)+" km",n:"覆盖 "+advPct(m.metroCoverage)+" · 分担 "+advPct(m.metroShare)+" · 客流 "+advFmt(m.metroRide)},
    {k:"财政",v:m.hasSim?("收 "+advFmt(m.fiscalRev)+" · 支 "+advFmt(m.fiscalCost)+" · 结余 "+(m.fiscalBal>=0?"+":"")+advFmt(m.fiscalBal)):"—",n:"只做数据，不触发失败；sim 快照"},
    {k:"需求",v:m.hasSim?("住 "+m.demRes.toFixed(2)+" · 商 "+m.demCom.toFixed(2)):"—",n:"0–1；越高越需要新增对应用地；sim 快照"},
  ]});
  return g;
}
function advRender(force){
  if(!advOpen)return;
  const body=document.getElementById("advBody");if(!body)return;
  const m=advCompute(),ck=advChecks(m),tr=advTrend(),groups=advGroups(m);
  const sig=JSON.stringify([dataLayer,advToolsOn?1:0,ck,tr,groups,m.tick,m.pop,m.jobs]);
  if(!force&&sig===advSig)return;advSig=sig;
  const checksHtml=ck.map(c=>{
    const inner=`<span class="pl-dot"></span><span class="pl-check-main"><div class="pl-check-t">${advEsc(c.t)}</div><div class="pl-check-d">${advEsc(c.d)}</div></span>${c.layer?`<span class="pl-check-go">${dataLayer===c.layer?"已开图层":"看图层 →"}</span>`:""}`;
    return c.layer?`<button type="button" class="pl-check ${c.s}" data-alayer="${c.layer}">${inner}</button>`:`<div class="pl-check ${c.s}">${inner}</div>`;
  }).join("");
  const layerHtml=ADV_LAYERS.map(([k,label])=>`<button type="button" class="pl-chip${dataLayer===k?" on":""}" data-alayer="${k}">${label}</button>`).join("");
  let trendHtml;
  if(tr.rows){
    trendHtml=`<div class="pl-deltas">${tr.rows.map(r=>`<div class="pl-delta"><div class="l"><span>${advEsc(r.l)}</span><span>${advEsc(r.v)}</span></div><div class="v">${advEsc(r.d)}</div></div>`).join("")}</div>`;
  }else{
    trendHtml=`<div class="pl-empty">本次运行还没积累到 2 个采样（当前 ${tr.n} 个）。按空格播放或 4x 跑几个月后再看：这里会对比首尾采样的人口、就业、拥堵、财政、覆盖与需求。</div>`;
  }
  const groupsHtml=groups.map(g=>`<div class="pl-group"><div class="pl-group-h">${advEsc(g.h)}</div>${g.rows.map(r=>`<div class="pl-row"><span class="k">${advEsc(r.k)}</span><div class="v">${advEsc(r.v)}${r.n?`<small>${advEsc(r.n)}</small>`:""}</div></div>`).join("")}</div>`).join("");
  body.innerHTML=
    `<div class="pl-sec"><div class="pl-sec-h"><b>城市体检</b><span>只读 · 点带「看图层」的项切图层</span></div><div class="pl-checks">${checksHtml}</div></div>`+
    `<div class="pl-sec"><div class="pl-sec-h"><b>数据图层</b><span>仅改地图显示 · 5km 内生效</span></div><div class="pl-chips">${layerHtml}</div><div class="pl-note">覆盖=格内服务强度 0–1（超容设施×0.7）；点「学校覆盖/医院覆盖」看盲区，点「关」回普通地图；收起面板（×/Esc）可看完整地图，图例仍在左上。开任一图层后，光标悬停地图可看单格读数。</div></div>`+
    `<div class="pl-sec"><div class="pl-sec-h"><b>规划工具</b><span>进阶模式 · 默认关</span></div><div class="pl-tools"><button type="button" class="pl-chip${advToolsOn?" on":""}" data-advtools="1">${advToolsOn?"规划师工具：已开启（点关闭）":"开启规划师工具"}</button></div><div class="pl-note">开启后：道路气泡多「降级为…」「拆掉重画」；整地气泡多「拆掉重画」；设施气泡多「拆掉这所设施」；都可 Ctrl+Z。关闭时气泡与普通玩家版完全一致。偏好只存本地，不写存档。</div></div>`+
    `<div class="pl-sec"><div class="pl-sec-h"><b>近 12 月对照</b><span>${tr.rows?("近 "+tr.n+" 月 · tick "+tr.from+"→"+tr.to):"本次运行采样"}</span></div>${trendHtml}</div>`+
    `<div class="pl-sec"><div class="pl-sec-h"><b>指标与口径</b><span>只读快照</span></div><div class="pl-groups">${groupsHtml}</div><div class="pl-note">数据源：${m.source==="sim"?"sim-core 只读快照":"估算（sim 未就绪）"} · tick ${m.tick}。面板只读：不改存档、不写 01；口径细节见 docs/SIMULATION.md 与 CHANGELOG。</div></div>`;
}
function advProbeHide(){const el=document.getElementById("advProbe");if(el)el.classList.remove("on");}
function advProbeUpdate(e){
  const el=document.getElementById("advProbe");if(!el)return;
  if(!advOpen||!dataLayer||tool!=="cursor"){el.classList.remove("on");return;}
  const rect=cv.getBoundingClientRect(),sx=e.clientX-rect.left,sy=e.clientY-rect.top;
  if(sx<0||sy<0||sx>rect.width||sy>rect.height){el.classList.remove("on");return;}
  const w=s2w(sx,sy),i=Math.floor(w.x/LAND_CELL),j=Math.floor(w.y/LAND_CELL),k=i+","+j;
  const v=land.get(k),t=terrainAt(w.x,w.y)||{},c=simCells&&simCells.get(k);
  let bp=null;try{bp=window.__bcityBuildings&&window.__bcityBuildings.probeCell?window.__bcityBuildings.probeCell(k):null;}catch(err){}
  const use=v?(v.use||v.type):null,prepOk=isPrepared(w.x,w.y),rd=connectedRoadDist(w.x,w.y);
  const zoneCn=use?({res:"住宅",com:"商业",park:"公园",school:"学校区",hospital:"医院区"}[use]||use):"未用地";
  const rows=[];
  rows.push(["坐标",Math.round(w.x)+", "+Math.round(w.y)+" m · 格 "+i+","+j]);
  rows.push(["地形",(t.elev!=null?Math.round(t.elev)+" m":"—")+" · 坡度 "+(t.slope!=null?Number(t.slope).toFixed(2):"—")+" · "+(t.buildable===false?"不可建":"可建")]);
  rows.push(["用地",use?(zoneCn+" · "+(v.density||v.level||"—")+" 密度 · "+(v.zoneId||"—")):"未用地 · "+(prepOk?"已整地":"未整地")]);
  rows.push(["临路",rd>1e6?"无连通路":Math.round(rd)+" m"+(rd<=60?" · 入口可":"")]);
  if(v)rows.push(["地价",(Number.isFinite(v.landValue)?Math.round(v.landValue)+" / 100":"—")]);
  if(v)rows.push(["人口/岗位",(v.population||0)+" / "+(v.jobs||0)]);
  if(v&&v.service)rows.push(["服务覆盖","学校 "+Number(v.service.school||0).toFixed(2)+" · 医院 "+Number(v.service.hospital||0).toFixed(2)]);
  if(c)rows.push(["sim 格",(c.pop!=null?"住 "+Math.round(c.pop):"")+(c.jobs!=null?" · 岗 "+Math.round(c.jobs):"")+(c.congestion!=null?" · 拥堵 "+Number(c.congestion).toFixed(2):"")]);
  if(bp)rows.push(["建筑",bp.existing?"已有建筑":(bp.ok?"可长建筑":"不满足："+(bp.reason||"条件不足"))]);
  const layerCn={landvalue:"地价",population:"人口",traffic:"交通",school:"学校覆盖",hospital:"医院覆盖"}[dataLayer]||dataLayer;
  el.innerHTML=`<div class="pr-h"><b>单格读数</b><span>${advEsc(layerCn)} 图层</span></div>`+rows.map(r=>`<div class="pr-r"><span>${advEsc(r[0])}</span><b>${advEsc(r[1])}</b></div>`).join("");
  let x=e.clientX+16,y=e.clientY+16;const bw=el.offsetWidth||228,bh=el.offsetHeight||180;
  // 抽屉开着时，读数卡让开抽屉（否则会被盖住）
  let rightLimit=W-10;try{const pr=advOpen?document.getElementById("advPanel")?.getBoundingClientRect():null;if(pr&&pr.width&&pr.left>bw+20)rightLimit=pr.left-8;}catch(err){}
  if(x+bw>rightLimit)x=Math.min(e.clientX-bw-16,rightLimit-bw);
  if(y+bh>H-10)y=e.clientY-bh-16;
  el.style.left=Math.max(8,x)+"px";el.style.top=Math.max(8,y)+"px";el.classList.add("on");
}
function advOpenPanel(){
  if(advOpen)return;advOpen=true;advSig="";
  const p=document.getElementById("advPanel"),b=document.getElementById("advToggle");
  if(p)p.classList.add("on");if(b)b.classList.add("on");
  try{advRender(true);}catch(e){}
  clearInterval(advTimer);advTimer=setInterval(()=>{if(advOpen){try{advRender();}catch(e){}}},1000);
}
function advClosePanel(){
  advOpen=false;clearInterval(advTimer);advTimer=0;
  const p=document.getElementById("advPanel"),b=document.getElementById("advToggle");
  if(p)p.classList.remove("on");if(b)b.classList.remove("on");
  try{advProbeHide();}catch(e){}
}
function advTogglePanel(){if(advOpen)advClosePanel();else advOpenPanel();}
function advSetLayer(l){setDataLayer(l||"");if(!dataLayer)advProbeHide();advRender(true);}
function advSetTools(v){advToolsOn=!!v;advWriteTools(advToolsOn);advSig="";advRender(true);toast("规划师工具："+(advToolsOn?"已开启（气泡多出 降级/拆掉重画/拆设施）":"已关闭（气泡回到普通版）"));}
function advInit(){
  advToolsOn=advReadTools();
  const t=document.getElementById("advToggle"),x=document.getElementById("advClose"),body=document.getElementById("advBody");
  if(t)t.onclick=()=>advTogglePanel();
  if(x)x.onclick=()=>advClosePanel();
  if(body&&!body.dataset.bound){body.dataset.bound="1";body.addEventListener("click",(ev)=>{const tl=ev.target.closest("[data-advtools]");if(tl){ev.stopPropagation();advSetTools(!advToolsOn);return;}const el=ev.target.closest("[data-alayer]");if(!el)return;ev.stopPropagation();advSetLayer(el.getAttribute("data-alayer")||"");});}
}
function advDebug(){
  const m=advCompute(),ck=advChecks(m),tr=advTrend();
  return{open:advOpen,layer:dataLayer,tools:advToolsOn,probeOn:document.getElementById("advProbe")?.classList.contains("on")||false,probeText:(document.getElementById("advProbe")?.textContent||"").replace(/\s+/g," ").trim(),panelOn:document.getElementById("advPanel")?.classList.contains("on")||false,
    metrics:m,checks:ck,checksCount:ck.length,trend:tr,trendSamples:Array.isArray(lifecycleTrend)?lifecycleTrend.length:0,
    bodyText:(document.getElementById("advBody")?.textContent||"").replace(/\s+/g," ").trim().slice(0,1200)};
}

function initGuide(){
  guideInited=true;
  const s=guideStats(),complete=guideGoals(s).every(g=>g.done);
  guideWasComplete=complete;
  guideCelebrated=complete?true:guideReadCeleb();
  const pref=guideReadMin();
  guideMin=pref===null?complete:pref;
  const el=document.getElementById("guideCard");
  if(el&&!el.dataset.bound){el.dataset.bound="1";el.addEventListener("click",guideClick);}
  renderGuide(true);
  // v223（审查 Q19）：页面不可见时暂停引导轮询（目标卡/胶囊仍会在可见时刷新）；定时器 id 暴露只读诊断。
  const guideTimer=setInterval(()=>{if(document.hidden)return;try{renderGuide();}catch(e){}},600);
  window.__bcityGuideTimer=guideTimer;
}
function guideDebug(){
  const s=guideStats(),gs=guideGoals(s);
  return{inited:guideInited,complete:gs.every(g=>g.done),done:gs.filter(g=>g.done).length,goals:gs.map(g=>({k:g.k,done:g.done})),gaps:guideServiceGaps(),min:guideMin,tut:tutActive,celebrated:guideCelebrated,pulses:_gtPulses,tier:guideTierName,tierRank:guideTierRank,tierHistory:guideTierHistory.slice(),stats:s,visible:!!document.getElementById("guideCard")&&!document.getElementById("guideCard").classList.contains("hidden")};
}
// ===== v197：存档 v2 + 命令/差异日志（base + entries）+ 回放校验 =====
// 设计：save = 当前快照（原字段，向后兼容）+ journal{base, entries} + stateHash + sim 摘要。
// 日志条目是「状态补丁」：每次 saveWorld 对比上次日志状态与当前状态，追加一条 diff entry。
// 因此编辑/撤销重做/命名/设施/生长/时间推进都会自动进入日志；回放 = base 顺序应用 entries，哈希应等于当前状态。
let journalBase=null,journalEntries=[],journalLast=null,journalSeq=0,journalReady=false,journalResetReason="";
function journalCleanAmen(){return amenities.map(a=>{const {_raw,_weight,_factor,...rest}=a;return rest;});}
function journalStateNow(){
  const J=window.BcityJournal;
  if(!J||typeof J.pickState!=="function")return null;
  // 日志取状态不得提前初始化生长（新档/夹具在无 zone 时若先 getBuildings 会建出空 growthState，导致后续首片不落锚点）
  let active=[];try{if(BUILDINGS&&(!GROWTH||growthState||journalReady))active=getBuildings();}catch(e){active=[];}
  let growth=null;try{growth=typeof growthSnapshot==="function"?growthSnapshot():null;}catch(e){growth=null;}
  return J.pickState({
    land:[...land],
    roads,
    prep,
    metro,
    amenities:journalCleanAmen(),
    ugb,
    pois:Array.isArray(window.__bcityPOIs)?window.__bcityPOIs:[],
    roadNames:window.__bcityRoadNames||null,
    metroStations:window.__bcityMetroStations||null,
    centers:explicitCenters.map(c=>({...c})),
    buildings:serializeBuildings(active),
    growth,
    time:{tick:time.tick},
  });
}
function journalLandMap(landArr){
  const m=new Map();
  if(Array.isArray(landArr)){for(const e of landArr){if(Array.isArray(e))m.set(String(e[0]),e[1]);else if(e&&e.key!==undefined)m.set(String(e.key),e.value);}}
  else if(landArr&&typeof landArr==="object"){for(const k of Object.keys(landArr))m.set(k,landArr[k]);}
  return m;
}
function journalDiffOps(prev,cur){
  if(!prev||!cur)return [];
  const ops=[];
  const pm=journalLandMap(prev.land),cm=journalLandMap(cur.land);
  const set=[],del=[];
  for(const [k,v] of cm){if(!pm.has(k)||JSON.stringify(pm.get(k))!==JSON.stringify(v))set.push([k,v]);}
  for(const k of pm.keys())if(!cm.has(k))del.push(k);
  if(set.length||del.length)ops.push({op:"land",set,del});
  const fields=new Set([...Object.keys(prev),...Object.keys(cur)]);
  fields.delete("land");fields.delete("schema");fields.delete("journal");
  for(const f of fields){
    if(JSON.stringify(prev[f])===JSON.stringify(cur[f]))continue;
    ops.push({op:"set",field:f,value:cur[f]});
  }
  return ops;
}
function journalKindOf(ops){
  const fs=ops.filter(o=>o.op==="set").map(o=>o.field);
  const hasLand=ops.some(o=>o.op==="land");
  if(fs.some(f=>["buildings","growth","time"].includes(f))&&!hasLand&&!fs.some(f=>["roads","prep","amenities","metro","ugb","centers"].includes(f)))return "生长/时间";
  if(!hasLand&&!fs.some(f=>["roads","prep","amenities","metro","ugb","centers"].includes(f)))return "命名";
  return "编辑";
}
function journalCompact(cur){
  journalBase=cur;journalEntries=[];journalLast=cur;journalSeq=0;
  journalResetReason="compact";
}
function journalSync(){
  const J=window.BcityJournal;
  if(!J||!journalReady)return null;
  try{
    const cur=journalStateNow();if(!cur)return null;
    if(!journalBase){journalBase=cur;journalEntries=[];journalLast=cur;return cur;}
    const ops=journalLast?journalDiffOps(journalLast,cur):[];
    if(ops.length){
      journalSeq+=1;
      const kind=journalKindOf(ops);
      journalEntries.push({seq:journalSeq,at:Math.max(0,Math.floor(Number(time.tick)||0)),kind,label:kind,ops:JSON.parse(JSON.stringify(ops))});
      journalLast=cur;
    }
    let bytes=0;try{bytes=JSON.stringify(journalEntries).length+(journalBase?JSON.stringify(journalBase).length:0);}catch(e){}
    if(journalEntries.length>80||bytes>1000000)journalCompact(cur);
    return cur;
  }catch(e){
    journalResetReason="sync-error";
    try{const cur=journalStateNow();if(cur)journalCompact(cur);}catch(_){}
    return null;
  }
}
function journalInitFromSave(s){
  journalBase=null;journalEntries=[];journalLast=null;journalSeq=0;journalReady=false;journalResetReason="";
  const J=window.BcityJournal;
  if(!J||typeof J.pickState!=="function"){journalResetReason="no-module";return;}
  try{
    const cur=journalStateNow();
    const j=s&&s.journal;
    if(j&&j.base&&Array.isArray(j.entries)&&j.entries.length){
      let v=null;try{v=J.verify?J.verify(j.base,j.entries,cur):null;}catch(e){v=null;}
      if(v&&v.ok){
        journalBase=J.pickState(j.base);journalEntries=JSON.parse(JSON.stringify(j.entries));
        journalSeq=Math.max(Number(j.seq)||0,...journalEntries.map(e=>Number(e.seq)||0));
        journalLast=cur;journalReady=true;return;
      }
      journalResetReason="verify-failed";
    }else if(j&&j.base){journalResetReason="empty-journal";}
    journalBase=cur;journalEntries=[];journalLast=cur;journalSeq=0;journalReady=true;
  }catch(e){
    journalResetReason="init-error";
    try{const cur=journalStateNow();if(cur){journalBase=cur;journalEntries=[];journalLast=cur;journalReady=true;}}catch(_){}
  }
}
function journalVerify(){
  const J=window.BcityJournal;
  if(!J||!journalBase||typeof J.replay!=="function")return {ok:false,error:"journal unavailable",entries:journalEntries.length,reset:journalResetReason};
  try{
    // 先把未落盘的差异（boot 对齐/后台刷新等）记入日志，再校验 live 状态；若只想核验已存盘数据用 verifySaved()
    try{journalSync();}catch(e){}
    const cur=journalStateNow();
    const v=J.verify?J.verify(journalBase,journalEntries,cur):{ok:false,error:"verify missing"};
    return {...v,entries:journalEntries.length,base:true,stateHash:J.hashState?J.hashState(cur):null,reset:journalResetReason};
  }catch(e){return {ok:false,error:String(e&&e.message||e),entries:journalEntries.length,reset:journalResetReason};}
}
function journalVerifySaved(){
  const J=window.BcityJournal;
  if(!J||typeof J.verify!=="function")return {ok:false,error:"journal unavailable"};
  try{
    const raw=JSON.parse(localStorage.getItem(saveKey())||"null");
    if(!raw||!raw.journal||!raw.journal.base||!Array.isArray(raw.journal.entries))return {ok:true,entries:0,base:false,note:"no-persisted-journal"};
    const cur=J.pickState(raw);
    const v=J.verify(raw.journal.base,raw.journal.entries,cur);
    return {...v,entries:raw.journal.entries.length,base:true,stateHash:raw.stateHash||null};
  }catch(e){return {ok:false,error:String(e&&e.message||e)};}
}
function journalReplay(){
  const J=window.BcityJournal;
  if(!J||!journalBase||typeof J.replay!=="function")return null;
  try{return J.replay(journalBase,journalEntries);}catch(e){return null;}
}
function journalInfo(){
  const J=window.BcityJournal;
  let cur=null,hash=null;try{cur=journalStateNow();hash=cur&&J&&J.hashState?J.hashState(cur):null;}catch(e){}
  return {available:!!J&&typeof J.pickState==="function",ready:journalReady,base:!!journalBase,entries:journalEntries.length,seq:journalSeq,kinds:journalEntries.map(e=>e.kind),stateHash:hash,reset:journalResetReason};
}
window.__bcityJournal={info:journalInfo,verify:journalVerify,verifySaved:journalVerifySaved,replay:journalReplay,state:journalStateNow,diff:(a,b)=>journalDiffOps(a,b),...(DBG_API?{reset:()=>{try{const c=journalStateNow();if(c)journalCompact(c);return journalInfo();}catch(e){return journalInfo();}}}:{})}; // v223（Q39）：reset 仅 ?debug=1

let corruptSave=false,lastSaveOk=null; // v223（审查 Q1/Q3）：坏档打开后禁止写盘；最近一次写盘是否成功
function saveWorld(){
  if(SAMPLE||DEMO)return true;
  if(corruptSave){try{toast("存档损坏保护中：不会覆盖原档；请到存档页恢复备份");}catch(e){}return false;}
  if(OFFICIAL_LOCK){
    // v223（审查 Q12）：01 只读从约定变成不变量；改动不写盘，提示复制到 02/03。
    const now=performance.now();
    if(!saveWorld._lockAt||now-saveWorld._lockAt>3500){saveWorld._lockAt=now;try{toast("01 展示档只读：改动不会保存；想编辑请到存档页复制到 02/03");showReason("01 展示档","01 江湾云台是只读展示档：可浏览/看报告；改动不会写入存档。想编辑请「返回规划」→ 存档页复制到 02/03。");}catch(e){}}
    return false;
  }
  let _saveOk=false;
  try{
    // FIX-LIFE：写盘前统一检测年表事件（比较上次快照；只在真实变化时记；旧档不补造历史）
    try{chronicleTick();}catch(e){}
    // C4 内部缓存字段不进存档
    const cleanAmen=journalCleanAmen();
    // F1S：时间、生长状态、active 建筑。getBuildings() 会按当前 land/roads 生成/恢复
    const activeBuildings=BUILDINGS?getBuildings():[];
    // P2：命名数据钩子——存在则存（undefined 不写键，旧存档 schema 不变；naming 子智能体可接 UI）
    const roadNames=window.__bcityRoadNames;
    const metroStations=window.__bcityMetroStations;
    // v197：日志 diff + 状态哈希 + sim 摘要（供回放校验/存档页与 HUD 同口径）
    const journalState=journalSync();
    const J=window.BcityJournal;
    const stateHash=journalState&&J&&J.hashState?J.hashState(journalState):null;
    let simDigest=null;
    try{
      if(simState&&simState.source==="sim"&&simState.summary&&simState.summary.stats){
        simDigest={tick:simState.tick,hash:simState.summary.hash||null,stats:simState.summary.stats};
      }
    }catch(e){}
    const journalPayload={v:1,seq:journalSeq,base:(journalEntries.length&&journalBase)?journalBase:null,entries:journalEntries};
    const payload=JSON.stringify({
      version:SAVE_VERSION,
      schema:2,
      settlementId:"s1", // F1S：单聚落占位；F1 多聚落再扩
      prep,land:[...land],roads,metro,amenities:cleanAmen,ugb,cam,
      buildingSeed:buildingSeedValue(),
      ...(buildingGen>=2?{buildingGen}:{}), // v219：新档写 3（真实描边形态）/旧 gen2 档保留 2；旧档/01 不写，保持 raw 稳定
      ...(zoneMode==="block"?{zoneMode:"block"}:{}), // v222：街区设区模式（新档写；01/旧档不写，raw 稳定）
      time:{tick:time.tick,speed:time.speed,playing:time.playing},
      growth:growthSnapshot(),
      buildings:serializeBuildings(activeBuildings),
      centers:explicitCenters.map(c=>({...c})),
      pois:Array.isArray(window.__bcityPOIs)?window.__bcityPOIs:[], // M3.20：保留概念 POI（否则存一次就丢）
      ...(roadNames!==undefined?{roadNames}:{}),
      ...(metroStations!==undefined?{metroStations}:{}),
      journal:journalPayload,
      stateHash,
      ...(simDigest?{sim:simDigest}:{}),
      // FIX-LIFE：城市年表（save 顶层；与 sim/stateHash 同级；不进 journal 13 字段、不改 stateHash；无事件不写 key）
      ...(chronicle.length?{chronicle:chronicle.slice(-60)}:{}),
      savedAt:Date.now(),
    });
    try{localStorage.setItem(saveKey(),payload);_saveOk=true;lastSaveOk=true;}
    catch(e){_saveOk=false;lastSaveOk=false;try{toast("保存失败：本地存储空间不足或被禁用（本次改动未写入）；请导出/清理旧备份");}catch(_){}}
  }catch(e){_saveOk=false;lastSaveOk=false;try{toast("保存失败：数据序列化出错（本次改动未写入）");}catch(_){}}
  try{renderLifecycle();}catch(e){}
  if(window.__bcitySimAdapter&&window.__bcitySimAdapter.scheduleRefresh)window.__bcitySimAdapter.scheduleRefresh();
  return _saveOk;
}
function applyRuntimeSave(s){
  if(!s||typeof s!=="object")return;
  const v=Number(s.version)||0;
  if(v>SAVE_VERSION)console.warn("[F1S] save version",v,">",SAVE_VERSION,"；按已知字段加载");
  const t=s.time&&typeof s.time==="object"?s.time:{};
  const tick=Number(t.tick);
  time.tick=Number.isFinite(tick)?Math.max(0,Math.floor(tick)):0;
  const speed=Number(t.speed);
  time.speed=TIME_SPEEDS.includes(speed)?speed:1;
  time.playing=false; // 读档默认暂停，避免加载期间走时/生长
  time.acc=0;
  if(GROWTH&&s.growth&&typeof s.growth==="object"){
    restoreGrowthSave(s.growth,s.buildings);
  }else{
    growthState=null;growthLocked=false;growthPickedTotal=0;buildingCacheKey="";buildingStatsCache=null;
  }
  updateTimeUI();
  updateGrowthTag();
}
function loadWorld(){
  clearUndo();
  let s=null, corrupt=false;
  // v223（审查 Q1/Q4/Q5）：先解析+校验到临时对象；结构不合法→不动 live 状态、置 corruptSave、禁止写盘。
  // legacy 回退键仅限 01 槽，避免空槽 2/3 复制 01 的旧档。
  try{
    let raw=localStorage.getItem(saveKey());
    if(raw===null && String(slot)==="1") raw=localStorage.getItem("rivercity-world-"+preset);
    if(raw!==null && raw!==""){
      s=JSON.parse(raw);
      if(!s||typeof s!=="object"||Array.isArray(s)) throw new Error("save root not object");
      if(s.land!==undefined && !Array.isArray(s.land)) throw new Error("land not array");
      if(s.roads!==undefined && !Array.isArray(s.roads)) throw new Error("roads not array");
      if(s.prep!==undefined && !Array.isArray(s.prep)) throw new Error("prep not array");
      for(const it of s.land||[]){ if(!Array.isArray(it)||typeof it[0]!=="string"||!it[1]||typeof it[1]!=="object") throw new Error("bad land entry"); }
      for(const r of s.roads||[]){ if(!r||!Array.isArray(r.pts)) throw new Error("bad road entry"); }
    }
  }catch(e){ s=null; corrupt=true; }
  if(corrupt){
    corruptSave=true;window.__bcityCorruptSave=true;
    buildingGen=4;
    try{toast("存档可能损坏：已停止自动保存，原档不会被覆盖；请到存档页用备份/导出恢复");}catch(e){}
    try{showReason("存档","存档可能损坏：本页已停止保存，原档不会被覆盖；请到「存档」页从备份恢复或导出原始数据。");}catch(e){}
  }else{
    corruptSave=false;window.__bcityCorruptSave=false;
    try{
      if(s&&typeof s==="object"){
        buildingGen=Number(s.buildingGen)===4?4:Number(s.buildingGen)===3?3:Number(s.buildingGen)===2?2:1;
        window.__bcityPOIs=Array.isArray(s.pois)?s.pois:[];
        // v197：建筑生成种子随存档；跨槽导入/换槽读取时保持同一批候选与楼栋（否则会按槽位默认种子重排候选→reconcile 叠楼）
        if(!qs.get("seed")){buildingSeedOverride=Number.isFinite(Number(s.buildingSeed))?(Number(s.buildingSeed)>>>0):0;}
        // P2：命名数据钩子——存档有则恢复到 window.__bcityRoadNames / __bcityMetroStations（无则清空，避免串档）
        if(s.roadNames!==undefined)window.__bcityRoadNames=s.roadNames;else delete window.__bcityRoadNames;
        if(s.metroStations!==undefined)window.__bcityMetroStations=s.metroStations;else delete window.__bcityMetroStations;
        prep.splice(0,prep.length,...(s.prep||[]));prepCells.clear();for(const c of prep)if(c.cell)prepCells.add(c.x+","+c.y);land.clear();for(const [k,v] of s.land||[])land.set(k,v);
        for(const [k,v] of land){
          if(v.level===undefined){
            const [i,j]=k.split(",").map(Number);
            Object.assign(v,landFields((i+.5)*LAND_CELL,(j+.5)*LAND_CELL,v.type||v.use||"res"));
          }
        }
        // v223（审查 Q36）：存档道路等级白名单，非法值降级为 street（同时避免注入/未知等级破坏按钮逻辑）
        for(const r of s.roads||[])if(!ROAD_RANK[r.level])r.level="street";
        roads.splice(0,roads.length,...(s.roads||[]));invalidateRoads();metro.splice(0,metro.length,...(s.metro||[]));amenities.splice(0,amenities.length,...(s.amenities||[]));if(s.cam)cam=s.cam;ugbRestore(s.ugb||null);if(!s.ugb)ugbInferFromWorld();explicitCenters=(s.centers||[]).filter(c=>c&&CENTER_ROLES[c.role]).map(c=>({...normalizeCenter(c),explicit:true}));centerRev++;centerCacheKey="";
      }else{
        buildingGen=4;
      }
    }catch(e){
      // 校验通过但 apply 阶段仍异常：停止写盘（不覆盖原档），不继续应用半截存档
      s=null;corruptSave=true;window.__bcityCorruptSave=true;
      try{toast("存档可能损坏：已停止自动保存，原档不会被覆盖；请到存档页用备份/导出恢复");}catch(_){}
      try{showReason("存档","存档可能损坏：本页已停止保存，原档不会被覆盖；请到「存档」页从备份恢复或导出原始数据。");}catch(_){}
    }
  }
  {
    const force=qs.has("block")?(qs.get("block")!=="0"):null;
    const is01=(preset==="jianghui"&&String(slot)==="1");
    if(corrupt||corruptSave)zoneMode="grid";
    else if(is01)zoneMode="grid";
    else if(force!==null)zoneMode=force?"block":"grid";
    else if(s&&s.zoneMode==="block")zoneMode="block";
    else if(s)zoneMode="grid";
    else zoneMode="block"; // 新档默认街区设区
    // 新档默认更快节奏：2x（旧档/01 保留存档 speed；读档默认暂停不变）
    if(!s&&zoneMode==="block")time.speed=2;
  }
  zoneSeq=0;
  for(const [,v] of land)if(v&&v.zoneId)zoneSeq=Math.max(zoneSeq,zoneIdNum(v.zoneId));
  invalidateZones();
  ensureAllFacilities();recomputeService();
  applyRuntimeSave(s);
  if(explicitCenters.length){try{clampBuildingsToCenters(getBuildings());}catch(e){}}
  try{const sb=document.getElementById("save");if(sb){sb.disabled=!!OFFICIAL_LOCK;sb.title=OFFICIAL_LOCK?"01 展示档只读：不改存档；想编辑请到存档页复制到 02/03":"保存（Ctrl+S 由桌面菜单接管）";}}catch(e){}
  journalInitFromSave(s);
  // FIX-LIFE：读档重置趋势（不编造历史）+ 读回顶层 chronicle（旧档无→空、不补造）；重载不重复弹模拟期提示
  try{lifecycleTrendReset();simEraToasted=false;}catch(e){}
  try{chronicleInitFromSave(s);}catch(e){}
}
function loadPreset(){
  const sel=document.getElementById("preset");sel.innerHTML="";
  for(const [k,v] of Object.entries(PRESETS)){const o=document.createElement("option");o.value=k;o.textContent=v;o.selected=k===preset;sel.appendChild(o);}
  sel.onchange=()=>{saveWorld();location.href="saves.html?preset="+sel.value;};
}
document.getElementById("save").onclick=()=>{if(saveWorld())toast("已保存");};
addEventListener("beforeunload",()=>{if(!corruptSave)saveWorld();});
// v223（审查 Q1/Q3）：只读诊断 + 原始 JSON 出口（损坏时供存档页/用户导出恢复）
window.__bcitySave={state:()=>({corrupt:corruptSave,lastOk:lastSaveOk}),officialLocked:()=>!!OFFICIAL_LOCK,raw:()=>{try{return localStorage.getItem(saveKey());}catch(e){return null;}}};
const report=document.getElementById("report"),reportToggle=document.getElementById("reportToggle");
try{if(localStorage.getItem("bcity-report")!=="open"){if(report)report.classList.add("collapsed");}}catch(e){if(report)report.classList.add("collapsed");}
function syncReport(){if(!report)return;const c=report.classList.contains("collapsed");if(reportToggle){reportToggle.textContent=c?"城市报告 ›":"‹";reportToggle.title=c?"展开城市报告":"收起城市报告";}document.body.classList.toggle("report-open",!c);}
function reportSetOpen(open){
  if(!report)return;
  const isOpen=!report.classList.contains("collapsed");if(!!open===isOpen)return;
  if(open&&typeof namingOpen!=="undefined"&&namingOpen){try{namingClosePanel(true);}catch(e){}}
  report.classList.toggle("collapsed",!open);
  try{localStorage.setItem("bcity-report",open?"open":"closed");}catch(e){}
  syncReport();
}
if(reportToggle)reportToggle.onclick=()=>reportSetOpen(!!(report&&report.classList.contains("collapsed")));
syncReport();
// E11：给 sim-adapter.js 的只读世界视图（不暴露写入口）
window.__bcityWorldView={
  preset:()=>preset,
  zoneMode:()=>zoneMode,
  blocks:()=>{try{return window.__bcityBlocks.blocks();}catch(e){return [];}},
  seed:()=>({x:SEED.x,y:SEED.y}),
  camera:()=>({x:cam.x,y:cam.y,scale:cam.scale,W,H}),
  landCells:()=>{
    const out=[];
    for(const [key,v] of land){
      const use=v.use||v.type;
      if(use!=="res"&&use!=="com"&&use!=="park")continue;
      out.push({key,use,level:v.level||1,depth:zoneDepthOf(v)});
    }
    return out;
  },
  roads:()=>roads,
  facilities:()=>amenities.map(a=>({type:a.type,x:a.x,y:a.y,radius:a.radius,capacity:a.capacity})),
  // FIX-LIFE：设施显示名（自动命名去重后的最终名；自定义名优先）与 fabric 淡入系数（只读调试）
  facilityNames:()=>{const m=amenityAutoNameMap();return amenities.map(a=>({type:a.type,name:a.name||m.get(a)||"",custom:!!a.name,x:a.x,y:a.y}));},
  fabricAlpha:()=>fabricBuildAlpha(),
  metro:()=>metro.map(m=>({pts:(m.pts||[]).map(p=>({x:p.x,y:p.y}))})),
  metroNetwork:()=>metroNetworkData().map(L=>({id:L.id,color:L.color,auto:L.autoMode,pts:(L.pts||[]).map(p=>({x:p.x,y:p.y})),stations:L.stations.map(st=>({x:st.x,y:st.y,name:st.name||null,auto:!!st.auto}))})),
  metroStations:()=>Array.isArray(window.__bcityMetroStations)?window.__bcityMetroStations.map(st=>({x:st.x,y:st.y,name:st.name})):[],
  ugb:()=>ugb.map(p=>({id:p.id,cells:p.cells.slice(),seedDist:p.seedDist,connected:p.connected,createdAt:p.createdAt})),
  roadGraph:()=>getRoadGraph(),
  terrainAt:(x,y)=>terrainAt(x,y),
  terrainBias:(x,y)=>terrainBias(x,y),
  serviceStats:()=>serviceStats,
  // FIX-B 接口：全城统一建成度 ratio = clamp(Σ active.capacity / Σ candidates.capacity, 0, 1)。
  // 统一 ratio 应用到全城有用地容量（res/com）的 land 格，使人口/就业 = 用地容量 × 入住率 × 建成度；
  // 若只给有候选的格（full>0），01 城 254 候选只落在 67/364 个容量格（19.5% 容量）→ pop 会被压到 ~9k（不可接受）。
  // 已建但该格无候选（旧档/落位差异）记 ratio=1；!GROWTH 或 !growthState 时返回 {}。
  buildCoverage:()=>{
    const out={};
    if(!GROWTH||!growthState)return out;
    const ratio=growthBuiltRatio();
    const R=ratio==null?0:ratio;
    for(const [k,v] of land){const use=v&&(v.zoneType||v.use||v.type);if(use==="res"||use==="com")out[k]=R;}
    const cands=Array.isArray(growthState.candidates)?growthState.candidates:[];
    const active=Array.isArray(growthState.active)?growthState.active:[];
    const fullCells=new Set();
    for(const b of cands){if(b&&b.cell&&(Number(b.capacity)||0)>0){fullCells.add(b.cell);if(!(b.cell in out))out[b.cell]=R;}}
    for(const b of active){if(b&&b.cell&&(Number(b.capacity)||0)>0&&!fullCells.has(b.cell))out[b.cell]=1;}
    return out;
  },
};
addEventListener("bcity:sim",(ev)=>{
  const d=ev.detail||{};
  if(d.source==="sim"&&d.snapshot){
    simState=d;
    simCells=d.cells&&d.cells.get?d.cells:new Map(Object.entries(d.cells||{}));
  }else{
    simState=null;simCells=null;
  }
  // FIX-LIFE：sim 快照更新后采样（同 tick 去重）+ 年表事件检测；随后 updateHUD 内刷新简报/趋势/年表
  try{lifecycleTrendPush();}catch(e){}
  try{chronicleTick();}catch(e){}
  updateHUD(false);
  updateLayerUI(simState);
  requestRender();
});
// =====================================================================================
// 挂牌/命名 UI（A）：新增/编辑/删除挂牌、设施改名、路名/桥名、地铁站名
// 数据：window.__bcityPOIs（原格式）/ amenities[].name / window.__bcityRoadNames / window.__bcityMetroStations
// 说明：路名/桥名/地铁站=展示/命名层，不参与通行、客流、服务或生长规则；所有编辑即时 saveWorld()
// =====================================================================================
const NAMING_CATS=[
  {key:"attraction",label:"景点",icon:"attraction",dot:"#88809a"},
  {key:"shop",label:"商店",icon:"shop",dot:"#a89870"},
  {key:"park",label:"公园",icon:"park",dot:"#7f9a7a"},
  {key:"school",label:"学校",icon:"school",dot:"#7f9a86"},
  {key:"hospital",label:"医院",icon:"hospital",dot:"#b48a8a"},
  {key:"view",label:"观景",icon:"attraction",dot:"#6f8f9a"},
  {key:"pier",label:"码头",icon:"attraction",dot:"#5f8a9a"},
  {key:"plaza",label:"广场",icon:"center",dot:"#8a8172"},
  {key:"area",label:"区域名",area:true,dot:"#8a8172",fs:11}
];
let namingOpen=false,namingPick=null,namingPoiEdit=-1,namingPoiPos=null,namingPoiCat="attraction",namingStationLine=null;
function npEl(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined&&text!==null)e.textContent=text;return e;}
function namingKm(L){return L>=1000?(L/1000).toFixed(2)+" km":Math.round(L)+" m";}
function namingPoiCatOf(q){
  if(!q||typeof q!=="object")return "attraction";
  if(q.area)return "area";
  if(q.icon==="shop")return "shop";
  if(q.icon==="park")return "park";
  if(q.icon==="school")return "school";
  if(q.icon==="hospital")return "hospital";
  if(q.icon==="center")return "plaza";
  if(q.icon==="attraction"){
    const nm=String(q.name||"");
    if(/码头|港|渡|船/.test(nm)||q.dot==="#5f8a9a")return "pier";
    if(/观景|台|塔|阁|亭/.test(nm)||q.dot==="#6f8f9a")return "view";
  }
  return "attraction";
}
function namingPoiCatLabel(q){const c=NAMING_CATS.find(x=>x.key===namingPoiCatOf(q));return c?c.label:"景点";}
// ---- 路名/桥名：推荐与行模型 ----
function namingRecommendations(){
  const rec=new Map();const valid=[];
  for(let i=0;i<roads.length;i++){const r=roads[i];if(!r||r.ramp||!r.pts||r.pts.length<2)continue;const runs=roadBridgeRuns(r);valid.push({r,i,L:roadLenOf(r),runs,brLen:runs.reduce((s,q)=>s+q.len,0)});}
  const exps=valid.filter(x=>x.r.level==="express").sort((a,b)=>b.L-a.L);let exN=0;
  for(const x of exps){if(x.r.elev)rec.set("road-"+x.i,"北台高架");else rec.set("road-"+x.i,exN++===0?"云台大道":"山城快速路");}
  const bridges=[];
  for(const x of valid){if(x.brLen>0){const run=x.runs.slice().sort((a,b)=>b.len-a.len)[0];if(x.brLen>=x.L*.6||x.r.level==="express"||x.r.level==="avenue")bridges.push({i:x.i,len:run.len});}}
  bridges.sort((a,b)=>b.len-a.len);
  bridges.forEach((b,k)=>{rec.set("bridge-"+b.i,k===0?"江湾大桥":"江湾"+(k===1?"二桥":k===2?"三桥":"四桥"));});
  const avs=valid.filter(x=>x.r.level==="avenue"&&x.brLen<x.L*.6).sort((a,b)=>b.L-a.L);
  avs.forEach((x,k)=>rec.set("road-"+x.i,k===0?"中轴大道":k===1?"起步点大道":"滨江大道"));
  return rec;
}
function namingRoadRows(){
  const rows=[];const rec=namingRecommendations();
  for(let idx=0;idx<roads.length;idx++){
    const r=roads[idx];if(!r||r.ramp||!r.pts||r.pts.length<2)continue;
    const L=roadLenOf(r);if(L<120)continue;
    const runs=roadBridgeRuns(r);const brLen=runs.reduce((s,x)=>s+x.len,0);
    if(brLen>0&&brLen>=L*.6){
      const run=runs.slice().sort((a,b)=>b.len-a.len)[0];
      rows.push({key:"bridge-"+idx,kind:"bridge",road:idx,run,x:run.mid.x,y:run.mid.y,len:L,level:r.level,group:"major",title:"桥 · "+ROAD_NAME[r.level]+" · "+namingKm(L),rec:rec.get("bridge-"+idx)||""});
      continue;
    }
    if(r.level==="express"||r.level==="avenue"){
      rows.push({key:"road-"+idx,kind:"road",road:idx,x:null,y:null,len:L,level:r.level,group:"major",title:ROAD_NAME[r.level]+" · "+namingKm(L)+(r.elev?" · 高架":""),rec:rec.get("road-"+idx)||""});
      if(brLen>0){const run=runs.slice().sort((a,b)=>b.len-a.len)[0];rows.push({key:"bridge-"+idx,kind:"bridge",road:idx,run,x:run.mid.x,y:run.mid.y,len:run.len,level:r.level,group:"major",title:"桥 · "+ROAD_NAME[r.level]+" · "+namingKm(run.len),rec:rec.get("bridge-"+idx)||""});}
    }else if(r.level==="street"){
      rows.push({key:"road-"+idx,kind:"road",road:idx,x:null,y:null,len:L,level:r.level,group:"street",title:ROAD_NAME[r.level]+" · "+namingKm(L),rec:""});
    }
  }
  rows.sort((a,b)=>{
    if(a.group!==b.group)return a.group==="major"?-1:1;
    const ar=a.kind==="bridge"?1:(a.level==="express"?0:2),br=b.kind==="bridge"?1:(b.level==="express"?0:2);
    return ar-br||b.len-a.len;
  });
  return rows;
}
function namingEntryNameForRow(row){
  const arr=Array.isArray(window.__bcityRoadNames)?window.__bcityRoadNames:[];
  for(const e of arr){
    if(!e||typeof e!=="object")continue;
    const nm=typeof e.name==="string"?e.name.trim():"";if(!nm)continue;
    if(row.kind==="bridge"){if(e.bridge===true&&+e.road===row.road)return nm;}
    else if(e.bridge!==true&&+e.road===row.road)return nm;
  }
  return "";
}
function namingApplyRoadEdits(edits){
  let arr=Array.isArray(window.__bcityRoadNames)?window.__bcityRoadNames.slice():[];
  for(const ed of edits){
    const row=ed.row,val=(ed.value||"").trim();
    arr=arr.filter(e=>{
      if(!e||typeof e!=="object")return false;
      if(row.kind==="bridge")return !(e.bridge===true&&+e.road===row.road);
      return !(e.bridge!==true&&+e.road===row.road);
    });
    if(val){
      if(row.kind==="bridge")arr.push({bridge:true,road:row.road,name:val,x:Math.round(row.x),y:Math.round(row.y)});
      else arr.push({road:row.road,name:val});
    }
  }
  if(arr.length)window.__bcityRoadNames=arr;else delete window.__bcityRoadNames;
  saveWorld();requestRender();
}
function namingSaveRoadRow(key){
  const inp=document.querySelector('#namingPanel [data-np-road-input="'+key+'"]');
  if(!inp)return;
  const rows=namingRoadRows();const row=rows.find(r=>r.key===key);if(!row)return;
  const val=(inp.value||"").trim();const prev=namingEntryNameForRow(row);
  namingApplyRoadEdits([{row,value:val}]);
  toast(val?((prev?"已更新":"已命名")+"："+val):"已清除路名");
  namingRenderAll();
}
function namingSaveAllRoads(){
  const rows=namingRoadRows();const edits=[];
  for(const row of rows){
    const inp=document.querySelector('#namingPanel [data-np-road-input="'+row.key+'"]');
    if(!inp)continue;
    const val=(inp.value||"").trim(),prev=namingEntryNameForRow(row);
    if(val!==prev)edits.push({row,value:val});
  }
  if(!edits.length){toast("没有改动：可先点「推荐命名」再点「全部保存」");return;}
  namingApplyRoadEdits(edits);
  toast("已保存路名/桥名："+edits.length+" 条");
  namingRenderAll();
}
function namingFillRoadRecs(){
  const rows=namingRoadRows();let n=0;
  for(const row of rows){
    if(!row.rec)continue;
    const inp=document.querySelector('#namingPanel [data-np-road-input="'+row.key+'"]');
    if(inp&&!inp.value.trim()){inp.value=row.rec;n++;}
  }
  toast(n?("已填入推荐路名 "+n+" 条：点「全部保存」或各行保存生效"):"推荐路名都已填好或没有空位");
}
function namingRoadItem(row){
  const item=npEl("div","np-item");
  const head=npEl("div","np-item-h");
  head.appendChild(npEl("b","",row.title));
  const btn=npEl("button","np-mini","保存");btn.type="button";btn.onclick=()=>namingSaveRoadRow(row.key);head.appendChild(btn);
  const inp=npEl("input","np-input");inp.type="text";inp.maxLength=20;inp.dataset.npRoadInput=row.key;inp.value=namingEntryNameForRow(row);
  inp.placeholder=row.rec?("推荐："+row.rec):(row.kind==="bridge"?"输入桥名":"输入路名");
  inp.title=row.title+(row.rec?(" · 推荐："+row.rec):"");
  inp.addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();namingSaveRoadRow(row.key);}});
  item.append(head,inp);return item;
}
function namingRenderRoadLists(){
  const list=document.getElementById("npRoadList"),st=document.getElementById("npStreetList");
  if(!list||!st)return;
  list.textContent="";st.textContent="";
  const rows=namingRoadRows();
  const major=rows.filter(r=>r.group==="major"),street=rows.filter(r=>r.group==="street").sort((a,b)=>b.len-a.len).slice(0,16);
  if(!major.length)list.appendChild(npEl("div","np-empty","还没有快速路/大道/桥：先修路，再回来命名"));
  for(const row of major)list.appendChild(namingRoadItem(row));
  if(!street.length)st.appendChild(npEl("div","np-empty","暂无主街"));
  for(const row of street)st.appendChild(namingRoadItem(row));
  const det=st.closest("details"),sum=det&&det.querySelector("summary");
  if(sum)sum.textContent="更多主街（"+street.length+" 条 · 2km 显示路名）";
}
// ---- 挂牌（POI） ----
function namingRenderPoiCats(){
  const el=document.getElementById("npPoiCats");if(!el)return;el.textContent="";
  for(const c of NAMING_CATS){
    const b=npEl("button","np-chip"+(c.key===namingPoiCat?" on":""),c.label);b.type="button";b.dataset.npCat=c.key;
    b.onclick=()=>{namingPoiCat=c.key;namingRenderPoiCats();};
    el.appendChild(b);
  }
}
function namingRenderPoiForm(){
  const posEl=document.getElementById("npPoiPos");
  if(posEl)posEl.textContent=namingPoiPos?("位置："+namingPoiPos.x+", "+namingPoiPos.y):"尚未选位置（点「地图选点」后在地图上点一下）";
  const pb=document.getElementById("npPoiPick");
  if(pb)pb.textContent=(namingPick&&namingPick.type==="poi")?"取消选点":(namingPoiPos?"重选位置":"地图选点");
  const sb=document.getElementById("npPoiSave");
  if(sb)sb.textContent=namingPoiEdit>=0?"保存修改":"保存挂牌";
}
function namingRenderPoiList(){
  const list=document.getElementById("npPoiList");if(!list)return;list.textContent="";
  const arr=Array.isArray(window.__bcityPOIs)?window.__bcityPOIs:[];
  let n=0;
  arr.forEach((q,idx)=>{
    if(!q||typeof q!=="object")return;n++;
    const row=npEl("div","np-row");row.dataset.npPoi=String(idx);
    const dot=npEl("span","np-ico");dot.style.background=q.dot||"#8a8172";row.appendChild(dot);
    row.appendChild(npEl("span","np-tag",namingPoiCatLabel(q)));
    const nm=npEl("span","np-nm");nm.textContent=q.name||"（未命名）";nm.title=Math.round(q.x)+", "+Math.round(q.y);row.appendChild(nm);
    const ed=npEl("button","np-mini","编辑");ed.type="button";ed.dataset.npPoiEdit=String(idx);ed.onclick=()=>namingOpenPoiForm(idx);row.appendChild(ed);
    const del=npEl("button","np-mini","删除");del.type="button";del.dataset.npPoiDel=String(idx);del.onclick=()=>namingDeletePoi(idx);row.appendChild(del);
    list.appendChild(row);
  });
  if(!n)list.appendChild(npEl("div","np-empty","还没有挂牌：点「＋新增」→ 选类别 → 地图选点 → 填名称保存（如云台广场/江湾大桥）"));
}
function namingOpenPoiForm(idx){
  namingPoiEdit=(idx===undefined||idx===null)?-1:idx;
  const old=namingPoiEdit>=0&&Array.isArray(window.__bcityPOIs)?window.__bcityPOIs[namingPoiEdit]:null;
  namingPoiCat=old?namingPoiCatOf(old):"attraction";
  namingPoiPos=old?{x:+old.x||0,y:+old.y||0}:null;
  namingPick=null;namingStationLine=null;
  const form=document.getElementById("npPoiForm");if(form)form.hidden=false;
  const nameEl=document.getElementById("npPoiName");if(nameEl){nameEl.value=old?(old.name||""):"";try{nameEl.focus();}catch(e){}}
  const err=document.getElementById("npPoiErr");if(err)err.textContent="";
  namingRenderPoiCats();namingRenderPoiForm();namingSyncPickUI();
}
function namingClosePoiForm(){
  namingPoiEdit=-1;namingPoiPos=null;
  if(namingPick&&namingPick.type==="poi")namingPick=null;
  const form=document.getElementById("npPoiForm");if(form)form.hidden=true;
  const nameEl=document.getElementById("npPoiName");if(nameEl)nameEl.value="";
  const err=document.getElementById("npPoiErr");if(err)err.textContent="";
  namingRenderPoiForm();namingSyncPickUI();
}
function namingSavePoiForm(){
  const nameEl=document.getElementById("npPoiName"),errEl=document.getElementById("npPoiErr");
  const name=(nameEl&&nameEl.value||"").trim();
  if(!name){if(errEl)errEl.textContent="请先填写挂牌名称";if(nameEl)nameEl.focus();return false;}
  if(!namingPoiPos){if(errEl)errEl.textContent="请先点「地图选点」，在地图上选择位置";return false;}
  const cat=NAMING_CATS.find(c=>c.key===namingPoiCat)||NAMING_CATS[0];
  const arr=Array.isArray(window.__bcityPOIs)?window.__bcityPOIs.slice():[];
  const old=namingPoiEdit>=0?arr[namingPoiEdit]:null;
  const x=Math.round(namingPoiPos.x),y=Math.round(namingPoiPos.y);
  let next;
  if(old&&typeof old==="object"&&namingPoiCatOf(old)===cat.key){next=Object.assign({},old,{name,x,y});} // 只改名/位置：保留原 icon/dot/area/fs
  else if(cat.area){next={name,x,y,area:true,dot:(old&&old.dot)||cat.dot,fs:(old&&old.fs)||cat.fs};}
  else{next={name,x,y,icon:cat.icon,dot:cat.dot};}
  const wasEdit=!!old;
  if(old)arr[namingPoiEdit]=next;else arr.push(next);
  window.__bcityPOIs=arr;
  saveWorld();
  if(errEl)errEl.textContent="";
  namingPoiEdit=-1;namingPoiPos=null;
  const form=document.getElementById("npPoiForm");if(form)form.hidden=true;
  if(nameEl)nameEl.value="";
  namingRenderAll();requestRender();
  toast(wasEdit?"已更新挂牌："+name:"已新增挂牌："+name);
  return true;
}
function namingDeletePoi(idx){
  const arr=Array.isArray(window.__bcityPOIs)?window.__bcityPOIs.slice():[];
  if(idx<0||idx>=arr.length)return;
  const nm=(arr[idx]&&arr[idx].name)||"挂牌";
  arr.splice(idx,1);window.__bcityPOIs=arr;saveWorld();
  if(namingPoiEdit===idx)namingClosePoiForm();
  else if(namingPoiEdit>idx)namingPoiEdit--;
  namingRenderAll();requestRender();
  toast("已删除挂牌："+nm);
}
// ---- 设施改名 ----
function namingRenderAmenList(){
  const list=document.getElementById("npAmenList");if(!list)return;list.textContent="";
  if(!amenities.length){list.appendChild(npEl("div","np-empty","还没有学校/医院：先用「设施」工具放一个"));return;}
  amenities.forEach((a,idx)=>{
    const row=npEl("div","np-row");
    row.appendChild(npEl("span","np-tag",a.type==="hospital"?"医院":"学校"));
    const inp=npEl("input","np-input");inp.type="text";inp.maxLength=20;inp.value=a.name||"";
    inp.placeholder=a.type==="school"?"学校名（留空恢复自动名）":"医院名（留空恢复自动名）";inp.dataset.npAmenInput=String(idx);
    inp.addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();namingRenameAmenity(idx);}});
    const btn=npEl("button","np-mini","改名");btn.type="button";btn.dataset.npAmenSave=String(idx);btn.onclick=()=>namingRenameAmenity(idx);
    row.append(inp,btn);list.appendChild(row);
  });
}
function namingRenameAmenity(idx){
  const a=amenities[idx];if(!a)return;
  const inp=document.querySelector('#namingPanel [data-np-amen-input="'+idx+'"]');
  const val=inp?(inp.value||"").trim():"";
  if(val)a.name=val;else delete a.name;
  saveWorld();requestRender();namingRenderAll();
  toast(val?("已改名："+val):"已清除自定义名（恢复自动名）");
}
// ---- 地铁站 ----
function namingRenderMetro(){
  const linesEl=document.getElementById("npMetroLines"),stEl=document.getElementById("npStationList");
  if(!linesEl||!stEl)return;
  linesEl.textContent="";stEl.textContent="";
  const lines=namingMetroLines();
  if(!lines.length)linesEl.appendChild(npEl("div","np-empty","还没有地铁线：先用「地铁」工具画一条，再沿线加站"));
  for(const ln of lines){
    const row=npEl("div","np-row");
    const nm=npEl("span","np-nm","地铁 "+(ln.index+1)+" 号线");
    nm.appendChild(npEl("small","",ln.pts+" 点 · "+namingKm(ln.len)));
    const btn=npEl("button","np-mini","沿线加站");btn.type="button";btn.dataset.npLine=String(ln.index);
    btn.onclick=()=>namingArmStationPick(ln.index);
    row.append(nm,btn);linesEl.appendChild(row);
  }
  const stations=namingStations();
  if(!stations.length)stEl.appendChild(npEl("div","np-empty","尚未加站：输入站名 → 点「地图选点加站」或「沿线加站」→ 在地图上点一下（自动吸附地铁线）"));
  for(const s of stations){
    const row=npEl("div","np-row");
    const dot=npEl("span","np-ico");dot.style.background="#c44d4d";row.appendChild(dot);
    const inp=npEl("input","np-input");inp.type="text";inp.maxLength=20;inp.value=s.name;inp.dataset.npStationInput=String(s.index);
    inp.addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();namingRenameStation(s.index);}});
    const btn=npEl("button","np-mini","改名");btn.type="button";btn.dataset.npStationSave=String(s.index);btn.onclick=()=>namingRenameStation(s.index);
    const del=npEl("button","np-mini","×");del.type="button";del.title="删除该站";del.dataset.npStationDel=String(s.index);del.onclick=()=>namingDeleteStation(s.index);
    row.append(dot,inp,btn,del);stEl.appendChild(row);
  }
}
function namingArmStationPick(line){
  if(!namingMetroLines().length){toast("还没有地铁线：先用「地铁」工具画一条");return;}
  const lineIdx=(line===undefined||line===null)?null:+line;
  if(namingPick&&namingPick.type==="metro"&&namingPick.line===lineIdx){namingCancelPick();return;}
  namingPick={type:"metro",line:lineIdx};namingStationLine=lineIdx;
  namingSyncPickUI();
  toast("选点加站：点击地图任意位置 → 自动吸附"+(lineIdx!==null?("到地铁 "+(lineIdx+1)+" 号线"):"到最近地铁线"));
}
function namingRenameStation(origIdx){
  const arr=Array.isArray(window.__bcityMetroStations)?window.__bcityMetroStations:[];
  const s=arr[origIdx];if(!s||typeof s!=="object")return;
  const inp=document.querySelector('#namingPanel [data-np-station-input="'+origIdx+'"]');
  const val=inp?(inp.value||"").trim():"";
  if(!val){toast("站名不能为空");if(inp)inp.value=s.name||"";return;}
  s.name=val;
  if(inp)inp.value=val;
  saveWorld();requestRender();
  toast("已改名："+val);
}
function namingDeleteStation(origIdx){
  const arr=Array.isArray(window.__bcityMetroStations)?window.__bcityMetroStations.slice():[];
  if(origIdx<0||origIdx>=arr.length)return;
  const nm=(arr[origIdx]&&arr[origIdx].name)||"站点";
  arr.splice(origIdx,1);
  if(arr.length)window.__bcityMetroStations=arr;else delete window.__bcityMetroStations;
  saveWorld();namingRenderAll();requestRender();
  toast("已删除站点："+nm);
}
// ---- 选点/面板 ----
function namingCancelPick(silent){
  const had=!!namingPick;
  namingPick=null;namingStationLine=null;
  namingSyncPickUI();
  if(had&&!silent)toast("已取消选点");
  requestPreview();
}
function namingHandlePick(wx,wy){
  if(!namingPick)return;
  if(namingPick.type==="poi"){
    namingPoiPos={x:Math.round(wx),y:Math.round(wy)};
    namingPick=null;
    namingRenderPoiForm();namingSyncPickUI();requestRender();requestPreview();
    toast("已选位置（"+namingPoiPos.x+", "+namingPoiPos.y+"）· 填名称后点「保存挂牌」");
    return;
  }
  if(namingPick.type==="metro"){
    const snap=nearestMetroPoint(wx,wy,namingPick.line===null||namingPick.line===undefined?null:namingPick.line);
    if(!snap){toast("还没有地铁线：先用「地铁」工具画一条");namingCancelPick(true);return;}
    const input=document.getElementById("npStationName");
    const nm=(input&&input.value.trim())||("地铁站 "+(namingStations().length+1));
    const arr=Array.isArray(window.__bcityMetroStations)?window.__bcityMetroStations.slice():[];
    // 若该线此前没有任何命名站，标记为自动线：加站后仍保留自动站（命名站替换最近自动站），避免 5 站塌成 1 站
    let hadNamed=false;for(const st of arr){const q=nearestMetroPoint(+st.x,+st.y,null);if(q&&q.line===snap.line){hadNamed=true;break;}}
    if(!hadNamed&&metro[snap.line])metro[snap.line].auto=true;
    arr.push({name:nm,x:Math.round(snap.x),y:Math.round(snap.y)});
    window.__bcityMetroStations=arr;
    saveWorld();
    namingPick=null;namingStationLine=null;
    if(input)input.value="";
    namingCancelPick(true);namingRenderAll();requestRender();
    toast("已加站："+nm+"（吸附地铁线，偏移 "+Math.round(snap.dist)+" m）");
  }
}
function namingSyncPickUI(){
  const hint=document.getElementById("npPickHint"),txt=document.getElementById("npPickText");
  if(hint){
    if(namingPick){
      hint.classList.add("on");
      let s="";
      if(namingPick.type==="poi")s="点击地图选择挂牌位置；再点「地图选点」或按 Esc 取消";
      else{
        const nmEl=document.getElementById("npStationName");const nm=nmEl&&nmEl.value.trim();
        s="点击地图任意位置 → 自动吸附"+(namingPick.line!==null&&namingPick.line!==undefined?("到地铁 "+(namingPick.line+1)+" 号线"):"到最近地铁线")+"并加站；站名："+(nm||"（留空自动命名）");
      }
      if(txt)txt.textContent=s;
    }else hint.classList.remove("on");
  }
  const pb=document.getElementById("npPoiPick");
  if(pb)pb.textContent=(namingPick&&namingPick.type==="poi")?"取消选点":(namingPoiPos?"重选位置":"地图选点");
  document.querySelectorAll("#namingPanel [data-np-line]").forEach(b=>b.classList.toggle("on",!!(namingPick&&namingPick.type==="metro"&&+b.dataset.npLine===namingPick.line)));
}
function namingRenderAll(){
  namingRenderPoiList();namingRenderAmenList();namingRenderRoadLists();namingRenderMetro();
  namingRenderPoiCats();namingRenderPoiForm();namingSyncPickUI();
  const cb=document.getElementById("npNamesOn");if(cb)cb.checked=!!namesOn;
}
function namingOpenPanel(){
  if(tool!=="naming")tool="naming";
  if(typeof reportSetOpen==="function"&&report&&!report.classList.contains("collapsed"))reportSetOpen(false);
  namingOpen=true;
  namingClosePoiForm();namingPick=null;namingStationLine=null;
  const p=document.getElementById("namingPanel");if(p)p.classList.add("on");
  namingRenderAll();syncToolUI();requestRender();
}
function namingClosePanel(keepTool){
  namingOpen=false;namingPick=null;namingStationLine=null;namingPoiEdit=-1;namingPoiPos=null;
  const p=document.getElementById("namingPanel");if(p)p.classList.remove("on");
  if(!keepTool)tool="cursor";
  syncToolUI();requestRender();
}
function namingInit(){
  if(namingInit._done)return;namingInit._done=true;
  const $=id=>document.getElementById(id);
  const bind=(id,fn)=>{const el=$(id);if(el)el.onclick=fn;};
  bind("npClose",()=>namingClosePanel());
  bind("npClose2",()=>namingClosePanel());
  bind("npSave",()=>{saveWorld();namingClosePanel();toast("已保存命名与挂牌");});
  bind("npPoiNew",()=>namingOpenPoiForm());
  bind("npPoiCancel",()=>{namingClosePoiForm();namingRenderAll();});
  bind("npPoiPick",()=>{
    if(namingPick&&namingPick.type==="poi"){namingCancelPick();namingRenderPoiForm();return;}
    namingPick={type:"poi"};namingStationLine=null;
    namingRenderPoiForm();namingSyncPickUI();requestPreview();
  });
  bind("npPickCancel",()=>{namingCancelPick();namingRenderPoiForm();});
  bind("npRoadRec",()=>namingFillRoadRecs());
  bind("npRoadSaveAll",()=>namingSaveAllRoads());
  const poiForm=$("npPoiForm");if(poiForm)poiForm.onsubmit=e=>{e.preventDefault();namingSavePoiForm();};
  const stForm=$("npStationForm");if(stForm)stForm.onsubmit=e=>{e.preventDefault();namingArmStationPick(null);};
  const stName=$("npStationName");if(stName)stName.addEventListener("input",()=>namingSyncPickUI());
  const namesCb=$("npNamesOn");
  if(namesCb){
    namesCb.checked=!!namesOn;
    namesCb.onchange=()=>{
      namesOn=!!namesCb.checked;
      try{localStorage.setItem("bcity-names-on",namesOn?"1":"0");}catch(e){}
      requestRender();
      toast(namesOn?"地名显示：开（路名/桥名/站名）":"地名显示：关（路名/桥名/站名隐藏）");
    };
  }
  const panel=$("namingPanel");
  if(panel)panel.addEventListener("keydown",e=>{
    if(e.key==="Escape"){e.preventDefault();e.stopPropagation();if(namingPick){namingCancelPick();namingRenderPoiForm();}else namingClosePanel();}
  });
  namingRenderAll();
  // 只读/测试辅助 API（真实交互仍走面板 + 地图点击；不提供绕过 UI 的写入口）
  window.__bcityNaming={
    open:namingOpenPanel,close:()=>namingClosePanel(),toggle:()=>namingOpen?namingClosePanel():namingOpenPanel(),
    isOpen:()=>namingOpen,
    namesOn:()=>!!namesOn,
    setNamesOn(v){if(!DBG_API)return namesOn;namesOn=!!v;try{localStorage.setItem("bcity-names-on",namesOn?"1":"0");}catch(e){}const cb=document.getElementById("npNamesOn");if(cb)cb.checked=namesOn;requestRender();return namesOn;},
    rows:()=>namingRoadRows().map(r=>({key:r.key,kind:r.kind,road:r.road,level:r.level,len:Math.round(r.len),title:r.title,rec:r.rec,current:namingEntryNameForRow(r)})),
    stations:()=>namingStations().map(s=>({name:s.name,x:s.x,y:s.y,index:s.index})),
    snap:(x,y,line)=>nearestMetroPoint(x,y,line===undefined?null:line),
    state:()=>({
      open:namingOpen,pick:namingPick?{type:namingPick.type,line:namingPick.line==null?null:namingPick.line}:null,
      poiEdit:namingPoiEdit,poiPos:namingPoiPos,poiCat:namingPoiCat,stationLine:namingStationLine,tool,namesOn:!!namesOn,
      pois:Array.isArray(window.__bcityPOIs)?window.__bcityPOIs.slice():null,
      roadNames:Array.isArray(window.__bcityRoadNames)?window.__bcityRoadNames.slice():null,
      metroStations:Array.isArray(window.__bcityMetroStations)?window.__bcityMetroStations.slice():null,
      amenities:amenities.map(a=>({type:a.type,name:a.name||"",x:a.x,y:a.y})),
      labels:window.__bcityLabels?{drawn:window.__bcityLabels.drawn,names:(window.__bcityLabels.names||[]).slice(),roads:window.__bcityLabels.roads,bridges:window.__bcityLabels.bridges,stations:window.__bcityLabels.stations,stationDots:window.__bcityLabels.stationDots}:null
    }),
  };
}
loadWorld();loadPreset();resize();initTime();namingInit();
try{syncToolUI();}catch(e){}
if(qs.has("notutorial")){const tel=document.getElementById("tutorial");if(tel)tel.style.display="none";}
else tutorialShow(qs.has("tutorial"));
initGuide();window.__bcityGuide={state:guideDebug,render:()=>renderGuide(true),expand:()=>{guideMin=false;guideWriteMin(false);renderGuide(true);},collapse:()=>{guideMin=true;guideWriteMin(true);renderGuide(true);}};
advInit();window.__bcityAdv={state:advDebug};
{const mp=document.getElementById("metroPanel");if(mp){mp.addEventListener("click",metroPanelClick);mp.addEventListener("change",metroPanelChange);mp.addEventListener("keydown",metroPanelKey);}try{syncMetroUI();}catch(e){}}
window.__bcityMetro={state:()=>{const net=metroNetworkData();return{sel:metroSel,mode:metroMode,pending:metroPending.map(p=>({x:Math.round(p.x),y:Math.round(p.y)})),cover:metroCoverOn,panelOn:!!(document.getElementById("metroPanel")&&document.getElementById("metroPanel").classList.contains("on")),lines:metro.map((m,i)=>({i,pts:(m.pts||[]).length,auto:!!m.auto,loop:!!m.loop,name:m.name||"",color:m.color||METRO_COLORS[i%METRO_COLORS.length],extra:(m.extraStations||[]).length,drop:(m.dropStations||[]).length})),net:net.map(L=>({id:L.id,name:L.name,color:L.color,loop:L.loop,autoMode:L.autoMode,km:+(metroLineLen(L.pts)/1000).toFixed(2),stations:L.stations.map(s=>({x:Math.round(s.x),y:Math.round(s.y),name:s.name||"",kind:s.kind||"auto"}))})),summary:metroPanelSummary(net),bodyText:(document.getElementById("metroBody")?.textContent||"").replace(/\s+/g," ").trim().slice(0,1400)};}};
window.__bcityService={stats:()=>({coverage:{...serviceStats.coverage},count:{...serviceStats.count},capacity:{...serviceStats.capacity},demand:{...serviceStats.demand}}),preview:(type,x,y)=>facilityPreviewAt(type,x,y),bubble:()=>amenityBubble&&amenityBubble.a?{name:amenityDisplayName(amenityBubble.a),type:amenityBubble.a.type,x:amenityBubble.a.x,y:amenityBubble.a.y,weight:Math.round(Number(amenityBubble.a._weight)||0),capacity:amenityBubble.a.capacity,radius:amenityBubble.a.radius}:null,hover:()=>amenityHover?{ok:amenityHover.ok,snap:amenityHover.snap,off:amenityHover.off,x:amenityHover.x,y:amenityHover.y,why:amenityHover.why}:null,pulse:()=>!!(amenityPulse&&performance.now()<amenityPulse.until),amenityAt:(x,y)=>{const a=amenityAtScreen(x,y);return a?{name:amenityDisplayName(a),type:a.type,x:a.x,y:a.y}:null;},list:()=>amenities.map(a=>({type:a.type,name:amenityDisplayName(a),x:a.x,y:a.y,capacity:a.capacity,radius:a.radius,weight:Math.round(Number(a._weight)||0)}))};
if(qs.has("ugb"))window.__bcityUGB={
  pieces:()=>ugb,stats:ugbStats,cells:()=>[...ugbSet()],
  clear(){ugb=[];ugbInvalidate();requestRender();},
  validate:(cells,anchor,kind)=>{ugbBeginOp();const r=ugbValidateOp(cells,anchor,kind);ugbEndOp();return r;},
  opPrep(x,y,r){ugbBeginOp();const cells=cellsCircle(x,y,r);const chk=ugbValidateOp(cells,{x,y},"prep");if(!chk.ok){ugbEndOp();toast(chk.why);return {ok:false,why:chk.why};}prep.push({x,y,r});ugbAbsorb(cells,{x,y});ugbEndOp();requestRender();return {ok:true,stats:ugbStats(),newPiece:!!chk.newPiece};},
  opPrepUndoable(x,y,r){ugbBeginOp();const cells=cellsCircle(x,y,r);const chk=ugbValidateOp(cells,{x,y},"prep");if(!chk.ok){ugbEndOp();return {ok:false,why:chk.why};}editStarted();const item={x,y,r};prep.push(item);recPrepAdd(item);ugbAbsorb(cells,{x,y});commitEdit("整地");ugbEndOp();saveWorld();requestRender();return {ok:true,stats:ugbStats()};},
  opLand(x,y){ugbBeginOp();const k=cellKey(x,y);const chk=ugbValidateOp([k],{x,y},"land");if(!chk.ok){ugbEndOp();toast(chk.why);return {ok:false,why:chk.why};}land.set(k,{type:"res",use:"res",level:2,color:"#e98a4b",population:280,jobs:0,landValue:40,service:{school:0,hospital:0}});ugbAbsorb([k],{x,y});recomputeService();ugbEndOp();requestRender();return {ok:true,stats:ugbStats()};},
  opAmenity:(t,x,y)=>addFacility(t,x,y),
  infer:ugbInferFromWorld
};
function roadSnapshot(){
  const g=getRoadGraph();
  const bridges=[];let total=0;
  for(const sg of g.segments){total+=Math.hypot(sg.b.x-sg.a.x,sg.b.y-sg.a.y);if(sg.bridgeSegments)bridges.push({road:sg.road,level:roads[sg.road]?.level,connected:sg.connected,componentId:sg.componentId,a:sg.a,b:sg.b,water:waterAt((sg.a.x+sg.b.x)/2,(sg.a.y+sg.b.y)/2)});}
  const degreeAt=p=>{let d=0;for(const sg of g.segments)if(Math.hypot(sg.a.x-p.x,sg.a.y-p.y)<0.8||Math.hypot(sg.b.x-p.x,sg.b.y-p.y)<0.8)d++;return d;};
  let mainDeadEnds=0;
  for(const r of roads){
    if(r.level!=="express"&&r.level!=="avenue")continue;
    if(!r.pts||r.pts.length<2)continue;
    for(const p of [r.pts[0],r.pts[r.pts.length-1]]){
      if(degreeAt(p)>=2)continue;
      if(Math.hypot(p.x-SEED.x,p.y-SEED.y)<150)continue;
      mainDeadEnds++;
    }
  }
  const widths={};for(const lvl of ["express","avenue","street","lane"])widths[lvl]=+roadWidthPx(lvl,cam.scale).toFixed(2);
  return {nodes:g.nodes,edges:g.segments,components:g.components,junctions:g.junctions,bridges,
    stats:{roads:roads.length,nodes:g.nodes.length,segments:g.segments.length,components:g.components.length,connectedComponents:g.components.filter(c=>c.connectedToSeed).length,junctions:g.junctions.length,bridges:bridges.length,totalKm:+(total/1000).toFixed(2),mainDeadEnds,widths}};
}
window.__bcityRoadAPI={get:roadSnapshot,latch:()=>roadLatch?{x:roadLatch.x,y:roadLatch.y,overlap:!!roadLatch.overlap}:null};
if(qs.has("roadsapi"))Object.assign(window.__bcityRoadAPI,{
  add:(pts,level)=>commitRoadPath(pts.map(([x,y])=>({x,y})),level||"street"),
  water:(x,y)=>waterAt(x,y),
  view:(x,y,s)=>{cam.x=x;cam.y=y;if(s)cam.scale=s;requestRender();},
  cam:()=>({x:+cam.x.toFixed(1),y:+cam.y.toFixed(1),scale:+cam.scale.toFixed(5),minScale:+minScale.toFixed(5),viewKm:+(W/cam.scale/1000).toFixed(1),w:W,h:H}),
  load:()=>({...loadState,viewKm:+(W/cam.scale/1000).toFixed(1),overlay:!!(loadingEl&&loadingEl.classList.contains('on'))}),
  hit:(a,b)=>findRoadHit(a,b),
  draw:()=>({path:path.map(q=>({x:q.x,y:q.y})),latch:roadLatch?{x:roadLatch.x,y:roadLatch.y,overlap:!!roadLatch.overlap}:null})
});
if(qs.has("c4"))window.__bcityC4={
  amenities,stats:()=>serviceStats,recompute:recomputeService,
  canPlace:(t,x,y)=>canPlaceFacility(t,x,y),
  place:(t,x,y,o)=>addFacility(t,x,y,o),
  view:v=>{serviceView=v||"";requestRender();},
  serviceAt:(x,y)=>{const k=Math.floor(x/LAND_CELL)+","+Math.floor(y/LAND_CELL);const v=land.get(k);return v&&v.service?{...v.service}:{school:0,hospital:0};},
  setCell:(x,y,pop,jobs)=>{const i=Math.floor(x/LAND_CELL),j=Math.floor(y/LAND_CELL);land.set(i+","+j,{type:"res",use:"res",level:2,color:"#e98a4b",population:pop||0,jobs:jobs||0,landValue:50,service:{school:0,hospital:0}});recomputeService();requestRender();},
  clear(){amenities.length=0;land.clear();roads.length=0;invalidateRoads();recomputeService();requestRender();}
};
if(qs.has("c7"))window.__bcityC7={
  roads,network:()=>getRoadGraph(),dist:connectedRoadDist,
  reset(){roads.length=0;land.clear();invalidateRoads();requestRender();},
  addRoad(pts,lvl="street",bridge=false){const r={pts:pts.map(p=>({x:p[0],y:p[1]})),level:lvl,br:pts.slice(1).map(()=>!!bridge)};roads.push(r);invalidateRoads();requestRender();return roads.length-1;},
  canLand:(x,y)=>connectedRoadDist(x,y)<=90,
  canFacility:(x,y)=>connectedRoadDist(x,y)<=60,
  prep,paintLand:(x,y)=>{paintLand(x,y);requestRender();},cells:()=>land.size,
  w2s:(x,y)=>w2s(x,y)
};
if(qs.has("drawdemo"))window.__bcityDemo={w2s,s2w,prep,land,buildLandSample,paintDistrictAt,terrainAt};
if(qs.has("landjson"))window.__bcityLand={cells:()=>[...land.entries()],water:(x,y)=>waterAt(x,y),terrain:(x,y)=>terrainAt(x,y),center:()=>({x:0,y:0})};
window.__bcityZones={
  stats:()=>zoneStats(),
  zones:()=>zoneCacheGet().list.map(z=>({id:z.id,type:z.type,density:z.density,cells:z.cells.slice(),connected:zoneConnected(z)})),
  cellAt:(x,y)=>land.get(Math.floor(x/LAND_CELL)+","+Math.floor(y/LAND_CELL))||null,
  brush:()=>({type:zoneType,density:zoneDensity,erase:zoneErase,size:zoneBrushSize,radius:+zoneBrushRadius().toFixed(1),bad:zoneBadCells.length}),
  setBrush:(o)=>{if(o&&o.type&&ZONE_NAMES[o.type])zoneType=o.type;if(o&&o.density)zoneDensity=Math.max(1,Math.min(3,+o.density));if(o&&o.erase!=null)zoneErase=!!o.erase;zoneInfoText();document.querySelectorAll("#zoneBar [data-zone]").forEach(x=>x.classList.toggle("on",x.dataset.zone===zoneType));document.querySelectorAll("#zoneBar [data-zdens]").forEach(x=>x.classList.toggle("on",+x.dataset.zdens===zoneDensity));const eb=document.getElementById("zoneErase");if(eb)eb.classList.toggle("on",zoneErase);requestRender();},
  reset:()=>{for(const k of [...land.keys()])if(land.get(k)&&land.get(k).zoneId)land.delete(k);invalidateZones();requestRender();},
  invalidate:invalidateZones
};
if(qs.has("nogrid"))snapGrid=false;
const SAMPLE_CFG={
  jianghui:{cx:0,cy:0,seed:11,ringR:1000,outerR:2300,bridges:2,riverDist:12,angle:.35},
  liangjiang:{cx:900,cy:2900,seed:23,ringR:1350,outerR:2200,bridges:2,riverDist:20,angle:-.25},
  shuiwang:{cx:15779,cy:8061,seed:37,ringR:1500,outerR:2350,bridges:3,riverDist:16,angle:.12}
};
function sampleBr(a,b){
  const len=Math.hypot(b.x-a.x,b.y-a.y),n=Math.max(1,Math.ceil(len/30));
  for(let k=1;k<n;k++){const t=k/n;if(waterAt(a.x+(b.x-a.x)*t,a.y+(b.y-a.y)*t))return true;}
  return false;
}
let sampleTimer=0,sampleTries=0,sampleBuilt=false;
function scheduleSample(){
  if(sampleBuilt||sampleTimer)return;
  sampleTimer=setTimeout(()=>{sampleTimer=0;if(SAMPLE)buildSample(SAMPLE);},700);
}
// C8 路径返工：样张道路由真实 DEM + 水系驱动（栅格成本 + A*），不再是合成方格。
function buildSimpleSample(kind){
  window.__sampleReady=false;
  const cfg=SAMPLE_CFG[kind]||SAMPLE_CFG.jianghui;
  const qx=parseFloat(qs.get("cx")||""),qy=parseFloat(qs.get("cy")||"");
  const cx=isFinite(qx)?qx:cfg.cx,cy=isFinite(qy)?qy:cfg.cy;
  // DEM 未就绪就重试，避免在灰色兜底上生成空城
  {
    let miss=0;
    for(let i=0;i<5;i++)for(let j=0;j<5;j++){
      if(demAt(cx-2000+i*1000,cy-1400+j*700)===null)miss++;
    }
    if(miss>3){
      window.__sampleTries=(window.__sampleTries||0)+1;
      if(window.__sampleTries<80)setTimeout(()=>buildSimpleSample(kind),700);
      return;
    }
    window.__sampleTries=0;
  }
  const isWater=(x,y)=>{if(waterAt(x,y))return true;const e=demAt(x,y);return e!==null&&e<1;};
  const okP=p=>{
    if(isWater(p.x,p.y))return false;
    const e=demAt(p.x,p.y);if(e===null||e<0||e>700)return false;
    const ex=demAt(p.x+25,p.y),ey=demAt(p.x,p.y+25);
    if(ex===null||ey===null)return false;
    return Math.max(Math.abs(ex-e),Math.abs(ey-e))/25<=0.14;
  };
  const snap=p=>{
    if(okP(p))return p;
    const dx=-p.x+ (p.x-cx)*0, dy=0;
    for(let d=20;d<=180;d+=20){
      const q={x:p.x+(cx-p.x)/Math.hypot(cx-p.x,cy-p.y)*d,y:p.y+(cy-p.y)/Math.hypot(cx-p.x,cy-p.y)*d};
      if(okP(q))return q;
    }
    return null;
  };
  const out=[];
  const addPoly=(pts,level)=>{
    const clean=[];for(const p of pts){const q=clean[clean.length-1];if(!q||Math.hypot(p.x-q.x,p.y-q.y)>15)clean.push(p);}
    if(clean.length<2)return;
    const br=[];for(let i=1;i<clean.length;i++)br.push(sampleBr(clean[i-1],clean[i]));
    out.push({pts:clean,level,br});
  };
  const addRun=(pts,level)=>{
    let run=[];
    const flush=()=>{if(run.length>1)addPoly(run.slice(),level);run=[];};
    for(const p0 of pts){const p=snap(p0);if(p)run.push(p);else flush();}
    flush();
  };
  const chaikinPts=(pts,it)=>{
    for(let k=0;k<it;k++){
      const o=[pts[0]];
      for(let i=1;i<pts.length;i++){
        const a=pts[i-1],b=pts[i];
        o.push({x:.75*a.x+.25*b.x,y:.75*a.y+.25*b.y});
        o.push({x:.25*a.x+.75*b.x,y:.25*a.y+.75*b.y});
      }
      o.push(pts[pts.length-1]);
      pts=o;
    }
    return pts;
  };
  const R0=cfg.ringR||1100;
  // 1) 手写环：不规则 16 边，闭合平滑，贴岸吸附
  {
    const rr=[1180,1110,1050,1120,1210,1150,1080,1010,1090,1190,1240,1160,1080,1020,1100,1170];
    const raw=[];
    for(let k=0;k<16;k++){
      const a=k*Math.PI/8-Math.PI/2;
      raw.push({x:cx+Math.cos(a)*rr[k],y:cy+Math.sin(a)*rr[k]});
    }
    raw.push(raw[0]);
    addRun(chaikinPts(raw,2),"express");
  }
  // 2) 放射：8 条（大道）
  {
    for(let k=0;k<8;k++){
      const a=k*Math.PI/4-Math.PI/2+0.12;
      const pts=[];
      for(let d=100;d<=R0*1.05;d+=60)pts.push({x:cx+Math.cos(a)*d,y:cy+Math.sin(a)*d});
      addRun(pts,"avenue");
    }
  }
  // 3) 老城：两组错角小街区（主街）
  {
    const blocks=[[0,-90,15,150,4],[110,150,-38,160,4],[-220,240,6,170,3]];
    for(const [ox,oy,ang,sp,n] of blocks){
      const ca2=Math.cos(ang*Math.PI/180),sa2=Math.sin(ang*Math.PI/180);
      const P=(u,v)=>({x:cx+ox+u*ca2-v*sa2,y:cy+oy+u*sa2+v*ca2});
      for(let i=-n;i<=n;i++){
        const a1=[],b1=[];
        for(let j=-n;j<=n;j++){a1.push(P(i*sp,j*sp));b1.push(P(j*sp,i*sp));}
        addRun(a1,"street");addRun(b1,"street");
      }
    }
  }
  // 4) 新城：旋转网格（支路/部分主街）
  {
    const ang=0.14,ca2=Math.cos(ang),sa2=Math.sin(ang),SP=250;
    for(let axis=0;axis<2;axis++)for(let k=-4;k<=4;k++){
      const pts=[];
      for(let s=-1100;s<=1100;s+=80){
        const u=axis===0?s:k*SP,v=axis===0?k*SP:s;
        pts.push({x:cx+u*ca2-v*sa2,y:cy+u*sa2+v*ca2});
      }
      addRun(pts,(k%2===0&&axis===0)?"street":"lane");
    }
  }
  // 5) 外围村道
  for(let k=0;k<10;k++){
    const a=k*Math.PI/5+0.3;
    const pts=[];
    for(let d=R0+120;d<=R0+700;d+=80)pts.push({x:cx+Math.cos(a)*d,y:cy+Math.sin(a)*d});
    addRun(pts,"lane");
  }
  // 6) 桥：从城区向任意方向找最短过江跨，桥头接环 + 对岸小村
  {
    const ring=out.find(r=>r.level==="express");
    let best=null;
    for(let k=0;k<48;k++){
      const a=k*Math.PI/24,ux=Math.cos(a),uy=Math.sin(a);
      let d1=-1;
      for(let d=100;d<2600;d+=20){if(isWater(cx+ux*d,cy+uy*d)){d1=d;break;}}
      if(d1<0)continue;
      let d2=-1;
      for(let d=d1+20;d<d1+1900;d+=20){if(!isWater(cx+ux*d,cy+uy*d)){d2=d;break;}}
      if(d2<0)continue;
      const len=d2-d1;if(len<420||len>1900)continue;
      if(!best||len<best.len)best={a,len,d1,d2};
    }
    if(best){
      const ux=Math.cos(best.a),uy=Math.sin(best.a);
      const A={x:cx+ux*(best.d1-25),y:cy+uy*(best.d1-25)};
      const B={x:cx+ux*(best.d2+25),y:cy+uy*(best.d2+25)};
      addPoly([A,B],"express");
      if(ring){
        let nn=null,nd=1500;
        for(const q of ring.pts){
          const d=Math.hypot(q.x-A.x,q.y-A.y);
          if(d<nd)nd=d,nn=q;
        }
        if(nn)addPoly([A,nn],"avenue");
      }
      const vx=B.x-210,vy=B.y;
      addPoly([B,{x:vx+110,y:vy}],"street");
      for(const off of [-110,110])addPoly([{x:vx+off,y:vy-170},{x:vx+off,y:vy+170}],"street");
      for(const oy of [-170,0,170])addPoly([{x:vx-110,y:vy+oy},{x:vx+110,y:vy+oy}],"lane");
    }
  }
  // 7) 剪悬空短枝
  {
    const keep=[];
    for(let ri=0;ri<out.length;ri++){
      const r=out[ri],pts=r.pts;let len=0;
      for(let k=1;k<pts.length;k++)len+=Math.hypot(pts[k].x-pts[k-1].x,pts[k].y-pts[k-1].y);
      let conn=0;
      for(const e of [pts[0],pts[pts.length-1]]){
        let hit=false;
        for(let oj=0;oj<out.length&&!hit;oj++){
          if(oj===ri)continue;const o=out[oj];
          for(let k=1;k<o.pts.length;k++){
            const a2=o.pts[k-1],b2=o.pts[k],dx=b2.x-a2.x,dy=b2.y-a2.y,L=dx*dx+dy*dy;
            if(L<1)continue;
            let t=((e.x-a2.x)*dx+(e.y-a2.y)*dy)/L;t=Math.max(0,Math.min(1,t));
            if(Math.hypot(e.x-(a2.x+dx*t),e.y-(a2.y+dy*t))<55){hit=true;break;}
          }
        }
        if(hit)conn++;
      }
      if(conn>0||len>320)keep.push(r);
    }
    out.length=0;for(const r of keep)out.push(r);
  }
  // 8) canonical 图
  const nodes=[],edges=[],idx=new Map();
  const nid=(x,y)=>{const k=Math.round(x*2)/2+","+(Math.round(y*2)/2);let v=idx.get(k);if(v===undefined){v=nodes.length;idx.set(k,v);nodes.push({x,y});}return v;};
  for(const r of out){
    const a=nid(r.pts[0].x,r.pts[0].y),b=nid(r.pts[r.pts.length-1].x,r.pts[r.pts.length-1].y);
    edges.push({a,b,level:r.level,br:r.br.slice(),pts:r.pts});
  }
  window.__bcityRoadGraph={nodes,edges};
  window.__bcityRoads=out;
  roads.length=0;prep.length=0;metro.length=0;amenities.length=0;land.clear();
  for(const r of out)roads.push(r);
  invalidateRoads();cam.x=cx;cam.y=cy;requestRender();
  const lv={express:0,avenue:0,street:0,lane:0};for(const r of roads)lv[r.level]=(lv[r.level]||0)+1;
  if(LANDSAMPLE)buildLandSample();
  else window.__sampleReady=true;
  document.title=`C8 ${kind} t${qs.get("t")||0} r${roads.length} e${lv.express} a${lv.avenue} s${lv.street} l${lv.lane} g${edges.length}`;
}
function buildSample(kind){
  buildSimpleSample(kind);return;
  const cfg=SAMPLE_CFG[kind]||SAMPLE_CFG.jianghui;
  const qx=parseFloat(qs.get("cx")||""),qy=parseFloat(qs.get("cy")||"");
  let cx=isFinite(qx)?qx:cfg.cx,cy=isFinite(qy)?qy:cfg.cy;
  if(!isFinite(qx)||!isFinite(qy)){
    const S=100,G=121,GA=121,N0=G*GA;
    const pe=new Float32Array(N0),pw=new Uint8Array(N0),pd=new Uint8Array(N0).fill(99);
    let miss=0;
    for(let r=0;r<GA;r++)for(let c=0;c<G;c++){
      const x=cfg.cx-S*G/2+(c+.5)*S,y=cfg.cy+S*GA/2-(r+.5)*S;
      const e=demAt(x,y),i=r*G+c;
      if(e===null){miss++;pe[i]=-1;}else pe[i]=e;
      if((e!==null&&e<1)||waterAt(x,y))pw[i]=1;
    }
    if(miss>N0*0.2){sampleTries++;if(sampleTries<30)scheduleSample();return;}
    for(let i=0;i<N0;i++)if(pe[i]<0)pw[i]=1;
    const ps=new Uint8Array(N0);
    for(let r=1;r<GA-1;r++)for(let c=1;c<G-1;c++){
      const i=r*G+c;if(pw[i])continue;
      const sl=Math.max(Math.abs(pe[i]-pe[i-1]),Math.abs(pe[i]-pe[i+1]),Math.abs(pe[i]-pe[i-G]),Math.abs(pe[i]-pe[i+G]))/S;
      if(pe[i]<700&&sl<0.14)ps[i]=1;
    }
    const q0=[];for(let i=0;i<N0;i++)if(pw[i]){pd[i]=0;q0.push(i);}
    let h0=0;
    while(h0<q0.length){
      const i=q0[h0++],r=(i/G)|0,c=i%G,d=pd[i];
      if(d>=40)continue;
      for(const [dr,dc] of [[1,0],[-1,0],[0,1],[0,-1]]){
        const nr=r+dr,nc=c+dc;
        if(nr<0||nc<0||nr>=GA||nc>=G)continue;
        const j=nr*G+nc;if(pd[j]>d+1){pd[j]=d+1;q0.push(j);}
      }
    }
    const P=new Int32Array((G+1)*(GA+1));
    for(let r=0;r<GA;r++)for(let c=0;c<G;c++)P[(r+1)*(G+1)+c+1]=ps[r*G+c]+P[r*(G+1)+c+1]+P[(r+1)*(G+1)+c]-P[r*(G+1)+c];
    const rad=20;
    let best=null;
    for(let r=rad;r<GA-rad;r++)for(let c=rad;c<G-rad;c++){
      const i=r*G+c;if(pw[i])continue;
      const cnt=P[(r+rad+1)*(G+1)+c+rad+1]-P[(r-rad)*(G+1)+c+rad+1]-P[(r+rad+1)*(G+1)+c-rad]+P[(r-rad)*(G+1)+c-rad];
      const frac=cnt/((2*rad+1)*(2*rad+1));
      const wx=cfg.cx-S*G/2+(c+.5)*S,wy=cfg.cy+S*GA/2-(r+.5)*S;
      const dd=Math.hypot(wx-cfg.cx,wy-cfg.cy);
      if(dd>3800)continue;
      let ew=0,ns=0;
      for(const [dr2,dc2] of [[0,1],[0,-1],[1,0],[-1,0]]){
        for(let s2=6;s2<=30;s2++){
          const rr=r+dr2*s2,cc=c+dc2*s2;
          if(rr<0||cc<0||rr>=GA||cc>=G)break;
          if(pw[rr*G+cc]){if(dr2)ns++;else ew++;break;}
        }
      }
      const sc=frac*3-Math.abs(pd[i]-20)*0.02-dd/6000+ (ew>=2?0.5:0)+(ns>=2?0.25:0);
      if(!best||sc>best.sc)best={sc,x:wx,y:wy};
    }
    if(best){cx=best.x;cy=best.y;}
  }
  const CELL=25,GW=200,GH=113,N=GW*GH,W5=GW*CELL,H5=GH*CELL;
  const x0=cx-W5/2,y1=cy+H5/2;
  const X=c=>x0+(c+.5)*CELL,Y=r=>y1-(r+.5)*CELL;
  const C=x=>Math.round((x-x0)/CELL-.5),R=y=>Math.round((y1-y)/CELL-.5);
  const ok=(r,c)=>r>=0&&c>=0&&r<GH&&c<GW;
  const elev=new Float32Array(N),slope=new Float32Array(N),water=new Uint8Array(N),near=new Uint8Array(N),zone=new Uint8Array(N),comp=new Int32Array(N).fill(-1);
  let miss=0,wc=0;
  for(let r=0;r<GH;r++){const yv=Y(r);for(let c=0;c<GW;c++){
    const i=r*GW+c,e=demAt(X(c),yv);
    if(e===null){miss++;elev[i]=-1;}else elev[i]=e;
    if(waterAt(X(c),yv)||(e!==null&&e<1)){water[i]=1;wc++;}
  }}
  if(miss>N*0.03){sampleTries++;if(sampleTries<30)scheduleSample();return;}
  sampleTries=0;sampleBuilt=true;
  for(let r=0;r<GH;r++)for(let c=0;c<GW;c++){
    const i=r*GW+c;let s=0;
    if(elev[i]<0)continue;
    if(c>1)s=Math.max(s,Math.abs(elev[i]-elev[i-2])/(CELL*2));
    if(c<GW-2)s=Math.max(s,Math.abs(elev[i]-elev[i+2])/(CELL*2));
    if(r>1)s=Math.max(s,Math.abs(elev[i]-elev[i-GW*2])/(CELL*2));
    if(r<GH-2)s=Math.max(s,Math.abs(elev[i]-elev[i+GW*2])/(CELL*2));
    slope[i]=s;
  }
  for(let i=0;i<N;i++)if(elev[i]<0||water[i])slope[i]=9;
  {
    const q=[];
    for(let i=0;i<N;i++)if(water[i])q.push(i);
    let head=0;
    for(let d=0;d<4;d++){
      const end=q.length;
      for(;head<end;head++){
        const i=q[head],r=(i/GW)|0,c=i%GW;
        for(const [dr,dc] of [[1,0],[-1,0],[0,1],[0,-1]]){
          const nr=r+dr,nc=c+dc;if(!ok(nr,nc))continue;
          const j=nr*GW+nc;if(water[j]||near[j])continue;
          near[j]=1;q.push(j);
        }
      }
    }
  }
  const dw=new Uint8Array(N).fill(99);
  {
    const q=[];for(let i=0;i<N;i++)if(water[i]){dw[i]=0;q.push(i);}
    let head=0;
    while(head<q.length){
      const i=q[head++],r=(i/GW)|0,c=i%GW,d=dw[i];
      if(d>=60)continue;
      for(const [dr,dc] of [[1,0],[-1,0],[0,1],[0,-1]]){
        const nr=r+dr,nc=c+dc;if(!ok(nr,nc))continue;
        const j=nr*GW+nc;if(dw[j]>d+1){dw[j]=d+1;q.push(j);}
      }
    }
  }
  const compSize=[];
  for(let i=0;i<N;i++)if(!water[i]&&comp[i]<0){
    const id=compSize.length,st=[i];comp[i]=id;let sz=0;
    while(st.length){
      const k=st.pop();sz++;
      const r=(k/GW)|0,c=k%GW;
      for(const [dr,dc] of [[1,0],[-1,0],[0,1],[0,-1]]){
        const nr=r+dr,nc=c+dc;if(!ok(nr,nc))continue;
        const m=nr*GW+nc;if(water[m]||comp[m]>=0)continue;
        comp[m]=id;st.push(m);
      }
    }
    compSize.push(sz);
  }
  const cost=new Float32Array(N);
  for(let i=0;i<N;i++){
    if(water[i]){cost[i]=1e6;continue;}
    if(elev[i]<0||elev[i]>700){cost[i]=1e6;continue;}
    const s=slope[i];let p=1+(s/0.05)*(s/0.05)*6;
    if(s>0.14)p+=30;
    if(s>0.22)p=1e6;
    if(near[i])p+=4;
    if(elev[i]>250)p+=4;
    cost[i]=p;
  }
  let costPass=0;for(let i=0;i<N;i++)if(cost[i]<1e6)costPass++;
  const gs=new Float32Array(N),from=new Int32Array(N),seen=new Uint8Array(N);
  const hf=new Float64Array(N*4),hi=new Int32Array(N*4);
  let hn=0,popF=0,popI=0;
  const hpush=(f,i)=>{
    if(hn>=hf.length-2)return;
    let k=hn++;hf[k]=f;hi[k]=i;
    while(k>0){const p=(k-1)>>1;if(hf[p]<=hf[k])break;
      let t=hf[p];hf[p]=hf[k];hf[k]=t;
      t=hi[p];hi[p]=hi[k];hi[k]=t;k=p;}
  };
  const hpop=()=>{
    popF=hf[0];popI=hi[0];hn--;
    if(hn>0){
      hf[0]=hf[hn];hi[0]=hi[hn];
      let k=0;
      for(;;){const l=2*k+1,r=l+1;let m=k;
        if(l<hn&&hf[l]<hf[m])m=l;
        if(r<hn&&hf[r]<hf[m])m=r;
        if(m===k)break;
        let t=hf[m];hf[m]=hf[k];hf[k]=t;
        t=hi[m];hi[m]=hi[k];hi[k]=t;k=m;}
    }
  };
  function astar(sr,sc,gr,gc){
    if(!ok(sr,sc)||!ok(gr,gc))return null;
    const s=sr*GW+sc,g=gr*GW+gc;
    if(s===g||cost[s]>=1e6||cost[g]>=1e6)return null;
    gs.fill(1e30);from.fill(-1);seen.fill(0);
    hn=0;hpush(0,s);gs[s]=0;
    let iter=0;
    while(hn>0&&iter++<70000){
      hpop();
      const i=popI;
      if(seen[i])continue;seen[i]=1;
      if(i===g)break;
      const r=(i/GW)|0,c=i%GW,gi=gs[i];
      for(let dr=-1;dr<=1;dr++)for(let dc=-1;dc<=1;dc++){
        if(!dr&&!dc)continue;
        const nr=r+dr,nc=c+dc;
        if(nr<0||nc<0||nr>=GH||nc>=GW)continue;
        const j=nr*GW+nc,cj=cost[j];if(cj>=1e6)continue;
        if(dr&&dc&&(cost[r*GW+nc]>=1e6||cost[nr*GW+c]>=1e6))continue;
        const ng=gi+(dr&&dc?CELL*1.4142:CELL)*cj;
        if(ng<gs[j]){gs[j]=ng;from[j]=i;hpush(ng+Math.hypot((nc-gc)*CELL,(nr-gr)*CELL)*1.08,j);}
      }
    }
    if(from[g]<0)return null;
    const out=[];let k=g;
    while(k!==s&&k>=0){out.push([(k/GW)|0,k%GW]);k=from[k];}
    if(k!==s)return null;
    out.push([sr,sc]);
    return out.reverse();
  }
  const cellPt=([r,c])=>({x:X(c),y:Y(r)});
  function rdp(pts,eps){
    if(pts.length<3)return pts;
    const keep=new Uint8Array(pts.length);keep[0]=keep[pts.length-1]=1;
    const st=[[0,pts.length-1]];
    while(st.length){
      const [a,b]=st.pop();
      let md=0,mi=-1;
      const ax=pts[a].x,ay=pts[a].y,bx=pts[b].x,by=pts[b].y;
      const dx=bx-ax,dy=by-ay,L=Math.hypot(dx,dy)||1;
      for(let i=a+1;i<b;i++){
        const d=Math.abs((pts[i].x-ax)*dy-(pts[i].y-ay)*dx)/L;
        if(d>md){md=d;mi=i;}
      }
      if(md>eps){keep[mi]=1;st.push([a,mi],[mi,b]);}
    }
    const out=[];for(let i=0;i<pts.length;i++)if(keep[i])out.push(pts[i]);
    return out;
  }
  const chaikin=(pts,it)=>{
    for(let k=0;k<it;k++){
      const out=[pts[0]];
      for(let i=1;i<pts.length;i++){
        const a=pts[i-1],b=pts[i];
        out.push({x:.75*a.x+.25*b.x,y:.75*a.y+.25*b.y});
        out.push({x:.25*a.x+.75*b.x,y:.25*a.y+.75*b.y});
      }
      out.push(pts[pts.length-1]);
      pts=out;
    }
    return pts;
  };
  const passLine=(a,b)=>{
    const n=Math.max(1,Math.ceil(Math.hypot(b.x-a.x,b.y-a.y)/CELL));
    for(let k=0;k<=n;k++){
      const x=a.x+(b.x-a.x)*k/n,y=a.y+(b.y-a.y)*k/n;
      const r=R(y),c=C(x);if(!ok(r,c))return false;
      const i=r*GW+c;if(water[i]||elev[i]<0||elev[i]>700||slope[i]>0.14)return false;
    }
    return true;
  };
  const passAll=pts=>{for(let i=0;i<pts.length;i++){if(i&&!passLine(pts[i-1],pts[i]))return false;}return true;};
  const roadsNew=[];
  const addCells=(cells,level)=>{
    if(!cells||cells.length<2)return;
    let pts=cells.map(cellPt);
    pts=rdp(pts,30);
    pts=chaikin(pts,2);
    const br=[];for(let i=1;i<pts.length;i++)br.push(sampleBr(pts[i-1],pts[i]));
    roadsNew.push({pts,level,br});
  };
  const addPoly=(pts,level)=>{
    const clean=[];for(const p of pts){const q=clean[clean.length-1];if(!q||Math.hypot(p.x-q.x,p.y-q.y)>CELL*0.5)clean.push(p);}
    if(clean.length<2)return;
    const br=[];for(let i=1;i<clean.length;i++)br.push(sampleBr(clean[i-1],clean[i]));
    roadsNew.push({pts:clean,level,br});
  };
  const compOf=(r,c)=>comp[r*GW+c];
  const pick=(tr,tc,rad,cc0)=>{
    let best=null;
    for(let r=Math.max(1,tr-rad);r<=Math.min(GH-2,tr+rad);r++)for(let c=Math.max(1,tc-rad);c<=Math.min(GW-2,tc+rad);c++){
      const i=r*GW+c;
      if(water[i]||elev[i]<0||elev[i]>700||slope[i]>0.10)continue;
      const d=Math.hypot((c-tc)*CELL,(r-tr)*CELL);
      const sc=d+slope[i]*1800+(cc0>=0&&comp[i]!==cc0?500:0)+Math.abs(dw[i]-(cfg.riverDist||20))*7;
      if(!best||sc<best.sc)best={r,c,sc};
    }
    return best?[best.r,best.c]:null;
  };
  // 选城心：窗口内可建设面积最大的格子（距窗口中心 ≤1.4km），避免落在小台地
  const build=new Uint8Array(N);
  for(let i=0;i<N;i++)if(!water[i]&&elev[i]>=0&&elev[i]<=600&&slope[i]<=0.14)build[i]=1;
  const P=new Int32Array((GW+1)*(GH+1));
  for(let r=0;r<GH;r++)for(let c=0;c<GW;c++){
    const b=build[r*GW+c];
    P[(r+1)*(GW+1)+c+1]=b+P[r*(GW+1)+c+1]+P[(r+1)*(GW+1)+c]-P[r*(GW+1)+c];
  }
  let bestC=null;
  {
    const rad=28;
    for(let r=rad;r<GH-rad;r++)for(let c=rad;c<GW-rad;c++){
      const i=r*GW+c;if(!build[i])continue;
      const dd=Math.hypot((r-GH/2)*CELL,(c-GW/2)*CELL);
      if(dd>1400)continue;
      const cnt=P[(r+rad+1)*(GW+1)+c+rad+1]-P[(r-rad)*(GW+1)+c+rad+1]-P[(r+rad+1)*(GW+1)+c-rad]+P[(r-rad)*(GW+1)+c-rad];
      const sc=cnt-dd*2-Math.abs(dw[i]-28)*40;
      if(!bestC||sc>bestC.sc)bestC={r,c,sc};
    }
  }
  const center=bestC?[bestC.r,bestC.c]:pick((GH/2)|0,(GW/2)|0,40,-1);
  if(!center)return;
  // 1) 可建设域：从中心 BFS（非水、坡度<12%、<600m），城市范围由地形决定
  const city=new Uint8Array(N);
  {
    const seen=new Uint8Array(N);
    const q=[center[0]*GW+center[1]];seen[q[0]]=1;
    let head=0;
    while(head<q.length){
      const i=q[head++],r=(i/GW)|0,c=i%GW;
      if(Math.hypot((r-center[0])*CELL,(c-center[1])*CELL)>2400)continue;
      if(water[i]||elev[i]<0||elev[i]>600||slope[i]>0.14)continue;
      city[i]=1;
      for(const [dr,dc] of [[1,0],[-1,0],[0,1],[0,-1]]){
        const nr=r+dr,nc=c+dc;if(!ok(nr,nc))continue;
        const j=nr*GW+nc;if(seen[j])continue;seen[j]=1;
        if(water[j]||elev[j]<0||elev[j]>600||slope[j]>0.14)continue;
        q.push(j);
      }
    }
  }
  // 2) 环：半径随可建设地收缩；遇水/山断开
  const okCell=(x,y)=>{const r2=R(y),c2=C(x);if(!ok(r2,c2))return false;const i2=r2*GW+c2;return !water[i2]&&elev[i2]>=0&&elev[i2]<=600&&slope[i2]<=0.14;};
  const ringPts=[],radii=[];
  for(let k=0;k<64;k++){
    const a=k*Math.PI/32-Math.PI/2;
    const x=cx+Math.cos(a)*cfg.ringR,y=cy+Math.sin(a)*cfg.ringR;
    ringPts.push(okCell(x,y)?{x,y}:null);
    radii.push(okCell(x,y)?cfg.ringR:0);
  }
  {
    let run=[];
    const flush=()=>{if(run.length>3)addPoly(run.slice(),"express");run=[];};
    for(let k=0;k<48;k++){
      const p=ringPts[k],n=ringPts[(k+1)%48];
      if(!p){flush();continue;}
      run.push(p);
      if(!n||Math.hypot(n.x-p.x,n.y-p.y)>380)flush();
    }
    flush();
  }
  const ringCells=[];
  for(const p of ringPts)if(p)ringCells.push([R(p.y),C(p.x)]);
  const ringRAt=()=>cfg.ringR;
  // 3) 放射（8 个方向）
  for(let k=0;k<8;k++){
    const idx=k*6;
    const p=ringPts[idx];if(!p)continue;
    const r2=R(p.y),c2=C(p.x);
    if(ok(r2,c2)&&city[r2*GW+c2])addCells(astar(center[0],center[1],r2,c2),"avenue");
  }
  // 4) 外绕：外围镇 + 相邻连接
  const outer=[];
  for(let k=0;k<8;k++){
    const idx=k*6;
    const a=idx*Math.PI/24-Math.PI/2,ux=Math.cos(a),uy=Math.sin(a);
    const d=Math.min(2350,Math.max(900,(radii[idx]||1200)*1.3));
    outer.push(pick(R(cy+uy*d),C(cx+ux*d),14,-1));
  }
  for(let k=0;k<8;k++){
    const o=outer[k];if(!o)continue;
    let best=null,bd=1e9;
    for(const tc of ringCells){const dd=Math.hypot((tc[0]-o[0])*CELL,(tc[1]-o[1])*CELL);if(dd<bd){bd=dd;best=tc;}}
    if(best)addCells(astar(best[0],best[1],o[0],o[1]),"avenue");
    const nb=outer[(k+1)%8];
    if(nb)addCells(astar(o[0],o[1],nb[0],nb[1]),"express");
  }
  const dbgA=roadsNew.length;
  // 5) 局部街道：老城有机（放射+弧）、新城网格、外围村道
  const cityPt=(x,y)=>{const r2=R(y),c2=C(x);return ok(r2,c2)&&city[r2*GW+c2]===1;};
  for(let k=0;k<18;k++){
    const a0=k*Math.PI/9+(hash(cfg.seed+k,3)-.5)*.16;
    const pts=[];
    for(let t=1;t<=5;t++){
      const rr=440*t/5*(0.95+0.08*hash(k,t*3));
      const aa=a0+(hash(k*7,t*5)-.5)*.06;
      const x=cx+Math.cos(aa)*rr,y=cy+Math.sin(aa)*rr;
      if(!okCell(x,y))break;
      pts.push({x,y});
    }
    if(pts.length>2)addPoly(pts,"street");
  }
  for(const rr of [170,280,390,480]){
    const m=16;
    for(let k=0;k<m;k++){
      const a0=k*Math.PI*2/m,a1=(k+1)*Math.PI*2/m,am=(a0+a1)/2;
      const p0={x:cx+Math.cos(a0)*rr,y:cy+Math.sin(a0)*rr};
      const p1={x:cx+Math.cos(a1)*rr,y:cy+Math.sin(a1)*rr};
      const pm={x:cx+Math.cos(am)*rr*1.01,y:cy+Math.sin(am)*rr*1.01};
      if(okCell(p0.x,p0.y)&&okCell(p1.x,p1.y)&&okCell(pm.x,pm.y))addPoly([p0,pm,p1],"street");
    }
  }
  const dbgB=roadsNew.length;
  {
    const ang=cfg.angle,ca2=Math.cos(ang),sa2=Math.sin(ang),SP=175,RM=8;
    const pt=(axis,uu,vv)=>axis===0
      ?{x:cx+uu*ca2-vv*sa2,y:cy+uu*sa2+vv*ca2}
      :{x:cx+vv*ca2-uu*sa2,y:cy+vv*sa2+uu*ca2};
    for(let axis=0;axis<2;axis++)for(let k=-RM;k<=RM;k++){
      let run=[];
      const flush=()=>{if(run.length>1)addPoly(run.slice(),(k%3===0&&axis===0)?"street":"lane");run=[];};
      for(let j=-RM-1;j<=RM+1;j++){
        const p=pt(axis,k*SP,j*SP);
        const dist=Math.hypot(p.x-cx,p.y-cy);
        const inside=dist>380&&dist<cfg.ringR*1.02&&okCell(p.x,p.y);
        if(!inside){flush();continue;}
        run.push(p);
      }
      flush();
    }
  }
  const dbgC=roadsNew.length;
  for(let k=0;k<12;k++){
    const a=k*Math.PI/6+(hash(k+9,cfg.seed)-.5)*.15;
    const rr0=cfg.ringR+120,rr1=rr0+520;
    const pts=[];
    for(let t=0;t<4;t++){
      const rr=rr0+(rr1-rr0)*t/3;
      const x=cx+Math.cos(a)*rr,y=cy+Math.sin(a)*rr;
      if(!okCell(x,y))break;
      pts.push({x,y});
    }
    if(pts.length>2)addPoly(pts,"lane");
  }
  // 6) 桥：射线找最窄跨（150–900m）；两岸都要有可建设地，桥头接路
  const trunkCells=[];
  for(const r of roadsNew)for(let i=0;i<r.pts.length;i+=2){
    const rr=R(r.pts[i].y),cc=C(r.pts[i].x);
    if(ok(rr,cc)&&!water[rr*GW+cc])trunkCells.push([rr,cc]);
  }
  const nearestRoadCell=(pt,rad)=>{
    let best=null,bd=rad;
    for(const tc of trunkCells){
      if(compOf(tc[0],tc[1])!==compOf(pt[0],pt[1]))continue;
      const d=Math.hypot((tc[0]-pt[0])*CELL,(tc[1]-pt[1])*CELL);
      if(d<bd){bd=d;best=tc;}
    }
    return best;
  };
  const farTown=(pt,ux,uy)=>{
    const px=-uy,py=ux;
    for(const off of [0,140]){
      const o={x:pt.x+px*off,y:pt.y+py*off};
      const a={x:o.x-px*340,y:o.y-py*340},b={x:o.x+px*340,y:o.y+py*340};
      if(passAll([a,o,b]))addPoly([a,o,b],"street");
      for(let s=-260;s<=260;s+=130){
        const q={x:o.x+px*s,y:o.y+py*s},q2={x:q.x+ux*110,y:q.y+uy*110};
        if(passAll([q,q2]))addPoly([q,q2],"lane");
      }
    }
  };
  const dbgD=roadsNew.length;
  const bridges=[];
  {
    const isB=(x,y)=>{const r2=R(y),c2=C(x);return ok(r2,c2)&&!water[r2*GW+c2]&&elev[r2*GW+c2]>=0&&slope[r2*GW+c2]<0.14;};
    const opts=[];
    for(let k=0;k<48;k++){
      const a=k*Math.PI/24,ux=Math.cos(a),uy=Math.sin(a);
      let d1=-1;
      for(let d=150;d<2600;d+=25){const x=cx+ux*d,y=cy+uy*d;if(waterAt(x,y)){d1=d;break;}}
      if(d1<0)continue;
      let d2=-1;
      for(let d=d1+25;d<d1+950;d+=25){const x=cx+ux*d,y=cy+uy*d;if(isB(x,y)){d2=d;break;}}
      if(d2<0)continue;
      const len=d2-d1;if(len<150||len>900)continue;
      const A=[R(cy+uy*(d1-30)),C(cx+ux*(d1-30))],B=[R(cy+uy*(d2+15)),C(cx+ux*(d2+15))];
      if(!ok(A[0],A[1])||!ok(B[0],B[1]))continue;
      if(water[A[0]*GW+A[1]]||water[B[0]*GW+B[1]])continue;
      opts.push({A,B,len,a});
    }
    opts.sort((x,y)=>x.len-y.len);
    for(const o of opts){
      if(bridges.length>=cfg.bridges)break;
      if(bridges.some(b=>Math.abs(((b.a-o.a+Math.PI*4)%(Math.PI*2))-Math.PI)<0.7))continue;
      bridges.push(o);
    }
  }
  for(const b of bridges){
    const A=cellPt(b.A),B=cellPt(b.B);
    addPoly([A,B],"express");
    const inland=(pt,other)=>{
      const dx=other[0]-pt[0],dy=other[1]-pt[1],L=Math.hypot(dx,dy)||1;
      return [-dx/L,-dy/L];
    };
    for(const [pt,other] of [[b.A,b.B],[b.B,b.A]]){
      let nn=nearestRoadCell(pt,900);
      if(!nn){
        const [ux,uy]=inland(pt,other);
        farTown(cellPt(pt),ux,uy);
        for(const r of roadsNew)for(let i=0;i<r.pts.length;i+=2){
          const rr=R(r.pts[i].y),cc=C(r.pts[i].x);
          if(ok(rr,cc)&&!water[rr*GW+cc])trunkCells.push([rr,cc]);
        }
        nn=nearestRoadCell(pt,1200);
      }
      if(nn)addCells(astar(pt[0],pt[1],nn[0],nn[1]),"avenue");
    }
  }
  // 7) 端点吸附到最近道路（T 字接入）
  const snapAny=p=>{
    let best=null,bd=90;
    for(const r of roadsNew)for(let i=1;i<r.pts.length;i++){
      const a=r.pts[i-1],b=r.pts[i],dx=b.x-a.x,dy=b.y-a.y,L=dx*dx+dy*dy;
      if(L<1)continue;
      let t=((p.x-a.x)*dx+(p.y-a.y)*dy)/L;t=Math.max(0,Math.min(1,t));
      const q={x:a.x+dx*t,y:a.y+dy*t},d=Math.hypot(p.x-q.x,p.y-q.y);
      if(d>=bd)continue;
      if(!passLine(p,q))continue;
      bd=d;best=q;
    }
    return best;
  };
  for(let ri=0;ri<roadsNew.length;ri++){
    const r=roadsNew[ri],pts=r.pts;
    if(pts.length<2)continue;
    const a2=snapAny(pts[0]),b2=snapAny(pts[pts.length-1]);
    if(a2)pts[0]=a2;
    if(b2)pts[pts.length-1]=b2;
  }
  // 8) 剪掉两端都不接、且 <320m 的悬空支路
  {
    const keep=[];
    for(let ri=0;ri<roadsNew.length;ri++){
      const r=roadsNew[ri],pts=r.pts;
      let len=0;
      for(let k=1;k<pts.length;k++)len+=Math.hypot(pts[k].x-pts[k-1].x,pts[k].y-pts[k-1].y);
      let conn=0;
      for(const e of [pts[0],pts[pts.length-1]]){
        let hit=false;
        for(let oj=0;oj<roadsNew.length&&!hit;oj++){
          if(oj===ri)continue;
          const o=roadsNew[oj];
          for(let k=1;k<o.pts.length;k++){
            const a3=o.pts[k-1],b3=o.pts[k],dx=b3.x-a3.x,dy=b3.y-a3.y,L=dx*dx+dy*dy;
            if(L<1)continue;
            let t=((e.x-a3.x)*dx+(e.y-a3.y)*dy)/L;t=Math.max(0,Math.min(1,t));
            if(Math.hypot(e.x-(a3.x+dx*t),e.y-(a3.y+dy*t))<55){hit=true;break;}
          }
        }
        if(hit)conn++;
      }
      if(conn>0||len>320)keep.push(r);
    }
    roadsNew.length=0;
    for(const r of keep)roadsNew.push(r);
  }
  // 9) canonical 路网（1km 细节、世界坐标；C10 按 LOD 读同一份）
  {
    const nodes=[],edges=[],idx=new Map();
    const nid=(x,y)=>{const k=Math.round(x*2)/2+","+(Math.round(y*2)/2);let v=idx.get(k);if(v===undefined){v=nodes.length;idx.set(k,v);nodes.push({x,y});}return v;};
    for(const r of roadsNew){
      const a=nid(r.pts[0].x,r.pts[0].y),b=nid(r.pts[r.pts.length-1].x,r.pts[r.pts.length-1].y);
      edges.push({a,b,level:r.level,br:r.br.slice(),pts:r.pts});
    }
    window.__bcityRoadGraph={nodes,edges};
    window.__bcityRoads=roadsNew;
  }
  const dbgE=roadsNew.length;
  roads.length=0;prep.length=0;metro.length=0;amenities.length=0;land.clear();
  for(const r of roadsNew)roads.push(r);
  invalidateRoads();cam.x=cx;cam.y=cy;requestRender();
  {
    const lv={express:0,avenue:0,street:0,lane:0};for(const r of roads)lv[r.level]=(lv[r.level]||0)+1;
    const cc=city.reduce((a,b)=>a+b,0);
    document.title=`C8 ${kind} t${qs.get("t")||0} dbg${dbgA}/${dbgB-dbgA}/${dbgC-dbgB}/${dbgD-dbgC}/${dbgE-dbgD} r${roads.length} e${lv.express} a${lv.avenue} s${lv.street} l${lv.lane} city${cc} br${bridges.length}`;
  }
  const lv={express:0,avenue:0,street:0,lane:0};for(const r of roads)lv[r.level]=(lv[r.level]||0)+1;

}
let TEST=null;
function buildRoadtest(){
  const cx=0,cy=0;cam.x=0;cam.y=0;
  if(TEST){for(const r of TEST){const i=roads.indexOf(r);if(i>=0)roads.splice(i,1);}}
  TEST=[];
  const add=(pts,level,br)=>{const r={pts,level,br};roads.push(r);TEST.push(r);return r;};
  add([{x:cx-2200,y:cy-1400},{x:cx+1600,y:cy-1400},{x:cx+1600,y:cy+1400}],"avenue",[false,false]);
  add([{x:cx-2200,y:cy+500},{x:cx+2600,y:cy+500}],"express",[false]);
  add([{x:cx-700,y:cy-1700},{x:cx-700,y:cy+1700}],"street",[false]);
  add([{x:cx+300,y:cy-1700},{x:cx+300,y:cy+1700}],"lane",[false]);
  add([{x:cx+1600,y:cy-1400},{x:cx+2400,y:cy-1400}],"lane",[false]);
  add([{x:cx+300,y:cy+900},{x:cx-700,y:cy+900}],"lane",[false]);
  let bp=null;
  for(let r=300;r<6000&&!bp;r+=250)for(let ang=0;ang<6.283;ang+=Math.PI/10){const x=cx+Math.cos(ang)*r,y=cy+Math.sin(ang)*r;if(waterAt(x,y)){bp={x,y};break;}}
  if(bp)add([{x:bp.x-900,y:bp.y},{x:bp.x+900,y:bp.y}],"express",[true]);
  invalidateRoads();requestRender();
}
function buildRoadRegion(){
  roads.length=0;
  const mk=(pts,lvl)=>{const br=[];for(let i=1;i<pts.length;i++)br.push(false);roads.push({pts,level:lvl,br});};
  const towns=[[0,0,2600],[35000,22000,2000],[-42000,14000,2200],[58000,-26000,2000],[-28000,-42000,1800],[12000,62000,1600]];
  const pairs=[[0,1],[0,2],[1,3],[0,4],[4,5],[2,5]];
  for(const [i,j] of pairs){
    const a=towns[i],b=towns[j];
    const mx=(a[0]+b[0])/2+(i-j)*1800,my=(a[1]+b[1])/2+(j-i)*1500;
    mk([{x:a[0],y:a[1]},{x:mx,y:my},{x:b[0],y:b[1]}],"express");
  }
  for(const [x,y,r] of towns){
    const ring=[];for(let k=0;k<=32;k++){const a=k*Math.PI*2/32;ring.push({x:x+Math.cos(a)*r,y:y+Math.sin(a)*r});}
    mk(ring,"avenue");
    for(let k=-2;k<=2;k++){
      mk([{x:x+k*r/3,y:y-r},{x:x+k*r/3,y:y+r}],"street");
      mk([{x:x-r,y:y+k*r/3},{x:x+r,y:y+k*r/3}],"lane");
    }
  }
  invalidateRoads();cam.x=0;cam.y=0;requestRender();
  window.__bcityRoads=roads;window.__bcityCam=cam;
  window.__sampleReady=true;
}
if(qs.has("roadregion"))buildRoadRegion();
if(qs.get("roadtest"))buildRoadtest();
if(SAMPLE){snapGrid=false;buildSample(SAMPLE);}
if(LANDSAMPLE&&!SAMPLE){
  let lt=0;
  const tick=()=>{
    lt++;
    if(lt>80)return;
    if(!waterMask||demAt(0,0)===null){setTimeout(tick,700);return;}
    snapGrid=false;buildLandSample();
  };
  setTimeout(tick,700);
}
if(qs.get("debug")){DBG=document.getElementById("dbg");if(DBG)DBG.style.display="block";addEventListener("error",e=>{if(DBG)DBG.textContent="ERR "+e.message;});}
const qScale=parseFloat(qs.get("scale")||""),qx=parseFloat(qs.get("cx")||""),qy=parseFloat(qs.get("cy")||"");
if(isFinite(qScale))cam.scale=Math.max(minScale,Math.min(.9,qScale));
if(isFinite(qx))cam.x=qx;if(isFinite(qy))cam.y=qy;
if(isFinite(qScale)||isFinite(qx)||isFinite(qy))requestRender();
// E17：无显式相机参数（截图/测试用）时，按已有城市内容取景；空图回种子点
if(!isFinite(qScale)&&!isFinite(qx)&&!isFinite(qy)&&!DEMO)fitOpeningView();
// 只读缓存诊断（不参与规则/存档）：DEM、模糊图、瓦片画布、地形、水系 的当前占用
window.__bcityCacheStats=()=>{
  let demBytes=0;for(const d of demCache.values())demBytes+=(d&&d.byteLength)||0;
  let blurBytes=0;for(const b of demBlur.values())for(const k in b)blurBytes+=(b[k]&&b[k].byteLength)||0;
  let tileBytes=0;const tileByRes={};for(const c of cache.values()){if(c&&c.width){const n=c.width*c.height*4;tileBytes+=n;tileByRes[c.width]=(tileByRes[c.width]||0)+1;}}
  const terrainDemBytes=terrainDem.size*128*128*4;
  const waterBytes=(waterMask?waterMask.byteLength:0)+(waterDist?waterDist.byteLength:0)+(waterDistLand?waterDistLand.byteLength:0);
  return {dem:{count:demCache.size,max:DEM_CACHE_MAX,bytes:demBytes},blur:{bytes:blurBytes},tile:{count:cache.size,max:CACHE_MAX,bytes:tileBytes,byRes:tileByRes},terrain:{demTiles:terrainDem.size,demBytes:terrainDemBytes,cells:terrainCache.size},water:{bytes:waterBytes,mask:waterMask?waterMask.byteLength:0,dist:waterDist?waterDist.byteLength:0,distLand:waterDistLand?waterDistLand.byteLength:0},estTotalBytes:demBytes+blurBytes+tileBytes+terrainDemBytes+waterBytes};
};
// 离线预烘焙接口：App 本地 DEM 下调用，返回世界 5km 瓦片的 2048 PNG（z15 细节，含地形+水色）
window.__bcityBakeWorld=async(tx,ty,res=2048)=>{
  if(!DBG_API)return {error:"debug only: add ?debug=1"}; // v223（Q39）：强制改 demZ/烘焙只留给调试
  const oldZ=demZ,oldScale=cam.scale;demZ=15;cam.scale=.32;BAKE_LAND=true;
  const d=demIdxAt(15,tx*TILE+TILE/2,ty*TILE+TILE/2);
  const keys=[];for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){loadDem(15,d.tx+dx,d.ty+dy);keys.push("15,"+(d.tx+dx)+","+(d.ty+dy));}
  const t0=performance.now();
  while(performance.now()-t0<6000){if(keys.every(k=>demCache.has(k)))break;await sleep(30);}
  const c=tile(tx,ty,res);
  const url=c.toDataURL('image/png');
  demZ=oldZ;cam.scale=oldScale;BAKE_LAND=false;refreshFallback();
  return {url,waitMs:+(performance.now()-t0).toFixed(0),dem:d.tx+","+d.ty};
};
if(BOOT_ON)bootStart();
else{boot.completed=true;boot.completedAt=performance.now();if(bootEl)bootEl.classList.add("hidden");loadWater();}

