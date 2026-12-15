#!/usr/bin/env python3
# /// script
# requires-python = ">=3.10"
# dependencies = ["opencv-python-headless>=4.8", "numpy>=1.26"]
# ///
"""Crop 4x4 material_ref tiles as-is (keep engraved digits). Face-centered, no dark gutters."""

from __future__ import annotations

import sys
from pathlib import Path

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
SRC = next(
    (
        p
        for p in (
            ROOT / "material_ref.png",
            ROOT / "public" / "material_ref.png",
            ROOT / "material_ref.webp",
            ROOT / "public" / "material_ref.webp",
        )
        if p.is_file()
    ),
    None,
)
OUT_TILES = ROOT / "public" / "textures" / "tiles"
OUT_BG = ROOT / "public" / "textures" / "backgrounds"
VALUES = [2, 4, 8, 16, 32, 64, 128, 256, 512, 1024, 2048, 4096, 8192, 16384, 32768, 65536]
SIZE = 1024


def load(path: Path) -> np.ndarray:
    img = cv2.imdecode(np.fromfile(str(path), dtype=np.uint8), cv2.IMREAD_COLOR)
    if img is None:
        raise RuntimeError(f"cannot read {path}")
    return img


def save(path: Path, bgr: np.ndarray) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    cv2.imencode(".png", bgr)[1].tofile(str(path))


def find_grid_lines(profile: np.ndarray, expect: int = 5) -> list[int]:
    s = np.convolve(profile, np.ones(11) / 11, mode="same")
    score = s.max() - s
    peaks: list[int] = []
    min_space = len(profile) // 8
    for i in np.argsort(score)[::-1]:
        if score[i] < score.max() * 0.25:
            break
        ii = int(i)
        if all(abs(ii - j) >= min_space for j in peaks):
            peaks.append(ii)
        if len(peaks) >= expect:
            break
    return sorted(peaks)


def trim_dark_edges(bgr: np.ndarray) -> np.ndarray:
    """Drop tray-gap strips that are clearly darker than the tile interior."""
    g = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY).astype(np.float32)
    h, w = g.shape
    interior = float(g[h // 4 : 3 * h // 4, w // 4 : 3 * w // 4].mean())
    # Gaps are near-black; don't nibble dark stone/gem faces
    thr = min(38.0, interior * 0.42)

    def trim_1d(proj: np.ndarray, length: int) -> tuple[int, int]:
        lo, hi = 0, length
        while lo < hi - 8 and proj[lo] < thr:
            lo += 1
        while hi > lo + 8 and proj[hi - 1] < thr:
            hi -= 1
        return lo, hi

    col = g.mean(axis=0)
    row = g.mean(axis=1)
    x0, x1 = trim_1d(col, w)
    y0, y1 = trim_1d(row, h)
    x0 = min(x0 + 1, x1 - 8)
    y0 = min(y0 + 1, y1 - 8)
    x1 = max(x1 - 1, x0 + 8)
    y1 = max(y1 - 1, y0 + 8)
    return bgr[y0:y1, x0:x1]


def digit_center(bgr: np.ndarray) -> tuple[float, float] | None:
    """Centroid of engraved/etched digit if contrast is strong enough."""
    g = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY).astype(np.float32)
    blur = cv2.GaussianBlur(g, (0, 0), 5)
    # Engraved valleys OR light inlays: take strong deviation from local mean
    score = np.abs(blur - g)
    thr = max(10.0, float(np.percentile(score, 90)) * 0.65)
    mask = (score > thr).astype(np.uint8) * 255
    b = max(4, min(mask.shape) // 9)
    mask[:b, :] = 0
    mask[-b:, :] = 0
    mask[:, :b] = 0
    mask[:, -b:] = 0
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, k, iterations=3)
    cnts, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    if not cnts:
        return None
    c = max(cnts, key=cv2.contourArea)
    if cv2.contourArea(c) < (bgr.shape[0] * bgr.shape[1]) * 0.01:
        return None
    m = cv2.moments(c)
    if m["m00"] < 1:
        return None
    return m["m10"] / m["m00"], m["m01"] / m["m00"]


def face_square(cell: np.ndarray) -> np.ndarray:
    """Tile face inside a grid cell → square crop, no black gutters, digit-centered."""
    corners = np.mean(
        [
            cell[:5, :5].reshape(-1, 3).mean(axis=0),
            cell[:5, -5:].reshape(-1, 3).mean(axis=0),
            cell[-5:, :5].reshape(-1, 3).mean(axis=0),
            cell[-5:, -5:].reshape(-1, 3).mean(axis=0),
        ],
        axis=0,
    )
    dist = np.linalg.norm(cell.astype(np.float32) - corners.reshape(1, 1, 3), axis=2)
    thr = float(np.percentile(dist, 30))
    mask = (dist > thr).astype(np.uint8) * 255
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))
    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, k, iterations=2)
    mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, k, iterations=1)
    b = max(2, min(mask.shape) // 30)
    mask[:b, :] = 0
    mask[-b:, :] = 0
    mask[:, :b] = 0
    mask[:, -b:] = 0

    cnts, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    if not cnts:
        face = trim_dark_edges(cell)
        ox = oy = 0
    else:
        c = max(cnts, key=cv2.contourArea)
        x, y, bw, bh = cv2.boundingRect(c)
        pad = max(1, int(min(bw, bh) * 0.015))
        x0 = max(0, x - pad)
        y0 = max(0, y - pad)
        x1 = min(cell.shape[1], x + bw + pad)
        y1 = min(cell.shape[0], y + bh + pad)
        face = cell[y0:y1, x0:x1]
        ox, oy = x0, y0

    face = trim_dark_edges(face)
    h, w = face.shape[:2]
    # Inset past rounded corners so square crop doesn't keep tray-shadow “黑边”
    inset = max(3, int(min(h, w) * 0.07))
    if h > 2 * inset + 16 and w > 2 * inset + 16:
        face = face[inset : h - inset, inset : w - inset]
    face = trim_dark_edges(face)
    h, w = face.shape[:2]
    side = min(h, w)

    dc = digit_center(face)
    if dc is not None:
        cx, cy = dc
        half = side / 2
        x0 = int(round(cx - half))
        y0 = int(round(cy - half))
        x0 = max(0, min(x0, w - side))
        y0 = max(0, min(y0, h - side))
    else:
        x0 = (w - side) // 2
        y0 = (h - side) // 2

    sq = face[y0 : y0 + side, x0 : x0 + side]
    sq = trim_dark_edges(sq)
    h2, w2 = sq.shape[:2]
    side2 = min(h2, w2)
    sq = sq[
        (h2 - side2) // 2 : (h2 - side2) // 2 + side2,
        (w2 - side2) // 2 : (w2 - side2) // 2 + side2,
    ]
    return cv2.resize(sq, (SIZE, SIZE), interpolation=cv2.INTER_CUBIC)


def atmosphere_bg(sample: np.ndarray, size: int, darken: float) -> np.ndarray:
    h, w = sample.shape[:2]
    y0, y1 = int(h * 0.12), int(h * 0.88)
    x0, x1 = int(w * 0.12), int(w * 0.88)
    crop = sample[y0:y1, x0:x1]
    if crop.size == 0:
        crop = sample
    mean = crop.reshape(-1, 3).mean(axis=0).astype(np.float32)
    dark_q = np.percentile(crop.reshape(-1, 3), 25, axis=0).astype(np.float32)
    rng = np.random.default_rng(int(mean.sum() * 10) + int(darken * 1000))
    n = max(24, size // 64)
    blot = rng.normal(0, 1.0, (n, n, 3)).astype(np.float32)
    blot = cv2.resize(blot, (size, size), interpolation=cv2.INTER_CUBIC)
    blot = cv2.GaussianBlur(blot, (0, 0), sigmaX=size / 32, sigmaY=size / 32)
    t = np.clip(0.5 + blot[..., :1] * 0.35, 0, 1)
    base = mean * (1 - t) + dark_q * t
    grain = rng.normal(0, 2.8, (size, size, 3)).astype(np.float32)
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    cx = (xx + 0.5) / size - 0.5
    cy = (yy + 0.5) / size - 0.5
    vig = 1.0 - np.clip((cx * cx + cy * cy) * 1.25, 0, 0.48)[..., None]
    out = (base + blot * 6.0 + grain) * darken * vig
    return np.clip(out, 0, 255).astype(np.uint8)


def main() -> int:
    if SRC is None:
        print("material_ref missing", file=sys.stderr)
        return 1

    img = load(SRC)
    h, w = img.shape[:2]
    print("source", SRC.name, img.shape)

    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY).astype(np.float32)
    vx = find_grid_lines(gray[int(h * 0.08) : int(h * 0.92)].mean(axis=0), 5)
    hy = find_grid_lines(gray[:, int(w * 0.08) : int(w * 0.92)].mean(axis=1), 5)
    if len(vx) != 5 or len(hy) != 5:
        print("grid detect failed", vx, hy, file=sys.stderr)
        return 1
    print("vx", vx)
    print("hy", hy)

    if OUT_TILES.exists():
        for p in OUT_TILES.glob("*.png"):
            p.unlink()
    OUT_TILES.mkdir(parents=True, exist_ok=True)
    OUT_BG.mkdir(parents=True, exist_ok=True)

    dbg = img.copy()
    for x in vx:
        cv2.line(dbg, (x, 0), (x, h - 1), (0, 165, 255), 1)
    for y in hy:
        cv2.line(dbg, (0, y), (w - 1, y), (0, 165, 255), 1)

    tiles: list[np.ndarray] = []
    for r in range(4):
        for c in range(4):
            value = VALUES[r * 4 + c]
            m = 2
            cell = img[hy[r] + m : hy[r + 1] - m, vx[c] + m : vx[c + 1] - m].copy()
            sq = face_square(cell)
            tiles.append(sq)
            save(OUT_TILES / f"{value}.png", sq)
            # debug: show trimmed face rect approx via full cell
            cv2.rectangle(
                dbg,
                (vx[c] + m, hy[r] + m),
                (vx[c + 1] - m, hy[r + 1] - m),
                (0, 255, 0),
                1,
            )
            # verify no black right edge
            g = cv2.cvtColor(sq, cv2.COLOR_BGR2GRAY).astype(np.float32)
            print(
                "saved",
                value,
                "R",
                round(float(g[:, -3:].mean()), 1),
                "L",
                round(float(g[:, :3].mean()), 1),
            )

    # Era backgrounds stay continuous (scripts/regen_backgrounds.py) — never tile faces
    print("skip bg — use scripts/regen_backgrounds.py")

    save(OUT_TILES / "_debug_grid.png", dbg)
    print("done", OUT_TILES)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
