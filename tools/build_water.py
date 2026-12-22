#!/usr/bin/env python3
"""Bcity 水系层生成器（Natural Earth 真实河网/湖泊）

把 Natural Earth 10m 的河流中心线、湖泊多边形、陆地多边形（取反得海面），
栅格化成 200km 世界的水系遮罩。

用法：
    python3 tools/build_water.py --preset jianghui
    python3 tools/build_water.py --preset rand3 --res 4096
    python3 tools/build_water.py --preset jianghui --no-sea   # 只出河湖

输出：
    visual-prototype/water/<preset>.png    2048²，255 = 水，0 = 陆地
    tools/out/water-qc-<preset>.png        质检图

数据：
    Natural Earth 1:10m（公有领域），缓存在 tools/cache/ne/
"""

import argparse
import json
import math
import os
import sys
import urllib.request
from PIL import Image, ImageDraw, ImageChops

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NE_DIR = os.path.join(ROOT, "tools", "cache", "ne")
OUT_DIR = os.path.join(ROOT, "visual-prototype", "water")
QC_DIR = os.path.join(ROOT, "tools", "out")

HALF = 100000.0
PRESET_CENTER = {
    "jianghui": (30.70, 111.29),
    "rand1": (29.56, 106.58),
    "rand2": (30.58, 114.29),
    "rand3": (31.23, 121.49),
    "rand4": (30.24, 120.14),
    "rand5": (32.06, 118.80),
}
SOURCES = {
    "rivers": ("ne_10m_rivers_lake_centerlines.geojson",
               "https://fastly.jsdelivr.net/gh/nvkelso/natural-earth-vector@master/geojson/ne_10m_rivers_lake_centerlines.geojson"),
    "lakes": ("ne_10m_lakes.geojson",
              "https://fastly.jsdelivr.net/gh/nvkelso/natural-earth-vector@master/geojson/ne_10m_lakes.geojson"),
    "land": ("ne_10m_land.geojson",
             "https://fastly.jsdelivr.net/gh/nvkelso/natural-earth-vector@master/geojson/ne_10m_land.geojson"),
}


def fetch(kind):
    name, url = SOURCES[kind]
    os.makedirs(NE_DIR, exist_ok=True)
    path = os.path.join(NE_DIR, name)
    if os.path.exists(path) and os.path.getsize(path) > 500_000:
        return path
    print(f"  下载 {name} …")
    tmp = path + ".part"
    with urllib.request.urlopen(url, timeout=1800) as r, open(tmp, "wb") as f:
        while True:
            chunk = r.read(1 << 20)
            if not chunk:
                break
            f.write(chunk)
    os.replace(tmp, path)
    return path


def flatten(coords):
    """把 LineString / MultiLineString 坐标拉平成点列。"""
    if not coords:
        return []
    if isinstance(coords[0], (int, float)):
        return [tuple(coords)]
    out = []
    for c in coords:
        out.extend(flatten(c))
    return out


def to_pixel(lon, lat, lat0, lon0, res):
    coslat = math.cos(math.radians(lat0))
    x = (lon - lon0) * 111320.0 * coslat
    y = (lat - lat0) * 111320.0
    return (x + HALF) / (2 * HALF) * res, (HALF - y) / (2 * HALF) * res


def clip_ring(points, res, margin=24):
    """把像素坐标多边形裁到图像矩形内，返回裁剪后的点列。"""
    if not points:
        return []
    lo, hi = -margin, res + margin
    def clip_edge(pts, inside, intersect):
        out = []
        n = len(pts)
        for i in range(n):
            cur = pts[i]
            prev = pts[i - 1]
            ci, pi = inside(cur), inside(prev)
            if ci:
                if not pi:
                    out.append(intersect(prev, cur))
                out.append(cur)
            elif pi:
                out.append(intersect(prev, cur))
        return out
    def ix_lo(a, b):
        t = (lo - a[0]) / (b[0] - a[0]); return (lo, a[1] + (b[1] - a[1]) * t)
    def ix_hi(a, b):
        t = (hi - a[0]) / (b[0] - a[0]); return (hi, a[1] + (b[1] - a[1]) * t)
    def iy_lo(a, b):
        t = (lo - a[1]) / (b[1] - a[1]); return (a[0] + (b[0] - a[0]) * t, lo)
    def iy_hi(a, b):
        t = (hi - a[1]) / (b[1] - a[1]); return (a[0] + (b[0] - a[0]) * t, hi)
    pts = clip_edge(points, lambda p: p[0] >= lo, ix_lo)
    if pts: pts = clip_edge(pts, lambda p: p[0] <= hi, ix_hi)
    if pts: pts = clip_edge(pts, lambda p: p[1] >= lo, iy_lo)
    if pts: pts = clip_edge(pts, lambda p: p[1] <= hi, iy_hi)
    return pts


def ring_bbox(ring):
    xs = [p[0] for p in ring]; ys = [p[1] for p in ring]
    return min(xs), min(ys), max(xs), max(ys)


def polygon_rings(geom):
    if geom["type"] == "Polygon":
        return [geom["coordinates"][0]]
    if geom["type"] == "MultiPolygon":
        return [poly[0] for poly in geom["coordinates"]]
    return []


def river_width_px(scalerank, res):
    """按河流等级换算成像素宽度（等级 0 最大）。"""
    sr = 9 if scalerank is None else max(0, min(10, int(scalerank)))
    meters = 1400.0 * (0.75 ** sr)
    return max(1, int(round(meters / (2 * HALF) * res)))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--preset", default="jianghui", choices=sorted(PRESET_CENTER))
    ap.add_argument("--res", type=int, default=2048)
    ap.add_argument("--only", choices=["rivers", "lakes"], help="只画其中一层（调试用）")
    ap.add_argument("--no-sea", action="store_true", help="不并入海面（只看河湖）")
    args = ap.parse_args()

    lat0, lon0 = PRESET_CENTER[args.preset]
    res = args.res
    img = Image.new("L", (res, res), 0)
    draw = ImageDraw.Draw(img)

    box = (lon0 - HALF / (111320.0 * math.cos(math.radians(lat0))),
           lat0 - HALF / 111320.0,
           lon0 + HALF / (111320.0 * math.cos(math.radians(lat0))),
           lat0 + HALF / 111320.0)

    def in_box(p):
        return box[0] - 2 < p[0] < box[2] + 2 and box[1] - 2 < p[1] < box[3] + 2

    if not args.no_sea and args.only != "lakes" and args.only != "rivers":
        print("  并入海面…")
        land_img = Image.new("L", (res, res), 0)
        land_draw = ImageDraw.Draw(land_img)
        data = json.load(open(fetch("land")))
        n_land = 0
        for ft in data["features"]:
            geom = ft.get("geometry")
            if not geom:
                continue
            for ring in polygon_rings(geom):
                if not ring:
                    continue
                bb = ring_bbox(ring)
                if bb[2] < box[0] or bb[0] > box[2] or bb[3] < box[1] or bb[1] > box[3]:
                    continue
                pix = [to_pixel(lon, lat, lat0, lon0, res) for lon, lat in ring]
                pix = clip_ring(pix, res)
                if len(pix) >= 3:
                    land_draw.polygon(pix, fill=255)
                    n_land += 1
        sea = land_img.point(lambda v: 255 - v)
        img = ImageChops.lighter(img, sea)
        print(f"  海面并入（陆地要素 {n_land} 个）")
        draw = ImageDraw.Draw(img)

    if args.only != "lakes":
        path = fetch("rivers")
        data = json.load(open(path))
        n_rivers = 0
        for ft in data["features"]:
            geom = ft.get("geometry")
            if not geom:
                continue
            pts = flatten(geom["coordinates"])
            if not pts or not any(in_box(p) for p in pts):
                continue
            sr = ft["properties"].get("scalerank")
            width = river_width_px(sr, res)
            pix = [to_pixel(lon, lat, lat0, lon0, res) for lon, lat in pts]
            draw.line(pix, fill=255, width=width, joint="curve")
            n_rivers += 1
        print(f"  河流要素 {n_rivers} 条")

    if args.only != "rivers":
        path = fetch("lakes")
        data = json.load(open(path))
        n_lakes = 0
        for ft in data["features"]:
            geom = ft.get("geometry")
            if not geom:
                continue
            for ring in polygon_rings(geom):
                if not ring or not any(in_box(p) for p in ring):
                    continue
                pix = [to_pixel(lon, lat, lat0, lon0, res) for lon, lat in ring]
                if len(pix) >= 3:
                    draw.polygon(pix, fill=255)
                    n_lakes += 1
        print(f"  湖泊要素 {n_lakes} 个")

    os.makedirs(OUT_DIR, exist_ok=True)
    out = os.path.join(OUT_DIR, f"{args.preset}.png")
    img.save(out)
    frac = sum(img.getdata()) / 255 / (res * res) * 100
    print(f"  水面占比 {frac:.2f}%  → {out}")

    os.makedirs(QC_DIR, exist_ok=True)
    qc = Image.composite(Image.new("RGB", (res, res), (96, 168, 196)),
                         Image.new("RGB", (res, res), (246, 242, 230)), img)
    qc.save(os.path.join(QC_DIR, f"water-qc-{args.preset}.png"))
    print(f"  质检图 tools/out/water-qc-{args.preset}.png")


if __name__ == "__main__":
    main()
