#!/usr/bin/env python3
# /// script
# requires-python = ">=3.10"
# dependencies = ["opencv-python-headless>=4.8", "numpy>=1.26"]
# ///
"""Build deep wood textures from ref colors + procedural grain (no baked digits)."""

from __future__ import annotations

from pathlib import Path

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
REF = ROOT / "material_ref.webp"
OUT = ROOT / "public" / "textures" / "tiles"
TRAY = (292, 58, 472, 468)
INSET = 0.10
RIGHT_EXTRA = 0.08
SIZE = 1024
WOOD = [2, 4, 8, 16]


def load(path: Path) -> np.ndarray:
    return cv2.imdecode(np.fromfile(str(path), dtype=np.uint8), cv2.IMREAD_COLOR)


def save(path: Path, img: np.ndarray) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    cv2.imencode(".png", img)[1].tofile(str(path))


def hash2(x: int, y: int, seed: int) -> float:
    n = np.int32(x * 374761393 + y * 668265263 + seed * 982451653)
    n = (n ^ (n >> 13)) * np.int32(1274126177)
    return float((n ^ (n >> 16)) & 0xFFFFFFFF) / 4294967295.0


def value_noise(x: np.ndarray, y: np.ndarray, seed: int) -> np.ndarray:
    x0 = np.floor(x).astype(np.int32)
    y0 = np.floor(y).astype(np.int32)
    fx = x - x0
    fy = y - y0
    u = fx * fx * (3 - 2 * fx)
    v = fy * fy * (3 - 2 * fy)
    # Vectorized hash via bit ops on grids
    def h(ix: np.ndarray, iy: np.ndarray) -> np.ndarray:
        n = (ix.astype(np.int64) * 374761393 + iy.astype(np.int64) * 668265263 + seed * 982451653) & 0xFFFFFFFF
        n = (n ^ (n >> 13)) * 1274126177 & 0xFFFFFFFF
        return ((n ^ (n >> 16)) & 0xFFFFFFFF).astype(np.float64) / 4294967295.0

    a = h(x0, y0)
    b = h(x0 + 1, y0)
    c = h(x0, y0 + 1)
    d = h(x0 + 1, y0 + 1)
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v


def fbm(x: np.ndarray, y: np.ndarray, seed: int, octaves: int = 5) -> np.ndarray:
    amp = 0.5
    freq = 1.0
    total = np.zeros_like(x, dtype=np.float64)
    norm = 0.0
    for i in range(octaves):
        total += amp * value_noise(x * freq, y * freq, seed + i * 97)
        norm += amp
        amp *= 0.5
        freq *= 2.0
    return total / norm


def sample_palette(tile: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    h, w = tile.shape[:2]
    s = max(4, min(h, w) // 6)
    corners = np.concatenate(
        [
            tile[:s, :s].reshape(-1, 3),
            tile[:s, -s:].reshape(-1, 3),
            tile[-s:, :s].reshape(-1, 3),
            tile[-s:, -s:].reshape(-1, 3),
        ],
        axis=0,
    )
    # Sort by brightness
    bri = corners.mean(axis=1)
    order = np.argsort(bri)
    dark = corners[order[: max(3, len(order) // 4)]].mean(axis=0)
    mid = corners[order[len(order) // 3 : 2 * len(order) // 3]].mean(axis=0)
    light = corners[order[-max(3, len(order) // 4) :]].mean(axis=0)
    return dark, mid, light


def synth_wood(tile: np.ndarray, value: int, size: int = SIZE) -> np.ndarray:
    dark, mid, light = sample_palette(tile)
    # Slightly push contrast in palette
    dark = np.clip(dark * 0.82, 0, 255)
    light = np.clip(light * 1.08 + 8, 0, 255)

    yy, xx = np.mgrid[0:size, 0:size].astype(np.float64)
    nx = xx / size
    ny = yy / size
    seed = value * 131

    # Direction: pine more vertical, oak/cherry/walnut more horizontal
    if value == 2:
        warp = fbm(nx * 2.2, ny * 4.5, seed, 4) * 0.45
        grain = np.sin((nx * 14 + warp * 5 + fbm(nx * 1.5, ny * 3.0, seed + 3, 3) * 2) * np.pi * 2)
        fiber = fbm(nx * 40, ny * 10, seed + 7, 4)
    else:
        warp = fbm(nx * 4.0, ny * 2.0, seed, 4) * 0.5
        grain = np.sin((ny * 16 + warp * 5 + fbm(nx * 2.5, ny * 1.2, seed + 3, 3) * 2) * np.pi * 2)
        fiber = fbm(nx * 12, ny * 48, seed + 7, 4)

    pore = fbm(nx * 70, ny * 70, seed + 11, 3)
    t = 0.5 + grain * 0.28 + fiber * 0.22
    t = np.clip(t, 0, 1)

    out = np.zeros((size, size, 3), np.float64)
    for i in range(3):
        out[:, :, i] = dark[i] * (1 - t) + mid[i] * t
        out[:, :, i] = out[:, :, i] * (1 - 0.35) + light[i] * (0.35 * (0.55 + fiber))
    # Pores / deeper grooves
    grooves = (grain < -0.35).astype(np.float64) * 0.22 + (pore > 0.72).astype(np.float64) * 0.12
    out *= 1.0 - grooves[..., None]
    # Soft bevel shading
    edge = np.minimum.reduce([xx, yy, size - 1 - xx, size - 1 - yy]) / (size * 0.14)
    shade = 0.78 + 0.22 * np.clip(edge, 0, 1) + 0.06 * ((xx + yy) / (2 * size) - 0.5)
    out *= shade[..., None]

    # Blend a little real photo micro-detail from corners (no digits)
    s = max(8, min(tile.shape[:2]) // 5)
    patch = tile[:s, :s]
    if patch.std() < tile[-s:, -s:].std():
        patch = tile[-s:, -s:]
    detail = cv2.resize(patch, (size, size), interpolation=cv2.INTER_CUBIC).astype(np.float64)
    detail = detail - cv2.GaussianBlur(detail, (0, 0), 6)
    out = np.clip(out + detail * 0.55, 0, 255)

    img = out.astype(np.uint8)
    # Final CLAHE deepen
    lab = cv2.cvtColor(img, cv2.COLOR_BGR2LAB)
    l, a, b = cv2.split(lab)
    l = cv2.createCLAHE(clipLimit=2.4, tileGridSize=(8, 8)).apply(l)
    blur = cv2.GaussianBlur(l, (0, 0), 1.2)
    l = cv2.addWeighted(l, 1.4, blur, -0.4, 0)
    img = cv2.cvtColor(cv2.merge([l, a, b]), cv2.COLOR_LAB2BGR)
    hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV).astype(np.float32)
    hsv[:, :, 1] = np.clip(hsv[:, :, 1] * 1.25, 0, 255)
    hsv[:, :, 2] = np.clip(hsv[:, :, 2] * 0.94, 0, 255)
    return cv2.cvtColor(hsv.astype(np.uint8), cv2.COLOR_HSV2BGR)


def main() -> None:
    img = load(REF)
    x, y, tw, th = TRAY
    for i, value in enumerate(WOOD):
        r, c = divmod(i, 4)
        cw, ch = tw / 4, th / 4
        x0 = int(round(x + c * cw + cw * INSET))
        y0 = int(round(y + r * ch + ch * INSET))
        x1 = int(round(x + (c + 1) * cw - cw * INSET - cw * RIGHT_EXTRA))
        y1 = int(round(y + (r + 1) * ch - ch * INSET))
        tile = img[y0:y1, x0:x1].copy()
        sq = synth_wood(tile, value, SIZE)
        save(OUT / f"{value}.png", sq)
        save(OUT / f"{value}_512.png", cv2.resize(sq, (512, 512), interpolation=cv2.INTER_AREA))
        g = cv2.cvtColor(sq, cv2.COLOR_BGR2GRAY)
        print(f"{value}: std={g.std():.1f} mean={g.mean():.1f}")


if __name__ == "__main__":
    main()
