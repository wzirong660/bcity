# v224 验收：10h 长局/大城基线 + 性能三件 + Electron 加固

> 2026-12-22 ｜ 代码 HEAD **`d80b7470`**（+ 文档 `b9bcd661`）｜ App **v224**（`world.js?v=224`、`world.css?v=58`）
> 报告：`docs/V224_LONGRUN_PERF.md`（本目录 `V224_LONGRUN_PERF.md` 同文）｜ 开源仓库：<https://github.com/wzirong660/bcity>
> 定位：v223 审查回应 §5 第一步——**先跑 10h+大城基线，再做性能三件与 Electron 加固；不加新玩法**。

## 1. 一句话结论

- **F-19 实锤（比旧报告更严重）**：v224 新档 9 街区（6 住/2 商/1 复合体=441 格/6.35km²）+学校医院+2 大道；**tick 180（1 设计小时/15 年）就长满 189 栋 / 63,767 人 / 15,370 岗**（候选 206、active 189、blocked 54、placeable 0），**tick 180→2160 共 9 个设计小时完全静止**（楼栋/人口/就业/财政全不变）。F-19 仍是 v225 第一优先（候选补种/密度）。
- **性能三件达标（Q13/Q14/Q20）**：1000 栋合成压力 `buildingChecks` 冷 **141ms → 7.9–12.3ms**、热 **0–0.1ms**；真实 189 栋冷 1.8–2.8ms；elev 层平移 p95 **24.9 → 9.0–9.2ms**（1000 合成 9.4–16.7ms，over33 0）；pan/zone hover 9.0–9.3ms；`roadStats`/`comClusters` 按 revision 缓存。
- **Q37/Q38 加固**：正式包 `sandbox:true`、DevTools 默认关（验收 `BCITY_ALLOW_DEVTOOLS=1`）、外链仅项目仓库、`will-navigate` 仅本地同源、4 页 CSP；`safeJoin` realpath、端口不回退、去 ACAO、`/first?reset=1` 仅导航（fetch 403）。
- **验证**：`accept 37/37`、`restart 9/9`、`audit 22/22`、`ci 16/16`；01 rawNorm `64c73dc7799ccd3f` 不变；0 pageerror；0 console error（排除故意 403）。

## 2. 10h 长局基线（longrun/）

方法：真实 UI 拖 3×3 路网（12 主街）→ 点街区设 9 块（6 住宅/2 商业/1 复合体）→ 学校+医院 → 2 条大道（buildTick=9）→ `__bcityTime.step()` 逐 tick 快进到 180/360/720/1080/1260/1440/1620/1800 + 2160；每里程碑采 pop/jobs/fiscal/候选/placeable/存档/journal/内存；1800 处采性能。

| 里程碑 | tick | 楼栋 | 人口 | 就业 | 财政（收/支/余） | 候选 | 已建 | 可落位 | 存档 | journal | 内存 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 建完 | 9 | 54 | 21,300 | 5,124 | 30.0/57.2/−27.1 | 206 | 54 | 152 | 720KB | 25 | 81MB |
| 1h | 180 | **189** | **63,767** | **15,370** | 87.9/57.2/**+30.7** | 206 | 189 | **0** | 749KB | 26 | 78MB |
| 2h | 360 | 189 | 63,767 | 15,370 | +30.7 | 206 | 189 | 0 | 938KB | 27 | 106MB |
| 4h | 720 | 189 | 63,767 | 15,370 | +30.7 | 206 | 189 | 0 | 939KB | 28 | 112MB |
| 6h | 1080 | 189 | 63,767 | 15,370 | +30.7 | 206 | 189 | 0 | 941KB | 29 | 109MB |
| 10h | 1800 | 189 | 63,767 | 15,370 | +30.7 | 206 | 189 | 0 | 947KB | 33 | 105MB |
| +30y | 2160 | 189 | 63,767 | 15,370 | +30.7 | 206 | 189 | 0 | 949KB | 34 | 109MB |

- 根因线索：`generateBuildings` 的 `capN=round(frontLen/(type==="com"?46:36))` 把 960m 街区候选封在 ~27（实际 14–22）；`blocked=54`；剩余 17 候选重叠/落位失败 → `placeable=0`；无候选补种。
- 财政：本场景建完 −27.1 → tick180 起 +30.7（收 87.9/支 57.2）；F-25 的 01 −58 仍待解释文案。
- 存档 720→949KB（接近 1MB；journal 25→34；tick180→360 有一次 ~190KB 增长）；内存 78–112MB。
- 0 pageerror / checks 全 true / 0 违规；阶段/年表/提示正常（tick 1800 进入模拟/改革期提示）。
- 自然 10h 上限 189 栋（6.35km²）；**1000 栋自然不可达**（预算 7.8km² 下理论上限也远低）；1000 只做合成压力测试。

## 3. 大城性能（bigcity/）

| 场景 | buildingChecks 冷 | 热 | pan p95 | zone hover p95 | elev 层 p95 | over33 / long task |
|---|---|---|---|---|---|---|
| 真实 189 栋（v223 基线） | 7.9–9.7ms | 每次 7.9–9.7ms | 8.9 | 9.0 | **24.9** | 0 / 0（elev over33 1） |
| **真实 189 栋（v224）** | **1.8–2.8ms** | **0–0.1ms** | 9.0–9.1 | 8.8–9.2 | **9.0–9.2** | 0 / 0 |
| 合成 1000 栋（v223 基线） | **141–142ms** | 每次 ~141ms | 8.8 | 8.8 | 25.0 | 0 / 0 |
| **合成 1000 栋（v224）** | **7.9–12.3ms** | **0–0.1ms** | 9.0–9.1 | 9.1–9.3 | 9.4–16.7 | 0 / 0 |

- 1000 栋 = 189 真实 + 811 克隆（仅压力；预期违规 outsideZone 188 / road 74 / overlap 247 / perCell 166）；不是自然城。
- 缓存键：land/road/terrain/center/building 状态 + list 首尾 id/length；`invalidate` 由现有 revision 驱动；重叠用 240m 网格空间哈希。
- elev 优化：ImageData 复用 + 320×180 高程网格；elev/shade/contour 共用；晕渲用 ≈60m 网格邻格差分（1 次/px 采样）。

## 4. Electron / CSP 加固（Q37/Q38）

- `desktop/main.js`：`sandbox:true`；`devTools: (!app.isPackaged || BCITY_ALLOW_DEVTOOLS==='1')`；外链只放行 `https://github.com/wzirong660/bcity…`；`will-navigate` 仅本地同源；`safeJoin` realpath；端口占用报错不换 origin；`/first?reset=1` 仅导航（fetch 403）；去 `ACAO:*`/CORP。
- 4 页 CSP：`default-src 'self'`；`script/style 'unsafe-inline'`；`img/connect` 白名单 Terrarium S3；`worker-src 'self' blob:`；`object-src 'none'`。
- App 重建后 smoke：新档/01 加载、DEM、sim 正常；audit 0 console error（排除故意 403）；正式包默认无 DevTools；**验收/调试启动必须 `BCITY_ALLOW_DEVTOOLS=1`**。
- 未做：CSP 仍含 `'unsafe-inline'`；更细 sandbox/权限模型；独立安全审计。

## 5. 未修/保留（v225 候选）

F-19 候选补种/密度（第一优先）；F-24 路工具；F-25 解释；F-27 首屏；Q8 旧档路形（不改 raw 方案）；Q16 历史 fixture 重跑；Q17 死代码簇；Q19 定时器；Q21/Q23/Q25/Q27/Q28/Q31/Q33；Q39 剩余验收辅助写入口。

## 6. 文件与复现

- `longrun/`：`result.json`（head/versions、10 里程碑、1800 性能）、`final-save.json`、`01-roads-9blocks.png`、`02-designed.png`、`03-h10-1800.png`、`04-h12-2160.png`、`05-report-2160.png`、`milestone-*.png`。
- `bigcity/`：`perf.json`、`01-189-real.png`、`02-1000-synthetic.png`。
- `accept/`（37/37 + 2 截图）、`restart/`（9/9 + raw）、`audit/`（22/22、Q0 差异图、shots、q0-*.json）。
- `scripts/`：accept/restart/audit-v224、v224-longrun.mjs、v224-bigcity.mjs。
- 复现（需 App v224 + `BCITY_ALLOW_DEVTOOLS=1` 启动 + 01 演示档；公开仓不提供一键重跑）：
  ```bash
  BCITY_SRC=<源码仓> node evidence/v224/scripts/v224-longrun.mjs
  BCITY_SRC=<源码仓> node evidence/v224/scripts/v224-bigcity.mjs
  BCITY_SRC=<源码仓> node evidence/v224/scripts/accept-v224.mjs
  BCITY_SRC=<源码仓> node evidence/v224/scripts/restart-v224.mjs --baseline  # 重启 App 后：restart-v224.mjs
  BCITY_SRC=<源码仓> BCITY_APP_MAIN=<App>/Contents/Resources/app/main.js node evidence/v224/scripts/audit-v224.mjs
  BCITY_REPO=<源码仓> bash tools/ci.sh
  ```
  > 依赖本地 App v224（`BCITY_ALLOW_DEVTOOLS=1` 启动）、01 演示档与私有 fixture；公开仓保留结果/截图/脚本，不提供一键重跑。
