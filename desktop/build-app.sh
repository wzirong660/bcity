#!/bin/bash
set -e
cd "$(dirname "$0")"
APP="$PWD/dist/Bcity.app"
# App 必须带上 web/sim-core（sim-adapter 动态 import /sim-core/index.js）；缺失即失败，避免静默打出 404 包
if [ ! -f "$PWD/web/sim-core/index.js" ]; then
  echo "ERROR: 缺少 web/sim-core/index.js；请先运行 ./sync-web.sh 同步游戏前端" >&2
  exit 1
fi
rm -rf dist && mkdir -p dist
ditto node_modules/electron/dist/Electron.app "$APP"
cd "$APP/Contents"
rm -rf Resources/app Resources/web Resources/dem
mkdir -p Resources/app
cp ../../../main.js ../../../package.json ../../../seed.json Resources/app/
cp -R ../../../web Resources/web
if [ ! -f Resources/web/sim-core/index.js ]; then
  echo "ERROR: Resources/web/sim-core/index.js 未进入 App 包" >&2
  exit 1
fi
# 离线 DEM 瓦片不随开源仓分发：有 dem/ 就打入；没有就留空目录，应用回退在线 Terrarium。
if [ -d ../../../dem ]; then cp -R ../../../dem Resources/dem; else mkdir -p Resources/dem; echo "WARN: desktop/dem 不存在，App 将回退在线 DEM（见 README「离线 DEM」）"; fi
mv MacOS/Electron MacOS/Bcity
python3 - <<'PY'
from pathlib import Path
import plistlib
p=Path('Info.plist'); d=plistlib.loads(p.read_bytes())
d.update({'CFBundleName':'Bcity','CFBundleDisplayName':'Bcity','CFBundleIdentifier':'com.bcity.app','CFBundleExecutable':'Bcity','CFBundleShortVersionString':'0.1.0','CFBundleVersion':'0.1.0'})
p.write_bytes(plistlib.dumps(d))
PY
cd "$(dirname "$0")"
codesign --force --deep --sign - "$APP"
echo "built $APP"
