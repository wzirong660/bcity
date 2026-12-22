# HANDOFF · v229 后下一会话（2026-12-23）

> 给接手的新会话：先读本页 + `00_总揽/CURRENT.md` + `docs/V229_F19_LONGRUN.md`。不要重跑已通过的长验收，除非改到相关模块。
> 用户（经美咕噜转达）要求：**F-19 优先（已完成 v229）→ ESLint 随后 → 文档同步并行**；控制并行对话/子智能体，阶段完成新开会话 + handoff，不降低质量。

## 已完成 v229（不要回退）

- **F-19 长局复活**：候选补种/加密波次 + 新街区城目标容量=基础×1.8；10h tick180→2160：198→256→382 栋、45,732→65,677 人、就业 11,301→16,289、财政 +6.54→+33.96；13 波；重载保留 wave/target 并续长；perf 0 长任务。证据 `00_总揽/验收/F-19长局复活-v229/manifest.json`。
- **01 不变**：414 地/43 路/155 栋/22 标签/0 重叠/rawNorm `f305f103cf512785`；sim 56,174/14,959；云台小学/江汇医院独立校园。
- 验证：accept-v229 37/37、restart-v229 9/9、audit-v229 29/29（+Q229）、ci 16/16、门禁 8/8 新鲜 @`81473f11`（docs `d32b65b0`）；App v229。
- 公开仓/Release v229 已同步；`公开仓库/` 与根 README 已更新；ESLint 基线已测：**182 errors / 226 warnings**。

## 下一项（P0）：ESLint 清到 Q1 硬门禁

现状（`cd tools/quality && node lint.mjs`，目标 `BCITY_LINT_STRICT=1 node gate.mjs` 过；Q0 目前只告警）：
- 错误 182：`no-empty` **138**（空 catch）、`no-unreachable` **25**、`no-unsanitized/property` **17**（innerHTML）、`no-dupe-keys` **2**。
- 警告 226：`no-unused-vars` **226**（world.js 224、sim-adapter 2）。
- 均在 `项目文件夹/visual-prototype/world.js`（13,042 行）+ sim-adapter 2 个 warning。

建议顺序（每步后跑 `node tools/quality/lint.mjs` + 至少 `audit-v229`/快速冒烟；改动 world.js 后需 `bash tools/capture/qa/lead-install.sh` 重建 App）：
1. **空 catch（138）**：统一改为 `catch(_e){/* 忽略：<原因> */}` 或收窄 try；不要改成 `catch{}` 无注释（仍会 no-empty）。优先批处理机械替换，但保留真正需要提示的分支。
2. **未用变量（226）**：删除未用局部/参数（参数已 `args:none`，多为局部变量/函数）；保留调试 API 用到的；必要时 `_` 前缀；不要为了消警告删功能代码。
3. **不可达代码（25）**：核对是否 dead code（F-19 相关旧分支/world-view 旧路径）；删除并跑 accept/audit/10h 快速回归；不要误删 fallback。
4. **重复键（2）**：修对象字面量重复键（`checks` 等）并确认取值为预期。
5. **innerHTML（17）**：优先 `textContent`/`createElement`/`replaceChildren`；确需 HTML 的使用现有 escape/常量白名单并注释；跑 accept UI 项、Q17、e16、q8 回归。
6. 全部 0/0 后：`BCITY_LINT_STRICT=1 node tools/quality/gate.mjs`；把 `BCITY_LINT_STRICT=1` 接进 pre-commit/CI 说明；更新 `tools/quality/README.md`、`docs/DEV_REQUIREMENTS.md`、`CHANGELOG.md`、`REVIEW`；发布 v230；公开仓同步。
- 验收要求：ESLint 0 errors / 0 warnings（或明确记录的残余 + 理由）；accept/restart/audit/ci 通过；01 raw 不变；不要引入行为回归。

## 其余待办（按优先级）

1. **F-19b（可选/下一阶段）**：builtRatio=1（tick~1800）后人口贴合用地容量×入住率（≈65.7k/16.3k）；如需 10h 后人口继续大涨，要密度升级/用地扩容（会改 land level/cap 与 buildingChecks，需完整回归；不要动 01/旧档口径）。
2. **F-24 + c14**：旧 junction-latch fixture 重跑失败如实记录；重写 c14 或标明历史失效。
3. **F-25 文案、F-27 首屏**；Q19/Q21/Q23/Q25/Q27/Q28/Q31/Q33/Q39。
4. 江湾小学/江汇一中仍在公园（非 res/com）；如需四所全部独立校园，切 park 并更新 01 v3（会改 01 raw/基线，先过 owner 决策）。
5. 文档同步：每次发布后 `公开仓库/`、根 README、`CURRENT.md`、公开仓 README/review/evidence 一起更新（本次 v229 已做）。

## 常用命令（在 `<workspace>` 下）

```bash
# 重建/启动 App（验收/调试必须带 devtools 允许）
bash tools/capture/qa/lead-install.sh
pkill -f '<workspace>.app/Contents/MacOS/Bcity'; sleep 2
unset ELECTRON_RUN_AS_NODE; BCITY_ALLOW_DEVTOOLS=1 nohup <workspace>.app/Contents/MacOS/Bcity --no-sandbox --remote-debugging-port=9222 > /tmp/bcity-v230-debug.log 2>&1 &
# 回归
node tools/capture/qa/accept-v229.mjs         # 37/37
node tools/capture/qa/restart-v229.mjs --baseline; <重启 App>; node tools/capture/qa/restart-v229.mjs
node tools/capture/road-research/audit-v229.mjs
node tools/capture/road-research/f19-v229.mjs   # 10h 长局+重载（~35s，会清理槽 2/3，不动 01）
BCITY_REPO="$HOME/Library/Mobile Documents/com~apple~CloudDocs/项目/Bcity-Transfer-2026-12-05/bcity" bash tools/ci.sh
python3 项目文件夹/tools/check.py
cd tools/quality && node lint.mjs             # ESLint 基线
```
- 改版时复制 `*-v229` 为 `*-v230` 并更新 `OUT`/`CURRENT_EVIDENCE_FILES`；证据目录 `00_总揽/验收/<主题>-v230/`；公开仓从 `公开仓库/` 或 `/tmp/bcity-public` 推送（本地 `Bcity-public` 曾清理，`公开仓库/` 已同步 v229）。
- 注意：验收脚本会清理槽 2/3；01 只读保持；01 rawReg `f305f103cf512785` 不要无意改变（若有意改，先更新基线/seed/restart/evidence 并说明）。
