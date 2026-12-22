# v229 验收：F-19 长局复活（候选补种/加密波次 + 新街区城目标容量）

> 2026-12-23 ｜ 代码 HEAD **`81473f11`** + 文档提交 ｜ App **v229**（`world.js?v=229`、`world.css?v=63`；`world.js` 13,042 行）
> 报告：`docs/V229_F19_LONGRUN.md` ｜ 公开仓：<https://github.com/wzirong660/bcity> ｜ Release v229
> 回应用户（美咕噜实际核查）：F-19 仍 open（10h tick180 后停止生长）→ 先复现、再修复、补完整 10h 回归。

## 结论

- **v228 复现**（`before/`）：tick180 长满 198 栋/62,759 人后至 tick2160 9 小时完全静止（候选 213、placeable 0、人口/就业/财政不变）。
- **v229 修复**（`after/`）：候选补种/加密波次（157 tick/波、最多 16 波；10h 实际 13 波、+2,770 候选）+ 新街区城目标容量（基础×1.8 加密预留）。tick180 **256 栋/45,732 人** → tick2160 **382 栋/65,677 人/16,289 岗/财政 +33.96**；tick180 后每一里程碑 bld/pop/jobs 均继续增长（+93% 楼 / +44% 人 / +44% 岗 / 财政 +6.54→+33.96）。
- **重载**：终点重载保留 382/65,677/16,289、wave 13、target 14,360；中途 tick720 重载（328 栋、wave 4、target 14,360）后 +400 tick → 347 栋、pop 58,097→60,278、wave 6，继续补种。
- **性能**：@tick1800 pan p95 9.3ms / zone hover 9.3ms / elev 9.2ms、longtask 0；存档 1,197,946 bytes；0 错。
- **01 不变**：414 地/43 路/155 栋/22 标签/rawNorm `f305f103cf512785`；sim 56,174/14,959；云台小学/江汇医院独立校园。
- **验证**：accept-v229 37/37、restart-v229 9/9、audit-v229 29/29（+Q229）、campus/01-v2/q8/e16 按 v229 重生成全过、ci 16/16；门禁当前 **8/8** 新鲜 @`81473f11`；0 console error（除故意 403）。
- **边界**：builtRatio 到 1.0（tick~1800）后人口贴合用地容量×入住率（≈65.7k/16.3k）；10h 之后继续大幅涨人口需密度升级/用地扩容（F-19b 未做）。新街区城早期人口比 v228 低（1.8× 预留）；01/旧档口径不变。ESLint 182 errors/226 warnings 仍待清（下一项）；F-24/F-25/F-27、Q19/Q21/Q23/Q25/Q27/Q28/Q31/Q33/Q39、江湾/江汇公园地块仍 open。

## 文件

- `before/`：v228 10h 复现（`result.json`、`final-save.json`、里程碑截图、`03-h10-1800.png`、`04-h12-2160.png`）
- `after/`：v229 10h（`result.json`、`final-save.json`、`mid-save-720.json`、里程碑截图、报告截图）
- `manifest.json`：F-19 断言（before 静止 / after 持续生长 / 13 波 / perf / 终点重载 / 中途重载 / 0 错）
- `accept/`（37/37）、`restart/`（9/9、baseline/after/raw）、`audit/`（29/29、Q0、shots）、`campus/`、`01-v2/`、`q8/`、`evidence/`（v224 10h final-save 供 Q13/Q14）
- `scripts/`：f19-v229、accept/restart/audit-v229、campus-v228、build-01-v228、q8、prep；日志 + `ci-v229.log` + `evidence-gate-selftest.json` + `evidence-stamp-v229.json`
