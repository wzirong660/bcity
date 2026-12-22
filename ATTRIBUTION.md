# 第三方数据、参考素材与依赖（Attribution）

本项目代码与原创内容采用 [MIT](LICENSE)。以下第三方数据/素材/依赖不自动继承 MIT，按各自条款使用；本仓库**不包含**原始卫星影像、OSM 原始数据、离线 DEM 瓦片或 App 二进制。

## 1. 地形数据（运行时在线）

- **Terrain Tiles (Terrarium)** — AWS Open Data / Mapzen / Amazon Web Services。
  - 游戏运行时从 `https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{z}/{x}/{y}.png` 拉取公开高程瓦片（z10–z15 按缩放级别）；用于规则 DEM（z11≈120m）与地形视觉层（z13≈16m+坡向晕渲）。
  - 仓库**不包含**离线 DEM 瓦片；`desktop/dem/` 由用户自行准备（本项目开发时使用本地缓存，不随开源仓分发）。
  - 来源与条款：<https://registry.opendata.aws/terrain-tiles/>（Terrain Tiles 由 Mapzen 发起，现由 AWS Open Data 托管；使用请遵循其数据条款与署名惯例）。
- 水面/河道：项目自绘矢量与预烘焙遮罩（由 `tools/build_water.py` + 公开水系/地形数据生成），见 `visual-prototype/water/`、`base/`、`base-modern/`。

## 2. 真实卫星 / 真实城市参考（仅本地形态研究，不随仓库/游戏分发）

- 在 v219–v221 的建筑形态研究与临摹调试中，曾在**本地**参考：
  - **Esri World Imagery**（© Esri, Maxar, Earthstar Geographics 等）；
  - **OpenStreetMap** 数据（© OpenStreetMap contributors，ODbL）。
- 这些参考**仅用于形态/气质研究与手绘描边**，**不进入游戏运行时**，也**不随此仓库分发**：
  - 原始/裁切参考图（`target-yichang-5km.png`、`concept-target.png` 等）已从公开仓移除并在 `.gitignore` 中排除；
  - 游戏内建筑为风格化/参数化的形态库，不复制原始卫星影像或 OSM 矢量数据；
  - **含参考描边的 v221 介绍图（横/竖海报）不随公开仓分发**（保留在 owner 本地；如对外再分发，请自行确认 Esri/OSM 条款并保留署名）：
    `Imagery © Esri, Maxar, Earthstar Geographics；轮廓 © OpenStreetMap contributors (ODbL)`。
- 本项目不复制真实城市的地名/地标；「江汇」为虚构城市名，地形仅借真实地貌生成。

## 3. 运行依赖

- **游戏运行时**：无第三方 JS/CSS/CDN；所有渲染为原生 Canvas 2D，字体使用系统字体（macOS 上为 PingFang SC / system-ui 等）。没有打包器、没有框架。
- **`sim-core/`**：本项目原创纯 JS 模拟核。
- **`desktop/`**（可选桌面壳）：
  - Electron 45（MIT）与 `@electron/packager`（MIT，仅打包用）——通过 `npm install` 安装，不随仓库分发 `node_modules`；
  - App 不随仓库分发；自定义打包脚本见 `desktop/build-app.sh`。
- **测试/工具**（dev-only，不随游戏运行）：
  - Node.js 内置 `node:test`；Playwright（Apache-2.0，用于本地验收脚本，需自行安装）；
  - Python 3 + Pillow（`tools/build_water.py`、`tools/check.py` 的水系尺寸校验）——按需安装。
- **历史/设计参考**：`docs/` 中提到的旧 Unity 方案已作废，不包含 Unity 资源/代码。

## 4. 内容与 AI 说明

- 本项目在 AI 编程代理协助下迭代（v212–v222）；产品方向、用户反馈、验收与发布决策由 owner（`wzirong660`）负责。
- 游戏内文字、地名、小区名、建筑形态为程序生成/原创；`evidence/v222/after/` 为实机截图；含真实卫星描边参考的 v221 海报未随公开仓分发。
- 若你认为某处署名/引用不准确，请开 Issue 或联系仓库 owner，我们会尽快修正/移除。

## 5. 许可边界小结

| 内容 | 是否随仓库分发 | 许可/说明 |
|---|---|---|
| 项目代码、文档、原创美术/生成资源、实机截图 | 是 | MIT |
| 真实卫星/OSM 参考原图、裁切与含参考描边的 v221 海报 | **否** | 仅本地研究；不授权再分发 |
| 离线 DEM 瓦片、App 二进制、`node_modules` | **否** | 用户自行获取/构建；Terrarium/Electron 各自条款 |
| 在线 Terrarium DEM | 运行时拉取 | AWS Open Data / Mapzen / AWS；遵循其条款 |
| Electron、Playwright、Pillow 等 | 否（按需安装） | 各自开源许可（MIT / Apache-2.0 / HPND 等） |
