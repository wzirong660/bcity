/* D-AI S0 · 城市顾问面板（只读；不写存档/不改世界/不训练）
 * 依赖：advisor-core.js（Window.BcityAdvisorCore）、sim-adapter.js 的只读 snapshot/explain。
 * 入口：报告底部“为什么？”/ 快捷键 ?；一个面板实例。
 */
(function () {
  "use strict";
  if (window.__bcityAdvisorBooted) return;
  window.__bcityAdvisorBooted = true;

  var Core = window.BcityAdvisorCore;
  if (!Core) { console.warn("advisor-core.js missing"); return; }

  var CSS = [
    ".adv-fab{position:fixed;left:14px;bottom:52px;z-index:6;border:1px solid #d8dfd1;background:rgba(251,249,242,.96);border-radius:999px;padding:7px 12px;font:inherit;font-size:10px;color:#2f5a40;cursor:pointer;box-shadow:0 8px 24px rgba(25,45,30,.12)}",
    ".adv-fab:hover{background:#fff}",
    ".adv-cta{margin-top:10px;border-top:1px solid #e1dac9;padding-top:9px;display:flex;gap:6px;align-items:center}",
    ".adv-cta button{flex:1;border:1px solid #d8dfd1;background:#fffdf7;border-radius:9px;padding:7px 9px;font:inherit;font-size:9.5px;color:#172018;cursor:pointer;text-align:left}",
    ".adv-cta button:hover{border-color:#b9c8b6;background:#fff}",
    ".adv-cta span{font-size:8px;color:#a5ada2;letter-spacing:.04em}",
    ".adv{position:fixed;left:50%;bottom:76px;transform:translateX(-50%);width:min(760px,calc(100vw - 28px));max-height:46vh;display:none;flex-direction:column;background:rgba(251,249,242,.98);border:1px solid #cfdac9;border-radius:16px;box-shadow:0 22px 70px rgba(25,45,30,.22);z-index:8;overflow:hidden;backdrop-filter:blur(14px)}",
    ".adv.on{display:flex}",
    ".adv-head{display:flex;align-items:center;gap:10px;padding:10px 13px 8px;border-bottom:1px solid #e1dac9}",
    ".adv-title{font-size:11px;font-weight:700;letter-spacing:.02em}",
    ".adv-sub{font-size:8.5px;color:#7a8478;letter-spacing:.03em;margin-left:auto;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
    ".adv-x{border:0;background:transparent;font:inherit;font-size:18px;line-height:1;color:#7a8478;cursor:pointer;padding:0 2px}",
    ".adv-x:hover{color:#172018}",
    ".adv-meta{display:flex;gap:8px;align-items:center;padding:7px 13px 0;font-size:8.5px;color:#7a8478;flex-wrap:wrap}",
    ".adv-badge{border:1px solid #d8dfd1;border-radius:999px;padding:2px 7px;color:#2f5a40;background:#fffdf7}",
    ".adv-badge.warn{color:#8a5a20;border-color:#e4d1b0}",
    ".adv-body{padding:8px 13px 4px;overflow:auto;min-height:86px}",
    ".adv-block{border-top:1px solid #eee7d8;padding:7px 0;display:grid;grid-template-columns:44px 1fr;gap:8px;font-size:10.5px;line-height:1.62;color:#33402f}",
    ".adv-block:first-child{border-top:0}",
    ".adv-block b{font-size:8.5px;letter-spacing:.08em;color:#7a8478;font-weight:600;padding-top:2px}",
    ".adv-note{font-size:8.5px;color:#a06a2c;padding:1px 0 5px}",
    ".adv-cites{display:flex;flex-wrap:wrap;gap:5px;padding:5px 13px 9px}",
    ".adv-cite{border:1px solid #d8dfd1;background:#fffdf7;border-radius:999px;padding:3px 8px;font:inherit;font-size:8.5px;color:#33402f;cursor:pointer;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
    ".adv-cite:hover{border-color:#9fb59c;background:#f4f8f2}",
    ".adv-msg{padding:12px 13px;font-size:10.5px;line-height:1.65;color:#33402f}",
    ".adv-msg small{display:block;margin-top:5px;color:#8a9588;font-size:8.5px}",
    ".adv-presets{display:flex;flex-wrap:wrap;gap:5px;padding:0 13px 8px}",
    ".adv-p{border:1px solid #d8dfd1;background:#fffdf7;border-radius:999px;padding:4px 9px;font:inherit;font-size:9px;color:#4c5a50;cursor:pointer}",
    ".adv-p:hover{border-color:#9fb59c;color:#172018}",
    ".adv-form{display:flex;gap:6px;padding:0 13px 11px}",
    ".adv-input{flex:1;border:1px solid #d8dfd1;background:#fffdf7;border-radius:9px;padding:8px 10px;font:inherit;font-size:10px;color:#172018;outline:none}",
    ".adv-input:focus{border-color:#9fb59c}",
    ".adv-send{border:1px solid #172018;background:#172018;color:#fff;border-radius:9px;padding:8px 13px;font:inherit;font-size:10px;cursor:pointer}",
    ".adv-send:disabled{opacity:.4;cursor:default}",
    ".adv-foot{padding:0 13px 9px;font-size:8px;color:#a5ada2;display:flex;gap:8px;flex-wrap:wrap}",
    ".adv-toast{position:fixed;left:50%;bottom:154px;transform:translateX(-50%);background:#172018;color:#fff;border-radius:999px;padding:6px 12px;font-size:9px;z-index:9;opacity:0;pointer-events:none;transition:.2s}",
    ".adv-toast.on{opacity:1}",
    "@media(max-width:900px){.adv{max-height:52vh}.adv-fab{left:10px;bottom:46px}}"
  ].join("\n");

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function css() {
    var s = document.createElement("style");
    s.id = "advisor-style";
    s.textContent = CSS;
    document.head.appendChild(s);
  }
  function fmtInt(n) {
    if (!Number.isFinite(Number(n))) return "—";
    return String(Math.round(Number(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }
  function round1(n) { return Math.round(Number(n) * 10) / 10; }

  var panel, bodyEl, metaEl, presetsEl, inputEl, sendEl, toastEl, fab, openBtn;
  var lastKey = null;
  var lastResult = null;

  function adapter() { return window.__bcitySimAdapter; }
  function snapshot() {
    if (adapter() && adapter().snapshot()) return adapter().snapshot();
    var st = window.__bcitySimState;
    return st && st.snapshot ? st.snapshot : null;
  }
  function worldView() { return window.__bcityWorldView; }

  function hoveredKey(e) {
    var a = adapter(), view = worldView(), cv = document.getElementById("world");
    if (!a || !view || !cv || !view.camera) return null;
    var cam = view.camera();
    var rect = cv.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    var sx = (e.clientX - rect.left) / rect.width * cam.W;
    var sy = (e.clientY - rect.top) / rect.height * cam.H;
    var wx = (sx - cam.W / 2) / cam.scale + cam.x;
    var wy = (sy - cam.H / 2) / cam.scale + cam.y;
    var cell = a.cellAt ? a.cellAt(wx, wy) : null;
    if (!cell) return null;
    return Math.floor(wx / 120) + "," + Math.floor(wy / 120);
  }

  function makeContext() {
    var snap = snapshot();
    if (!snap) return null;
    var view = worldView();
    var ugb = [], roads = [], fac = [];
    try { ugb = view && view.ugb ? view.ugb() : []; } catch (e) {}
    try { roads = view && view.roads ? view.roads() : []; } catch (e) {}
    try { fac = view && view.facilities ? view.facilities() : []; } catch (e) {}
    var area = 0;
    for (var i = 0; i < ugb.length; i++) area += (ugb[i].cells ? ugb[i].cells.length : 0) * 0.0144;
    var facilities = { school: 0, hospital: 0, park: 0, metro: 0 };
    for (var j = 0; j < fac.length; j++) if (facilities[fac[j].type] != null) facilities[fac[j].type]++;
    var st = snap.settlements && snap.settlements[0];
    var counts = {
      builtCells: st && st.stats ? st.stats.builtCells : null,
      roads: roads.length,
      facilities: facilities
    };
    var nameEl = document.getElementById("cityName");
    var tierEl = document.getElementById("tierName");
    var source = "sim";
    try { if (adapter() && adapter().state) source = adapter().state.source || "sim"; } catch (e) {}
    return {
      snapshot: snap,
      selectionKey: lastKey,
      source: source,
      name: nameEl ? nameEl.textContent : null,
      level: tierEl ? tierEl.textContent : null,
      ugb: { pieces: ugb.length, areaKm2: round1(area) },
      counts: counts,
      params: [],
      explainCell: function (key) { try { return adapter() && adapter().explainCell ? adapter().explainCell(key) : null; } catch (e) { return null; } },
      explainSettlement: function (id) { try { return adapter() && adapter().explainSettlement ? adapter().explainSettlement(id) : null; } catch (e) { return null; } }
    };
  }

  function metaText() {
    var snap = snapshot();
    if (!snap) return "数据未就绪";
    var t = snap.time || {};
    var src = "snapshot " + (snap.v || "sim/1");
    return "第 " + (t.year != null ? t.year : "—") + " 年 · " + (t.month != null ? t.month : "—") + " 月 · tick " + (snap.tick != null ? snap.tick : "—") + " · " + src;
  }

  function setMeta(res) {
    if (!metaEl) return;
    metaEl.textContent = "";
    metaEl.appendChild(el("span", "adv-badge", "数据页（未用模型）"));
    metaEl.appendChild(el("span", "", metaText()));
    if (res && res.confidence) metaEl.appendChild(el("span", "adv-badge" + (res.confidence === "low" ? " warn" : ""), "置信度 " + ({ high: "高", medium: "中", low: "低" }[res.confidence] || res.confidence)));
    if (lastKey) metaEl.appendChild(el("span", "", "选中格 " + lastKey));
    if (res && res.autoSelected) metaEl.appendChild(el("span", "adv-badge warn", "未选格：示例取一个已建格"));
  }

  function clearBody() { if (bodyEl) bodyEl.textContent = ""; }

  function showMessage(title, text, small) {
    clearBody();
    var w = el("div", "adv-msg");
    w.appendChild(el("b", "", title));
    var p = el("p", "", text);
    p.style.margin = "5px 0 0";
    w.appendChild(p);
    if (small) w.appendChild(el("small", "", small));
    bodyEl.appendChild(w);
  }

  function render(res) {
    lastResult = res;
    clearBody();
    var cites = bodyEl.parentNode.querySelector(".adv-cites");
    if (cites) cites.remove();
    if (!res) { showMessage("没有结果", "再试一次。"); return; }
    setMeta(res);
    if (res.status === "ok") {
      for (var i = 0; i < res.blocks.length; i++) {
        var b = res.blocks[i];
        var row = el("div", "adv-block");
        var label = { conclusion: "结论", basis: "依据", rule: "规则", caveat: "不确定" }[b.type] || b.type;
        row.appendChild(el("b", "", label));
        row.appendChild(el("span", "", b.text));
        bodyEl.appendChild(row);
      }
      if (res.autoSelected) bodyEl.appendChild(el("div", "adv-note", "你没有选格：这次用当前聚落一个已建格做示例；把鼠标移到地图上可换格。"));
      if (res.warnings && res.warnings.indexOf("template_only") >= 0) bodyEl.appendChild(el("div", "adv-note", "本回答由 D 数据模板生成，未调用本地模型。"));
      var wrap = el("div", "adv-cites");
      for (var j = 0; j < res.citations.length; j++) {
        (function (c) {
          var txt = c.kind === "rule"
            ? "规则 " + c.ruleId + " · " + (c.section || "")
            : c.label + " " + (c.display != null ? c.display : c.value) + (c.unit ? " " + c.unit : "");
          var chip = el("button", "adv-cite", txt);
          chip.type = "button";
          chip.title = c.path || c.ruleId || "";
          chip.onclick = function () { onCite(c); };
          wrap.appendChild(chip);
        })(res.citations[j]);
      }
      bodyEl.parentNode.insertBefore(wrap, presetsEl);
    } else if (res.status === "refused") {
      showMessage("不能答这个", res.answer || "这个请求超出只读顾问范围。", res.reasonCode || "");
      if (res.allowedAlternatives && res.allowedAlternatives.length) {
        var alt = el("div", "adv-presets");
        for (var k = 0; k < res.allowedAlternatives.length; k++) {
          (function (a) {
            var b2 = el("button", "adv-p", a.label);
            b2.type = "button";
            b2.onclick = function () { ask(a.label); };
            alt.appendChild(b2);
          })(res.allowedAlternatives[k]);
        }
        bodyEl.appendChild(alt);
      }
    } else if (res.status === "clarify") {
      showMessage("再具体一点", res.answer || res.question || "请补一个格/聚落/指标。", "");
      if (res.options && res.options.length) {
        var opts = el("div", "adv-presets");
        for (var m = 0; m < res.options.length; m++) {
          (function (o) {
            var b3 = el("button", "adv-p", o.label);
            b3.type = "button";
            b3.onclick = function () { ask(o.label); };
            opts.appendChild(b3);
          })(res.options[m]);
        }
        bodyEl.appendChild(opts);
      }
    } else {
      showMessage("数据页", res.answer || "这项数据尚未接入。", res.fallback && res.fallback.reason ? res.fallback.reason : "");
    }
  }

  function onCite(c) {
    try {
      if (c.ui && c.ui.type === "cell") {
        if (window.__bcityDataUI && window.__bcityDataUI.setLayer) window.__bcityDataUI.setLayer("landvalue");
        var rep = document.getElementById("report");
        if (rep && rep.classList.contains("collapsed")) {
          rep.classList.remove("collapsed");
          var t = document.getElementById("reportToggle"); if (t) t.textContent = "‹";
        }
        toast("已切到地价层 · 格 " + (c.ui.cellKey || ""));
      } else if (c.ui && c.ui.type === "report") {
        var r2 = document.getElementById("report");
        if (r2 && r2.classList.contains("collapsed")) {
          r2.classList.remove("collapsed");
          var t2 = document.getElementById("reportToggle"); if (t2) t2.textContent = "‹";
        }
        toast("已打开城市报告");
      } else if (c.ruleId) {
        toast("规则 " + c.ruleId + "：见依据/规则段");
      }
    } catch (e) {}
  }

  function toast(text) {
    if (!toastEl) return;
    toastEl.textContent = text;
    toastEl.classList.add("on");
    clearTimeout(toastEl.__t);
    toastEl.__t = setTimeout(function () { toastEl.classList.remove("on"); }, 1600);
  }

  function ask(question) {
    if (!question || !String(question).trim()) return;
    var ctx = makeContext();
    if (!ctx) {
      render({ status: "fallback", fallbackKind: "data_page", answer: "数据未就绪：等 D2 snapshot 生成后再问。", citations: [], confidence: "low", fallback: { reason: "NO_SNAPSHOT", degradedLevel: "L2" } });
      return;
    }
    var res;
    try { res = Core.ask(question, ctx); }
    catch (e) {
      res = { status: "fallback", fallbackKind: "data_page", answer: "顾问内部错误；数据报告不受影响。", citations: [], confidence: "low", fallback: { reason: "CORE_ERROR", degradedLevel: "L1" } };
    }
    render(res);
  }

  function build() {
    css();

    // 报告入口
    var report = document.getElementById("report");
    if (report) {
      var cta = el("div", "adv-cta");
      openBtn = el("button", "", "为什么？ · 城市顾问");
      openBtn.type = "button";
      openBtn.onclick = function () { open(); };
      cta.appendChild(openBtn);
      cta.appendChild(el("span", "", "只读"));
      var dataSec = document.getElementById("dataSec");
      if (dataSec && dataSec.parentNode) dataSec.parentNode.insertBefore(cta, dataSec.nextSibling);
      else report.appendChild(cta);
    }

    // 悬浮入口
    fab = el("button", "adv-fab", "? 城市顾问");
    fab.type = "button";
    fab.onclick = function () { open(); };
    document.body.appendChild(fab);

    panel = el("div", "adv");
    panel.id = "advisorPanel";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "城市顾问");
    panel.innerHTML = "";

    var head = el("div", "adv-head");
    head.appendChild(el("span", "adv-title", "城市顾问"));
    var sub = el("span", "adv-sub", metaText());
    head.appendChild(sub);
    var x = el("button", "adv-x", "×");
    x.type = "button"; x.title = "关闭"; x.setAttribute("aria-label", "关闭城市顾问");
    x.onclick = close;
    head.appendChild(x);

    metaEl = el("div", "adv-meta");
    bodyEl = el("div", "adv-body");
    presetsEl = el("div", "adv-presets");
    var ps = Core.presets();
    for (var i = 0; i < ps.length; i++) {
      (function (p) {
        var b = el("button", "adv-p", p.label);
        b.type = "button";
        b.onclick = function () { ask(p.label); };
        presetsEl.appendChild(b);
      })(ps[i]);
    }
    var form = el("form", "adv-form");
    inputEl = el("input", "adv-input");
    inputEl.type = "text";
    inputEl.maxLength = 120;
    inputEl.placeholder = "问这座城市的数据…（回车）";
    inputEl.setAttribute("aria-label", "问城市数据");
    sendEl = el("button", "adv-send", "问");
    sendEl.type = "submit";
    form.appendChild(inputEl); form.appendChild(sendEl);
    form.onsubmit = function (e) {
      e.preventDefault();
      var q = inputEl.value.trim();
      if (!q) return;
      inputEl.value = "";
      ask(q);
    };
    var foot = el("div", "adv-foot");
    foot.appendChild(el("span", "", "只读 · 不写存档 · 不参与数值判定"));
    foot.appendChild(el("span", "", "数字来自 D 数据，回答失败不影响游戏"));
    panel.appendChild(head); panel.appendChild(metaEl); panel.appendChild(bodyEl);
    panel.appendChild(presetsEl); panel.appendChild(form); panel.appendChild(foot);
    document.body.appendChild(panel);

    toastEl = el("div", "adv-toast");
    document.body.appendChild(toastEl);

    var world = document.getElementById("world");
    if (world) {
      world.addEventListener("pointermove", function (e) {
        if (!panel.classList.contains("on")) return;
        var k = hoveredKey(e);
        if (k && k !== lastKey) {
          lastKey = k;
          setMeta(lastResult);
        }
      }, { passive: true });
    }

    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") { if (panel.classList.contains("on")) { close(); } }
      if (e.key === "?" && !/INPUT|TEXTAREA|SELECT/.test((e.target && e.target.tagName) || "")) {
        e.preventDefault();
        panel.classList.contains("on") ? close() : open();
      }
    });

    window.addEventListener("bcity:sim", function () {
      if (panel && panel.classList.contains("on")) {
        setMeta(lastResult);
        if (lastResult) toast("数据已更新；如需新数字请再问一次");
      }
    });

    // 初始打开空面板
    showMessage("城市顾问", "点一个预置问题，或在下面输入。所有数字都会带 D 数据引用；模型未启用时走数据页。");
    setMeta(null);
  }

  function open() {
    if (!panel) return;
    panel.classList.add("on");
    if (inputEl) setTimeout(function () { try { inputEl.focus(); } catch (e) {} }, 30);
    var sub = panel.querySelector(".adv-sub");
    if (sub) sub.textContent = metaText();
    setMeta(lastResult);
  }
  function close() {
    if (!panel) return;
    panel.classList.remove("on");
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", build, { once: true });
  else build();
})();
