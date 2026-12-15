#!/usr/bin/env python3
# /// script
# requires-python = ">=3.10"
# dependencies = ["opencv-python-headless>=4.8", "numpy>=1.26"]
# ///
"""Extend real material_ref photo patches into large continuous era backgrounds."""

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
        )
        if p.is_file()
    ),
    None,
)
OUT = ROOT / "public" / "textures" / "backgrounds"
SIZE = 2048
VALUES = [2, 4, 8, 16, 32, 64, 128, 256, 512, 1024, 2048, 4096, 8192, 16384, 32768, 65536]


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


def corner_fill(bgr: np.ndarray) -> np.ndarray:
    """Digit-free face from corners — keep real grain, no stretch smear."""
    h, w = bgr.shape[:2]
    s = max(10, min(h, w) // 4)

    def tile_patch(patch: np.ndarray) -> np.ndarray:
        tiled = cv2.copyMakeBorder(
            patch,
            0,
            max(0, h - patch.shape[0]),
            0,
            max(0, w - patch.shape[1]),
            cv2.BORDER_REFLECT_101,
        )
        return tiled[:h, :w].astype(np.float32)

    patches = [
        tile_patch(bgr[:s, :s]),
        tile_patch(bgr[:s, -s:]),
        tile_patch(bgr[-s:, :s]),
        tile_patch(bgr[-s:, -s:]),
    ]
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    fx = xx / max(w - 1, 1)
    fy = yy / max(h - 1, 1)
    top = patches[0] * (1 - fx[..., None]) + patches[1] * fx[..., None]
    bot = patches[2] * (1 - fx[..., None]) + patches[3] * fx[..., None]
    return np.clip(top * (1 - fy[..., None]) + bot * fy[..., None], 0, 255).astype(np.uint8)


def crop_cell(img: np.ndarray, vx: list[int], hy: list[int], r: int, c: int, inset: float = 0.1) -> np.ndarray:
    xA, xB = vx[c], vx[c + 1]
    yA, yB = hy[r], hy[r + 1]
    cw, ch = xB - xA, yB - yA
    x0 = int(round(xA + cw * inset))
    y0 = int(round(yA + ch * inset))
    x1 = int(round(xB - cw * inset))
    y1 = int(round(yB - ch * inset))
    return img[y0:y1, x0:x1].copy()


def wood_frame_patch(img: np.ndarray, vx: list[int], hy: list[int]) -> np.ndarray:
    """Collect real tray wood (outer rim + dividers) into a dense photo patch."""
    h, w = img.shape[:2]
    top = img[0 : max(12, hy[0] + 4), :]
    bot = img[min(h - 12, hy[-1] - 4) : h, :]
    left = img[:, 0 : max(12, vx[0] + 4)]
    right = img[:, min(w - 12, vx[-1] - 4) : w]
    # Divider strips
    divs = []
    for i in range(1, 4):
        divs.append(img[:, max(0, vx[i] - 8) : min(w, vx[i] + 8)])
        divs.append(img[max(0, hy[i] - 8) : min(h, hy[i] + 8), :])

    # Collage → square-ish wood board from real pixels only
    tw = 640
    row_a = np.vstack(
        [
            cv2.resize(top, (tw, 80), interpolation=cv2.INTER_CUBIC),
            cv2.resize(bot, (tw, 80), interpolation=cv2.INTER_CUBIC),
        ]
    )
    side = np.hstack(
        [
            cv2.resize(left, (80, row_a.shape[0]), interpolation=cv2.INTER_CUBIC),
            cv2.resize(right, (80, row_a.shape[0]), interpolation=cv2.INTER_CUBIC),
        ]
    )
    # Reflect-grow collage so extend_photo has enough real grain
    board = cv2.resize(row_a, (tw, tw // 2), interpolation=cv2.INTER_CUBIC)
    board = np.vstack([board, cv2.flip(board, 0)])
    side_r = cv2.resize(side, (tw, tw), interpolation=cv2.INTER_AREA)
    board = cv2.addWeighted(board, 0.62, side_r, 0.38, 0)
    for d in divs:
        if d.size == 0:
            continue
        dr = cv2.resize(d, (tw, tw), interpolation=cv2.INTER_AREA)
        board = cv2.addWeighted(board, 0.9, dr, 0.1, 0)
    return board


def _prep_stamp(src: np.ndarray, side: int) -> np.ndarray:
    h, w = src.shape[:2]
    s = min(h, w)
    y0 = (h - s) // 2
    x0 = (w - s) // 2
    core = src[y0 : y0 + s, x0 : x0 + s]
    return cv2.resize(core, (side, side), interpolation=cv2.INTER_CUBIC)


def extend_photo(src: np.ndarray, size: int = SIZE, darken: float = 0.55, seed: int = 0) -> np.ndarray:
    """
    Expand a real photo patch by random feathered stamps.
    Keeps photo grain; avoids grid / 方框拼接.
    """
    if src.size == 0:
        raise ValueError("empty source")

    rng = np.random.default_rng(seed + int(src.mean() * 7) + size)
    # Base fill from reflected photo so canvas starts with real pixels
    stamp0 = _prep_stamp(src, max(512, min(src.shape[:2]) * 3))
    pad = size
    base = cv2.copyMakeBorder(stamp0, pad, pad, pad, pad, cv2.BORDER_REFLECT_101)
    cy, cx = base.shape[0] // 2, base.shape[1] // 2
    half = size // 2
    canvas = base[cy - half : cy - half + size, cx - half : cx - half + size].astype(np.float32)

    # Many overlapping stamps at random pose — dissolves periodic seams
    stamps = []
    for scale in (0.55, 0.75, 1.0, 1.25):
        side = int(size * scale * 0.42)
        side = max(180, min(side, size - 40))
        stamps.append(_prep_stamp(src, side).astype(np.float32))

    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    for _ in range(48):
        stamp = stamps[int(rng.integers(0, len(stamps)))]
        sh, sw = stamp.shape[:2]
        # Random flip / small rotation via flip only (fast, keeps grain)
        s = stamp
        if rng.random() < 0.5:
            s = np.fliplr(s)
        if rng.random() < 0.5:
            s = np.flipud(s)
        if rng.random() < 0.35:
            s = np.rot90(s, k=int(rng.integers(1, 4)))
            sh, sw = s.shape[:2]

        x0 = int(rng.integers(-sw // 3, size - sw // 3))
        y0 = int(rng.integers(-sh // 3, size - sh // 3))
        x1 = min(size, x0 + sw)
        y1 = min(size, y0 + sh)
        sx0 = max(0, -x0)
        sy0 = max(0, -y0)
        dx0 = max(0, x0)
        dy0 = max(0, y0)
        if x1 <= dx0 or y1 <= dy0:
            continue
        patch = s[sy0 : sy0 + (y1 - dy0), sx0 : sx0 + (x1 - dx0)]
        ph, pw = patch.shape[:2]
        # Feathered radial alpha — soft edges, no box outline
        gy, gx = np.mgrid[0:ph, 0:pw].astype(np.float32)
        nx = (gx + 0.5) / max(pw, 1) * 2 - 1
        ny = (gy + 0.5) / max(ph, 1) * 2 - 1
        alpha = np.clip(1.15 - np.sqrt(nx * nx + ny * ny), 0, 1)[..., None]
        alpha = alpha * alpha
        region = canvas[dy0:y1, dx0:x1]
        canvas[dy0:y1, dx0:x1] = region * (1 - alpha * 0.7) + patch * (alpha * 0.7)

    # Mild frequency blend to kill leftover periodicity
    soft = cv2.GaussianBlur(canvas, (0, 0), sigmaX=size / 90, sigmaY=size / 90)
    detail = canvas - soft
    canvas = soft * 0.35 + (soft + detail) * 0.65

    grain = rng.normal(0, 1.4, canvas.shape).astype(np.float32)
    cxn = (xx + 0.5) / size - 0.5
    cyn = (yy + 0.5) / size - 0.5
    vig = 1.0 - np.clip((cxn * cxn + cyn * cyn) * 1.05, 0, 0.38)[..., None]
    out = (canvas + grain) * darken * vig
    out = cv2.GaussianBlur(out, (0, 0), 0.55)
    return np.clip(out, 0, 255).astype(np.uint8)


def main() -> int:
    if SRC is None:
        print("material_ref missing", file=sys.stderr)
        return 1

    img = load(SRC)
    h, w = img.shape[:2]
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY).astype(np.float32)
    vx = find_grid_lines(gray[int(h * 0.08) : int(h * 0.92)].mean(axis=0), 5)
    hy = find_grid_lines(gray[:, int(w * 0.08) : int(w * 0.92)].mean(axis=1), 5)
    if len(vx) != 5 or len(hy) != 5:
        print("grid detect failed", vx, hy, file=sys.stderr)
        return 1
    print("source", SRC.name, img.shape, "vx", vx, "hy", hy)

    OUT.mkdir(parents=True, exist_ok=True)

    # All eras: extend real photo faces from the user's material_ref (digits wiped)
    # wood←16 walnut, stone←64 granite, metal←512 steel, diamond←2048 crystal
    # Mix tray wood into wood era for darker atmosphere bed
    specs = [
        ("wood", 0, 3, 0.48, 11),     # 16 黑胡桃
        ("stone", 1, 1, 0.4, 22),     # 64
        ("metal", 2, 0, 0.36, 33),    # 512
        ("diamond", 2, 2, 0.32, 44),  # 2048
    ]
    for name, r, c, d, seed in specs:
        cell = crop_cell(img, vx, hy, r, c, inset=0.1)
        face = corner_fill(cell)
        tile_path = ROOT / "public" / "textures" / "tiles" / f"{VALUES[r * 4 + c]}.png"
        if tile_path.is_file():
            face = corner_fill(load(tile_path))
        if name == "wood":
            tray = wood_frame_patch(img, vx, hy)
            tray_r = cv2.resize(tray, (face.shape[1], face.shape[0]), interpolation=cv2.INTER_AREA)
            face = cv2.addWeighted(face, 0.7, tray_r, 0.3, 0)
        save(OUT / f"{name}.png", extend_photo(face, SIZE, darken=d, seed=seed))
        print("bg", name, "from", VALUES[r * 4 + c], face.shape)

    print("done", OUT)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
