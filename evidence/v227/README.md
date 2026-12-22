# v227 验收：建筑重叠检查补全（fpBounds 空间网格）+ 1000 栋洁净压力测试

> 2026-12-22 ｜ 代码 HEAD **`46d941c1`** + 文档提交 ｜ App **v227**（`world.js?v=227`、`world.css?v=61`）
> 报告：`docs/V227_OVERLAP_FIX.md` ｜ 开源仓库：<https://github.com/wzirong660/bcity>
> 回应用户：「建筑重叠问题没有改完」。

## 结论

- **确实有真实缺口，且是 v224 性能改动引入**：`buildingChecks` 的重叠空间键用 `f.w/f.h`，旋转长条/异形/大进深楼会漏检；生长/协调/placeable 的 3×3 邻格门禁也会漏跨格大楼。v227 全部改用生成器同款 **`fpBounds` + 250m 网格 + SAT**。
- **复现证据**：40×120 旋转 45° 两栋 A(2840,2600)/B(2910,2530)，SAT 真实重叠；v226 `checks.overlap=[]`（漏检）；v227 `checks.overlap=['tB']`、`overlapScan=[['tA','tB']]`。
- **真实数据**：10h 189 栋、01 155 栋、工作区 **84 份存档** 全量 SAT → **0 对重叠**；增量建街/加小区/改密度/升路/撤销重做/重载/斜向旋转楼均 0 重叠（常规生长不叠）。
- **清掉误导性压力图**：v224 的 1000 栋用“重叠克隆”，视觉像没修；v227 改为城外环带 120m 格 + 逐栋 SAT 避让：**1000 栋 / overlapScan 0 / checks.overlap 0**。
- **性能不回归**（audit）：189 冷 1.8ms / 热 0；洁净 1000 冷 4.0ms / 热 0；pan p95 9.5、zone hover 9.8、elev p95 16.5（1000）/9.4（189）。
- **验证**：accept **37/37**、restart **9/9**、audit **27/27**（+Q227）、ci **16/16**；门禁 **7/7** 新鲜 @46d941c1（accept/restart/audit/overlap/bigcity/q8/e16）；01 rawNorm `64c73dc7799ccd3f` 不变；q8/e16 按 v227 重生成全过；0 console error（排除故意 403）。

## 文件

- `overlap/`：`manifest.json`（真实城/旋转对/静态门禁）、`save-scan.json`（84 份存档 0 重叠）
- `bigcity/`：`perf.json`（1000 洁净克隆 + 性能）、`01-189-real.png`、`02-1000-clean-clones.png`
- `q8/`、`evidence/e16-prep-current/`（v227 重生成）；`accept/`、`restart/`、`audit/`（27/27 + shots + Q0 差异）
- `scripts/`：overlap-v227、bigcity-v227、q8、prep、accept/restart/audit-v227；各日志与 `ci-v227.log`

## 仍待确认 / 下一步

- 若真实游玩仍看到叠楼：请发截图/存档/街区位置；当前 84 份存档扫描 0 实际重叠；也可能是旧缓存/02-03 存档被验收脚本清理（当前仅 01+备份）或视觉贴近（阴影/留白）。
- 未修：**F-19**（10h 静止/候选补种）、**F-24 + c14**、F-25 文案、F-27；Q19/Q21/Q23/Q25/Q27/Q28/Q31/Q33/Q39。
