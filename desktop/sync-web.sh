#!/bin/bash
# 把当前仓库的游戏前端同步到 desktop/web（Electron 壳的静态根目录）。
set -e
cd "$(dirname "$0")"
rm -rf web && mkdir -p web/sim-core
rsync -a --exclude '.DS_Store' --exclude 'proto' --exclude 'target-yichang-5km.png' --exclude 'concept-target.png' ../visual-prototype/ web/
rsync -a --exclude '.DS_Store' ../sim-core/ web/sim-core/
echo "synced visual-prototype/ + sim-core/ -> desktop/web/"
