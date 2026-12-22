/* A-P0：200km 水系距离场放到 Worker；输入 alpha 遮罩，输出两张 Float32 距离场（格，cap64） */
self.onmessage = (ev) => {
  const { mask, w, h } = ev.data || {};
  const n = w * h;
  if (!mask || !w || !h || mask.length !== n) {
    self.postMessage({ error: "bad mask" });
    return;
  }
  const INF = 1e6, D = Math.SQRT2;
  const dw = new Float32Array(n), dl = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (mask[i] <= 127) { dw[i] = 0; dl[i] = INF; }
    else { dw[i] = INF; dl[i] = 0; }
  }
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const i = row + x;
      let vw = dw[i], vl = dl[i];
      if (x > 0) { const aw = dw[i-1]+1, al = dl[i-1]+1; if (aw < vw) vw = aw; if (al < vl) vl = al; }
      if (y > 0) { const aw = dw[i-w]+1, al = dl[i-w]+1; if (aw < vw) vw = aw; if (al < vl) vl = al; }
      if (x > 0 && y > 0) { const aw = dw[i-w-1]+D, al = dl[i-w-1]+D; if (aw < vw) vw = aw; if (al < vl) vl = al; }
      if (x < w-1 && y > 0) { const aw = dw[i-w+1]+D, al = dl[i-w+1]+D; if (aw < vw) vw = aw; if (al < vl) vl = al; }
      dw[i] = vw; dl[i] = vl;
    }
  }
  for (let y = h-1; y >= 0; y--) {
    const row = y * w;
    for (let x = w-1; x >= 0; x--) {
      const i = row + x;
      let vw = dw[i], vl = dl[i];
      if (x < w-1) { const aw = dw[i+1]+1, al = dl[i+1]+1; if (aw < vw) vw = aw; if (al < vl) vl = al; }
      if (y < h-1) { const aw = dw[i+w]+1, al = dl[i+w]+1; if (aw < vw) vw = aw; if (al < vl) vl = al; }
      if (x < w-1 && y < h-1) { const aw = dw[i+w+1]+D, al = dl[i+w+1]+D; if (aw < vw) vw = aw; if (al < vl) vl = al; }
      if (x > 0 && y < h-1) { const aw = dw[i+w-1]+D, al = dl[i+w-1]+D; if (aw < vw) vw = aw; if (al < vl) vl = al; }
      dw[i] = vw; dl[i] = vl;
    }
  }
  for (let i = 0; i < n; i++) { if (dw[i] > 64) dw[i] = 64; if (dl[i] > 64) dl[i] = 64; }
  self.postMessage({ dw, dl }, [dw.buffer, dl.buffer]);
};
