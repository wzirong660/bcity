#!/bin/bash
cd "$(dirname "$0")/.." || exit 1
echo "Bcity visual prototype: http://127.0.0.1:8812/visual-prototype/"
python3 -m http.server 8812
