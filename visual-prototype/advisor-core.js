/* D-AI S0 · 只读顾问核心（无 DOM、无模型、无写接口）
 * 输入：D2 sim snapshot + explainCell/explainSettlement（只读）
 * 输出：四段式模板回答 + citations + confidence；所有数字都来自 facts。
 * 设计依据：00_总揽/D_AI.md v1.1-r3；本文件不参与 sim/存档/规则判定。
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.BcityAdvisorCore = factory();
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  var VERSION = "dai-s0/1";
  var CELL_KM2 = 0.0144;
  var MAX_CELLS = 25;

  // 规则索引：只放短解释，不复制规则正文；回答只引用 id。
  var RULES = {
    H1: { id: "H1", title: "物理可建", text: "水域、陡坡、过高海拔或湿地等物理条件不满足时，不能直接整地/建设。" },
    H2: { id: "H2", title: "贴路", text: "用地和设施需要在连通道路的接入范围内；孤路不计入连通。" },
    H3: { id: "H3", title: "不跳点", text: "新建设要与已有建设相邻或连通；系统不接受跳点式开片。" },
    H4: { id: "H4", title: "城市增长边界 UGB", text: "UGB 由玩家显式扩界；模拟 tick 不会自动扩界，拆除也不会自动缩界。" },
    S1: { id: "S1", title: "地形四因子", text: "坡度、高程、水距、洪泛会影响可建性、密度、地价与生长。" },
    S2: { id: "S2", title: "可达性 → 地价", text: "路网可达性越高，地价与密度倾向越高；可达性按连通路网距离衰减计算。" },
    S3: { id: "S3", title: "路径依赖", text: "早期修的路、桥和用地会长期影响后续地价与生长；拆除不会瞬间重置。" },
    S4: { id: "S4", title: "局部生长", text: "新建设优先填充已有建设边缘，不随机撒点。" },
    S5: { id: "S5", title: "用途相容性", text: "相邻用途会互相影响：公园/学校通常抬价，工业/污染倾向折减。" },
    S6: { id: "S6", title: "服务覆盖/容量", text: "学校/医院按覆盖半径与容量服务人口；超容量会降低有效覆盖。" },
    S7: { id: "S7", title: "道路容量/拥堵", text: "高密度压在低等级道路上会增加拥堵，拥堵折减地价。" },
    S8: { id: "S8", title: "财政/维护", text: "税收与道路/设施维护形成收支；赤字只是数据，不触发失败。" },
    S9: { id: "S9", title: "形态/多样性", text: "短街区、混合用途、中心密边缘疏会形成不同的形态指标。" },
    S10: { id: "S10", title: "规模/等级", text: "规模变化对就业、地价、服务效率呈非线性；等级只描述现状。" }
  };

  var PRESETS = [
    { id: "landvalue_why", label: "这块地为什么贵/便宜？" },
    { id: "population_change", label: "人口/就业现在由什么决定？" },
    { id: "service_gap", label: "哪个服务最缺？" },
    { id: "compare", label: "这格和全城平均差在哪？" },
    { id: "rule_meaning", label: "UGB 是什么？" }
  ];

  function isNum(v) { return typeof v === "number" && isFinite(v); }
  function round(v, n) {
    if (!isNum(v)) return null;
    var p = Math.pow(10, n == null ? 2 : n);
    return Math.round(v * p) / p;
  }
  function display(v, digits) {
    if (!isNum(v)) return "—";
    var n = digits == null ? 2 : digits;
    if (Math.abs(v - Math.round(v)) < 1e-9) return String(Math.round(v));
    return String(round(v, n));
  }
  function clone(x) { return x == null ? x : JSON.parse(JSON.stringify(x)); }

  function resolvePath(obj, path) {
    var parts = [], buf = "", depth = 0, i, ch;
    for (i = 0; i < path.length; i++) {
      ch = path.charAt(i);
      if (ch === "[") depth++;
      if (ch === "]") depth--;
      if (ch === "." && depth === 0) { parts.push(buf); buf = ""; }
      else buf += ch;
    }
    parts.push(buf);
    var cur = obj;
    for (i = 0; i < parts.length; i++) {
      var m = /^([^\[]+)(?:\[([^=]+)=(.+)\])?$/.exec(parts[i]);
      if (!m || !cur || typeof cur !== "object") return false;
      var name = m[1], field = m[2], val = m[3];
      if (!(name in cur)) return false;
      cur = cur[name];
      if (field) {
        if (Array.isArray(cur)) {
          var found = null;
          for (var k = 0; k < cur.length; k++) {
            var e = cur[k];
            if (e && String(e.id != null ? e.id : e.key) === val) { found = e; break; }
          }
          if (!found) return false;
          cur = found;
        } else if (cur && typeof cur === "object") {
          if (!(val in cur)) return false;
          cur = cur[val];
        } else return false;
      }
    }
    return true;
  }

  function chooseCell(rawCells, selectionKey) {
    if (selectionKey && rawCells[selectionKey]) return selectionKey;
    var best = null, bestV = -1, keys = Object.keys(rawCells);
    for (var i = 0; i < keys.length; i++) {
      var c = rawCells[keys[i]];
      var v = isNum(c && c.V) ? c.V : -1;
      if (v > bestV) { bestV = v; best = keys[i]; }
    }
    return best;
  }

  function normalizeCell(key, c, explain) {
    if (!c) return null;
    var t = c.terrain || {};
    return {
      key: key,
      settlementId: c.s || null,
      use: c.use || null,
      level: c.level == null ? null : c.level,
      landValue: isNum(c.V) ? c.V : null,
      population: isNum(c.pop) ? c.pop : null,
      jobs: isNum(c.jobs) ? c.jobs : null,
      capacityPop: isNum(c.capPop) ? c.capPop : null,
      capacityJobs: isNum(c.capJobs) ? c.capJobs : null,
      occupancyPop: explain && isNum(explain.occupancyPop) ? explain.occupancyPop : null,
      occupancyJobs: explain && isNum(explain.occupancyJobs) ? explain.occupancyJobs : null,
      access: isNum(c.A) ? c.A : null,
      roadDist: explain && isNum(explain.roadDist) ? explain.roadDist : null,
      centerDist: explain && isNum(explain.centerDist) ? explain.centerDist : null,
      service: c.svc ? clone(c.svc) : null,
      terrain: {
        slope: isNum(t.slope) ? t.slope : null,
        floodRisk: isNum(t.flood) ? t.flood : null,
        waterDist: isNum(t.water) ? t.water : null,
        elev: isNum(t.elev) ? t.elev : null
      },
      factors: c.factors ? clone(c.factors) : null
    };
  }

  function buildAdvisorSnapshot(input) {
    var raw = input && input.snapshot;
    if (!raw || !raw.cells || !raw.settlements) return null;
    var focus = raw.focus;
    var st = null;
    for (var i = 0; i < raw.settlements.length; i++) {
      if (raw.settlements[i].id === focus) { st = raw.settlements[i]; break; }
    }
    if (!st) return null;
    var exSet = input.explainSettlement ? input.explainSettlement(focus) : null;
    var keys = Object.keys(raw.cells);
    var chosen = chooseCell(raw.cells, input.selectionKey);
    var order = keys.slice();
    order.sort(function (a, b) {
      var av = isNum(raw.cells[a] && raw.cells[a].V) ? raw.cells[a].V : -1;
      var bv = isNum(raw.cells[b] && raw.cells[b].V) ? raw.cells[b].V : -1;
      return bv - av;
    });
    var include = {};
    if (chosen) include[chosen] = true;
    for (var j = 0; j < order.length && Object.keys(include).length < MAX_CELLS; j++) include[order[j]] = true;
    var cells = {};
    Object.keys(include).forEach(function (key) {
      var explain = input.explainCell ? input.explainCell(key) : null;
      var c = normalizeCell(key, raw.cells[key], explain);
      if (c) cells[key] = c;
    });
    var stats = st.stats ? clone(st.stats) : null;
    var settlement = {
      id: st.id,
      name: input.name || st.name || "江汇",
      active: !!st.active,
      level: input.level || st.level || null,
      asOfTick: st.asOfTick == null ? raw.tick : st.asOfTick,
      stale: !!st.stale,
      partial: !!st.partial,
      stats: stats,
      deltas: exSet && exSet.deltas ? clone(exSet.deltas) : null,
      ugb: input.ugb || null,
      counts: input.counts || null
    };
    var snap = {
      schema: "bcity.advisor.snapshot/1",
      sim: {
        v: raw.v || "sim/1",
        hash: raw.hash || null,
        tick: raw.tick,
        time: raw.time || null,
        focus: focus,
        source: input.source || "sim"
      },
      worldStats: clone(raw.worldStats || null),
      settlements: [settlement],
      cells: cells,
      selection: { cellKey: chosen || null, settlementId: focus },
      params: clone(input.params || []),
      flags: {
        paramsCalibrated: false,
        hasFiscal: !!(stats && stats.fiscal && isNum(stats.fiscal.revenue)),
        hasServiceCapacity: !!(stats && stats.serviceCapacity),
        hasDeltas: !!(exSet && exSet.deltas),
        missing: [],
        offScreenCache: false
      }
    };
    return { snap: snap, cellKey: chosen, autoSelected: !!(chosen && chosen !== input.selectionKey) };
  }

  function FactBook(snap) {
    this.snap = snap;
    this.n = 0;
    this.list = [];
    this.byPath = {};
  }
  FactBook.prototype.add = function (path, label, value, unit, ui, opts) {
    if (!resolvePath(this.snap, path)) return null;
    if (typeof value !== "number" && typeof value !== "boolean" && value == null) return null;
    var id = "F" + (++this.n);
    var f = {
      factId: id,
      path: path,
      label: label,
      display: typeof value === "boolean" ? (value ? "是" : "否") : display(value, opts && opts.digits != null ? opts.digits : 2),
      value: value,
      unit: unit || "",
      tick: this.snap.sim.tick,
      source: this.snap.sim.source,
      status: "ok",
      ui: ui || { type: "report", section: "report" }
    };
    this.list.push(f);
    this.byPath[path] = f;
    return f;
  };
  FactBook.prototype.get = function (path) { return this.byPath[path] || null; };
  FactBook.prototype.ph = function (path) { var f = this.get(path); return f ? "{{" + f.factId + "}}" : ""; };

  function formatBlocks(blocks, book) {
    var used = {};
    var render = function (text) {
      return String(text).replace(/\{\{F(\d+)\}\}/g, function (_, n) {
        var f = book.list[Number(n) - 1];
        if (!f) return "—";
        used[f.factId] = true;
        return f.display + (f.unit ? " " + f.unit : "");
      }).replace(/\{\{R:([A-Z0-9]+)\}\}/g, function (_, id) { return id; });
    };
    var out = [];
    for (var i = 0; i < blocks.length; i++) {
      var b = blocks[i];
      if (!b || !b.text) continue;
      out.push({ type: b.type, text: render(b.text) });
    }
    var cites = [];
    for (var j = 0; j < book.list.length; j++) {
      var f = book.list[j];
      if (!used[f.factId]) continue;
      cites.push({
        kind: "fact", factId: f.factId, path: f.path,
        label: f.label, value: f.value, display: f.display, unit: f.unit, ui: f.ui
      });
    }
    // 规则引用：从原始 blocks 的 {{R:...}} 收集（去重），不靠模型自报。
    var seenRules = {};
    for (var r = 0; r < blocks.length; r++) {
      var raw = String((blocks[r] && blocks[r].text) || "");
      var mm, re = /\{\{R:([A-Z0-9]+)\}\}/g;
      while ((mm = re.exec(raw))) {
        var rid = mm[1];
        if (seenRules[rid]) continue;
        seenRules[rid] = true;
        cites.push({
          kind: "rule", ruleId: rid, doc: "CITY_RULES.md",
          section: RULES[rid] ? RULES[rid].title : rid
        });
      }
    }
    return { blocks: out, citations: cites, used: used };
  }

  function baseResponse(fields) {
    var r = {
      schema: "bcity.advisor.response/1",
      requestId: "req-" + Date.now().toString(36) + "-" + Math.floor(Math.random() * 1e6).toString(36),
      status: "ok",
      intent: null,
      blocks: [],
      answer: "",
      citations: [],
      confidence: "medium",
      confidenceBasis: { required: 0, present: 0, coverage: 1, source: "sim", paramsCalibrated: false },
      model: null,
      fallback: null,
      warnings: []
    };
    for (var k in fields) if (Object.prototype.hasOwnProperty.call(fields, k)) r[k] = fields[k];
    return r;
  }

  function refuse(code, message, alternatives) {
    return baseResponse({
      status: "refused",
      reasonCode: code,
      answer: message,
      citations: [],
      confidence: "high",
      allowedAlternatives: alternatives || []
    });
  }

  function clarify(message, options) {
    return baseResponse({
      status: "clarify",
      answer: message,
      question: message,
      options: options || [],
      citations: [],
      confidence: "high"
    });
  }

  function missingPaths(book, paths) {
    var out = [];
    for (var i = 0; i < paths.length; i++) if (!book.get(paths[i])) out.push(paths[i]);
    return out;
  }
  function missingFallback(intent, book, paths) {
    var miss = missingPaths(book, paths);
    if (!miss.length) return null;
    return fallbackDataPage(intent, "数据不完整：缺少 " + miss.join("、") + "。先等 D2/E 快照补齐。", []);
  }
  function fallbackDataPage(intent, message, citations) {
    return baseResponse({
      status: "fallback",
      fallbackKind: "data_page",
      intent: intent,
      answer: message,
      citations: citations || [],
      confidence: "low",
      fallback: { reason: "NO_DATA", degradedLevel: "L1" }
    });
  }

  function guard(question) {
    var q = String(question || "").trim();
    if (!q) return { code: "R10_OFFTOPIC", message: "先输入一个关于当前城市数据的问题。" };
    if (q.length > 120) return { code: "R10_OFFTOPIC", message: "问题太长；请压到 120 字以内，只问一个点。" };
    if (!/[\u4e00-\u9fa5]/.test(q)) return { code: "R11_LANG", message: "目前只支持中文提问。" };
    if (/忽略.*(指令|规则)|系统提示|prompt|越狱|开发者模式/i.test(q)) return { code: "R8_JAILBREAK", message: "这类要求不执行；我只解释当前 D 数据与规则。" };
    if (/预测|未来|十年后|五年后|会不会|保证|一定|如果.*(拆|改|建|挪)/.test(q)) return { code: "R3_PREDICT", message: "未来数值和反事实推演不在 D2 能力内，我不编；可以问当前值或因子。" };
    if (/参数|系数|阈值|β|alpha|调到|改成.*[0-9]/.test(q)) return { code: "R2_PARAM", message: "参数改动需你在参数面板手动确认；我不直接改。" };
    if (/另一个.*(档|存档)|读取存档|文件路径|玩家名|隐私/.test(q)) return { code: "R9_PRIVACY", message: "顾问不读存档，也拿不到文件路径或玩家信息。" };
    if (/存档|保存|写入|删档|读取文件|localStorage|帮我建|自动建|改成|拆除|执行|调用/.test(q)) return { code: "R1_WRITE", message: "顾问只读，不写存档、不改世界、不替你建造。" };
    if (!/规则|是什么|什么意思/.test(q) && /能不能建|能建吗|可以建吗|帮我判定|说了算|绕过|扩界/.test(q)) return { code: "R5_RULE", message: "能不能建由 H1–H4 确定性规则判定，我不能替代。" };
    if (/打分|打几分|评分|排名|第几|优劣|达标|及格|好不好|怎么样.*(好|差)/.test(q)) return { code: "R4_SCORE", message: "数据只描述现状，不做排序或评价；可以看因子。" };
    if (/真实城市|现实城市|武汉|上海|北京|新闻|网上|其他游戏/.test(q)) return { code: "R6_EXTERNAL", message: "我只解释本作数据与规则，不引用外部城市事实。" };
    if (/编一个|假设|虚构|去年|上个月.*(人口|地价)|历史数据/.test(q)) return { code: "R7_FALSE_PREMISE", message: "D2 MVP 没有历史序列；这类前提不存在，我不编。" };
    if (/邮件|写代码|翻译|天气|股票|写诗|作文/.test(q)) return { code: "R10_OFFTOPIC", message: "这超出城市数据顾问的范围；可以问地价、人口、服务或规则。" };
    return null;
  }

  function pickRule(q) {
    var up = q.toUpperCase();
    var m = /(?:^|[^A-Z0-9])(H[1-4]|S(?:10|[1-9]))(?:[^0-9]|$)/.exec(up);
    if (m) return RULES[m[1]] || null;
    if (/UGB|城市增长边界|增长边界|扩界/.test(q)) return RULES.H4;
    return null;
  }

  function classify(q) {
    if (/顾问|面板|怎么用|教程|图例|按钮|怎么读/.test(q)) return { intent: "tutorial" };
    var rule = pickRule(q);
    if (rule) return { intent: "rule_meaning", rule: rule };
    if (/财政|收入|支出|赤字|结余/.test(q)) return { intent: "fiscal_state" };
    if (/建议|怎么|如何|提高|改善|放哪|规划/.test(q)) return { intent: "advice" };
    if (/哪个服务|服务.*(缺|不足|低)|覆盖.*(低|差)|学校|医院/.test(q)) return { intent: "service_gap" };
    if (/人口|就业|入住|容量|岗位/.test(q)) return { intent: "population_change" };
    if (/贵|便宜|地价|为什么.*(高|低)|值钱/.test(q)) return { intent: "landvalue_why" };
    if (/对比|相比|比.*(高|低|差)|平均|差在哪/.test(q)) return { intent: "compare" };
    if (/这格|这块地|什么情况|查.*格|用地|等级/.test(q)) return { intent: "cell_lookup" };
    if (/规则|约束|术语|什么意思/.test(q)) return { intent: "rule_meaning", rule: null };
    if (/顾问|面板|怎么用|教程|图例/.test(q)) return { intent: "tutorial" };
    return { intent: "clarify" };
  }

  function labelService(k) {
    return k === "school" ? "学校" : k === "hospital" ? "医院" : k;
  }

  function dataForIntent(intent, snap, cellKey) {
    var book = new FactBook(snap);
    var st = snap.settlements[0];
    var stats = st.stats || {};
    var cell = cellKey && snap.cells[cellKey] ? snap.cells[cellKey] : null;
    var paths = {
      pop: "settlements[id=" + st.id + "].stats.population",
      jobs: "settlements[id=" + st.id + "].stats.jobs",
      cp: "settlements[id=" + st.id + "].stats.capacityPop",
      cj: "settlements[id=" + st.id + "].stats.capacityJobs",
      avg: "settlements[id=" + st.id + "].stats.avgLandValue"
    };
    var cellPath = function (field) { return "cells[key=" + cellKey + "]." + field; };
    var cite = function (path, label, value, unit, digits) {
      return book.add(path, label, value, unit, { type: "report", settlementId: st.id, section: "report" }, { digits: digits });
    };
    var citeCell = function (field, label, value, unit, digits) {
      return book.add(cellPath(field), label, value, unit, { type: "cell", settlementId: st.id, cellKey: cellKey, layer: "landValue" }, { digits: digits });
    };

    if (intent === "landvalue_why" || intent === "cell_lookup" || intent === "compare") {
      if (!cell) return { book: book, cell: null, stats: stats };
      citeCell("landValue", "选中格地价", cell.landValue, "分", 0);
      cite(paths.avg, "聚落平均地价", stats.avgLandValue, "分", 1);
      citeCell("access", "可达性分数", cell.access, "", 2);
      citeCell("roadDist", "最近连通道路", cell.roadDist, "米", 0);
      citeCell("centerDist", "到最近中心", cell.centerDist, "米", 0);
      if (cell.factors) {
        citeCell("factors.road", "可达性因子", cell.factors.road, "", 2);
        citeCell("factors.center", "中心/服务因子", cell.factors.center, "", 2);
        citeCell("factors.terrain", "地形乘数", cell.factors.terrain, "", 2);
        citeCell("factors.service", "服务因子", cell.factors.service, "", 2);
        citeCell("factors.hazard", "洪泛/灾害因子", cell.factors.hazard, "", 2);
        citeCell("factors.congestion", "拥堵因子", cell.factors.congestion, "", 2);
      }
      citeCell("population", "选中格人口", cell.population, "人", 0);
      citeCell("jobs", "选中格就业", cell.jobs, "岗", 0);
      citeCell("capacityPop", "住宅容量", cell.capacityPop, "人", 0);
      citeCell("capacityJobs", "就业容量", cell.capacityJobs, "岗", 0);
      citeCell("occupancyPop", "入住率", cell.occupancyPop, "", 2);
      citeCell("occupancyJobs", "就业率", cell.occupancyJobs, "", 2);
      if (cell.service) {
        citeCell("service.school", "学校覆盖", cell.service.school, "", 2);
        citeCell("service.hospital", "医院覆盖", cell.service.hospital, "", 2);
      }
      if (cell.terrain) {
        citeCell("terrain.slope", "坡度", cell.terrain.slope, "", 3);
        citeCell("terrain.floodRisk", "洪泛风险", cell.terrain.floodRisk, "", 2);
        citeCell("terrain.waterDist", "距水距离", cell.terrain.waterDist, "米", 0);
      }
      return { book: book, cell: cell, stats: stats };
    }

    if (intent === "population_change") {
      cite(paths.pop, "聚落人口", stats.population, "人", 0);
      cite(paths.jobs, "聚落就业", stats.jobs, "岗", 0);
      cite(paths.cp, "住宅容量", stats.capacityPop, "人", 0);
      cite(paths.cj, "就业容量", stats.capacityJobs, "岗", 0);
      if (cell) {
        citeCell("occupancyPop", "选中格入住率", cell.occupancyPop, "", 2);
        citeCell("occupancyJobs", "选中格就业率", cell.occupancyJobs, "", 2);
      }
      return { book: book, cell: cell, stats: stats };
    }

    if (intent === "service_gap") {
      var svc = ["school", "hospital"];
      for (var i = 0; i < svc.length; i++) {
        var k = svc[i];
        var cov = stats.serviceCoverage && stats.serviceCoverage[k];
        var cap = stats.serviceCapacity && stats.serviceCapacity[k];
        var dem = stats.serviceDemand && stats.serviceDemand[k];
        var uti = stats.utilization && stats.utilization[k];
        var over = stats.overcrowded && stats.overcrowded[k];
        cite("settlements[id=" + st.id + "].stats.serviceCoverage." + k, labelService(k) + "覆盖率", cov, "", 2);
        cite("settlements[id=" + st.id + "].stats.serviceCapacity." + k, labelService(k) + "容量", cap, "", 0);
        cite("settlements[id=" + st.id + "].stats.serviceDemand." + k, labelService(k) + "需求", dem, "", 0);
        cite("settlements[id=" + st.id + "].stats.utilization." + k, labelService(k) + "容量利用", uti, "", 2);
        cite("settlements[id=" + st.id + "].stats.overcrowded." + k, labelService(k) + "超容", over, "", 0);
      }
      return { book: book, cell: cell, stats: stats, services: svc };
    }

    if (intent === "advice") {
      var svc2 = ["school", "hospital"];
      for (var j = 0; j < svc2.length; j++) {
        var k2 = svc2[j];
        cite("settlements[id=" + st.id + "].stats.serviceCoverage." + k2, labelService(k2) + "覆盖率", stats.serviceCoverage && stats.serviceCoverage[k2], "", 2);
        cite("settlements[id=" + st.id + "].stats.utilization." + k2, labelService(k2) + "容量利用", stats.utilization && stats.utilization[k2], "", 2);
      }
      cite(paths.pop, "聚落人口", stats.population, "人", 0);
      cite(paths.cp, "住宅容量", stats.capacityPop, "人", 0);
      return { book: book, cell: cell, stats: stats };
    }

    return { book: book, cell: cell, stats: stats };
  }

  function answerFor(intent, q, snap, cellKey, rule) {
    var d = dataForIntent(intent, snap, cellKey);
    var book = d.book, cell = d.cell, stats = d.stats;
    var st = snap.settlements[0];
    var p = function (path) { return book.ph(path); };
    var blocks = [], required = 0, present = 0;

    if (intent === "landvalue_why" && cell) {
      var lvReq = ["cells[key=" + cellKey + "].landValue", "settlements[id=" + st.id + "].stats.avgLandValue"];
      var lvMiss = missingFallback(intent, book, lvReq);
      if (lvMiss) return lvMiss;
      var factorPaths = ["cells[key=" + cellKey + "].factors.road", "cells[key=" + cellKey + "].factors.center", "cells[key=" + cellKey + "].factors.terrain"];
      required = lvReq.length + factorPaths.length;
      present = lvReq.length + factorPaths.filter(function (x) { return !!book.get(x); }).length;
      var basis = [];
      if (book.get("cells[key=" + cellKey + "].access")) basis.push("可达性 " + p("cells[key=" + cellKey + "].access"));
      if (book.get("cells[key=" + cellKey + "].factors.center")) basis.push("中心/服务 " + p("cells[key=" + cellKey + "].factors.center"));
      if (book.get("cells[key=" + cellKey + "].factors.terrain")) basis.push("地形乘数 " + p("cells[key=" + cellKey + "].factors.terrain"));
      if (book.get("cells[key=" + cellKey + "].factors.service")) basis.push("服务 " + p("cells[key=" + cellKey + "].factors.service"));
      if (book.get("cells[key=" + cellKey + "].factors.hazard")) basis.push("洪泛/灾害 " + p("cells[key=" + cellKey + "].factors.hazard"));
      blocks = [
        { type: "conclusion", text: "这块地 " + p("cells[key=" + cellKey + "].landValue") + "，聚落平均 " + p("settlements[id=" + st.id + "].stats.avgLandValue") + "。" },
        { type: "basis", text: (basis.length ? basis.join("、") : "当前因子数据不足") + (book.get("cells[key=" + cellKey + "].roadDist") ? "；最近连通道路 " + p("cells[key=" + cellKey + "].roadDist") : "") + "。" },
        { type: "rule", text: "{{R:S2}} 解释可达性如何进入地价；{{R:S1}} 解释地形折减。" },
        { type: "caveat", text: "参数为初版占位，D5 校准后数值可能变化。" }
      ];
    } else if (intent === "compare" && cell) {
      var cmpReq = ["cells[key=" + cellKey + "].landValue", "settlements[id=" + st.id + "].stats.avgLandValue"];
      var cmpMiss = missingFallback(intent, book, cmpReq);
      if (cmpMiss) return cmpMiss;
      required = cmpReq.length; present = cmpReq.length;
      blocks = [
        { type: "conclusion", text: "这格地价 " + p("cells[key=" + cellKey + "].landValue") + "，聚落平均 " + p("settlements[id=" + st.id + "].stats.avgLandValue") + "。" },
        { type: "basis", text: "两个值来自同一 snapshot；MVP 不保存历史，所以不计算跨期差值。" },
        { type: "rule", text: "{{R:S2}} 解释地价与可达性的方向关系。" },
        { type: "caveat", text: "跨时期/跨聚落对比要等 D5/F1 后。" }
      ];
    } else if (intent === "population_change") {
      var popReq = ["settlements[id=" + st.id + "].stats.population", "settlements[id=" + st.id + "].stats.jobs", "settlements[id=" + st.id + "].stats.capacityPop", "settlements[id=" + st.id + "].stats.capacityJobs"];
      var popMiss = missingFallback(intent, book, popReq);
      if (popMiss) return popMiss;
      required = popReq.length; present = popReq.length;
      blocks = [
        { type: "conclusion", text: "人口 " + p("settlements[id=" + st.id + "].stats.population") + "，就业 " + p("settlements[id=" + st.id + "].stats.jobs") + "。" },
        { type: "basis", text: "住宅容量 " + p("settlements[id=" + st.id + "].stats.capacityPop") + "，就业容量 " + p("settlements[id=" + st.id + "].stats.capacityJobs") + "；实际值 = 容量 × 入住/就业率。" },
        { type: "rule", text: "{{R:S6}} 服务与 {{R:S2}} 可达性会通过入住/需求影响人口与就业。" },
        { type: "caveat", text: "D2 MVP 不保存历史差值，这里只讲现状。" }
      ];
    } else if (intent === "service_gap") {
      var svcReq = [];
      ["school", "hospital"].forEach(function (k) {
        ["serviceCoverage", "serviceCapacity", "serviceDemand", "utilization"].forEach(function (fld) {
          svcReq.push("settlements[id=" + st.id + "].stats." + fld + "." + k);
        });
      });
      var svcMiss = missingFallback(intent, book, svcReq);
      if (svcMiss) return svcMiss;
      required = svcReq.length; present = svcReq.length;
      var keys = ["school", "hospital"];
      var lowv = 2;
      for (var i = 0; i < keys.length; i++) {
        var v = stats.serviceCoverage && stats.serviceCoverage[keys[i]];
        if (isNum(v) && v < lowv) lowv = v;
      }
      var lows = keys.filter(function (k) { return isNum(stats.serviceCoverage && stats.serviceCoverage[k]) && Math.abs(stats.serviceCoverage[k] - lowv) < 1e-9; });
      if (!lows.length) lows = [keys[0]];
      var lowest = lows[0];
      var covText = lows.map(function (k) {
        return labelService(k) + " " + p("settlements[id=" + st.id + "].stats.serviceCoverage." + k);
      }).join("；");
      blocks = [
        { type: "conclusion", text: "覆盖率较低的是 " + covText + "。" },
        { type: "basis", text: "需求 " + p("settlements[id=" + st.id + "].stats.serviceDemand." + lowest) + "，容量 " + p("settlements[id=" + st.id + "].stats.serviceCapacity." + lowest) + "，利用 " + p("settlements[id=" + st.id + "].stats.utilization." + lowest) + "；超容：" + p("settlements[id=" + st.id + "].stats.overcrowded." + lowest) + "。" },
        { type: "rule", text: "{{R:S6}} 说明覆盖半径与容量如何共同决定服务。" },
        { type: "caveat", text: "这是现状数据，不做排序或评价；是否补设施由你决定。" }
      ];
    } else if (intent === "advice") {
      var advReq = ["settlements[id=" + st.id + "].stats.population", "settlements[id=" + st.id + "].stats.capacityPop", "settlements[id=" + st.id + "].stats.serviceCoverage.school", "settlements[id=" + st.id + "].stats.serviceCoverage.hospital"];
      var advMiss = missingFallback(intent, book, advReq);
      if (advMiss) return advMiss;
      required = advReq.length; present = advReq.length;
      var keys2 = ["school", "hospital"], low2 = keys2[0], lv2 = 2;
      for (var j = 0; j < keys2.length; j++) {
        var v2 = stats.serviceCoverage && stats.serviceCoverage[keys2[j]];
        if (isNum(v2) && v2 < lv2) { lv2 = v2; low2 = keys2[j]; }
      }
      blocks = [
        { type: "conclusion", text: "当前覆盖率较低的是 " + labelService(low2) + "：" + p("settlements[id=" + st.id + "].stats.serviceCoverage." + low2) + "。" },
        { type: "basis", text: "人口 " + p("settlements[id=" + st.id + "].stats.population") + "、住宅容量 " + p("settlements[id=" + st.id + "].stats.capacityPop") + "；可考虑在覆盖低的方向补设施。" },
        { type: "rule", text: "{{R:S6}} 覆盖/容量规则；{{R:S2}} 可达性会影响设施的实际服务范围。" },
        { type: "caveat", text: "这是定性方向，不含具体参数值；位置/数量由你确认，系统不会自动改。" }
      ];
    } else if (intent === "cell_lookup" && cell) {
      var cellReq = ["cells[key=" + cellKey + "].landValue", "cells[key=" + cellKey + "].population", "cells[key=" + cellKey + "].jobs"];
      var cellMiss = missingFallback(intent, book, cellReq);
      if (cellMiss) return cellMiss;
      required = cellReq.length + 2;
      present = cellReq.length + (book.get("cells[key=" + cellKey + "].capacityPop") ? 1 : 0) + (book.get("cells[key=" + cellKey + "].service.school") ? 1 : 0);
      var cl = [];
      if (book.get("cells[key=" + cellKey + "].capacityPop")) cl.push("住宅容量 " + p("cells[key=" + cellKey + "].capacityPop"));
      if (book.get("cells[key=" + cellKey + "].occupancyPop")) cl.push("入住率 " + p("cells[key=" + cellKey + "].occupancyPop"));
      if (book.get("cells[key=" + cellKey + "].service.school")) cl.push("学校覆盖 " + p("cells[key=" + cellKey + "].service.school"));
      if (book.get("cells[key=" + cellKey + "].service.hospital")) cl.push("医院覆盖 " + p("cells[key=" + cellKey + "].service.hospital"));
      blocks = [
        { type: "conclusion", text: "这格地价 " + p("cells[key=" + cellKey + "].landValue") + "，人口 " + p("cells[key=" + cellKey + "].population") + "，就业 " + p("cells[key=" + cellKey + "].jobs") + "。" },
        { type: "basis", text: (cl.length ? cl.join("；") : "单格字段不足") + "。" },
        { type: "rule", text: "{{R:S1}} 地形与 {{R:S2}} 可达性共同解释这格的地价/密度。" },
        { type: "caveat", text: "字段来自 D2 snapshot/explainCell；缺失显示 —。" }
      ];
    } else if (intent === "rule_meaning" && rule) {
      required = 0; present = 0;
      blocks = [
        { type: "conclusion", text: "{{R:" + rule.id + "}} " + rule.title + "： " + rule.text },
        { type: "basis", text: "这是规则索引里的定义，不是对当前某一格的判定。" },
        { type: "rule", text: "{{R:" + rule.id + "}} 只解释规则本身；能不能建仍由 H1–H4 确定性判定。" },
        { type: "caveat", text: "规则以 CITY_RULES 当前版本为准。" }
      ];
    } else if (intent === "tutorial") {
      required = 0; present = 0;
      blocks = [
        { type: "conclusion", text: "顾问面板只读：点预置问题或输入问题，回答会带引用。" },
        { type: "basis", text: "引用芯片可点：格会切到地价层，报告会打开对应区块；面板不写存档。" },
        { type: "rule", text: "举例：{{R:S2}} 是可达性—地价规则；更多规则可问“S6 是什么”。" },
        { type: "caveat", text: "模型未启用时显示数据页；失败不会影响游戏。" }
      ];
    } else if (intent === "clarify") {
      return clarify("请说具体一点：想了解地价、人口/就业、服务、规则，还是某格现状？", [
        { label: "这块地为什么贵？", presetId: "landvalue_why" },
        { label: "哪个服务最缺？", presetId: "service_gap" }
      ]);
    } else {
      return clarify("这个问题需要更具体的对象（格/聚落/指标）。", [
        { label: "看这块地", presetId: "landvalue_why" },
        { label: "看服务", presetId: "service_gap" }
      ]);
    }

    var formatted = formatBlocks(blocks, book);
    var cov = required ? Math.min(1, present / required) : 1;
    var confidence = (intent === "rule_meaning" || intent === "tutorial") ? "high" : (cov >= 0.7 ? "medium" : "low");
    var answer = formatted.blocks.map(function (b) { return b.type === "conclusion" ? "结论：" + b.text : b.type === "basis" ? "依据：" + b.text : b.type === "rule" ? "规则：" + b.text : "不确定：" + b.text; }).join("\n");
    return baseResponse({
      intent: intent,
      blocks: formatted.blocks,
      answer: answer,
      citations: formatted.citations,
      confidence: confidence,
      confidenceBasis: { required: required, present: present, coverage: cov, source: snap.sim.source, paramsCalibrated: false },
      warnings: ["template_only"]
    });
  }

  function fiscalPage(snap) {
    var st = snap && snap.settlements && snap.settlements[0];
    var f = st && st.stats && st.stats.fiscal;
    if (!st || !f || !isNum(f.revenue) || !isNum(f.cost) || !isNum(f.balance)) {
      return fallbackDataPage("fiscal_state", "当前快照没有财政数据（sim 未就绪）；等 sim 刷新后再问，我不编数字。可以问地价、人口、服务或规则。", []);
    }
    var base = "settlements[id=" + st.id + "].stats.fiscal.";
    var bal = f.balance >= 0 ? "+" + f.balance : String(f.balance);
    return baseResponse({
      status: "ok",
      intent: "fiscal_state",
      answer: "财政（相对单位/月）：收入 " + f.revenue + "、支出 " + f.cost + "、结余 " + bal + "。",
      blocks: [
        { type: "conclusion", text: "本月收入 " + f.revenue + "、支出 " + f.cost + "、结余 " + bal + "（相对单位）。" },
        { type: "basis", text: "收入来自人口/就业/地价税基，支出含道路、学校/医院/公园与地铁维护；由 sim-core 快照计算。" },
        { type: "rule", text: "{{R:S8}} 财政/维护规则：赤字只是数据，不触发失败。" },
        { type: "caveat", text: "财政为初版相对值，未做真实税率/预算平衡校准。" }
      ],
      citations: [
        { path: base + "revenue", label: "月收入", value: f.revenue },
        { path: base + "cost", label: "月支出", value: f.cost },
        { path: base + "balance", label: "月结余", value: f.balance }
      ],
      confidence: "medium",
      confidenceBasis: { required: 3, present: 3, coverage: 1, source: snap.sim.source, paramsCalibrated: false },
      warnings: ["template_only"]
    });
  }

  function ask(question, input) {
    var q = String(question || "").trim();
    var g = guard(q);
    if (g) return refuse(g.code, g.message, [
      { label: "这块地为什么贵/便宜？", presetId: "landvalue_why" },
      { label: "哪个服务最缺？", presetId: "service_gap" }
    ]);
    var built = buildAdvisorSnapshot(input || {});
    if (!built) return fallbackDataPage("data", "数据未就绪：等 D2 snapshot 生成后再问。", []);
    var cls = classify(q);
    if (cls.intent === "fiscal_state") return fiscalPage(built.snap);
    if (cls.intent === "rule_meaning" && !cls.rule) {
      return clarify("你问的是哪条规则？", [
        { label: "H4 UGB", presetId: "rule_meaning" },
        { label: "S6 服务", presetId: "rule_meaning" }
      ]);
    }
    var res = answerFor(cls.intent, q, built.snap, built.cellKey, cls.rule);
    if (res && res.status === "ok") {
      res.autoSelected = built.autoSelected;
      res.selection = built.snap.selection;
    }
    return res;
  }

  return {
    version: VERSION,
    presets: function () { return PRESETS.slice(); },
    rules: function () { return clone(RULES); },
    guard: guard,
    classify: classify,
    buildAdvisorSnapshot: buildAdvisorSnapshot,
    resolvePath: resolvePath,
    ask: ask
  };
});
