# 引擎选择：Unity 还是 Web/Tauri

- 日期：2026-12-05
- 结论：**这个项目首选 Web/TypeScript + PixiJS/WebGL + Tauri 桌面壳；Unity 6.3 2D 作为备选，不用现在的 2.5D Unity 骨架。**
- **2026-12-06 更新：只做网页。Unity 备选、Unity 后门、移植计划全部作废。** 下文保留为选型记录，不再作为方案依据。

## 1. 项目本质

- 2D 地图设计沙盒
- 无通关/失败
- 核心是地图渲染、绘制、UI、存档
- 不是 3D、不是物理、不是战斗
- 5km 主视角最细；200km 区域只做 LOD

这是**地图编辑器 + 设计工具**，不是动作游戏。

## 2. 对比

| 维度 | Web/Tauri | Unity 6.3 2D | Godot 4 |
|---|---|---|---|
| 2D 地图/UI 迭代 | 最快（HTML/CSS/Canvas/WebGL） | 中 | 快 |
| 大地图/缩放 | PixiJS/WebGL 足够 | 自写 Mesh/Chunk，能做但重 | 自写 |
| UI | 最强 | UI Toolkit，够用 | 中 |
| 桌面发布 | Tauri 打包小 | 原生 | 原生 |
| Steam | 可接 Steamworks/Greenworks | 最成熟 | 可接 |
| 主机 | 难 | 可以 | 需第三方 |
| Mod | 弱 | 强 | 强 |
| 3D/未来扩展 | 弱 | 强 | 中 |
| 团队要求 | TS/前端 | C#/Unity | GDScript/C# |
| 迭代成本 | 低 | 高 | 中 |

## 3. 推荐

### 首选：Web + Tauri

适合：

- 单人/小团队
- 桌面单机
- 2D 地图/UI 为主
- 快速迭代
- 不需要主机

技术栈：

- TypeScript
- PixiJS / WebGL（或 Canvas 2D）
- 现有 HTML/CSS UI 可复用
- Tauri 打包 macOS/Windows
- 数据：PNG + GeoJSON + JSON 存档

风险：

- Steam 接入不如 Unity 顺
- 主机基本放弃
- 超大规模模拟（数万 agent）不如 Unity/ECS

### 备选：Unity 6.3 2D URP

适合：

- 明确要 Steam/主机
- 需要 Mod
- 团队是 C#
- 未来可能上 3D/更重模拟

要求：

- 用 **2D URP + 自写 Chunk/Mesh 渲染**
- 不用现有 2.5D 地形骨架
- UI 用 UI Toolkit
- 数据仍由外部 Python 生成

### 不推荐

- 继续用 Unity 2.5D 地形
- 为了“已经装了 Unity”而选 Unity
- 用 Unity 3D 做 2D 地图

## 4. 决策门槛

先做 5km 垂直切片：

1. 地图渲染
2. 整地笔刷
3. 道路/分区/建筑
4. 存档
5. 200km LOD 测试

如果 Web 切片在 1440p 稳定 60FPS、缩放自然，就继续 Web/Tauri。  
如果要做主机/Mod/重模拟，再转 Unity 2D。

## 5. 数据管线

引擎无关：

```
Python 地形生成
  → PNG / GeoJSON / JSON
  → Web 渲染器 或 Unity 渲染器
```

不要把地图生成写进 Unity。  
先用 Web 把玩法和视觉跑通，再决定是否移植。

## 6. Unity 后门（2026-12-06 作废）

- 一套 core + 两个外壳
- 数据包：PNG/GeoJSON/JSON
- 接口：Command + MapRenderer
- 原移植说明已移出仓库（Git 历史可查）

## 7. 模拟

- 设计完成后的城市模拟，Web 可做
- 推荐“系统模拟”，不是全 agent
- Worker + 聚合网格；只有 active 5km 详细
- 详见 `docs/SIMULATION.md`
