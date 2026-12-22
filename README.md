# Bcity · 2D 城市设计沙盒

> **在真实地形上，用路围出街区、设住宅 / 商业 / 公园 / 复合体，看城市自己长出来。**
> 纯静态 Canvas 2D + 原生 JS ｜ 无需构建 ｜ 无框架、无打包器、无运行时第三方 JS

**版本：v222**（2026-12-22）｜ 许可证：[MIT](LICENSE) ｜ 开源仓库：<https://github.com/wzirong660/bcity> ｜ [Release v222](https://github.com/wzirong660/bcity/releases/tag/v222) ｜ [审查/讨论 Issue #1](https://github.com/wzirong660/bcity/issues/1)

![Bcity v222：住宅街区 + 复合体 + 城市目标卡](evidence/v222/after/05-住宅+复合体-成长与目标卡.png)

> 两个街区：左边住宅（梧桐里·小高层），右边复合体（江湾新村 + 云栖苑 + 沿街商业 + 小公园）；左下是**城市目标卡**（村镇 → 小城，2/4）。

---

## 这是什么

Bcity 是一个 **2D 城市设计沙盒**，不是经营闯关，也不是自动建城模拟器：

- **你画，它长**：整地 → 修路 → 围街区 → 设区（住宅/商业/公园/复合体）→ 配学校/医院/地铁，城市会按你的规划长出楼、人口、名字、商圈和小区。
- **没有通关、没有失败、没有评分**：等级和目标只是描述现状 + 可选的下一步，不扣分、不惩罚。
- **不复制真实城市**：真实 DEM 只提供地形与江河水系；城市形态、地名、建筑是生成/风格化的。
- **普通玩家优先，进阶按需**：先默认“随手画得懂、看得爽、长得快”；想深入时再打开城市报告、顾问、数据图层与指标口径。

当前开放的起点是**江汇（宜昌）5km 起步区**（200 × 200 km 世界中的一块）；01 是预置的只读展示城市「江湾云台」，新档从自然地形开始。

---

## v222 新内容：街区设区 + 城市目标 + 快节奏

> 用户反馈：“区域/区划不对”——想用道路围成一个地方再设住宅/商业/公园，里面加小区或复合体；“进度太慢、无聊、卡手、不自由、指示不明确、没有明确目标”，并提醒“级别系统别忘了”“先用旧做对照，做原型自评，达标再装进游戏”。

- **街区设区**：用 4 条路围出一块地 → 点「设区」→ 悬停整块高亮+面积 → 点街区弹气泡 → 选 **住宅 / 商业 / 公园 / 复合体**；整块自动整地、自动设区、独立区名、可一次撤销。端点差 40–60m 也能自动补成街区；拖框/画笔/矩形仍可自由补边。
- **复合体 & 小区**：住宅街区自动成为小区（有名字/风格）；点街区可「＋加小区」；**复合体** = 2 个小区 + 沿街商业（商场/综合体/写字楼/商铺）+ 小公园，带“复合体·小区+商业+公园”名牌（49 格时：住宅 32 / 商业 15 / 公园 2）。
- **深街区也能长**：0.70km²、49 格的大街区，内部深处可正常落楼并过建筑检查（实测 44 栋，`checks ok`）；仅对“街区模式 + 已接路网”的设区格生效。
- **更快、更爽**：新档默认 2x，首次设区自动播放；街区模式成长加速。49 格街区 **0.6s 长 10 栋**；两街区 tick10 共 44 栋 / 10,756 人；约 1 分钟到「小城」。
- **更清楚的引导**：新档教程 7 步 → **5 步**；起步清单改为街区 6 步；气泡内联说明；每个目标行直接给动作按钮。
- **明确目标 + 级别系统**：起步完成后出现**城市目标卡**——空地 → 聚落 → 村镇 → 小城 → 城市 → 大都市；显示下一级要求/当前进度/动作按钮；升级弹提示；不扣分、不失败；可折叠成“小城 → 城市 · 下一步：地铁 ≥ 1 条线”。
- **旧做对照、旧档不动**：`?block=0` 可强制旧画区；无 `zoneMode` 的旧档自动回旧画区；01 展示档完全不变（414 地 / 47 路 / 155 栋 / 22 标签 / 0 重叠 / checks ok / 原始存档 SHA 不变）。
- 原型自评（旧对照 6 格/8 栋/1,267 人 vs 新 49 格/0.6s 10 栋/5,919 人）与完整边界见 [`docs/BLOCK_ZONING_V222.md`](docs/BLOCK_ZONING_V222.md)、[`review/01_当前问题与目标.md`](review/01_当前问题与目标.md)、[`evidence/v222/`](evidence/v222/)。

### 更多实机画面

| 街区悬停 + 设区气泡 | 升级大道 + 学校 → 小城 | 5 步新教程 |
|---|---|---|
| ![街区悬停与气泡](evidence/v222/after/03-街区悬停与设区气泡.png) | ![小城](evidence/v222/after/06-升级大道+学校-小城.png) | ![教程](evidence/v222/after/08-新手教程-修路围街区.png) |

更多（旧模式对照、复合体气泡、重载、起步清单）在 [`evidence/v222/after/`](evidence/v222/after/)。

---

## 快速开始

### 网页版（推荐先玩）

需要 Python 3（只用来起静态服务器）；首次加载真实地形需要联网（Terrarium 公开 DEM 瓦片），断网时回退程序地形。

```bash
git clone https://github.com/wzirong660/bcity.git
cd bcity
python3 -m http.server 8812
```

打开 <http://127.0.0.1:8812/visual-prototype/> → 江汇 → **存档 02「新建」**（v222 街区模式）。

**90 秒试玩路线**

1. 点底栏「道路」，从**起步点附近**起笔，拖 4 条路围成一个圈（不用严丝合缝，端点差 40–60m 会自动接上/补上）。
2. 点「设区」→ 点街区里面：整块高亮 → 弹气泡 → 点「住宅区」。自动 2x 播放，楼马上长出来。
3. 再围一个街区，点进去 → 选「复合体」（小区 + 沿街商业 + 小公园）。
4. 点一条路 → 气泡里「升级为大道」；底栏「学校」放到街区里 → 看左下目标卡从「村镇 → 小城」变成「小城 → 城市」。
5. 空格暂停/继续；`Ctrl/⌘+Z` 撤销；`Esc` 关气泡/取消；右键拖拽随时平移。

**操作**：左键拖拽平移 / 滚轮缩放 / 双击放大 / `0` 回城；工具在底栏；`Esc` 取消；空格播放/暂停；`Ctrl/⌘+Z` 撤销。

**对照旧模式**：在地址栏的 `world.html` 后加 `?block=0`（旧画区/旧起步卡/旧成长）。`?block=1` 可对非 01 槽强制街区模式。

### 桌面版（可选）

仓库不随附 App 二进制和离线 DEM 瓦片；Electron 壳源码在 [`desktop/`](desktop/README.md)，可自行 `npm install` + 构建 macOS App（可回退在线 DEM）。

---

## 功能地图（v222）

- **地形与水系**：200 × 200 km 有界世界；真实 DEM 流式加载（z10–z15，规则层 120m / 地形视觉层 ~16m + 坡向晕渲）；水面/河道矢量遮罩；`T` 只切地形图层；预烘焙 5km 底图。
- **道路**：主街 / 大道 / 快速路 / 匝道 / 高架 / 桥；拖拽或点起点→点终点；自动吸附/接路/路口；新路近似直线+圆角；旧路保持旧几何；升级/拆除/撤销。
- **整地与区划**：整地跟手（悬停所见即所得 + 手画框 + 落块预览）；UGB、7.8km² 预算；v222 街区设区/复合体/小区；旧画区（笔刷/矩形/清区/学校区/医院区）保留。
- **建筑**：gen4 命名小区、校园（2 栋+场地/操场）、商业业态（商场/综合体/写字楼/商铺，占地差 3–7 倍）、真实卫星描边衍生的丰富形态；不叠、不千篇一律；生长/检查（frontage/outside/overlap…）。
- **设施与地铁**：学校/医院设施（覆盖/容量）；独立地铁系统（线路/站点/换乘/覆盖/客流/环线/改线/命名/撤销）。
- **目标与引导**：起步清单、5 步教程、城市目标卡、升级提示、toast/推荐动作。
- **进阶层**：城市报告、顾问、数据图层（地价/人口/交通/学校/医院覆盖）、近 12 月对照、指标口径、城市年表/阶段。
- **技术**：Canvas 2D 渲染 + LOD；`sim-core` 纯 JS 模拟（人口/就业/交通/地铁/需求/财政）；`journal` 撤销/回放/校验；`localStorage` 存档（3 槽 + 备份）；Electron 桌面壳。

---

## 项目结构

```
visual-prototype/     游戏前端：world.html/js/css、journal、sim-adapter、advisor、assets、water、base…
sim-core/             纯 JS 模拟核（人口/就业/交通/地铁/需求/财政）
tools/                tools/qa（单测/生长/日志/验收）、run-tests.sh、check.py、build_water.py
desktop/              Electron 壳源码（macOS；页面与离线 DEM 不入库，可自行构建）
docs/                 设计/实施/保留项/工作流（当前生效：BLOCK_ZONING_V222.md、KEEP.md、ORDINARY_FIRST.md 等）
review/               给 Qwen/审查者的导览、问题与目标、架构、红线、清单、证据摘要
evidence/v222/        v222 验收：10 张截图、旧/新对照、audit/eval/demo/test JSON、accept/restart/CI、脚本
```

关键入口：`visual-prototype/world.js`（12,946 行；街区设区约 L8974–L9310，目标/引导约 L10788–L11070）；说明见 [`review/02_架构与数据模型.md`](review/02_架构与数据模型.md) 与 [`docs/BLOCK_ZONING_V222.md`](docs/BLOCK_ZONING_V222.md)。

---

## 开发与测试

```bash
# 轻量测试（无需 App / 私有 fixture）
bash tools/qa/run-tests.sh
# = node --check world.js + sim-core 单测 + 生长单测 + journal 单测（无样本自动 skip）+ check.py 6 项

# 只做静态检查
python3 tools/check.py
```

- **验收证据**：v222 跑过 `accept 37/37`、`restart 9/9`、`ci 16/16`（见 [`evidence/v222/`](evidence/v222/)）；`accept/restart` 依赖本地 01 演示档、固定端口与安装好的 App，公开仓保留结果与脚本，不提供一键重跑。
- **贡献**：先读 [`CONTRIBUTING.md`](CONTRIBUTING.md) 与 [`review/03_红线与兼容约束.md`](review/03_红线与兼容约束.md)；01 只读、旧档兼容、规则/存档不能悄悄改。
- **文档**：当前版看 `docs/BLOCK_ZONING_V222.md`、`docs/KEEP.md`、`docs/ORDINARY_FIRST.md`、`docs/DEV_REQUIREMENTS.md`（顶部有 v222 增量）；`docs/` 也保留历史设计记录（Unity/旧 5km 等已作废），以标注“v222/当前”的文档为准。

---

## 开源与致谢

- 代码与项目内容采用 **MIT**（见 [`LICENSE`](LICENSE)）。
- 第三方数据/参考素材/依赖的边界与署名见 [`ATTRIBUTION.md`](ATTRIBUTION.md)：地形来自公开 Terrarium 瓦片（运行时在线加载，离线瓦片不随仓）；真实卫星/OSM 仅作本地形态研究参考，**原图与含参考描边的 v221 海报不随仓库/游戏分发**（`poster/` 在公开仓移除）；游戏运行时无第三方 JS/CDN。
- 本项目在 AI 编程代理协助下迭代（v212–v222）；产品方向、反馈与决策由 owner 给出；所有验收数字来自真实 App/浏览器运行。
- 欢迎 Issue / PR：审查导览见 [`review/README.md`](review/README.md)，可直接复制 [`review/00_给Qwen的提示词.md`](review/00_给Qwen的提示词.md) 给 Qwen 或其他审查者。

---

## 已知边界与下一步

- 第一块街区仍需 4 条路（教程/清单引导）；一键起步环路/自动补路未做。
- UGB、7.8km² 预算、未接路不长楼仍在；旧画区仍限临路 150m——不是无规则沙盒。
- 复合体先做**街区级混合**（A）；**单体混合楼**（B）留给 gen5；街区内手画子区未做；配比为启发式。
- 学校/医院仍走设施或旧学校区/医院区笔刷；街区气泡不含；等级按设施计。
- 10h 大城未重跑；F-19（候选耗尽/停长）、F-24（路工具极端落空）、F-25（财政口径）、F-22（离线 DEM）等仍开放；详见 [`review/01_当前问题与目标.md`](review/01_当前问题与目标.md)。
- 旧档/01 不显示新目标卡；`world.js` 体量、文档漂移、无 GitHub Actions/Release 是已知工程债。
- 计划：先堵漏（F-24/F-19/10h）+ 一键起步环路/复合体深化（B 或手画子区）+ 工程健康（拆分试点、公开测试/CI、文档分层）。

---

## English

**Bcity** is an open-source 2D city-design sandbox built with vanilla Canvas 2D + JavaScript: draw roads to enclose blocks, designate them as residential / commercial / park / mixed-use (“compound”: two communities + street-front shops + a small park), add schools/metro, and watch the city grow on real DEM terrain. No win/lose, no scoring, no auto-building, no copied real cities. v222 adds block zoning, compounds, deep-block growth, a 5-step tutorial, 2x auto-play, and a tier-goal card (hamlet → town → small city → city → metropolis). Existing saves and the official 01 showcase stay on the classic grid zoning. Run `python3 -m http.server 8812`, open `/visual-prototype/`, create a new city in slot 02, and draw four roads around the start point.

- License: [MIT](LICENSE) · Review guide: [`review/README.md`](review/README.md) · v222 evidence: [`evidence/v222/`](evidence/v222/)
- Third-party data/attribution: [`ATTRIBUTION.md`](ATTRIBUTION.md) — raw satellite/OSM reference imagery and offline DEM tiles are **not** redistributed here.
