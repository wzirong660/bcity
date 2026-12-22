# v223 验收：独立审查修复（Q0–Q41 第一轮；不加新玩法）

> 2026-12-22 ｜ 源码代码 HEAD **`f0e250ec`**（+ 文档 `49a704b8`）｜ App **v223**（`world.js?v=223`、`world.css?v=57`；已重装+重启）
> 输入：独立审查交付（v221 审查包；Q0–Q41）
> 逐条回应：`REVIEW_RESPONSE_V223.md`（源码 `docs/REVIEW_RESPONSE_V223.md`）｜ 公开仓：<https://github.com/wzirong660/bcity>

## 1. 一句话

v221 审查给出 3 条 P0（规则读视觉 DEM / 坏档覆盖好档 / 证据戳绕过门禁）与一批 P1。v222 已发（街区设区），本版 **v223 只修不加**：Q0/Q1/Q2 机制 + Q3–Q7、Q9–Q12、Q15、Q18、Q32、Q35、Q36、Q39、Q40、Q41 落地；Q8/Q13/Q14/Q16/Q17/Q19/Q37/Q38 等按 owner 决策/下一版保留。逐条状态见 `REVIEW_RESPONSE_V223.md`。

## 2. 门禁结果

| 项 | 结果 | 文件 |
|---|---|---|
| `accept-v223` | **37/37 PASS**；01 项显式 `?unlock=1`；带 head/versions/每项 at/shots | `accept/accept-v223.json`、`accept-v223.log`；截图 2 张 |
| `restart-v223` | **9/9 PASS**；01 rawNorm `64c73dc7799ccd3f`；155/79/22/0/checks；sim 58,409/15,192；安装哈希=HEAD | `restart/` |
| `audit-v223` | **18/18 PASS**；0 pageerror；Q0/Q1/Q3/Q4/Q5/Q6/Q9/Q10/Q11/Q12/Q18/Q35/Q36/Q38/Q39 + 街区回归 | `audit/audit-v223.json`、`audit-v223.log`、`audit/shots/` |
| `ci` | **PASS 16 / FAIL 0**（sim-core 24 tests、关键 JS 语法、check.py 6/6） | `ci-v223.log` |
| 证据门禁自测 | 默认 PASS（当前 3/3 新鲜；历史 17 stamped-stale 不计入）；strict FAIL；伪造 head 落后当前证据 FAIL | `evidence-gate-selftest.json` |
| 01 | 414/47/155/22/0/checks/候选 exact151/rawNorm 不变；raw 键无 zoneMode；`#save` 锁下禁用 | restart、audit |

## 3. Q0 差异图（规则 DEM 采样归位）

- 样本：5km 内 120m 网格 **1764 点**，`__bcityTerrain.canPrep` 在 cam.scale=0.18 与 0.6。
- v222（旧）：scale 间 **4 点**结论不同（证实 Q0）。
- v223（新）：scale 间 **0 点**不同；规则地形固定 z11/120m + 矢量水面。
- 新旧对比：仅 **3 点**由旧 false→新 true（(4920,2280)、(240,4560)、(360,4560)，均位于边缘/坡地）；无 true→false；01 raw 不变。
- 文件：`audit/q0-old-v222-grid.json`、`audit/q0-new-v223-grid.json`、`audit/q0-diff-v223.json`。

## 4. 已修摘要（证据见 REVIEW_RESPONSE）

- **Q0** 规则采样固定 z11；`canPrep/prepWhy/canBuild/roadSegmentOk` 不再读视觉 `demAt`；`demAt` 只留视觉。
- **Q1/Q3/Q4/Q5** 事务化载入 + 坏档不覆盖 + 禁用写盘 + 配额报错 + legacy 仅 01 槽 + `buildingGen` 时序；`__bcitySave` 只读诊断/原始导出。
- **Q6/Q7/Q9/Q10/Q18** 幽灵路回滚；`roadSmoothCache` 失效；Esc 不提前清 `prepBox`；`pointercancel/blur` 清理；全左键 pointer capture + 无按键自动取消；T/L 修饰键/按钮/工具守卫。
- **Q11** 空城合法空 sim（新档 `source=sim/pop=0`）；sim-core 24 tests。
- **Q12** 01 代码级只读锁（`OFFICIAL_LOCK`）；`?unlock=1` 迁移/验收显式解锁。
- **Q35/Q36/Q39** 删菜单「临摹底图」；trace/debug 写钩子 `?debug=1` 门禁；`road.level` 转义+白名单；App 重建验证。
- **Q38 部分** 端口占用报错不换 origin；移除 `ACAO:*`；`/first?reset=1` 仅导航（fetch 403）。
- **Q2/Q15/Q40/Q32** 历史 fixture 标 `producedHead:370d185c`+`stamped:true`（不再计新鲜）；`CURRENT_EVIDENCE_FILES` 当前 3 份；strict 模式可强制红灯；删死变量。
- **Q41/Q29** 120m / 50% / 9000 / 30000 / hillshade 允许；`DEV_REQUIREMENTS`/`KEEP`/`CITY_RULES` 顶部 v223 对齐。

## 5. 未修 / 保留（详见 REVIEW_RESPONSE §3）

- **Q8** 旧档路形固化迁移（会改 01/旧档 raw；owner 决策）；本版仅 Q7 缓存失效。
- **Q13/Q14/Q20–Q28/Q30/Q31/Q33** 性能/长局/journal/口径等（建议 v224 先跑 10h+1000 栋，再做性能三件）。
- **Q16** 17 份历史 fixture 未重跑（e16-prep 语义已变）；保持 stamped-stale 报告，strict 会 FAIL；不手改掩盖。
- **Q17** 死代码簇未删；**Q19** 定时器仅加页面隐藏跳过；**Q37** Electron devTools/sandbox/CSP 未动（QA 依赖 CDP；owner 决策）；**Q38** `safeJoin` realpath 未加；**Q39** UI 等价/验收辅助写入口（`__bcityUndo`、`__bcityRoadAPI` 等）保留。
- v223 改动边界：Q0 使 3/1764 采样点整地结论变化；更大范围未做差异图；无 world.js 级自动备份（saves/desktop 已有）；01 锁下 cam/savedAt 不再自动落盘。

## 6. 复现

```bash
# 本地验收台（需安装好的 App v223 + --remote-debugging-port=9222 + 01 演示档；公开仓不提供一键重跑）
BCITY_SRC=<源码仓> node evidence/v223/scripts/accept-v223.mjs        # 37 项；01 项显式 ?unlock=1
BCITY_SRC=<源码仓> node evidence/v223/scripts/restart-v223.mjs --baseline
# 重启 App 后：
BCITY_SRC=<源码仓> node evidence/v223/scripts/restart-v223.mjs       # 9 项
BCITY_SRC=<源码仓> BCITY_APP_MAIN=<App>/Contents/Resources/app/main.js node evidence/v223/scripts/audit-v223.mjs  # 18 项
BCITY_REPO=<源码仓> bash tools/ci.sh                                  # 16 项
python3 tools/check.py --help >/dev/null 2>&1 || true
```

> 脚本留档在 `scripts/`；`accept/restart/audit` 依赖本地 01 演示档、固定端口 47801、已安装 App 与私有 fixture，无法在公开仓一键运行。公开仓保留结果、证据与可跑的轻量测试。
