# v225：Q17 死代码清理 + Q16 现行整地证据 + Q8 说明

- 时间：2026-12-22；范围：**清理/证据，不加玩法、不改规则**。
- 代码 HEAD：`0a215a9e`（+ 文档提交）；App v225（`world.js?v=225`、`world.css?v=59`）。
- 证据：`00_总揽/验收/清理与证据-v225/`；公开仓 Release v225。
- 结论：**Q17 完成**（删除整地矩形编辑/确认按钮死代码簇，`world.js` 13,051→12,892 行、664→653 顶层函数；整地/撤销回归通过）；**Q16 部分完成且如实记录**：e16 旧流程（确认按钮 C）已在 v206 取消 → 新增现行整地证据 `e16-prep-current`（4/4 当前证据之一），c14 旧 fixture 按新道路行为重跑 **FAIL**（旧坐标断言；关联 F-24），保留旧 fixture 不手改断言；**Q8 未做（owner 决策）**——命中/吸附统一改平滑线会牵动插入节点与拓扑，需与 F-24 一起设计，不混进本清理版。

## 1. Q17 死代码清理

删除的簇（均只被彼此引用、从未赋值/触发）：

| 项 | 说明 |
|---|---|
| `editRect` / `editDrag` / `prepStroke` / `prepConfirmCenter` 变量 | 只在旧整地“矩形确认”流程中赋值；v206 后始终 null |
| `editHandles` / `editHit` / `updatePrepConfirm` / `fitEditRectToPrep` / `editCommit` / `addPrepRect` | 旧矩形编辑/确认函数 |
| `canPrepRect` / `prepRectCorners` / `snapLocal` / `prepAngleAt` / `fitRectFromStroke` | 仅服务上述函数 |
| 绘制分支 | `prepStroke` 轨迹预览、`editRect` 控制点/旋转柄绘制 |
| 交互分支 | 撤销/取消/Enter/`,` `.` 角度调整中的 `editRect` 分支；`updateToolCursor` 的 `prepConfirmCenter` 热区 |
| DOM/CSS | `#prepConfirm` 按钮、`.prep-confirm*` 样式（旧确认 UI） |
| 调试 | `__bcityDemo.getEdit`（返回 `editRect`） |

同时：`__bcityPrepAPI.state()` 增加 `prepBox`（现行拖框状态），供 e16-current 证据断言；不改变玩法。

**规模**：`world.js` 13,051 → **12,892 行**（-159）；顶层函数 664 → **653**；`window.__bcity*` 仍 59；`grep` 上述 14 个标识符在 `world.js` 中 0 命中，`prepConfirm` 在 world.html 0、CSS `prep-confirm` 0。
**保留**：`prepBox`/`computePrepBox`/`commitPrepBoxAuto`/`hidePrepBrush`/`prepAngle`（现行框选整地）；未动路/区/建筑/模拟/存档。

**回归**：`accept-v225 37/37`、`restart-v225 9/9`、`audit-v225 24/24`（含 Q9 Esc 整地、Q18 快捷键、Q10 指针、街区回归、0 console error）；`e16-prep-current` 4 项全过：点一下自动成块 0→1、拖框自动成块 1→2、Esc 不落块且留在整地、Ctrl+Z 2→1、无 `#prepConfirm`、0 pageerror/console error。

## 2. Q16 证据更新

### 2.1 e16-prep（旧）→ obsolete；新增 e16-prep-current（当前）

- e16-prep 旧语义：确认按钮 C（确认后笔刷隐藏/移动恢复）；**v206 已改为「点一下=240m 标准块 / 拖框松手自动对齐修边成块」**，旧断言无法重跑。旧 `manifest` 标 `obsolete:true` + 说明，保留历史。
- 新增 `E_界面与输入/art/e16-prep-current/manifest.json`（非 stamped，进入当前证据 4 件套）：`head=0a215a9e`、js225/css59；
  - `prepN [0,1,2,2,1]`；`clickAuto/dragAuto/escCancel/undo/noConfirm/noErrs` 全 true；截图 4 张（点击/拖框/Esc/撤销）。

### 2.2 c14 junction-latch（重跑 FAIL，如实记录）

- 旧 fixture 为 v221 时代产出（stamped）；本轮用 `BCITY_BASE=http://127.0.0.1:47801` 重跑 `tools/capture/c14-junction-latch.mjs`（v224 头 `b9bcd661`）：
  - `s1.roads=1`、`sLatched.latch=null`、`sFast.roads=1`、`sCross.roads=2`、`sOverlapLatch.latch.overlap=true`；旧断言要求快速甩过时 latch 非空且 sFast.roads=2 → **失败**。
  - 原因判断：v221 起道路走“近似直线优先”，旧测试的屏幕坐标/快速甩过时序不再触发 latch；与 **F-24（路工具极端落空）** 同域。旧 fixture 保留（stamped 历史），不手改断言；在 fixture 写 `rerunV224`（ok:false、head、说明、关联 F-24），原始 log 存 `evidence/c14/rerun-v224.log`。
  - 下一步：F-24 一起重定路工具手势/坐标测试，再生成新 c14 fixture（v226）。

### 2.3 证据门禁

- `CURRENT_EVIDENCE_FILES` = accept-v225 / restart-v225-after / audit-v225 / **e16-prep-current**（4 件，全部 @0a215a9e，js225/css59）；历史 17 份 stamped 仍不计新鲜；strict 仍预期 FAIL；默认 PASS 6/6。
- 旧 e16-prep 在 `EVIDENCE_FILES` 中仍为 stamped 历史；c14 同理（带 rerunV224 注记）。

## 3. Q8（旧档路形命中/吸附）——本轮未做，owner 决策

- 现状：`nearestRoadSpot` / `roadMagnet` / `snapRoadGeometry` / `insertIntoRoad` / `roadAlignEnd` 都基于 raw `r.pts`；可视化/建筑临街用 `roadSmoothPts` / 路网 segments。旧档（带 `cv` 的弯道）在平滑线上选中/接驳可能与视觉略偏。
- 本轮不改的原因：命中改平滑线后，插入节点索引（`i`）、端点/垂足/自动 T、桥/路网拓扑都要从“平滑点→raw 段”重映射；`c14` 重跑已显示路工具行为与旧断言不一致（F-24）；与死代码/证据混做回归面过大。v223 回应已定“不改 raw 迁移”，本轮维持。
- 建议 v226 与 F-24 一起做：**命中/吸附走平滑点 + 插入时映射回 raw 段索引**，raw 不改、不迁移；补 c14 新坐标/手势用例与旧档弯道样例行。

## 4. 验证与证据

| 项 | 结果 |
|---|---|
| `accept-v225` | 37/37 PASS；01 项 `?unlock=1`；head 0a215a9e / js225 / css59 |
| `restart-v225` | 9/9 PASS；01 rawNorm `64c73dc7799ccd3f`；155/79/22/0/checks；sim 58,409/15,192；安装哈希=HEAD |
| `audit-v225` | **24/24 PASS**；v224 22 项 + Q17 死代码 + Q16 证据；Q13/Q14 复测：189 冷 2.1ms/热 0.1、1000 冷 11.2ms/热 0、elev p95 9.3ms；0 console error（排除故意 403） |
| `e16-prep-current` | **4/4** 子项（clickAuto/dragAuto/escCancel/undo/noConfirm/noErrs） |
| `ci` | PASS 16 / FAIL 0；门禁默认 PASS 6/6；strict FAIL（17 历史 stamped，预期） |
| 证据 | `00_总揽/验收/清理与证据-v225/`（accept/restart/audit、e16-current manifest+4 截图、c14 rerun log、脚本、CI） |

> 结论：v225 完成 Q17 与 Q16 的**可安全落地部分**；Q8 明确留待 v226 与 F-24 一起做；F-19（10h 静止）仍是 v226 第一优先。
