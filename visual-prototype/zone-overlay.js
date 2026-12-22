// Zone-first slice A, dev flag: ?zones=1
// 用现有 land 区格 + C7 道路，在 D3 tick 上长建筑；只读世界，不写存档/规则。
(function(){
  const qs=new URLSearchParams(location.search);
  if(!qs.has("zones")||!qs.has("buildings"))return; // M1 只做地图基础；M2 再加建筑
  const CELL=120;
  const buildings=new Map();
  let lastTick=-1;
  let growCursor=0;
  const TYPES={res:["house","apartment","tower"],com:["shop","office"],park:["park"]};
  const SIZE={house:7,apartment:10,tower:12,shop:11,office:10,park:6};
  const FILL={house:"#fbf7ec",apartment:"#f8f3e8",tower:"#f5efe3",shop:"#fbf7ec",office:"#f8f3e8",park:"#83a36e"};
  const STROKE={house:"#4f5551",apartment:"#4c514d",tower:"#474c48",shop:"#4f5551",office:"#4c514d",park:"#5f7d55"};

  function view(){return window.__bcityWorldView;}
  function cellXY(key){const [i,j]=String(key).split(",").map(Number);return{i,j,x:(i+.5)*CELL,y:(j+.5)*CELL};}
  function segDist(px,py,a,b){
    const dx=b.x-a.x,dy=b.y-a.y,l=dx*dx+dy*dy||1;
    let t=((px-a.x)*dx+(py-a.y)*dy)/l;t=Math.max(0,Math.min(1,t));
    return Math.hypot(px-(a.x+t*dx),py-(a.y+t*dy));
  }
  function roadDist(x,y){
    let best=9999;
    for(const r of view().roads()||[]){
      const pts=r.pts||[];
      for(let k=1;k<pts.length;k++) best=Math.min(best,segDist(x,y,pts[k-1],pts[k]));
    }
    return best;
  }
  function pick(use,level){const arr=TYPES[use]||TYPES.res; if(use==="res") return level>=3?"tower":level===2?"apartment":"house"; if(use==="com") return level>=2?"office":"shop"; return arr[0];}
  function grow(){
    const cells=view().landCells()||[];
    if(!cells.length)return;
    let placed=0;
    for(let n=0;n<cells.length && placed<4;n++){
      growCursor=(growCursor+1)%cells.length;
      const c=cells[growCursor], xy=cellXY(c.key);
      if(buildings.has(c.key))continue;
      if(roadDist(xy.x,xy.y)>260)continue;
      const type=pick(c.use,c.level||1);
      buildings.set(c.key,{i:xy.i,j:xy.j,type,level:c.level||1,zone:c.use});
      placed++;
    }
  }
  function draw(ctx){
    const cam=view()?.camera?.();if(!cam)return;
    const cellPx=CELL*cam.scale;if(cellPx<7)return;
    for(const b of buildings.values()){
      const sx=(b.x??((b.i+.5)*CELL)-cam.x)*cam.scale+cam.W/2;
      const sy=(b.y??((b.j+.5)*CELL)-cam.y)*cam.scale+cam.H/2;
      const sz=Math.min(cellPx*.72,(SIZE[b.type]||7)*Math.max(.7,cam.scale*10));
      ctx.save();ctx.translate(sx,sy);ctx.rotate(((b.i*13+b.j*7)%5-2)*Math.PI/32);
      ctx.fillStyle=FILL[b.type]||"#f1ece2";ctx.globalAlpha=.98;
      if(b.type==="house"){ctx.fillRect(-sz*.38,-sz*.32,sz*.76,sz*.64);}
      else if(b.type==="apartment"){ctx.fillRect(-sz*.46,-sz*.36,sz*.92,sz*.72);}
      else if(b.type==="tower"){ctx.fillRect(-sz*.5,-sz*.5,sz,sz);}
      else if(b.type==="shop"){ctx.fillRect(-sz*.55,-sz*.28,sz*1.1,sz*.56);}
      else {ctx.fillRect(-sz*.45,-sz*.45,sz*.9,sz*.9);}
      ctx.strokeStyle=STROKE[b.type]||"#5f625e";ctx.lineWidth=.9;
      if(b.type==="house")ctx.strokeRect(-sz*.38,-sz*.32,sz*.76,sz*.64);
      else if(b.type==="apartment")ctx.strokeRect(-sz*.46,-sz*.36,sz*.92,sz*.72);
      else if(b.type==="tower")ctx.strokeRect(-sz*.5,-sz*.5,sz,sz);
      else if(b.type==="shop")ctx.strokeRect(-sz*.55,-sz*.28,sz*1.1,sz*.56);
      else ctx.strokeRect(-sz*.45,-sz*.45,sz*.9,sz*.9);
      if(b.type==="park"){ctx.fillStyle="#5f8a55";ctx.beginPath();ctx.arc(0,0,sz*.32,0,Math.PI*2);ctx.fill();}
      ctx.globalAlpha=1;ctx.restore();
    }
  }
  function tick(t){t=Math.max(0,Math.floor(Number(t)||0));if(t<=lastTick)return;lastTick=t;grow();}
  addEventListener("bcity:sim",ev=>{const d=ev.detail||{};if(d.source==="sim"&&d.snapshot)tick(d.tick);});
  window.__bcityZoneOverlay={version:"zone-overlay/1",draw,stats:()=>({buildings:buildings.size,tick:lastTick}),reset(){buildings.clear();lastTick=-1;}};
})();
