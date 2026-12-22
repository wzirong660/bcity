/* Bcity · Journal 纯模块（骨架封顶 MVP v197 · BRIEF B）
 * ============================================================================
 * 职责：状态快照 + 状态补丁日志（base + entries[]）+ 回放/校验/压缩/差异录制。
 * 边界：纯函数、确定性、无 DOM / Date / Math.random / localStorage / 网络；
 *       不依赖 world.js 的任何运行时状态；世界逻辑仍由 world.js 独占。
 * 加载：浏览器 classic script（<script src="journal.js"> → window.BcityJournal）；
 *       Node 可 createRequire（CJS）或 vm 加载；本文件没有顶层 ESM import/export。
 *       UMD 工厂与 visual-prototype/advisor-core.js 同构。
 * 版本：VERSION = "journal/1"；journal 对象版本 v = 1。
 * ============================================================================
 * 一、状态字段（13 个；其余 cam/savedAt/schema/journal/version/settlementId 等元字段忽略）
 *   land, roads, prep, metro, amenities, ugb, pois, roadNames, metroStations,
 *   centers, buildings, growth, time
 *
 * 二、状态形态（pickState / canonicalize 的输出；也是 applyOps/replay 的输入输出）
 *   land            [[key, value], ...]：key 为字符串；按「单元格键」排序。
 *                   接受输入形态：[[k,v],...]（存档形态）/ Map / 普通对象 {k:v}。
 *                   key 匹配 /^-?\d+,-?\d+$/ 时按数字 (i, j) 升序，其余键排在其后按字符串升序；
 *                   重复 key 后者覆盖前者（与 Map.set 一致）。
 *   roads/prep/metro/amenities/ugb/pois/roadNames/metroStations/centers/buildings
 *                   数组，默认 []。除 buildings 外**保持数组顺序**（顺序有语义：
 *                   roads 下标被 roadNames.road 引用、roadDel 索引按应用时数组；pois 顺序等）。
 *   buildings       数组，按 id 升序（同 id 再按规范化 JSON 升序），**不去重**。
 *                   —— buildings 顺序与 hash 无关（语义上是集合）。
 *   growth          对象或 null（默认 null）。对象内键递归排序；activeIds 视为集合，按元素规范化
 *                   JSON 升序排序（顺序与 hash 无关）；lastPicked 保持顺序（有语义）。
 *                   其余键（settlementId/seed/mode/tick/pickedTotal/未来扩展）原样保留。
 *   time            {tick} —— 只保留 tick；speed/playing 等易变字段**刻意忽略**（不算状态）。
 *                   tick 必须是有限 number；缺失/非法 → 0；不取整（避免掩盖异常值）。
 *                   也接受直接把 time 写成 number。
 *
 * 三、缺省约定（旧档缺字段稳定处理；canonical state 永远 13 个字段齐全）
 *   缺失/null: land=[], roads/prep/metro/amenities/ugb/pois/roadNames/metroStations/centers/buildings=[],
 *              growth=null, time={tick:0}。
 *   非法形态（如 roads 不是数组）：pickState **原样保留**（JSON 安全化），不静默丢弃，
 *              以便 verify/hash 能检出篡改；applyOps/replay 遇到非法输入会抛 TypeError。
 *
 * 四、规范化 / JSON 安全 / hash
 *   - 所有输出 JSON 安全：undefined/函数/symbol 在对象里丢弃、在数组里变 null；
 *     NaN/±Infinity → null；-0 → 0；带 toJSON 的对象按 toJSON（与 JSON.stringify 同义）；
 *     循环引用抛 TypeError。对象键递归升序（canonicalJson 侧重排，含整型键也按字符串序）。
 *   - canonicalize(state) === pickState(state)。
 *   - canonicalJson(state) = 规范化状态的稳定 JSON（对象键升序、land/buildings/activeIds 已排序）。
 *   - hashState(state) = "fnv1a32:" + fnv1a32(canonicalJson(state))。
 *     fnv1a32 与 sim-core/geometry.js 的 fnv1a32 同源（FNV-1a 32，UTF-16 code unit 序列），
 *     因此对同一 JSON 安全对象，journal.hashState 与 sim-core.hashObject 的数值一致。
 *   - 结论：hash 对 **对象 key 顺序 / land 顺序 / buildings 顺序 / growth.activeIds 顺序** 不敏感；
 *     对 roads/prep/metro/amenities/ugb/pois/roadNames/metroStations/centers 数组顺序、
 *     growth.lastPicked 顺序、time.tick 敏感（这些顺序/值有语义）。
 *
 * 五、Journal 形态
 *   { v: 1, seq: 0, entries: [] }                     （emptyJournal；无可回放 base）
 *   { v: 1, seq: N, base: <state>, baseHash, entries: [entry...] }（initJournal/compact/appendDiff 自动 seed）
 *   entry = { seq, at, kind, label, ops }             （at 由调用方传入 tick/时间戳/0；模块内绝不取当前时间）
 *   seq：appendEntry 时从 journal.seq+1 递增；compact 保留 seq（保持单调）。
 *   appendEntry 返回**新 journal**（不改原 journal）：entries 新数组、新 entry 深拷贝；
 *     base/baseHash 按引用共享（base 视为不可变，append 不深拷贝 base，避免每次编辑 O(state)）。
 *   makeEntry 两种调用：
 *     makeEntry(kind, label, ops, at?)                 → 新 entry（seq=0；at 缺省 0）
 *     makeEntry(journal, kind, label, ops, at?)        → 追加后的新 journal（等价 appendEntry(journal, ...)）
 *       —— 第一参是对象即按 journal 形式；是字符串/空即按 entry 形式。
 *   appendEntry(journal, entry | kind, label?, ops?, at?) → 新 journal。
 *     journal 必须为 null/undefined（= emptyJournal）或带 entries 数组的对象；传 state 对象会抛 TypeError。
 *     journal 的其它键（v/base/baseHash）原样保留；entry 的 ops 深拷贝，旧 entries 引用不变。
 *
 * 六、Ops（按 ops 数组顺序应用；每条 op 键顺序无关）
 *   { op:'land', set:[[key, after], ...], del:[key, ...] }
 *       先 del 后 set（同 key 同时出现时 set 胜）；set 中 value 为 null/undefined 视为删除；
 *       删不存在的 key 静默忽略；重复 key 后者覆盖前者；值深拷贝。
 *   { op:'roadAdd', items:[road,...] } / { op:'prepAdd'|'amenAdd'|'metroAdd'|'buildingsAdd', items }
 *       追加到对应数组（顺序保留；buildings 规范化为按 id 排序）。
 *   { op:'roadDel'|'prepDel'|'amenDel'|'metroDel', indices?:[int,...], items?:[obj,...] }
 *       两种定位可单用/合用，均按**应用时数组**解析：
 *         · indices：合法下标（有限整数且 0<=i<len）去重；越界/非整数忽略。
 *         · items：对每项按 JSON 深比较（deep-equal）找到第一个尚未被占用的匹配项删除；
 *           找不到则静默忽略（回放不一致会由 verify 报出）。
 *       合并两类下标后按降序一次性删除（多删安全）。
 *       —— 支持 lead 的 undo 记录：{op:'roadDel', items:[被删对象]} 不需要预先索引。
 *   { op:'set', field, value }
 *       field 可为**任意 state 字段**（13 个）：
 *         · time：value 可为 number 或 {tick,...}，只保留 {tick}（与 canonical 一致）；
 *         · growth：value 为对象或 null（规范化：activeIds 排序等）；
 *         · land：value 为 pairs/Map/对象（整字段替换，规范化为有序 pairs；null/undefined → []）；
 *         · 其余数组字段：value 为数组（深拷贝、保持顺序）或 null/undefined → []；buildings 会排序。
 *       主要为命名/设施改名/ugb/centers/整字段替换设计；也用于 diffStates。
 *   { op:'buildingsAdd', items:[building,...] }  追加（规范化排序）。
 *   { op:'growth', set:{tick,seed,mode,activeIds,lastPicked,pickedTotal,...}, time?:{tick}|number }
 *       · set 为**合并**语义：逐键覆盖 state.growth（state.growth 为 null/非法时从 {} 起）；
 *         activeIds 排序；lastPicked 保序；undefined 键跳过；null 值可写入（JSON 安全）。
 *       · time 给出时同时更新 state.time = {tick}；growth.set.tick 与 time.tick 相互独立
 *         （通常两者同值；由调用方决定是否传 time）。
 *   · 未知 op / 非法参数 → 抛 Error/TypeError（带 op 下标）。
 *   · del 的 indices 越界、land 重复 key 等边界不抛错（见上）。
 *   · ops 构造助手（全部深拷贝、不引用输入；构造器对非法类型抛 TypeError）：
 *       ops.land(setPairs, delKeys)       setPairs: [[k,v],...] / Map / {k:v}；value null/undefined 自动归 del；delKeys 可为数组或单 key
 *       ops.roadAdd/prepAdd/amenAdd/metroAdd/buildingsAdd(items)    items: 数组或单对象
 *       ops.roadDel/prepDel/amenDel/metroDel(indices | items | {indices,items} | indices, items | items, indices)
 *         —— 数组元素全为 number 视为 indices，否则视为 items；对象按 {indices, items} 拆；空数组忽略
 *       ops.set(field, value)             任意 13 个 state 字段；time 规范化为 {tick}；buildings 排序；数组深拷贝
 *       ops.growth(setObj, timeTick?)     setObj 合并键；timeTick: number | {tick}；省略/ null → 不改 state.time
 *
 * 七、diffStates / appendDiff（给 saveWorld 自动记账）
 *   diffStates(prev, next, opts?) → entry | null
 *     opts: { kind='diff', label='', at=0, seq=0 }
 *     · prev/next 可为完整存档或 pickState 后的状态（内部先 pickState，缺省字段按三统一）。
 *     · land 用**最小粒度**：对比 prev/next 的 land 映射，新增/修改 → set:[[k,after],...]，
 *       删除 → del:[k,...]；键顺序无关；只输出变化的格。
 *       （极端情况：next 某格值为 null（非法 land 值）无法用 land op 表达 → 退化为 set field:'land' 整字段。）
 *     · 其余字段：规范化后 deep-equal 相同则跳过；不同则输出 { op:'set', field, value: <next 规范化值> }。
 *       字段顺序固定：land → roads → prep → metro → amenities → ugb → pois → roadNames →
 *       metroStations → centers → buildings → growth → time。
 *     · 无变化 → 返回 null（ops 为空）。
 *     · 自洽保证：hashState(applyOps(prev, entry.ops)) === hashState(next)；
 *       hashState(replay(prev, [entry])) === hashState(next)。
 *     · 体积提示：按本方案，一次生长 tick（buildings+growth+time）约 = 完整 buildings(~68KB) + growth + time；
 *       普通 land/命名/设施 entry 为几百字节~几 KB。shouldCompact 默认含 base 共 1 MiB → 约每 12–14 个生长 tick 触发字节压缩。
 *       若未来想更小 entry，可把 diff 的 buildings/growth 分支换成 buildingsAdd/growth ops（applyOps 已支持，非默认）。
 *   appendDiff(journal, prev, next, opts?) → 新 journal | null（无变化）
 *     · 无变化返回 null；有变化返回追加后的新 journal（不原地改）。
 *     · journal 为 null/undefined：自动以 prev 为 base（initJournal(prev)）再追加；
 *       journal 无 base 且 entries 为空：自动补 base=prev（保留 seq/v）。
 *     · 调用约定：prev 必须是「当前 journal 所代表的状态」（= replay(journal) 或上次记录的 state），
 *       next 是本次保存的状态。若 journal 无 base 且已有 entries，则不会补 base（调用方负责）。
 *     · 典型接线：journal = appendDiff(journal, prevState, currState, {kind, label, at: time.tick}) || journal;
 *       首次调用（journal=null，prev=当前状态，next=改动后状态）即可得到可 verify 的完整日志。
 *
 * 八、verify / replay / applyOps
 *   applyOps(state, ops) → 新 state（纯函数；不修改 state / ops；返回规范状态）。
 *   replay(base, entries) → 新 state（不修改 base / entries）。
 *     · replay(journal) 等价 replay(journal.base, journal.entries)（journal 必须带 base；
 *       无 base 的 journal 调 replay(journal) 会抛 TypeError，请用 replay(base, entries) 或先 compact）。
 *   verify(base, entries, current) 或 verify(journal, current)；1 参调用抛 TypeError →
 *     { ok, expectedHash, actualHash, entries: <count>, firstDiff? }
 *     · current 可为完整存档或 pickState 后的状态；base 同理（通常 journal.base）。
 *     · expected = replay(base, entries)；expectedHash = hashState(expected)；actualHash = hashState(current)。
 *     · ok 用 canonical JSON 全等判定（不单靠 hash，避免碰撞误判）；不一致给 firstDiff。
 *     · 2 参 journal 形式：若 journal 带 baseHash，先校验 base 未被改动且 baseHash 未过期；
 *       不一致 → ok:false、firstDiff {field:"<base>", path:"journal.base", expected:<baseHash>, actual:<现算 hash>}。
 *     · current 规范化失败时：ok:false、actualHash:null、error、firstDiff {field:"<current>", reason:"invalid"}。
 *   firstDiff 形状：{ field, path, reason, expected, actual, ... }
 *     · field：land / roads / prep / metro / amenities / ugb / pois / roadNames / metroStations /
 *              centers / buildings / growth / time（或 "<current>" 表示 current 无法规范化；
 *              "<base>" 表示 journal.baseHash 校验失败）
 *     · reason：'changed'（值变）| 'missing'（expected 有、actual 无）| 'extra'（actual 多出）
 *     · 定位：
 *         land      → key: "i,j"，path: land["i,j"]
 *         buildings → id（若有）：id: "b123"，path: buildings["b123"]；否则 index/path buildings[i]
 *         growth    → key: "tick"/"activeIds"/...，path: "growth.<key>"；activeIds 额外给 missing/extra 列表
 *         time      → key: "tick"，path: "time.tick"
 *         其余数组  → index（首个不同下标），path: "<field>[i]"；长度差给 missing/extra
 *     · missing 时 actual=undefined 且 actualMissing:true；extra 时 expected=undefined 且 expectedMissing:true。
 *   diffDetails(a, b, opts?) → firstDiff 同构数组（调试用，opts.max 默认 16）；firstDiff(a,b) 取首条。
 *     注意：diffStates 是「生成补丁 entry」，diffDetails 是「结构化差异列表」，二者不同。
 *
 * 九、压缩
 *   shouldCompact(journal, opts?) → boolean
 *     opts: { maxEntries=200, maxBytes=1048576 }（也可直接传 maxEntries 数字）。
 *     · entries.length >= maxEntries → true；
 *     · 或 entries 非空且 estimateBytes(journal) >= maxBytes → true。
 *       默认 1 MiB：与 base(~236KB) 合计约 1.3MB，留在 localStorage 配额内。
 *       （当前 diffStates 对 growth tick 会整字段 set buildings(~68KB)+growth+time，
 *        约每 12–14 个生长 tick 触发一次字节压缩；如需更小 entry 可改用 buildingsAdd/growth ops，已支持。）
 *   compact(state, journal?) → { v:1, seq:<journal.seq 保留>, base:<pickState(state)>, baseHash, entries:[] }
 *   estimateBytes(value) → JSON.stringify 的 UTF-8 字节数（无法序列化 → NaN）；journalStats(journal) 辅助。
 *
 * 十、调试
 *   describeOps(ops) → string[]；describeEntry(entry) → string；describeJournal(journal) → string[]。
 * ============================================================================
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.BcityJournal = factory();
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  var VERSION = "journal/1";
  var JOURNAL_VERSION = 1;

  var STATE_FIELDS = [
    "land", "roads", "prep", "metro", "amenities", "ugb", "pois",
    "roadNames", "metroStations", "centers", "buildings", "growth", "time"
  ];
  var ARRAY_FIELDS = [
    "roads", "prep", "metro", "amenities", "ugb", "pois",
    "roadNames", "metroStations", "centers", "buildings"
  ];
  var ADD_FIELDS = {
    roadAdd: "roads",
    prepAdd: "prep",
    amenAdd: "amenities",
    metroAdd: "metro",
    buildingsAdd: "buildings"
  };
  var DEL_FIELDS = {
    roadDel: "roads",
    prepDel: "prep",
    amenDel: "amenities",
    metroDel: "metro"
  };
  var DEFAULT_MAX_ENTRIES = 200;
  var DEFAULT_MAX_BYTES = 1024 * 1024; // 1 MiB（localStorage 预算内；见文件头九）

  // ---------------------------------------------------------------------------
  // 基础工具
  // ---------------------------------------------------------------------------
  function hasOwn(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }
  function isPlainObj(v) {
    return v !== null && typeof v === "object" && !Array.isArray(v);
  }
  function setOwn(obj, key, value) {
    // 防 "__proto__" 污染（JSON.parse 允许出现自有 "__proto__" 键）
    if (key === "__proto__") {
      Object.defineProperty(obj, key, { value: value, enumerable: true, writable: true, configurable: true });
    } else {
      obj[key] = value;
    }
  }
  function cmpStr(a, b) {
    return a < b ? -1 : a > b ? 1 : 0;
  }

  // ---------------------------------------------------------------------------
  // JSON 安全深拷贝（语义对齐 JSON.stringify/parse；-0→0；非有限数→null；键排序）
  // ---------------------------------------------------------------------------
  function jsonSafe(value, stack) {
    if (value === null) return null;
    var t = typeof value;
    if (t === "number") {
      if (!isFinite(value)) return null;
      return value === 0 ? 0 : value;
    }
    if (t === "string" || t === "boolean") return value;
    if (t === "undefined" || t === "function" || t === "symbol") return undefined;
    if (t === "bigint") throw new TypeError("journal: BigInt is not JSON-safe");
    if (stack.indexOf(value) !== -1) throw new TypeError("journal: circular structure is not JSON-safe");
    stack.push(value);
    try {
      if (Array.isArray(value)) {
        var arr = new Array(value.length);
        for (var i = 0; i < value.length; i++) {
          var av = jsonSafe(value[i], stack);
          arr[i] = av === undefined ? null : av;
        }
        return arr;
      }
      if (typeof value.toJSON === "function") {
        var jv = value.toJSON();
        if (jv !== value) return jsonSafe(jv, stack);
      }
      var out = {};
      var keys = Object.keys(value);
      keys.sort();
      for (var k = 0; k < keys.length; k++) {
        var key = keys[k];
        var sv = jsonSafe(value[key], stack);
        if (sv !== undefined) setOwn(out, key, sv);
      }
      return out;
    } finally {
      stack.pop();
    }
  }
  function jsonSafeItem(value) {
    var v = jsonSafe(value, []);
    return v === undefined ? null : v;
  }

  // 规范化 JSON 编码（对象键升序；与 JSON.stringify 对 JSON 安全值同义，但整型键也按字符串序）
  function encodeCanonical(value) {
    if (value === null) return "null";
    var t = typeof value;
    if (t === "number") {
      if (!isFinite(value)) return "null";
      return value === 0 ? "0" : JSON.stringify(value);
    }
    if (t === "string" || t === "boolean") return JSON.stringify(value);
    if (t === "undefined" || t === "function" || t === "symbol") return "null";
    if (t === "bigint") throw new TypeError("journal: BigInt is not JSON-safe");
    if (Array.isArray(value)) {
      var parts = new Array(value.length);
      for (var i = 0; i < value.length; i++) {
        var v = value[i];
        parts[i] = (v === undefined || typeof v === "function" || typeof v === "symbol") ? "null" : encodeCanonical(v);
      }
      return "[" + parts.join(",") + "]";
    }
    var all = Object.keys(value);
    var keys = [];
    for (var k = 0; k < all.length; k++) {
      var key = all[k];
      var val = value[key];
      if (val === undefined || typeof val === "function" || typeof val === "symbol") continue;
      keys.push(key);
    }
    keys.sort();
    var pairs = new Array(keys.length);
    for (var j = 0; j < keys.length; j++) pairs[j] = JSON.stringify(keys[j]) + ":" + encodeCanonical(value[keys[j]]);
    return "{" + pairs.join(",") + "}";
  }

  // FNV-1a 32-bit（与 sim-core/geometry.js 的 fnv1a32 同源：UTF-16 code unit 序列）
  function fnv1a32(text) {
    var hash = 0x811c9dc5;
    for (var i = 0; i < text.length; i++) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return ("00000000" + hash.toString(16)).slice(-8);
  }
  function hashCanonical(canonState) {
    return "fnv1a32:" + fnv1a32(encodeCanonical(canonState));
  }

  // JSON 深比较（双方均为规范化 JSON 安全值）
  function deepEqualJson(a, b) {
    if (a === b) return true;
    if (a === null || b === null) return false;
    if (typeof a !== "object" || typeof b !== "object") return false;
    var aa = Array.isArray(a), bb = Array.isArray(b);
    if (aa !== bb) return false;
    if (aa) {
      if (a.length !== b.length) return false;
      for (var i = 0; i < a.length; i++) if (!deepEqualJson(a[i], b[i])) return false;
      return true;
    }
    var ka = Object.keys(a), kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    for (var j = 0; j < ka.length; j++) {
      var k = ka[j];
      if (!hasOwn(b, k)) return false;
      if (!deepEqualJson(a[k], b[k])) return false;
    }
    return true;
  }
  function compareEncoded(a, b) {
    var ja = encodeCanonical(a), jb = encodeCanonical(b);
    return ja < jb ? -1 : ja > jb ? 1 : 0;
  }

  // ---------------------------------------------------------------------------
  // 各字段规范化
  // ---------------------------------------------------------------------------
  var CELL_KEY_RE = /^(-?\d+),(-?\d+)$/;
  function parseCellKey(key) {
    if (typeof key !== "string") return null;
    var m = CELL_KEY_RE.exec(key);
    if (!m) return null;
    var i = Number(m[1]), j = Number(m[2]);
    if (!isFinite(i) || !isFinite(j)) return null;
    return [i, j];
  }
  // 单元格键：匹配 i,j 的按 (i,j) 数值升序排在前；其余键按字符串升序排在后（全序，传递）。
  function compareLandKey(a, b) {
    if (a === b) return 0;
    var pa = parseCellKey(a), pb = parseCellKey(b);
    if (pa && pb) {
      if (pa[0] !== pb[0]) return pa[0] < pb[0] ? -1 : 1;
      if (pa[1] !== pb[1]) return pa[1] < pb[1] ? -1 : 1;
      return cmpStr(a, b);
    }
    if (pa) return -1;
    if (pb) return 1;
    return cmpStr(a, b);
  }

  function normalizeLand(raw) {
    var map = new Map();
    if (raw === undefined || raw === null) return [];
    if (typeof Map !== "undefined" && raw instanceof Map) {
      raw.forEach(function (v, k) { map.set(String(k), jsonSafeItem(v)); });
    } else if (Array.isArray(raw)) {
      for (var i = 0; i < raw.length; i++) {
        var e = raw[i];
        if (!Array.isArray(e) || e.length < 2) {
          throw new TypeError("journal: land[" + i + "] must be a [key, value] pair");
        }
        map.set(String(e[0]), jsonSafeItem(e[1]));
      }
    } else if (isPlainObj(raw)) {
      var keys = Object.keys(raw);
      keys.sort();
      for (var k = 0; k < keys.length; k++) map.set(keys[k], jsonSafeItem(raw[keys[k]]));
    } else {
      throw new TypeError("journal: land must be [[key,value],...], a Map, or an object");
    }
    var out = [];
    map.forEach(function (v, k) { out.push([k, v]); });
    out.sort(function (a, b) { return compareLandKey(a[0], b[0]); });
    return out;
  }
  function landPairsToMap(pairs) {
    var m = new Map();
    for (var i = 0; i < pairs.length; i++) m.set(pairs[i][0], pairs[i][1]);
    return m;
  }

  function buildingId(item) {
    if (item !== null && typeof item === "object" && !Array.isArray(item) && item.id !== undefined && item.id !== null) {
      return String(item.id);
    }
    return null;
  }
  // buildings：按 id 升序；同 id/无 id 用规范化 JSON 升序；不去重。全序、与输入顺序无关。
  function sortBuildings(arr) {
    if (arr.length < 2) return arr;
    arr.sort(function (a, b) {
      var ia = buildingId(a), ib = buildingId(b);
      if (ia !== null && ib !== null) {
        if (ia !== ib) return cmpStr(ia, ib);
      } else if (ia !== null) return -1;
      else if (ib !== null) return 1;
      return compareEncoded(a, b);
    });
    return arr;
  }

  function normalizeArray(field, raw) {
    if (raw === undefined || raw === null) return [];
    if (!Array.isArray(raw)) return jsonSafeItem(raw); // 非法形态保留，供 tamper 检测
    var out = new Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = jsonSafeItem(raw[i]);
    if (field === "buildings") out = sortBuildings(out);
    return out;
  }

  function normalizeGrowth(raw) {
    if (raw === undefined || raw === null) return null;
    if (!isPlainObj(raw)) return jsonSafeItem(raw);
    var srcKeys = Object.keys(raw);
    srcKeys.sort();
    var out = {};
    for (var i = 0; i < srcKeys.length; i++) {
      var key = srcKeys[i];
      var v = raw[key];
      if (v === undefined) continue;
      if (key === "activeIds" && Array.isArray(v)) {
        var ids = new Array(v.length);
        for (var j = 0; j < v.length; j++) ids[j] = jsonSafeItem(v[j]);
        ids.sort(compareEncoded);
        setOwn(out, key, ids);
      } else if (key === "lastPicked" && Array.isArray(v)) {
        var lp = new Array(v.length);
        for (var j2 = 0; j2 < v.length; j2++) lp[j2] = jsonSafeItem(v[j2]);
        setOwn(out, key, lp);
      } else {
        var sv = jsonSafe(v, []);
        if (sv !== undefined) setOwn(out, key, sv);
      }
    }
    return out;
  }

  // time 只保留 tick（speed/playing 等易变字段刻意忽略）
  function normalizeTick(raw) {
    var t = raw;
    if (isPlainObj(raw)) t = raw.tick;
    if (typeof t === "number" && isFinite(t)) return t === 0 ? 0 : t;
    return 0;
  }
  function normalizeTime(raw) {
    return { tick: normalizeTick(raw) };
  }

  // ---------------------------------------------------------------------------
  // pickState / canonicalize / canonicalJson / hashState
  // ---------------------------------------------------------------------------
  function pickState(saveLike) {
    if (saveLike === null || saveLike === undefined || typeof saveLike !== "object" || Array.isArray(saveLike)) {
      throw new TypeError("journal.pickState: expected a save/state object");
    }
    return {
      land: normalizeLand(saveLike.land),
      roads: normalizeArray("roads", saveLike.roads),
      prep: normalizeArray("prep", saveLike.prep),
      metro: normalizeArray("metro", saveLike.metro),
      amenities: normalizeArray("amenities", saveLike.amenities),
      ugb: normalizeArray("ugb", saveLike.ugb),
      pois: normalizeArray("pois", saveLike.pois),
      roadNames: normalizeArray("roadNames", saveLike.roadNames),
      metroStations: normalizeArray("metroStations", saveLike.metroStations),
      centers: normalizeArray("centers", saveLike.centers),
      buildings: normalizeArray("buildings", saveLike.buildings),
      growth: normalizeGrowth(saveLike.growth),
      time: normalizeTime(saveLike.time)
    };
  }
  function canonicalize(state) {
    return pickState(state);
  }
  function canonicalJson(state) {
    return encodeCanonical(pickState(state));
  }
  function hashState(state) {
    return hashCanonical(pickState(state));
  }

  // ---------------------------------------------------------------------------
  // Journal 基础：emptyJournal / initJournal / normalizeJournal / makeEntry / appendEntry
  // ---------------------------------------------------------------------------
  function emptyJournal() {
    return { v: JOURNAL_VERSION, seq: 0, entries: [] };
  }
  function initJournal(base) {
    var b = pickState(base);
    return { v: JOURNAL_VERSION, seq: 0, base: b, baseHash: hashCanonical(b), entries: [] };
  }
  function isJournalLike(v) {
    return isPlainObj(v) && Array.isArray(v.entries);
  }
  function isJournalWithBase(v) {
    return isJournalLike(v) && v.base !== undefined;
  }
  function normalizeJournal(journal) {
    if (journal === undefined || journal === null) return emptyJournal();
    if (!isPlainObj(journal)) throw new TypeError("journal: expected a journal object");
    var entries = journal.entries;
    if (!Array.isArray(entries)) throw new TypeError("journal: journal.entries must be an array");
    var out = {};
    var keys = Object.keys(journal);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (k === "entries") continue;
      setOwn(out, k, journal[k]);
    }
    setOwn(out, "v", journal.v === undefined ? JOURNAL_VERSION : journal.v);
    setOwn(out, "seq", typeof journal.seq === "number" && isFinite(journal.seq) && journal.seq >= 0 ? Math.floor(journal.seq) : 0);
    setOwn(out, "entries", entries.slice());
    return out;
  }
  function normalizeAt(at) {
    if (typeof at === "number" && isFinite(at)) return at === 0 ? 0 : at;
    return 0;
  }
  function normalizeKind(kind) {
    return kind === undefined || kind === null ? "" : String(kind);
  }
  function normalizeOpsArg(ops) {
    if (ops === undefined || ops === null) return [];
    if (Array.isArray(ops)) {
      var out = new Array(ops.length);
      for (var i = 0; i < ops.length; i++) out[i] = jsonSafeItem(ops[i]);
      return out;
    }
    if (typeof ops === "object") return [jsonSafeItem(ops)];
    throw new TypeError("journal: ops must be an array or op object");
  }
  function buildEntry(seq, kind, label, ops, at) {
    return {
      seq: typeof seq === "number" && isFinite(seq) && seq >= 0 ? Math.floor(seq) : 0,
      at: normalizeAt(at),
      kind: normalizeKind(kind),
      label: normalizeKind(label),
      ops: normalizeOpsArg(ops)
    };
  }
  // 内部：ops 已由调用方持有（diffStates 用；不重复深拷贝）
  function buildEntryOwned(seq, kind, label, ops, at) {
    return {
      seq: seq,
      at: normalizeAt(at),
      kind: normalizeKind(kind),
      label: normalizeKind(label),
      ops: ops
    };
  }
  // 两种调用：makeEntry(kind,label,ops,at?) → entry；makeEntry(journal,kind,label,ops,at?) → 新 journal
  function makeEntry(a, b, c, d, e) {
    if (a !== null && typeof a === "object" && !Array.isArray(a)) {
      return appendEntry(a, b, c, d, e);
    }
    return buildEntry(0, a, b, c, d);
  }
  // appendEntry(journal, entry) 或 appendEntry(journal, kind, label, ops, at?) → 新 journal（不原地改）
  function appendEntry(journal, entryOrKind, label, ops, at) {
    var j = normalizeJournal(journal);
    var entry;
    if (entryOrKind !== null && typeof entryOrKind === "object" && !Array.isArray(entryOrKind)) {
      entry = buildEntry(0, entryOrKind.kind, entryOrKind.label, entryOrKind.ops, entryOrKind.at);
    } else {
      entry = buildEntry(0, entryOrKind, label, ops, at);
    }
    var nextSeq = j.seq + 1;
    entry.seq = nextSeq;
    var out = {};
    var keys = Object.keys(j);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (k === "seq" || k === "entries") continue;
      setOwn(out, k, j[k]);
    }
    setOwn(out, "v", j.v === undefined ? JOURNAL_VERSION : j.v);
    setOwn(out, "seq", nextSeq);
    setOwn(out, "entries", j.entries.concat([entry]));
    return out;
  }

  // ---------------------------------------------------------------------------
  // 工作态 ↔ 规范态
  // ---------------------------------------------------------------------------
  function toWorking(canon) {
    var w = {};
    w.land = landPairsToMap(canon.land);
    for (var i = 0; i < ARRAY_FIELDS.length; i++) {
      var f = ARRAY_FIELDS[i];
      if (!Array.isArray(canon[f])) throw new TypeError("journal: state." + f + " must be an array");
      w[f] = canon[f].slice();
    }
    w.growth = canon.growth;
    w.time = canon.time;
    return w;
  }
  function finalizeWorking(w) {
    var out = {};
    var landPairs = [];
    w.land.forEach(function (v, k) { landPairs.push([k, v]); });
    landPairs.sort(function (a, b) { return compareLandKey(a[0], b[0]); });
    out.land = landPairs;
    out.roads = w.roads;
    out.prep = w.prep;
    out.metro = w.metro;
    out.amenities = w.amenities;
    out.ugb = w.ugb;
    out.pois = w.pois;
    out.roadNames = w.roadNames;
    out.metroStations = w.metroStations;
    out.centers = w.centers;
    out.buildings = sortBuildings(w.buildings);
    out.growth = normalizeGrowth(w.growth);
    out.time = normalizeTime(w.time);
    return out;
  }

  // ---------------------------------------------------------------------------
  // Ops 应用
  // ---------------------------------------------------------------------------
  function applyLandOp(w, op, idx) {
    var del = op.del === undefined || op.del === null ? [] : op.del;
    if (!Array.isArray(del)) throw new TypeError("journal: op[" + idx + "].del must be an array");
    var i;
    for (i = 0; i < del.length; i++) w.land.delete(String(del[i]));
    var set = op.set === undefined || op.set === null ? [] : op.set;
    if (!Array.isArray(set)) throw new TypeError("journal: op[" + idx + "].set must be an array");
    for (i = 0; i < set.length; i++) {
      var pair = set[i];
      if (!Array.isArray(pair) || pair.length < 2) throw new TypeError("journal: op[" + idx + "].set[" + i + "] must be [key, value]");
      var key = String(pair[0]);
      var val = pair[1];
      if (val === null || val === undefined) { w.land.delete(key); continue; }
      w.land.set(key, jsonSafeItem(val));
    }
  }
  function applyAddOp(w, op, idx) {
    var field = ADD_FIELDS[op.op];
    var items = op.items === undefined || op.items === null ? [] : op.items;
    if (!Array.isArray(items)) throw new TypeError("journal: op[" + idx + "]." + op.op + ".items must be an array");
    var arr = w[field];
    if (!Array.isArray(arr)) throw new TypeError("journal: state." + field + " is not an array");
    for (var i = 0; i < items.length; i++) arr.push(jsonSafeItem(items[i]));
  }
  function applyDelOp(w, op, idx) {
    var field = DEL_FIELDS[op.op];
    var arr = w[field];
    if (!Array.isArray(arr)) throw new TypeError("journal: state." + field + " is not an array");
    var indices = op.indices === undefined || op.indices === null ? [] : op.indices;
    if (!Array.isArray(indices)) throw new TypeError("journal: op[" + idx + "]." + op.op + ".indices must be an array");
    var items = op.items === undefined || op.items === null ? [] : op.items;
    if (!Array.isArray(items)) throw new TypeError("journal: op[" + idx + "]." + op.op + ".items must be an array");
    var n = arr.length;
    var claimed = {};
    var j, p, i;
    for (j = 0; j < indices.length; j++) {
      i = indices[j];
      if (typeof i === "number" && isFinite(i) && Math.floor(i) === i && i >= 0 && i < n) claimed[i] = true;
    }
    if (items.length) {
      var targets = new Array(items.length);
      for (j = 0; j < items.length; j++) targets[j] = jsonSafeItem(items[j]);
      for (j = 0; j < targets.length; j++) {
        for (p = 0; p < n; p++) {
          if (claimed[p]) continue;
          if (deepEqualJson(arr[p], targets[j])) { claimed[p] = true; break; }
        }
      }
    }
    var remove = [];
    for (p = 0; p < n; p++) if (claimed[p]) remove.push(p);
    for (j = remove.length - 1; j >= 0; j--) arr.splice(remove[j], 1);
  }
  function applySetOp(w, op, idx) {
    var field = op.field;
    if (typeof field !== "string" || STATE_FIELDS.indexOf(field) === -1) {
      throw new Error("journal: op[" + idx + "].field is not a state field: " + String(field));
    }
    var value = op.value;
    if (field === "time") { w.time = normalizeTime(value); return; }
    if (field === "growth") { w.growth = normalizeGrowth(value); return; }
    if (field === "land") { w.land = landPairsToMap(normalizeLand(value)); return; }
    var arr;
    if (value === undefined || value === null) arr = [];
    else if (Array.isArray(value)) {
      arr = new Array(value.length);
      for (var i = 0; i < value.length; i++) arr[i] = jsonSafeItem(value[i]);
    } else {
      throw new TypeError("journal: op[" + idx + "] set " + field + " expects an array (or null)");
    }
    if (field === "buildings") arr = sortBuildings(arr);
    w[field] = arr;
  }
  function applyGrowthOp(w, op, idx) {
    var set = op.set;
    if (set === undefined || set === null) set = {};
    if (!isPlainObj(set)) throw new TypeError("journal: op[" + idx + "].set must be an object");
    var base = isPlainObj(w.growth) ? w.growth : {};
    var keys = Object.keys(set);
    keys.sort();
    for (var i = 0; i < keys.length; i++) {
      var key = keys[i];
      var v = set[key];
      if (v === undefined) continue;
      if (key === "activeIds" && Array.isArray(v)) {
        var ids = new Array(v.length);
        for (var j = 0; j < v.length; j++) ids[j] = jsonSafeItem(v[j]);
        ids.sort(compareEncoded);
        setOwn(base, key, ids);
      } else if (key === "lastPicked" && Array.isArray(v)) {
        var lp = new Array(v.length);
        for (var j2 = 0; j2 < v.length; j2++) lp[j2] = jsonSafeItem(v[j2]);
        setOwn(base, key, lp);
      } else {
        setOwn(base, key, jsonSafeItem(v));
      }
    }
    w.growth = base;
    if (op.time !== undefined && op.time !== null) w.time = normalizeTime(op.time);
  }
  function applyOneOp(w, op, idx) {
    if (!isPlainObj(op)) throw new TypeError("journal: op[" + idx + "] must be an object");
    var kind = op.op;
    if (typeof kind !== "string") throw new TypeError("journal: op[" + idx + "].op must be a string");
    if (kind === "land") { applyLandOp(w, op, idx); return; }
    if (hasOwn(ADD_FIELDS, kind)) { applyAddOp(w, op, idx); return; }
    if (hasOwn(DEL_FIELDS, kind)) { applyDelOp(w, op, idx); return; }
    if (kind === "set") { applySetOp(w, op, idx); return; }
    if (kind === "growth") { applyGrowthOp(w, op, idx); return; }
    throw new Error("journal: unknown op \"" + kind + "\" at index " + idx);
  }
  function applyOpsToWorking(w, ops) {
    if (ops === undefined || ops === null) return;
    var list;
    if (Array.isArray(ops)) list = ops;
    else if (isPlainObj(ops)) list = [ops];
    else throw new TypeError("journal.applyOps: ops must be an array or an op object");
    for (var i = 0; i < list.length; i++) applyOneOp(w, list[i], i);
  }
  // 纯函数：不修改 state / ops；返回规范状态
  function applyOps(state, ops) {
    var w = toWorking(pickState(state));
    applyOpsToWorking(w, ops);
    return finalizeWorking(w);
  }

  // ---------------------------------------------------------------------------
  // replay
  // ---------------------------------------------------------------------------
  function replay(baseOrJournal, entries) {
    var base, ents;
    if (entries === undefined && isJournalWithBase(baseOrJournal)) {
      base = baseOrJournal.base;
      ents = baseOrJournal.entries;
    } else if (entries === undefined && isJournalLike(baseOrJournal)) {
      throw new TypeError("journal.replay(journal): journal has no base; pass replay(base, entries) explicitly (compact first)");
    } else {
      base = baseOrJournal;
      ents = entries;
    }
    if (ents === undefined || ents === null) ents = [];
    if (!Array.isArray(ents)) throw new TypeError("journal.replay: entries must be an array");
    var w = toWorking(pickState(base));
    for (var i = 0; i < ents.length; i++) {
      var e = ents[i];
      if (!isPlainObj(e)) throw new TypeError("journal.replay: entry[" + i + "] must be an object");
      applyOpsToWorking(w, e.ops);
    }
    return finalizeWorking(w);
  }

  // ---------------------------------------------------------------------------
  // 结构化差异（firstDiff / diffDetails）
  // ---------------------------------------------------------------------------
  function diffArray(field, a, b) {
    if (!Array.isArray(a) || !Array.isArray(b)) {
      return {
        field: field, path: field, reason: "changed", expected: a, actual: b,
        expectedType: Array.isArray(a) ? "array" : (a === null ? "null" : typeof a),
        actualType: Array.isArray(b) ? "array" : (b === null ? "null" : typeof b)
      };
    }
    var n = Math.min(a.length, b.length);
    for (var i = 0; i < n; i++) {
      if (!deepEqualJson(a[i], b[i])) {
        return { field: field, index: i, path: field + "[" + i + "]", reason: "changed", expected: a[i], actual: b[i] };
      }
    }
    if (a.length > b.length) {
      return { field: field, index: n, path: field + "[" + n + "]", reason: "missing", expected: a[n], actual: undefined, actualMissing: true };
    }
    if (b.length > a.length) {
      return { field: field, index: n, path: field + "[" + n + "]", reason: "extra", expected: undefined, expectedMissing: true, actual: b[n] };
    }
    return { field: field, path: field, reason: "changed", expected: a, actual: b };
  }
  function diffBuildings(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b)) return diffArray("buildings", a, b);
    function keyOf(item) {
      var id = buildingId(item);
      return id !== null ? "id:" + id : "json:" + encodeCanonical(item);
    }
    function group(arr) {
      var map = new Map();
      for (var i = 0; i < arr.length; i++) {
        var item = arr[i];
        var k = keyOf(item);
        var g = map.get(k);
        if (!g) { g = { items: [], indices: [], id: buildingId(item) }; map.set(k, g); }
        g.items.push(item);
        g.indices.push(i);
      }
      return map;
    }
    var ga = group(a), gb = group(b);
    var keys = [];
    ga.forEach(function (g, k) {
      var other = gb.get(k);
      if (!other) { keys.push(k); return; }
      if (g.items.length !== other.items.length) { keys.push(k); return; }
      for (var j = 0; j < g.items.length; j++) {
        if (!deepEqualJson(g.items[j], other.items[j])) { keys.push(k); break; }
      }
    });
    gb.forEach(function (_, k) { if (!ga.has(k)) keys.push(k); });
    keys.sort();
    for (var ki = 0; ki < keys.length; ki++) {
      var key = keys[ki];
      var A = ga.get(key), B = gb.get(key);
      var listA = A ? A.items : [], listB = B ? B.items : [];
      var id = B ? B.id : (A ? A.id : null);
      var n = Math.max(listA.length, listB.length);
      for (var j = 0; j < n; j++) {
        var inA = j < listA.length, inB = j < listB.length;
        var d = { field: "buildings", path: id !== null ? "buildings[" + JSON.stringify(id) + "]" : "buildings[" + (inB ? B.indices[j] : (inA ? A.indices[j] : j)) + "]" };
        if (id !== null) d.id = id;
        if (inA && inB) {
          if (!deepEqualJson(listA[j], listB[j])) {
            d.reason = "changed"; d.index = B.indices[j]; d.expected = listA[j]; d.actual = listB[j];
            return d;
          }
        } else if (inA) {
          d.reason = "missing"; d.index = A.indices[j]; d.expected = listA[j]; d.actual = undefined; d.actualMissing = true;
          return d;
        } else {
          d.reason = "extra"; d.index = B.indices[j]; d.expected = undefined; d.expectedMissing = true; d.actual = listB[j];
          return d;
        }
      }
    }
    return { field: "buildings", path: "buildings", reason: "changed", expected: a, actual: b };
  }
  function diffGrowth(a, b) {
    if (a === b) return null;
    if (!isPlainObj(a) || !isPlainObj(b)) {
      if (a === null && b === null) return null;
      if (a === null) return { field: "growth", path: "growth", reason: "extra", expected: undefined, expectedMissing: true, actual: b };
      if (b === null) return { field: "growth", path: "growth", reason: "missing", expected: a, actual: undefined, actualMissing: true };
      return { field: "growth", path: "growth", reason: "changed", expected: a, actual: b };
    }
    var keys = [];
    var ka = Object.keys(a), kb = Object.keys(b), i;
    for (i = 0; i < ka.length; i++) if (!hasOwn(b, ka[i])) keys.push(ka[i]);
    for (i = 0; i < kb.length; i++) if (!hasOwn(a, kb[i])) keys.push(kb[i]);
    for (i = 0; i < ka.length; i++) if (hasOwn(b, ka[i]) && !deepEqualJson(a[ka[i]], b[ka[i]])) keys.push(ka[i]);
    keys.sort();
    for (i = 0; i < keys.length; i++) {
      var k = keys[i];
      var inA = hasOwn(a, k), inB = hasOwn(b, k);
      if (k === "activeIds" && inA && inB && Array.isArray(a[k]) && Array.isArray(b[k])) {
        var setA = new Map(), setB = new Map();
        var x;
        for (x = 0; x < a[k].length; x++) setA.set(encodeCanonical(a[k][x]), true);
        for (x = 0; x < b[k].length; x++) setB.set(encodeCanonical(b[k][x]), true);
        var missing = [], extra = [];
        for (x = 0; x < a[k].length; x++) if (!setB.has(encodeCanonical(a[k][x]))) missing.push(a[k][x]);
        for (x = 0; x < b[k].length; x++) if (!setA.has(encodeCanonical(b[k][x]))) extra.push(b[k][x]);
        if (missing.length || extra.length) {
          return {
            field: "growth", key: "activeIds", path: "growth.activeIds",
            reason: missing.length ? "missing" : "extra",
            expected: a[k], actual: b[k], missing: missing, extra: extra
          };
        }
        // 集合相同但重复次数不同（canonical activeIds 有序，仅重复数差异会走到这里）
        if (!deepEqualJson(a[k], b[k])) {
          return { field: "growth", key: "activeIds", path: "growth.activeIds", reason: "changed", expected: a[k], actual: b[k], missing: [], extra: [] };
        }
        continue;
      }
      if (inA && inB) {
        if (!deepEqualJson(a[k], b[k])) {
          return { field: "growth", key: k, path: "growth." + k, reason: "changed", expected: a[k], actual: b[k] };
        }
      } else if (inA) {
        return { field: "growth", key: k, path: "growth." + k, reason: "missing", expected: a[k], actual: undefined, actualMissing: true };
      } else {
        return { field: "growth", key: k, path: "growth." + k, reason: "extra", expected: undefined, expectedMissing: true, actual: b[k] };
      }
    }
    return null;
  }
  function diffDetails(a, b, opts) {
    var max = opts && typeof opts.max === "number" ? opts.max : 16;
    if (!(max >= 0)) max = 16;
    var A = pickState(a), B = pickState(b);
    var out = [];
    function push(d) { if (d && out.length < max) out.push(d); }
    for (var fi = 0; fi < STATE_FIELDS.length; fi++) {
      var field = STATE_FIELDS[fi];
      if (field === "land") {
        var ma = landPairsToMap(A.land), mb = landPairsToMap(B.land);
        var keys = [];
        ma.forEach(function (v, k) { if (!mb.has(k)) keys.push(k); });
        mb.forEach(function (v, k) {
          if (!ma.has(k)) keys.push(k);
          else if (!deepEqualJson(ma.get(k), v)) keys.push(k);
        });
        keys.sort(compareLandKey);
        for (var ki = 0; ki < keys.length; ki++) {
          var k = keys[ki];
          var inA = ma.has(k), inB = mb.has(k);
          var va = ma.get(k), vb = mb.get(k);
          var path = "land[" + JSON.stringify(k) + "]";
          if (inA && inB) {
            push({ field: "land", key: k, path: path, reason: "changed", expected: va, actual: vb });
          } else if (inA) {
            push({ field: "land", key: k, path: path, reason: "missing", expected: va, actual: undefined, actualMissing: true });
          } else {
            push({ field: "land", key: k, path: path, reason: "extra", expected: undefined, expectedMissing: true, actual: vb });
          }
          if (out.length >= max) return out;
        }
        continue;
      }
      if (encodeCanonical(A[field]) === encodeCanonical(B[field])) continue;
      var d = null;
      if (field === "buildings") d = diffBuildings(A[field], B[field]);
      else if (field === "growth") d = diffGrowth(A[field], B[field]);
      else if (field === "time") {
        d = { field: "time", key: "tick", path: "time.tick", reason: "changed", expected: A.time.tick, actual: B.time.tick };
      } else {
        d = diffArray(field, A[field], B[field]);
      }
      if (!d) d = { field: field, path: field, reason: "changed", expected: A[field], actual: B[field] };
      push(d);
      if (out.length >= max) return out;
    }
    return out;
  }
  function firstDiff(a, b) {
    var list = diffDetails(a, b, { max: 1 });
    return list.length ? list[0] : null;
  }

  // ---------------------------------------------------------------------------
  // diffStates / appendDiff（生成补丁 entry，配合 replay 自洽）
  // ---------------------------------------------------------------------------
  function diffLand(prevLand, nextLand) {
    var ma = landPairsToMap(prevLand), mb = landPairsToMap(nextLand);
    var keys = [];
    ma.forEach(function (v, k) { if (!mb.has(k)) keys.push(k); });
    mb.forEach(function (v, k) {
      if (!ma.has(k)) keys.push(k);
      else if (!deepEqualJson(ma.get(k), v)) keys.push(k);
    });
    keys.sort(compareLandKey);
    var setPairs = [], delKeys = [], needsFullSet = false;
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (mb.has(k)) {
        var nv = mb.get(k);
        if (nv === null || nv === undefined) needsFullSet = true; // 非法 land 值：land op 表达不了 null 值，退化整字段 set
        else setPairs.push([k, nv]);
      } else {
        delKeys.push(k);
      }
    }
    return { set: setPairs, del: delKeys, needsFullSet: needsFullSet };
  }
  // prev/next → 补丁 entry 或 null（无变化）。
  // land 最小粒度；其余字段 deep-equal 不同则整体 set；字段顺序固定见 STATE_FIELDS。
  // opts: { kind='diff', label='', at=0, seq=0 }
  function diffStates(prev, next, opts) {
    var o = opts;
    if (typeof o === "number") o = { at: o };
    if (!isPlainObj(o)) o = {};
    var A = pickState(prev), B = pickState(next);
    var ops = [];
    var ld = diffLand(A.land, B.land);
    if (ld.needsFullSet) ops.push({ op: "set", field: "land", value: B.land });
    else if (ld.set.length || ld.del.length) ops.push({ op: "land", set: ld.set, del: ld.del });
    for (var fi = 0; fi < STATE_FIELDS.length; fi++) {
      var field = STATE_FIELDS[fi];
      if (field === "land") continue;
      if (encodeCanonical(A[field]) === encodeCanonical(B[field])) continue;
      ops.push({ op: "set", field: field, value: B[field] });
    }
    if (!ops.length) return null;
    var seq = typeof o.seq === "number" && isFinite(o.seq) && o.seq >= 0 ? Math.floor(o.seq) : 0;
    var kind = o.kind === undefined || o.kind === null ? "diff" : o.kind;
    var label = o.label === undefined || o.label === null ? "" : o.label;
    return buildEntryOwned(seq, kind, label, ops, o.at);
  }
  // 追加 diff 到 journal：无变化 → null；有变化 → 新 journal（不原地改）。
  // journal 为 null/undefined，或 journal 无 base 且 entries 为空 → 自动以 prev 为 base。
  function appendDiff(journal, prev, next, opts) {
    var entry = diffStates(prev, next, opts);
    if (!entry) return null;
    var j;
    if (journal === undefined || journal === null) {
      j = initJournal(prev);
    } else {
      j = normalizeJournal(journal);
      if (j.base === undefined && j.entries.length === 0) {
        var base = pickState(prev);
        j.base = base;
        j.baseHash = hashCanonical(base);
      }
    }
    return appendEntry(j, entry);
  }

  // ---------------------------------------------------------------------------
  // verify
  // ---------------------------------------------------------------------------
  function verify(baseOrJournal, entriesOrCurrent, current) {
    if (arguments.length < 2) {
      throw new TypeError("journal.verify: expected verify(base, entries, current) or verify(journal, current)");
    }
    var twoArg = arguments.length === 2;
    var base, entries, cur;
    if (twoArg) {
      if (!isJournalWithBase(baseOrJournal)) {
        throw new TypeError("journal.verify(journal, current): journal must have base and entries; or call verify(base, entries, current)");
      }
      base = baseOrJournal.base;
      entries = baseOrJournal.entries;
      cur = entriesOrCurrent;
    } else {
      base = baseOrJournal;
      entries = entriesOrCurrent;
      cur = current;
    }
    if (entries === undefined || entries === null) entries = [];
    if (!Array.isArray(entries)) throw new TypeError("journal.verify: entries must be an array");
    var count = entries.length;
    // 2 参（journal）形式：若 journal 带 baseHash，先校验 base 是否被改动 / baseHash 是否过期
    if (twoArg && baseOrJournal.baseHash !== undefined && baseOrJournal.baseHash !== null) {
      var baseNow = null;
      try { baseNow = hashCanonical(pickState(base)); } catch (eBase) { baseNow = null; }
      if (baseNow !== baseOrJournal.baseHash) {
        var expH = null, actH = null;
        try { expH = hashState(replay(base, entries)); } catch (eRep) {}
        try { actH = hashState(cur); } catch (eCur) {}
        return {
          ok: false,
          expectedHash: expH,
          actualHash: actH,
          entries: count,
          firstDiff: {
            field: "<base>", path: "journal.base", reason: "changed",
            expected: baseOrJournal.baseHash, actual: baseNow,
            error: "journal.baseHash mismatch (journal.base 被改动或 baseHash 过期；用 compact(state, journal) 重建)"
          }
        };
      }
    }
    var expected = replay(base, entries);
    var expectedJson = encodeCanonical(expected);
    var expectedHash = "fnv1a32:" + fnv1a32(expectedJson);
    var actualCanon = null, actualJson = null, actualHash = null, err = null;
    try {
      actualCanon = pickState(cur);
      actualJson = encodeCanonical(actualCanon);
      actualHash = "fnv1a32:" + fnv1a32(actualJson);
    } catch (e) {
      err = e;
    }
    if (err) {
      var msg = String(err && err.message ? err.message : err);
      return {
        ok: false,
        expectedHash: expectedHash,
        actualHash: null,
        entries: count,
        firstDiff: { field: "<current>", path: "$", reason: "invalid", error: msg },
        error: msg
      };
    }
    if (expectedJson === actualJson) {
      return { ok: true, expectedHash: expectedHash, actualHash: actualHash, entries: count };
    }
    var d = firstDiff(expected, actualCanon);
    if (!d) d = { field: "<root>", path: "$", reason: "changed", expected: expected, actual: actualCanon };
    return { ok: false, expectedHash: expectedHash, actualHash: actualHash, entries: count, firstDiff: d };
  }

  // ---------------------------------------------------------------------------
  // 压缩 / 估算
  // ---------------------------------------------------------------------------
  function utf8Length(str) {
    var n = 0;
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      if (c < 0x80) n += 1;
      else if (c < 0x800) n += 2;
      else if (c >= 0xD800 && c <= 0xDBFF && i + 1 < str.length) {
        var c2 = str.charCodeAt(i + 1);
        if (c2 >= 0xDC00 && c2 <= 0xDFFF) { n += 4; i++; }
        else n += 3;
      } else n += 3;
    }
    return n;
  }
  function estimateBytes(value) {
    var s;
    if (typeof value === "string") s = value;
    else {
      try { s = JSON.stringify(value); } catch (e) { return NaN; }
    }
    if (s === undefined) return 0;
    return utf8Length(s);
  }
  function shouldCompact(journal, opts) {
    var o = opts;
    if (typeof o === "number") o = { maxEntries: o };
    if (!isPlainObj(o)) o = {};
    var maxEntries = o.maxEntries === undefined || o.maxEntries === null ? DEFAULT_MAX_ENTRIES : Number(o.maxEntries);
    var maxBytes = o.maxBytes === undefined || o.maxBytes === null ? DEFAULT_MAX_BYTES : Number(o.maxBytes);
    var entries = Array.isArray(journal) ? journal : (isPlainObj(journal) && Array.isArray(journal.entries) ? journal.entries : []);
    if (isFinite(maxEntries) && entries.length >= maxEntries) return true;
    if (entries.length > 0 && isFinite(maxBytes) && maxBytes > 0 && estimateBytes(journal) >= maxBytes) return true;
    return false;
  }
  function compact(state, journal) {
    var base = pickState(state);
    var seq = 0;
    if (isPlainObj(journal) && typeof journal.seq === "number" && isFinite(journal.seq) && journal.seq >= 0) {
      seq = Math.floor(journal.seq);
    }
    return { v: JOURNAL_VERSION, seq: seq, base: base, baseHash: hashCanonical(base), entries: [] };
  }
  function journalStats(journal) {
    var entries = Array.isArray(journal) ? journal : (isPlainObj(journal) && Array.isArray(journal.entries) ? journal.entries : []);
    return {
      entries: entries.length,
      seq: isPlainObj(journal) && typeof journal.seq === "number" && isFinite(journal.seq) ? journal.seq : 0,
      hasBase: !!(isPlainObj(journal) && journal.base !== undefined),
      hasBaseHash: !!(isPlainObj(journal) && journal.baseHash !== undefined),
      bytes: estimateBytes(journal),
      entriesBytes: estimateBytes(entries)
    };
  }

  // ---------------------------------------------------------------------------
  // Ops 构造助手
  // ---------------------------------------------------------------------------
  function cloneItems(items) {
    if (items === undefined || items === null) return [];
    if (Array.isArray(items)) {
      var out = new Array(items.length);
      for (var i = 0; i < items.length; i++) out[i] = jsonSafeItem(items[i]);
      return out;
    }
    if (typeof items === "object") return [jsonSafeItem(items)];
    throw new TypeError("journal.ops: items must be an array or an object");
  }
  function addOp(kind, items) {
    return { op: kind, items: cloneItems(items) };
  }
  // land(setPairs, delKeys)：setPairs 可为 [[k,v],...] / Map / {k:v}；value 为 null/undefined → 归入 del。
  function landBuilder(setPairs, delKeys) {
    var sets = [], dels = [];
    function addPair(key, val) {
      var k = String(key);
      if (val === null || val === undefined) { dels.push(k); return; }
      sets.push([k, jsonSafeItem(val)]);
    }
    if (setPairs !== undefined && setPairs !== null) {
      if (typeof Map !== "undefined" && setPairs instanceof Map) {
        setPairs.forEach(function (v, k) { addPair(k, v); });
      } else if (Array.isArray(setPairs)) {
        for (var i = 0; i < setPairs.length; i++) {
          var p = setPairs[i];
          if (!Array.isArray(p) || p.length < 2) throw new TypeError("journal.ops.land: set entries must be [key, value]");
          addPair(p[0], p[1]);
        }
      } else if (isPlainObj(setPairs)) {
        var keys = Object.keys(setPairs);
        keys.sort();
        for (var j = 0; j < keys.length; j++) addPair(keys[j], setPairs[keys[j]]);
      } else {
        throw new TypeError("journal.ops.land: set must be [[k,v],...], a Map, or an object");
      }
    }
    if (delKeys !== undefined && delKeys !== null) {
      if (!Array.isArray(delKeys)) delKeys = [delKeys];
      for (var d = 0; d < delKeys.length; d++) dels.push(String(delKeys[d]));
    }
    return { op: "land", set: sets, del: dels };
  }
  // roadDel/prepDel/amenDel/metroDel 构造：
  //   del(indices) | del(items) | del({indices, items}) | del(indices, items) | del(items, indices)
  function delOp(kind, first, second) {
    var indices = [], items = [];
    var args = [];
    if (first !== undefined && first !== null) args.push(first);
    if (second !== undefined && second !== null) args.push(second);
    for (var a = 0; a < args.length; a++) {
      var arg = args[a];
      if (typeof arg === "number") { indices.push(arg); continue; }
      if (Array.isArray(arg)) {
        if (arg.length === 0) continue;
        var allNums = true;
        for (var i = 0; i < arg.length; i++) if (typeof arg[i] !== "number") { allNums = false; break; }
        if (allNums) indices = indices.concat(arg);
        else items = items.concat(cloneItems(arg));
        continue;
      }
      if (isPlainObj(arg)) {
        if (arg.indices !== undefined && arg.indices !== null) {
          if (Array.isArray(arg.indices)) indices = indices.concat(arg.indices);
          else indices.push(arg.indices);
        }
        if (arg.items !== undefined && arg.items !== null) items = items.concat(cloneItems(arg.items));
        continue;
      }
      throw new TypeError("journal.ops." + kind + ": unsupported argument (expected indices/items/{indices,items})");
    }
    var op = { op: kind };
    if (indices.length || !items.length) op.indices = indices;
    if (items.length) op.items = items;
    return op;
  }
  function setBuilder(field, value) {
    if (typeof field !== "string" || STATE_FIELDS.indexOf(field) === -1) {
      throw new TypeError("journal.ops.set: unknown state field \"" + String(field) + "\"");
    }
    var v;
    if (field === "time") v = normalizeTime(value);
    else if (field === "growth") v = normalizeGrowth(value);
    else if (field === "land") v = normalizeLand(value);
    else {
      if (value === undefined || value === null) v = [];
      else if (!Array.isArray(value)) throw new TypeError("journal.ops.set: field \"" + field + "\" expects an array (or null)");
      else {
        v = new Array(value.length);
        for (var i = 0; i < value.length; i++) v[i] = jsonSafeItem(value[i]);
        if (field === "buildings") v = sortBuildings(v);
      }
    }
    return { op: "set", field: field, value: v };
  }
  // growth(setObj, timeTick?)：timeTick 可为 number 或 {tick}；省略则不更新 state.time。
  function growthBuilder(setObj, timeTick) {
    var set = {};
    if (setObj !== undefined && setObj !== null) {
      if (!isPlainObj(setObj)) throw new TypeError("journal.ops.growth: set must be an object");
      var keys = Object.keys(setObj);
      keys.sort();
      for (var i = 0; i < keys.length; i++) {
        var key = keys[i];
        var v = setObj[key];
        if (v === undefined) continue;
        if (key === "activeIds" && Array.isArray(v)) {
          var ids = new Array(v.length);
          for (var j = 0; j < v.length; j++) ids[j] = jsonSafeItem(v[j]);
          ids.sort(compareEncoded);
          setOwn(set, key, ids);
        } else if (key === "lastPicked" && Array.isArray(v)) {
          var lp = new Array(v.length);
          for (var j2 = 0; j2 < v.length; j2++) lp[j2] = jsonSafeItem(v[j2]);
          setOwn(set, key, lp);
        } else {
          setOwn(set, key, jsonSafeItem(v));
        }
      }
    }
    var op = { op: "growth", set: set };
    if (timeTick !== undefined && timeTick !== null) op.time = normalizeTime(timeTick);
    return op;
  }
  var ops = {
    land: landBuilder,
    roadAdd: function (items) { return addOp("roadAdd", items); },
    roadDel: function (a, b) { return delOp("roadDel", a, b); },
    prepAdd: function (items) { return addOp("prepAdd", items); },
    prepDel: function (a, b) { return delOp("prepDel", a, b); },
    amenAdd: function (items) { return addOp("amenAdd", items); },
    amenDel: function (a, b) { return delOp("amenDel", a, b); },
    metroAdd: function (items) { return addOp("metroAdd", items); },
    metroDel: function (a, b) { return delOp("metroDel", a, b); },
    buildingsAdd: function (items) { return addOp("buildingsAdd", items); },
    set: setBuilder,
    growth: growthBuilder
  };

  // ---------------------------------------------------------------------------
  // 描述（调试）
  // ---------------------------------------------------------------------------
  function shortList(arr, fmt) {
    var shown = [];
    for (var i = 0; i < Math.min(arr.length, 3); i++) shown.push(fmt ? fmt(arr[i]) : String(arr[i]));
    return shown.join(", ") + (arr.length > 3 ? ",…" : "");
  }
  function describeOneOp(op) {
    if (!isPlainObj(op)) return "op:?";
    var k = op.op;
    if (k === "land") {
      var set = Array.isArray(op.set) ? op.set : [];
      var del = Array.isArray(op.del) ? op.del : [];
      var parts = [];
      if (set.length) parts.push("set " + set.length + (set.length <= 3 ? " (" + shortList(set, function (p) { return String(p[0]); }) + ")" : ""));
      if (del.length) parts.push("del " + del.length + (del.length <= 3 ? " (" + del.join(", ") + ")" : ""));
      return "land: " + (parts.length ? parts.join(", ") : "no-op");
    }
    if (hasOwn(ADD_FIELDS, k)) {
      var items = Array.isArray(op.items) ? op.items : [];
      var extra = "";
      if (k === "buildingsAdd" && items.length) {
        extra = " (" + shortList(items, function (b) { return b && b.id !== undefined ? String(b.id) : "?"; }) + ")";
      }
      return k + ": +" + items.length + extra;
    }
    if (hasOwn(DEL_FIELDS, k)) {
      var idx = Array.isArray(op.indices) ? op.indices : [];
      var its = Array.isArray(op.items) ? op.items : [];
      var bits = [];
      if (idx.length) bits.push("indices " + idx.join(","));
      if (its.length) bits.push("items " + its.length);
      return k + ": -" + (idx.length + its.length) + (bits.length ? " (" + bits.join("; ") + ")" : "");
    }
    if (k === "set") {
      var f = op.field, v = op.value;
      if (f === "time") return "set time: tick=" + (isPlainObj(v) && v.tick !== undefined ? v.tick : "?");
      if (f === "growth") {
        if (v === null || v === undefined) return "set growth: " + (v === null ? "null" : "undefined");
        if (isPlainObj(v)) {
          var gb = [];
          if (v.tick !== undefined) gb.push("tick=" + v.tick);
          if (Array.isArray(v.activeIds)) gb.push("activeIds=" + v.activeIds.length);
          if (Array.isArray(v.lastPicked)) gb.push("lastPicked=" + (v.lastPicked.length ? shortList(v.lastPicked) : "[]"));
          if (v.pickedTotal !== undefined) gb.push("pickedTotal=" + v.pickedTotal);
          return "set growth: " + (gb.length ? gb.join(", ") : "{}");
        }
        return "set growth";
      }
      if (f === "land") return "set land: " + (Array.isArray(v) ? v.length + " cell(s)" : "?");
      if (Array.isArray(v)) return "set " + f + ": " + v.length + " item(s)";
      return "set " + f + ": " + (v === null ? "null" : typeof v);
    }
    if (k === "growth") {
      var gs = isPlainObj(op.set) ? op.set : {};
      var sb = [];
      if (gs.tick !== undefined) sb.push("tick=" + gs.tick);
      if (Array.isArray(gs.activeIds)) sb.push("activeIds=" + gs.activeIds.length);
      if (Array.isArray(gs.lastPicked)) sb.push("lastPicked=" + (gs.lastPicked.length ? shortList(gs.lastPicked) : "[]"));
      if (gs.pickedTotal !== undefined) sb.push("pickedTotal=" + gs.pickedTotal);
      if (isPlainObj(op.time) && op.time.tick !== undefined) sb.push("time.tick=" + op.time.tick);
      return "growth: " + (sb.length ? sb.join(", ") : "no-op");
    }
    return "op:" + String(k);
  }
  function describeOps(list) {
    if (list === undefined || list === null) return [];
    var arr = Array.isArray(list) ? list : [list];
    var out = [];
    for (var i = 0; i < arr.length; i++) out.push(describeOneOp(arr[i]));
    return out;
  }
  function describeEntry(entry) {
    if (!isPlainObj(entry)) return "entry:?";
    var head = "#" + (entry.seq !== undefined ? entry.seq : "?") +
      (entry.at ? " @" + entry.at : "") +
      " [" + (entry.kind !== undefined ? entry.kind : "") + "]" +
      (entry.label ? " " + entry.label : "");
    var list = Array.isArray(entry.ops) ? entry.ops : [];
    return head + " — " + (list.length ? describeOps(list).join("; ") : "(no ops)");
  }
  function describeJournal(journal) {
    var entries = Array.isArray(journal) ? journal : (isPlainObj(journal) && Array.isArray(journal.entries) ? journal.entries : []);
    var head = "journal: entries=" + entries.length + ", seq=" + (isPlainObj(journal) && journal.seq !== undefined ? journal.seq : 0);
    if (isPlainObj(journal) && journal.base !== undefined) head += ", baseHash=" + (journal.baseHash || "(none)");
    var lines = [head];
    for (var i = 0; i < entries.length; i++) lines.push(describeEntry(entries[i]));
    return lines;
  }

  // ---------------------------------------------------------------------------
  // 导出
  // ---------------------------------------------------------------------------
  return {
    VERSION: VERSION,
    JOURNAL_VERSION: JOURNAL_VERSION,
    STATE_FIELDS: STATE_FIELDS.slice(),
    ARRAY_FIELDS: ARRAY_FIELDS.slice(),
    DEFAULT_MAX_ENTRIES: DEFAULT_MAX_ENTRIES,
    DEFAULT_MAX_BYTES: DEFAULT_MAX_BYTES,

    // 状态
    pickState: pickState,
    canonicalize: canonicalize,
    canonicalJson: canonicalJson,
    hashState: hashState,
    fnv1a32: fnv1a32,

    // journal
    emptyJournal: emptyJournal,
    initJournal: initJournal,
    createJournal: initJournal,
    makeEntry: makeEntry,
    appendEntry: appendEntry,
    diffStates: diffStates,
    appendDiff: appendDiff,

    // 应用 / 回放 / 校验
    applyOps: applyOps,
    replay: replay,
    verify: verify,

    // 调试差异
    diffDetails: diffDetails,
    firstDiff: firstDiff,
    describeOps: describeOps,
    describeEntry: describeEntry,
    describeJournal: describeJournal,

    // 压缩
    shouldCompact: shouldCompact,
    compact: compact,
    estimateBytes: estimateBytes,
    journalStats: journalStats,

    // ops 构造
    ops: ops
  };
});
