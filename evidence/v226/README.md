# v226 验收：Q8 旧档弯道命中/吸附统一走平滑线 + 离线 DEM z15 CORS 修复

> 2026-12-22 ｜ 代码 HEAD **`44bd9612`** + 文档提交 ｜ App **v226**（`world.js?v=226`、`world.css?v=60`）
> 报告：`docs/V226_Q8_SMOOTH_HIT.md` ｜ 开源仓库：<https://github.com/wzirong660/bcity>
> 定位：v224 计划「旧档/证据（Q8/Q16/Q17）」最后一项 Q8；不加玩法、不改规则。

## 结论

- **Q8 完成**：`nearestRoadSpot/nearestPointOnRoad/roadAlignEnd/findRoadHit` 统一按 `roadSmoothPts`（旧档弯道命中/吸附/重叠/拆除与视觉一致）；命中点映射回 raw 段索引供插节点，**raw 不迁移/不重写**。只读调试 `__bcityRoadDebug.hit/smooth/raw` 供证据。
- 旧档弯道实测：raw 8 点阶梯；平滑线距 raw 最大 **34.4m**；平滑点命中 **0.03m**（v225 raw 命中会 34.4m 漏选）；平滑点可打开道路气泡、可拖出新路（起点偏差 0.03m）；旧 raw 8→9 仅 +1 接驳点、原 8 点全保留；2 条路；0 错。
- **顺带修复**：Q8 证据在 1.2 缩放（z15 离线 DEM）暴露 334 条 CORS 错误（v223 去全局 ACAO 后 `/dem` 重定向无 CORS）；`desktop/main.js` **仅 `/dem/`** 恢复 `ACAO:*`，API 仍无 ACAO；`/dem/15/...` 200+ACAO+image/png；Q8 与审计 0 console error。
- **验证**：accept-v226 **37/37**、restart-v226 **9/9**、audit-v226 **26/26**（+Q8、+离线 DEM CORS）、ci **16/16**；门禁当前 **5/5** 新鲜 @44bd9612（accept/restart/audit/q8/e16-prep-current）；01 rawNorm `64c73dc7799ccd3f` 不变。
- **未修**：F-19（v227 第一优先：10h 静止/候选补种）；F-24 + c14 重写；F-25 文案、F-27；Q19/Q21/Q23/Q25/Q27/Q28/Q31/Q33/Q39。

## 文件

- `accept/`（37/37 + 截图）、`restart/`（9/9 + raw）、`audit/`（26/26、Q0 差异、shots）
- `q8/`：`manifest.json`、`01-旧档弯道-平滑线.png`、`02-平滑点选中旧路.png`、`03-新路吸附平滑点.png`
- `evidence/e16-prep-current/`（v226 重生成 manifest+4 截图）、`evidence/e16-old/`、`evidence/c14/`
- `scripts/`：q8-old-road-v226、prep-current-v225、accept/restart/audit-v226；`ci-v226.log`、`q8-v226.log`、`e16-current-v226.log`
- 复现：App v226（`BCITY_ALLOW_DEVTOOLS=1`）+ 01 演示档；依次 q8 → prep-current → accept → restart baseline/after → audit。
