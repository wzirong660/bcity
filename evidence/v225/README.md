# v225 验收：Q17 死代码清理 + Q16 现行整地证据 + Q8 说明

> 2026-12-22 ｜ 代码 HEAD **`0a215a9e`** + 文档 `50449a60` ｜ App **v225**（`world.js?v=225`、`world.css?v=59`）
> 报告：`docs/V225_DEADCODE_EVIDENCE.md` ｜ 开源仓库：<https://github.com/wzirong660/bcity>
> 定位：v224 计划里的「旧档/证据（Q8/Q16/Q17）」收尾；不加玩法、不改规则。

## 结论

- **Q17 完成**：删除旧整地矩形编辑/确认按钮死代码簇——`world.js` **13,051→12,892 行**（-159）、顶层函数 664→653；14 个标识符 0 命中，`#prepConfirm`/`.prep-confirm` 删除；现行框选整地/撤销回归通过。
- **Q16 部分完成并如实记录**：
  - e16 旧流程（确认按钮 C）已在 v206 取消 → 标 `obsolete`；新增 **e16-prep-current**（现行：点一下=240m 块 / 拖框松手自动成块 / Esc 取消 / Ctrl+Z 撤销 / 无确认按钮），4 项全过，纳入当前证据 4 件套。
  - c14 junction-latch 按新道路行为重跑 **FAIL**（旧坐标断言 + 快速甩过 latch 未触发；关联 F-24）；旧 fixture 保留、写 `rerunV224` 注记、不手改断言；原始 log 在 `evidence/c14/rerun-v224.log`。
- **Q8 未做（owner 决策）**：命中/吸附统一走平滑线会牵动插入节点/拓扑/端点垂足/桥校验，且 c14 已显示路工具与旧断言不一致；留 v226 与 F-24 一起做（命中用平滑点、插入映射回 raw 段索引，raw 不改）。
- **验证**：`accept 37/37`、`restart 9/9`、`audit 24/24`、`ci 16/16`；门禁默认 PASS 6/6（当前 4/4 新鲜 @0a215a9e）；01 rawNorm `64c73dc7799ccd3f` 不变；0 pageerror / 0 console error（排除故意 403）。

## 文件

- `accept/`、`restart/`、`audit/`（24/24、Q0 差异图、shots）、`accept-v225.log`、`audit-v225.log`、`e16-current.log`、`ci-v225.log`
- `art/e16-prep-current/`（manifest + 4 截图）、`art/e16-old/`（obsolete manifest）、`art/c14/`（旧 fixture + rerun log）；`evidence/final-save.json` 供 perf 复测
- `scripts/`：accept-v225、restart-v225、audit-v225、prep-current-v225
- 复现：同 v224（App v225 + `BCITY_ALLOW_DEVTOOLS=1` + 01 演示档）；`node tools/capture/qa/prep-current-v225.mjs` → accept → restart baseline/after → audit。

## 未修/下一步（v226）

F-19 候选补种/密度（10h 静止，第一优先）；F-24 路工具 + Q8 命中统一 + c14 新 fixture；F-25 文案/F-27；Q19/Q21/Q23/Q25/Q27/Q28/Q31/Q33/Q39 剩余。
