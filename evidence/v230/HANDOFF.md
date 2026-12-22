# HANDOFF · v230 后下一会话（2026-12-23）

> 新会话先读本页 + `00_总揽/CURRENT.md` + `docs/V230_ART_LANES_COM.md`。用户要求：F-19（v229 已修）→ ESLint → 文档同步并行；本轮按用户新反馈先做了 v230 美术（内部道路+商业建筑）；**下一项仍是 ESLint → Q1**。控制并行/子智能体，阶段完成新开会话；不降质量。

## 已完成（不要回退）

- **v229 F-19**：候选补种/加密波次 + 新街区城目标容量；10h 持续生长；重载保留。证据 `验收/F-19长局复活-v229/`。
- **v230 美术**：内部道路重做（街区 BFS 林荫小路/回车头/入口，非方格环；住宅/商业/公园分型；仅街区模式，01 不变）；商业 2D（写字楼玻璃方塔、商场 92.9×56.3/综合体 100.7×61、商铺招牌带、商业铺装+广场+停车+长条店）；01 不变（rawNorm `f305f103cf512785`）；F-19 仍过（v230 10h：198→248→368 栋/44,952→64,944 人；13 波；perf 9.8–10.2ms；0 长任务）。证据 `验收/美术-内部道路与商业建筑-v230/`；报告 `docs/V230_ART_LANES_COM.md`。
- v230 验证：accept 37/37、restart 9/9、audit 30/30（+Q230）、art 7 项、f19 ok、campus/01-v2/q8/e16、ci 16/16；门禁 9/9 @`bcaeb437`。

## 下一项（P0）：ESLint → Q1 硬门禁

v230 实测：**184 errors / 229 warnings**（`cd tools/quality && node lint.mjs`；`world.js` 13,336 行；world.js 184E/227W + sim-adapter 2W）。
- E：`no-empty` 138、`no-unreachable` 25、`no-unsanitized/property` 17、`no-dupe-keys` 2。
- W：`no-unused-vars` 229。
- 目标：0 errors / 0 warnings → `BCITY_LINT_STRICT=1 node gate.mjs` 接进 pre-commit/CI → Q1；每步跑 lint + 快速回归；改 world.js 要重建 App；全量回归（accept/restart/audit/f19/art）；发 v231（或 v230.1），公开仓同步。详见 `00_总揽/验收/F-19长局复活-v229/HANDOFF.md` 的 ESLint 步骤（同）。
- 注意本轮新增代码也带少量空 catch/未用变量；清的时候一起清，并把 v230 美术/小路代码保持行为不变（只做等价清理）。

## 其余待办

1. F-19b（builtRatio=1 后密度升级/用地扩容）；2. F-24+c14；3. F-25 文案、F-27 首屏；4. Q19/Q21/Q23/Q25/Q27/Q28/Q31/Q33/Q39；5. 江湾/江汇仍在公园；6. 01 如需新美术→01 v3（先过 owner）；7. 内部路未来若要参与 sim/规则需另立设计（现为纯视觉）。
- 文档同步：每次发布后 `公开仓库/`、根 README、CURRENT、公开仓 README/review/evidence 一起更新（v230 已做）。
- 验收脚本：复制 `*-v230` 为 `*-v231` 并改 OUT / `CURRENT_EVIDENCE_FILES`；证据目录 `00_总揽/验收/<主题>-v231/`；F-19 before 用 `验收/F-19长局复活-v229/before/` 或 v230 `before/`（v228 静止）。
