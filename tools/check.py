#!/usr/bin/env python3
"""Bcity 最小自动化检查（F3）。

一条命令跑完静态验收里能自动化的部分，不联网、不装依赖、不修改任何文件：

  1. JS 语法    world.js 语法（优先系统 jsc 的 checkSyntax；回退 Electron Node --check）
  2. 静态资源   index/maps/saves/world.html、world.js、world.css、flow.css 存在
  3. 水系遮罩   water/ 下六张 PNG 存在且为 2048×2048（Pillow，缺失时用标准库读 PNG 头）
  4. HTML ID    world.js 里 getElementById("...") 的引用在 world.html 都有 id="..."
  5. 版本号     world.html 里 ?v= 引用的文件存在（只报告，不改文件）
  6. 证据门禁   关键 assert/scene 的 head/versions 与 HEAD、证据 mtime 与源码一致

汇总每项 PASS/FAIL；有 FAIL 时退出码为 1。

用法（仓库根和 Desktop/Bcity 下都可以，脚本用自身路径定位仓库根）：

    python3 tools/check.py
    python3 项目文件夹/tools/check.py
"""

import json
import os
import re
import shutil
import struct
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
VISUAL = ROOT / "visual-prototype"

HTML_FILES = ["index.html", "maps.html", "saves.html", "world.html"]
CSS_FILES = ["world.css", "flow.css"]
WATER_PRESETS = ["jianghui", "rand1", "rand2", "rand3", "rand4", "rand5"]
WATER_SIZE = (2048, 2048)

# 关键证据（M2 返修范围；路径相对 Bcity 根，不是项目文件夹）
EVIDENCE_FILES = [
    "E_界面与输入/art/m2-buildings/assert.json",
    "E_界面与输入/art/m2-buildings/assert-c15.json",
    "E_界面与输入/art/m2-buildings/scene.json",
    "E_界面与输入/art/m2-buildings/perf.json",
    "E_界面与输入/art/m2-buildings/latency.json",
    "E_界面与输入/art/m2-growth/assert.json",
    "E_界面与输入/art/m2-player-path/assert-realpath.json",
    "E_界面与输入/art/m2-player-path/assert.json",
    "E_界面与输入/art/w1-weights/assert.json",
    "E_界面与输入/art/w2-forms/assert.json",
    "E_界面与输入/art/w3-landmarks/assert.json",
    "E_界面与输入/art/w4-scale/assert.json",
    "E_界面与输入/art/e21-zone-boundary/assert.json",
    "E_界面与输入/art/art-e15/manifest.json",
    "E_界面与输入/art/e16-prep/manifest.json",
    "E_界面与输入/art/f1s-save/assert.json",
    "C_建造与规则/art/c14/assert-junction-latch.json",
]

# v223（独立审查 Q2/Q15/Q40）：当前版本的主证据（必须由当前 HEAD 产生；与上方的历史夹具分开计）。
# 历史 17 份 fixture 为 370d185c 产出、v221/v222 仅对齐版本戳（见 evidence-stamp.json）；v223 起标记
# producedHead + stamped，不再计入“当前新鲜证据”；只有下面这一组新鲜才算门禁通过。
CURRENT_EVIDENCE_FILES = [
    "00_总揽/验收/美术-内部道路与商业建筑-v230/accept/accept-v230.json",
    "00_总揽/验收/美术-内部道路与商业建筑-v230/restart/restart-v230-after.json",
    "00_总揽/验收/美术-内部道路与商业建筑-v230/audit/audit-v230.json",
    "00_总揽/验收/美术-内部道路与商业建筑-v230/manifest.json",
    "00_总揽/验收/美术-内部道路与商业建筑-v230/art/manifest.json",
    "00_总揽/验收/美术-内部道路与商业建筑-v230/campus/manifest.json",
    "00_总揽/验收/美术-内部道路与商业建筑-v230/01-v2/manifest.json",
    "00_总揽/验收/美术-内部道路与商业建筑-v230/q8/manifest.json",
    "E_界面与输入/art/e16-prep-current/manifest.json",
]

# 常见 macOS 系统 jsc（不在 PATH 里）
JSC_CANDIDATES = [
    "/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc",
    "/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc",
    "/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Resources/jsc",
    "/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Resources/jsc",
]

RE_JS_ID = re.compile(r"""getElementById\s*\(\s*(['"])([^'"]+)\1\s*\)""")
RE_HTML_ID = re.compile(r"""(?<![\w-])id\s*=\s*["']([^"']+)["']""")
RE_VERSION_REF = re.compile(r"""(?:src|href)\s*=\s*["']([^"']*\?v=[^"']*)["']""")


def rel(path):
    """相对仓库根的显示路径。"""
    try:
        return path.relative_to(ROOT).as_posix()
    except ValueError:
        return str(path)


# ---------------------------------------------------------------- 1. JS 语法

def jsc_paths():
    paths = []
    found = shutil.which("jsc")
    if found:
        paths.append(found)
    for cand in JSC_CANDIDATES:
        if Path(cand).is_file() and cand not in paths:
            paths.append(cand)
    return paths


def jsc_check(js_files):
    """用系统 jsc 的 checkSyntax(file) 做纯语法检查。

    成功返回 (True, 详情)；语法错返回 (False, 详情)；jsc 不可用返回 None（交给 Node 回退）。
    """
    files = [rel(p) for p in js_files]
    if not all(f.isascii() for f in files):
        return None  # jsc 命令行不接受非 ASCII 路径，交给 Node 回退
    driver = (
        "var files=%s,bad=0;"
        "for(var i=0;i<files.length;i++){try{checkSyntax(files[i]);"
        "print('OK '+files[i]);}"
        "catch(e){bad++;print('FAIL '+files[i]+' :: '+e.name+': '+e.message);}}"
        "if(bad){print('JSC_FAIL');}"
    ) % json.dumps(files, ensure_ascii=True)
    for jsc in jsc_paths():
        try:
            probe = subprocess.run(
                [jsc, "-e", "if(typeof checkSyntax!=='function')throw new Error('no checkSyntax')"],
                cwd=str(ROOT), capture_output=True, text=True, timeout=20)
            if probe.returncode != 0:
                continue
            run = subprocess.run([jsc, "-e", driver], cwd=str(ROOT),
                                 capture_output=True, text=True, timeout=60)
        except subprocess.TimeoutExpired:
            return (False, "jsc 超时（检查 %s）" % "、".join(files))
        except OSError:
            continue

        stdout = run.stdout or ""
        bad = [ln.strip() for ln in stdout.splitlines() if ln.startswith("FAIL ")]
        ok = [ln.strip() for ln in stdout.splitlines() if ln.startswith("OK ")]
        if bad or "JSC_FAIL" in stdout or run.returncode != 0:
            detail = "; ".join(bad) or ((run.stderr or "").strip() or "jsc 退出码 %d" % run.returncode)
            return (False, "jsc checkSyntax：" + detail)
        if len(ok) != len(files):
            return (False, "jsc 输出不完整（%d/%d 个文件）" % (len(ok), len(files)))
        return (True, "jsc checkSyntax · %s" % "、".join(files))
    return None


def find_node():
    exe = (os.environ.get("DSH_NODE_EXECUTABLE") or "").strip()
    if exe and Path(exe).is_file():
        return (exe, {"ELECTRON_RUN_AS_NODE": "1"}, "Electron Node")
    node = shutil.which("node")
    if node:
        return (node, {}, "node")
    return None


def node_check(js_files):
    """回退：Electron 的 Node（ELECTRON_RUN_AS_NODE=1）或 PATH 里的 node，--check 只解析不执行。"""
    found = find_node()
    if not found:
        return None
    exe, extra_env, label = found
    env = os.environ.copy()
    env.update(extra_env)
    for path in js_files:
        try:
            run = subprocess.run([exe, "--check", rel(path)], cwd=str(ROOT),
                                 capture_output=True, text=True, env=env, timeout=120)
        except (OSError, subprocess.SubprocessError) as exc:
            return (False, "%s --check 执行失败：%s" % (label, exc))
        if run.returncode != 0:
            msg = (run.stderr or run.stdout or "退出码 %d" % run.returncode).strip()
            msg = " / ".join(msg.splitlines()[:3])
            return (False, "%s --check：%s" % (label, msg))
    return (True, "%s --check · %s" % (label, "、".join(rel(p) for p in js_files)))


def check_js():
    js_files = sorted(VISUAL.glob("*.js")) if VISUAL.is_dir() else []
    if not js_files:
        return (False, "找不到 visual-prototype/*.js")
    result = jsc_check(js_files)
    if result is None:
        result = node_check(js_files)
    if result is None:
        return (False, "跳过 JS 语法：系统 jsc 与 Node（ELECTRON_RUN_AS_NODE）都不可用")
    return result


# ------------------------------------------------------------ 2. 静态资源

def check_resources():
    wanted = [VISUAL / name for name in HTML_FILES + ["world.js"] + CSS_FILES]
    missing = [rel(p) for p in wanted if not p.is_file()]
    if missing:
        return (False, "缺文件：" + "、".join(missing))
    return (True, "%d 个文件存在（%s + world.js + %s）" % (
        len(wanted), "/".join(n[:-5] for n in HTML_FILES), "/".join(CSS_FILES)))


# ------------------------------------------------------------ 3. 水系遮罩

def pillow_available():
    try:
        import PIL.Image  # noqa: F401
        return True
    except Exception:
        return False


def png_size(path):
    """优先 Pillow；没有 Pillow 时读 PNG IHDR（只读文件头，不加载像素）。"""
    try:
        from PIL import Image
        with Image.open(path) as im:
            return im.size
    except ImportError:
        pass
    except Exception:
        return None
    try:
        with open(path, "rb") as fh:
            head = fh.read(33)
    except OSError:
        return None
    if len(head) < 24 or head[:8] != b"\x89PNG\r\n\x1a\n" or head[12:16] != b"IHDR":
        return None
    return struct.unpack(">II", head[16:24])


def check_water():
    missing, wrong, unreadable = [], [], []
    for name in WATER_PRESETS:
        path = VISUAL / "water" / (name + ".png")
        if not path.is_file():
            missing.append(name + ".png")
            continue
        size = png_size(path)
        if size is None:
            unreadable.append(name + ".png")
        elif tuple(size) != WATER_SIZE:
            wrong.append("%s.png %d×%d" % (name, size[0], size[1]))
    problems = []
    if missing:
        problems.append("缺：" + "、".join(missing))
    if unreadable:
        problems.append("读不出尺寸：" + "、".join(unreadable))
    if wrong:
        problems.append("尺寸不对：" + "、".join(wrong))
    if problems:
        return (False, "；".join(problems))
    engine = "Pillow" if pillow_available() else "PNG 头（Pillow 不可用）"
    return (True, "%d 张 %d×%d（尺寸校验：%s）" % (
        len(WATER_PRESETS), WATER_SIZE[0], WATER_SIZE[1], engine))


# --------------------------------------------------------------- 4. HTML ID

def check_ids():
    js_path, html_path = VISUAL / "world.js", VISUAL / "world.html"
    try:
        js_text = js_path.read_text(encoding="utf-8")
        html_text = html_path.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError) as exc:
        return (False, "读文件失败（可能正在被写入）：%s" % exc)
    refs = sorted({m[1] for m in RE_JS_ID.findall(js_text)})
    if not refs:
        return (False, "world.js 里没有 getElementById(\"...\") 字面量（提取失败或文件异常）")
    ids = set(RE_HTML_ID.findall(html_text))
    missing = [ref for ref in refs if ref not in ids]
    if missing:
        return (False, "world.html 缺 id：" + "、".join(missing))
    return (True, "%d 个 getElementById 引用在 world.html 都有 id" % len(refs))


# ------------------------------------------------------------ 5. 版本号 ?v=

def check_versions():
    html_path = VISUAL / "world.html"
    try:
        html_text = html_path.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError) as exc:
        return (False, "读 world.html 失败（可能正在被写入）：%s" % exc)
    refs = []
    for raw in RE_VERSION_REF.findall(html_text):
        path = raw.split("?", 1)[0].strip()
        if not path or path.startswith(("#", "http:", "https:", "//", "data:")):
            continue
        refs.append((raw, VISUAL / path))
    if not refs:
        return (True, "world.html 里没有 ?v= 引用（仅报告）")
    missing = [raw for raw, path in refs if not path.is_file()]
    if missing:
        return (False, "?v= 引用的文件不存在：" + "、".join(missing))
    return (True, "、".join(raw for raw, _ in refs) + " 引用的文件都存在")


# ------------------------------------------------------- 6. 证据 freshness

def find_evidence_root():
    """定位 Bcity 工作区根（含 E_界面与输入/art）。

    正常仓库布局是 ROOT.parent；也可用 BCITY_EVIDENCE_ROOT 显式指定证据/工作区根
    （反向测试用）。公开仓不含本地证据工作区，未找到时本项会明确跳过。
    """
    env = os.environ.get("BCITY_EVIDENCE_ROOT")
    if env:
        return Path(env)
    candidates = [ROOT.parent, ROOT.parent.parent]
    for base in candidates:
        if (base / "E_界面与输入" / "art").is_dir():
            return base
    return None


def _visual_diff(rev):
    """rev..HEAD 在 visual-prototype/ 下的改动文件列表（空=代码相同）。"""
    df = subprocess.run(["git", "-C", str(ROOT), "diff", "--name-only", rev + "..HEAD", "--", "visual-prototype/"],
                        capture_output=True, text=True, timeout=10)
    return [x.strip() for x in df.stdout.splitlines() if x.strip()]


def _is_ancestor(rev):
    anc = subprocess.run(["git", "-C", str(ROOT), "merge-base", "--is-ancestor", rev, "HEAD"],
                         capture_output=True, text=True)
    return anc.returncode == 0


def check_evidence():
    """证据门禁（v223，审查 Q2/Q15/Q40 重做）：
    - 当前版本主证据（CURRENT_EVIDENCE_FILES）：必须存在、带 head+versions、由当前 HEAD（或其后无源码改动的祖先）产生；
    - 历史夹具（EVIDENCE_FILES）：带 stamped:true + producedHead，仅作历史；stamped 且 producedHead..HEAD 有源码改动 →
      不计入新鲜证据（默认在详情里如实报告；BCITY_STRICT_STAMP=1 时直接 FAIL）；
    - 不再用“改 head 戳”绕过：stamped 夹具永远不能充当当前版本的绿灯。
    """
    base = find_evidence_root()
    if base is None:
        # 公开仓不含本地验收工作区/当前版本主证据；证据门禁在维护者工作区用 BCITY_EVIDENCE_ROOT 启用。
        return (True, "跳过：未找到证据工作区（公开仓不含本地证据台；设 BCITY_EVIDENCE_ROOT 可启用当前证据/历史夹具检查）")
    try:
        head = subprocess.run(["git", "-C", str(ROOT), "rev-parse", "--short", "HEAD"],
                              capture_output=True, text=True, timeout=10).stdout.strip()
    except (OSError, subprocess.SubprocessError) as exc:
        return (False, "git HEAD 读取失败：%s" % exc)
    if not head:
        return (False, "git HEAD 为空（不在 git 仓库？）")
    try:
        html = (VISUAL / "world.html").read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError) as exc:
        return (False, "读 world.html 失败：%s" % exc)
    mjs = re.search(r"world\.js\?v=[^\"']+", html)
    mcss = re.search(r"world\.css\?v=[^\"']+", html)
    if not mjs or not mcss:
        return (False, "world.html 缺少 world.js/world.css ?v= 引用")
    want = {"js": mjs.group(0), "css": mcss.group(0)}
    strict = os.environ.get("BCITY_STRICT_STAMP") == "1"

    # ---- 1) 当前版本主证据 ----
    cur_fails, cur_ok = [], 0
    for relpath in CURRENT_EVIDENCE_FILES:
        path = base / relpath
        if not path.is_file():
            cur_fails.append("%s 缺失" % relpath)
            continue
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError) as exc:
            cur_fails.append("%s JSON 读取失败：%s" % (relpath, exc))
            continue
        vers = data.get("versions") if isinstance(data.get("versions"), dict) else None
        got_head = data.get("head") or (vers or {}).get("head")
        if not got_head:
            cur_fails.append("%s 缺 head" % relpath); continue
        if got_head != head and not _is_ancestor(got_head):
            cur_fails.append("%s head=%s 不是 HEAD 祖先/不存在" % (relpath, got_head)); continue
        if not vers:
            cur_fails.append("%s 缺 versions" % relpath); continue
        if vers.get("js") != want["js"] or vers.get("css") != want["css"]:
            cur_fails.append("%s versions=%s/%s≠%s/%s" % (relpath, vers.get("js"), vers.get("css"), want["js"], want["css"])); continue
        if got_head != head:
            changed = _visual_diff(got_head)
            if changed:
                cur_fails.append("%s head=%s 落后且有源码改动（%s），需重跑" % (relpath, got_head, ",".join(changed[:3]))); continue
        cur_ok += 1

    # ---- 2) 历史夹具：stamped 不充当新鲜证据 ----
    legacy_fail, stamped_stale, legacy_fresh = [], [], 0
    for relpath in EVIDENCE_FILES:
        path = base / relpath
        if not path.is_file():
            legacy_fail.append("%s 缺失" % relpath); continue
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError) as exc:
            legacy_fail.append("%s JSON 读取失败：%s" % (relpath, exc)); continue
        vers = data.get("versions") if isinstance(data.get("versions"), dict) else None
        got_head = data.get("head") or (vers or {}).get("head")
        produced = data.get("producedHead") or got_head
        stamped = bool(data.get("stamped"))
        if not got_head or not produced:
            legacy_fail.append("%s 缺 head/producedHead" % relpath); continue
        if produced != head and not _is_ancestor(produced):
            legacy_fail.append("%s producedHead=%s 不存在" % (relpath, produced)); continue
        changed = _visual_diff(produced) if produced != head else []
        if stamped:
            if changed:
                stamped_stale.append(relpath)   # 历史夹具：仅报告，不计入新鲜；strict 模式会 FAIL
            else:
                legacy_fresh += 1
            continue
        # 未标记 stamped 的旧夹具仍按老规则（必须新鲜）
        if produced != head:
            if changed:
                legacy_fail.append("%s 未标记 stamped 且 producedHead=%s 落后有源码改动" % (relpath, produced)); continue
            if not vers or vers.get("js") != want["js"] or vers.get("css") != want["css"]:
                legacy_fail.append("%s 未标记 stamped 且 versions 不匹配" % relpath); continue
        legacy_fresh += 1

    fails = cur_fails + legacy_fail
    if strict and stamped_stale:
        fails.append("strict：%d 份 stamped 历史夹具在 producedHead 之后有源码改动，需重跑" % len(stamped_stale))
    if cur_ok < len(CURRENT_EVIDENCE_FILES):
        shown = "；".join(fails[:6]) + ("…等 %d 项" % len(fails) if len(fails) > 6 else "")
        return (False, "当前证据 %d/%d 新鲜；%s" % (cur_ok, len(CURRENT_EVIDENCE_FILES), shown))
    if fails:
        shown = "；".join(fails[:6]) + ("…等 %d 项" % len(fails) if len(fails) > 6 else "")
        return (False, "%s" % shown)
    note = ("历史夹具 %d 份 stamped-stale（producedHead 370d185c；未计入新鲜；strict %s）" %
            (len(stamped_stale), "ON" if strict else "OFF")) if stamped_stale else ("历史夹具 %d 份新鲜" % legacy_fresh)
    return (True, "当前证据 %d/%d 新鲜 @%s / %s / %s；%s" % (cur_ok, len(CURRENT_EVIDENCE_FILES), head, want["js"], want["css"], note))


# ------------------------------------------------------------------- 汇总

def retry_hint(name, detail):
    if name == "JS 语法" and "跳过 JS 语法" in detail:
        return "需要 jsc 或 Node 才能查语法；两者都没有时本项会失败，不静默跳过"
    js_path = VISUAL / "world.js"
    try:
        st = js_path.stat()
    except OSError:
        return "world.js/world.html 可能正被 B4 修改"
    return "world.js 可能正被 B4 修改（检查时 %d 字节，mtime %s）" % (
        st.st_size, time.strftime("%H:%M:%S", time.localtime(st.st_mtime)))


def main():
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

    print("Bcity 静态检查（F3）· 仓库根：%s" % ROOT)
    if not VISUAL.is_dir():
        print("[FAIL] 找不到 visual-prototype/，脚本不在仓库 tools/ 下？")
        return 1
    print("")

    js_ok, js_detail = check_js()
    ids_ok, ids_detail = check_ids()
    first_js_ok, first_ids_ok = js_ok, ids_ok
    retried = False
    if not (js_ok and ids_ok) and (VISUAL / "world.js").is_file():
        print("      首次检查未通过，等 2 秒重试一次（world.js/world.html 可能正被 B4 修改）…")
        time.sleep(2)
        js_ok, js_detail = check_js()
        ids_ok, ids_detail = check_ids()
        retried = True

    def retry_note(was_ok, now_ok):
        return "（首次失败，重试后通过）" if retried and not was_ok and now_ok else ""

    res_ok, res_detail = check_resources()
    water_ok, water_detail = check_water()
    ver_ok, ver_detail = check_versions()
    ev_ok, ev_detail = check_evidence()

    items = [
        ("JS 语法", js_ok, js_detail + retry_note(first_js_ok, js_ok)),
        ("静态资源", res_ok, res_detail),
        ("水系遮罩", water_ok, water_detail),
        ("HTML ID", ids_ok, ids_detail + retry_note(first_ids_ok, ids_ok)),
        ("版本号 ?v=", ver_ok, ver_detail),
        ("证据门禁", ev_ok, ev_detail),
    ]
    fails = 0
    for idx, (name, ok, detail) in enumerate(items, 1):
        print("[%s] %d/%d %s · %s" % ("PASS" if ok else "FAIL", idx, len(items), name, detail))
        if not ok:
            fails += 1
            if name in ("JS 语法", "HTML ID"):
                print("      - %s" % retry_hint(name, detail))

    print("-" * 64)
    print("PASS %d / FAIL %d · 结果：%s" % (len(items) - fails, fails, "通过" if fails == 0 else "失败"))
    return 0 if fails == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
