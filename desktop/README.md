# Bcity Desktop（Electron 壳）

把 `visual-prototype/` 的网页版包成 macOS 桌面应用（本地 HTTP 服务 + 离线/在线 DEM + 独立存档分区）。**桌面应用二进制不随仓库分发**；你可以用这里的壳源码自行构建。只想先玩，直接跑网页版即可（见根目录 `README.md`）。

## 结构

```
desktop/
  main.js            Electron 主进程：本地 47801 服务、/dem 本地优先、存档备份、菜单、截图
  package.json       开发依赖：electron 45 + @electron/packager（仅打包用）
  sync-web.sh        把 ../visual-prototype + ../sim-core 同步到 web/
  build-app.sh       手动组装 Bcity.app（macOS；无需 electron-packager）
  smoke.sh           无头自测
  seed.json          示例城市（01 档）
  web/               构建产物（.gitignore；由 sync-web.sh 生成）
  dem/               离线 DEM 瓦片（.gitignore；不随仓库分发）
```

## 内部道路与商业建筑 2D（v230）

- 内部道路：删逐格 120m 方格环 → 街区 BFS 林荫小路（街边开口到街区中心、绕开楼栋；尽端回车头；住宅暖色步道+树/商业冷灰后勤道/公园沙色小径；无中线；仅街区模式，01 内部路 0）。
- 商业：写字楼=冷蓝玻璃方塔；商场 92.9×56.3m、综合体 100.7×61m（住宅 33×22m）；商场=天窗/主力店/入口雨棚招牌；商业区铺装广场+长条店+广场/停车；01 不变。
- 下一项：ESLint → Q1（v230 基线 184E/229W）。

## F-19 长局复活（v229）

- 新街区城：候选长满后每 ~1 小时（157 tick）补种/加密一批候选（最多 16 波）；目标容量=基础候选容量×1.8；10h 长局 tick180→2160 持续生长（198→382 栋、45,732→65,677 人）；重载保留波次/目标并续长。
- 01 与已有存档口径不变（target=base）；01 raw 不变（rawNorm `f305f103cf512785`）。
- 下一项：ESLint 清到 Q1（v229 基线 182 errors/226 warnings）。

## 存档 01 展示档 v2（v228）

- 01 已清理为：414 地 / **43 路** / 155 栋 / 22 标签 / 0 重叠 / checks ok；云台小学、江汇医院在独立校园地块；江湾小学、江汇一中在公园地块；rawNorm `f305f103cf512785`；旧备份保留作迁移。
- 新档放学校/医院会自动切出 2×2 格（240×240m）独立校园地块，不再叠在住宅/商业用地上。

## 安全与调试（v224）

- 正式包 `sandbox:true` + `devTools` 默认关；本地验收/CDP 调试需 `BCITY_ALLOW_DEVTOOLS=1` 启动。
- v226：仅 `/dem/`（公开离线 DEM 瓦片）带 `Access-Control-Allow-Origin: *`，供 `<img crossorigin>` 经 S3→本地重定向读取近景 z15；其它 API 无 ACAO。
- 外链仅放行项目仓库；页面导航仅本地同源；4 页 CSP；`safeJoin` realpath；`/first?reset=1` 仅导航；端口占用不换 origin。

## 运行（开发）

需要 Node.js 18+、macOS。

```bash
cd desktop
npm install
./sync-web.sh                 # 生成 desktop/web/
npm start                     # 启动 Electron（服务固定 127.0.0.1:47801）
```

`npm start` 会打开桌面窗口；入口是 `web/index.html`，存档按 Electron 的 `persist:bcity` 分区独立保存（与浏览器 localStorage 不互通）。

## 离线 DEM（可选）

仓库**不包含**离线 DEM 瓦片（约 100MB+，来自公开 Terrain Tiles）。没有 `desktop/dem/` 时，应用回退在线 Terrarium 瓦片（需要联网）；把离线瓦片按 `dem/{z}/{x}/{y}.png` 放进 `desktop/dem/` 后，`main.js` 会优先本地返回。具体格式见 `docs/REAL_BASE.md` 与 `world.js` 的 DEM 加载段。

## 打包

```bash
cd desktop
./sync-web.sh
./build-app.sh                # 组装 dist/Bcity.app（ad-hoc 签名）
```

`build-app.sh` 复制 `web/`、`main.js`、`package.json`、`seed.json`；若有 `dem/` 一并打包，否则留空目录（在线回退）。`@electron/packager` 在当前 Node 版本可能不产出，`build-app.sh` 采用手动组装。

## 与网页版的差异

- 桌面版固定端口 + 独立存档分区 + 备份/导出菜单 + 本地 `/dem` 优先；
- 网页版通过 `python3 -m http.server` 运行，DEM 全部走在线 Terrarium（或你自行代理 `/dem`）；
- 游戏逻辑、`world.js`、`sim-core` 完全同一套代码。

## 已知限制

- 未做正式签名/公证：macOS 首次打开可能被 Gatekeeper 拦，右键 → 打开；
- 仅在 macOS arm64 上验证过；Windows/Linux 需要自行改 `build-app.sh`；
- 桌面壳里的示例城市来自旧版 `seed.json`；新档默认 v222 街区模式，01 示例档仍为旧画区（grid）。
