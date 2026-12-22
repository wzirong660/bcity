# 好版本保留与恢复（keep tag）

> 目的：把用户明确说“好”的版本打上 `keep/*` 标签；以后版本丢了/改坏了，能按 tag 找回来。
> 配合 `docs/DEVELOPER_FEEDBACK.md` 的 G-00X 条目使用。

## 1. 什么时候打 keep tag

- 用户明确说“这个好/保留”；
- 一个阶段验收通过，且截图/行为确认没问题；
- 大规模重构前，先给当前好版本留 tag；
- 不把 WIP、半成品、未验收版本打 keep tag。

## 2. 命名

```
keep/YYYYMMDD-短主题
```

例：

```
keep/20261207-player-draw
keep/20261207-art-direction
keep/20261210-water
```

## 3. 打 tag（已提交的干净版本）

```bash
cd 项目文件夹
git switch main
git pull icloud main
git tag -a keep/20261207-player-draw -m "玩家画路 + 整地修复通过；见 G-005"
git push icloud keep/20261207-player-draw
```

- 打 tag 前确认 `git status` 干净；
- 如果 HEAD 不是通过验收的 commit，先 checkout 到那个 commit 再打 tag；
- 注释里写：日期、验收项、对应 G 编号。

## 4. 好版本还在工作区、没提交

不要用“工作区就是备份”这种办法。二选一：

```bash
# A. 建 keep 分支提交（推荐）
git switch -c keep/20261207-player-draw
git add <只加好版本需要的文件>
git commit -m "chore(keep): 保存玩家画路好版本"
git push icloud keep/20261207-player-draw

# B. 至少 git stash create + 记录 hash（不推荐，容易丢）
```

## 5. 恢复

```bash
# 看有哪些 keep
git tag -l 'keep/*'

# 看某个 tag 的文件
git show keep/20261207-player-draw:visual-prototype/world.js

# 只恢复某个文件
git checkout keep/20261207-player-draw -- visual-prototype/world.js

# 从 tag 开恢复分支（最安全）
git switch -c recover/player-draw keep/20261207-player-draw
```

## 6. 截图/视觉快照

- 只提交**自己生成**的截图/GIF，放 `docs/good/YYYYMMDD-主题/`；
- 外部参考图（版权/来源不明）不提交 Git，只记路径和描述；
- 大图先压到合理大小（建议 <1MB/张）；
- 文件名写清：`5km-player-draw.gif`、`c11-prep-before.png`。

## 7. 现有 tag

- 历史版本：`v1-clean`、`v1.0`–`v1.8`（旧基线，不等于“用户说好”）；
- `keep/20261207-player-draw`：C11 玩家画路/整地修复 + E7 HUD 通过；commit `6408a748`（merge），2026-12-07。
- `keep/20261207-prep-union`：C12 多矩形并集整地；commit `9757d547`（merge），2026-12-07。
- `keep/20261207-city-rules`：D0 城市规则 v0.4 初版；commit `cdfc81ba`，2026-12-07。
- `keep/20261207-city-rules-v04`：D0 v0.4 最终版（元数据/P1 对齐）；commit `fbbec39f`，2026-12-07。

## 8. 和开发者反馈清单的关系

- `docs/DEVELOPER_FEEDBACK.md`：记“什么好、为什么好、G 编号”；
- 本文件：记“好版本在哪、怎么恢复”；
- 两者一起用：G 条目里的“证据”写 tag 名。
