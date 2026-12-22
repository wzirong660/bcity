#!/bin/bash
# 轻量本地测试（无需 Electron / 浏览器 / 私有 fixture）。
# 完整验收（accept 37 / restart 9 / 截图）需要本地 App 与 01 演示档，见 evidence/v222/ 与 review/。
set -e
cd "$(dirname "$0")/../.."
echo "== syntax =="
node --check visual-prototype/world.js
echo "== sim-core unit =="
node --test tools/qa/sim-core-test.mjs
echo "== growth test =="
node --test tools/qa/d6-growth-test.mjs
echo "== journal test (no sample -> skip) =="
node --test tools/qa/journal-test.mjs
echo "== static checks =="
python3 tools/check.py
