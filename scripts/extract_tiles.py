#!/usr/bin/env python3
# /// script
# requires-python = ">=3.10"
# dependencies = [
#   "opencv-python-headless>=4.8",
#   "numpy>=1.26",
#   "pillow>=10.0",
# ]
# ///
"""Crop 12 tile faces from a 4x3 reference sheet into 512x512 PNGs.

Usage:
  uv run scripts/extract_tiles.py [tiles.jpg] [-o out_dir]

Expects a sheet with 4 columns × 3 rows, values in reading order:
  2, 4, 8, 16 / 32, 64, 128, 256 / 512, 1024, 2048, 4096
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

VALUES = [2, 4, 8, 16, 32, 64, 128, 256, 512, 1024, 2048, 4096]
COLS = 4
ROWS = 3
OUT_SIZE = 512


def parse_args() -> argparse.Namespace:
    root = Path(__file__).resolve().parents[1]
    p = argparse.ArgumentParser(description="Extract 4x3 2048 tile sheet into PNGs")
    p.add_argument(
        "image",
        nargs="?",
        default=str(root / "tiles.jpg"),
        help="Path to the reference sheet (default: ./tiles.jpg)",
    )
    p.add_argument(
        "-o",
        "--out",
        default=str(root / "assets" / "tiles"),
        help="Output directory (default: ./assets/tiles)",
    )
    p.add_argument(
        "--pad",
        type=float,
        default=0.04,
        help="Extra padding around each detected box as a fraction of box size",
    )
    p.add_argument(
        "--preview",
        action="store_true",
        help="Also write _debug_boxes.png showing detected regions",
    )
    return p.parse_args()


def content_mask(bgr: np.ndarray) -> np.ndarray:
    """Foreground mask for colored tiles on a mostly flat background."""
    hsv = cv2.cvtColor(bgr, cv2.COLOR_BGR2HSV)
    lab = cv2.cvtColor(bgr, cv2.COLOR_BGR2LAB)
    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)

    # Drop near-white / near-black / low-saturation backdrop
    sat = hsv[:, :, 1]
    val = hsv[:, :, 2]
    a = lab[:, :, 1].astype(np.int16)
    b = lab[:, :, 2].astype(np.int16)
    chroma = np.abs(a - 128) + np.abs(b - 128)

    colorful = (sat > 28) & (val > 35) & (val < 250)
    structured = chroma > 12
    edges = cv2.Canny(gray, 40, 120)
    edges = cv2.dilate(edges, np.ones((3, 3), np.uint8), iterations=1)

    mask = (colorful | structured | (edges > 0)).astype(np.uint8) * 255
    kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (5, 5))
    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, kernel, iterations=2)
    mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, kernel, iterations=1)
    return mask


def boxes_from_contours(mask: np.ndarray, min_area: float) -> list[tuple[int, int, int, int]]:
    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    boxes: list[tuple[int, int, int, int]] = []
    for c in contours:
        x, y, w, h = cv2.boundingRect(c)
        area = w * h
        if area < min_area:
            continue
        ar = w / max(h, 1)
        if ar < 0.55 or ar > 1.8:
            continue
        boxes.append((x, y, w, h))
    return boxes


def sort_grid(boxes: list[tuple[int, int, int, int]], cols: int, rows: int) -> list[tuple[int, int, int, int]]:
    if len(boxes) != cols * rows:
        raise ValueError(f"expected {cols * rows} boxes, got {len(boxes)}")
    ys = np.array([y + h / 2 for _, y, _, h in boxes], dtype=np.float64)
    # Cluster into rows by y centers
    order = np.argsort(ys)
    sorted_boxes = [boxes[i] for i in order]
    row_groups: list[list[tuple[int, int, int, int]]] = []
    for r in range(rows):
        group = sorted_boxes[r * cols : (r + 1) * cols]
        group.sort(key=lambda b: b[0] + b[2] / 2)
        row_groups.append(group)
    return [b for group in row_groups for b in group]


def tighten_box(
    mask: np.ndarray, box: tuple[int, int, int, int], pad_frac: float
) -> tuple[int, int, int, int]:
    x, y, w, h = box
    roi = mask[y : y + h, x : x + w]
    ys, xs = np.where(roi > 0)
    if len(xs) == 0:
        return box
    x0, x1 = int(xs.min()), int(xs.max())
    y0, y1 = int(ys.min()), int(ys.max())
    bw, bh = x1 - x0 + 1, y1 - y0 + 1
    pad = int(round(max(bw, bh) * pad_frac))
    nx = max(0, x + x0 - pad)
    ny = max(0, y + y0 - pad)
    nx2 = min(mask.shape[1], x + x1 + 1 + pad)
    ny2 = min(mask.shape[0], y + y1 + 1 + pad)
    return nx, ny, nx2 - nx, ny2 - ny


def make_square(box: tuple[int, int, int, int], W: int, H: int) -> tuple[int, int, int, int]:
    x, y, w, h = box
    side = max(w, h)
    cx, cy = x + w / 2, y + h / 2
    nx = int(round(cx - side / 2))
    ny = int(round(cy - side / 2))
    nx = max(0, min(nx, W - side))
    ny = max(0, min(ny, H - side))
    # If image itself is smaller than side, clamp
    side = min(side, W - nx, H - ny)
    return nx, ny, side, side


def grid_boxes(mask: np.ndarray, cols: int, rows: int, pad_frac: float) -> list[tuple[int, int, int, int]]:
    ys, xs = np.where(mask > 0)
    if len(xs) == 0:
        raise RuntimeError("no foreground detected — check the image / background contrast")
    x0, x1 = int(xs.min()), int(xs.max())
    y0, y1 = int(ys.min()), int(ys.max())
    # Slight inset so we stay inside tile area
    inset = 2
    x0 += inset
    y0 += inset
    x1 -= inset
    y1 -= inset
    cell_w = (x1 - x0 + 1) / cols
    cell_h = (y1 - y0 + 1) / rows
    boxes: list[tuple[int, int, int, int]] = []
    for r in range(rows):
        for c in range(cols):
            cx0 = int(round(x0 + c * cell_w))
            cy0 = int(round(y0 + r * cell_h))
            cw = int(round(cell_w))
            ch = int(round(cell_h))
            box = tighten_box(mask, (cx0, cy0, cw, ch), pad_frac)
            boxes.append(box)
    return boxes


def detect_boxes(bgr: np.ndarray, pad_frac: float) -> list[tuple[int, int, int, int]]:
    H, W = bgr.shape[:2]
    mask = content_mask(bgr)
    min_area = (W * H) / (COLS * ROWS * 8)
    raw = boxes_from_contours(mask, min_area=min_area)

    if len(raw) >= COLS * ROWS:
        # Keep the largest N square-ish regions
        raw = sorted(raw, key=lambda b: b[2] * b[3], reverse=True)[: COLS * ROWS]
        try:
            ordered = sort_grid(raw, COLS, ROWS)
            return [make_square(tighten_box(mask, b, pad_frac), W, H) for b in ordered]
        except ValueError:
            pass

    # Fallback: divide the content bbox into a regular 4×3 grid, then tighten
    ordered = grid_boxes(mask, COLS, ROWS, pad_frac)
    return [make_square(b, W, H) for b in ordered]


def crop_to_png(bgr: np.ndarray, box: tuple[int, int, int, int], size: int) -> Image.Image:
    x, y, w, h = box
    crop = bgr[y : y + h, x : x + w]
    if crop.size == 0:
        raise RuntimeError(f"empty crop at {box}")
    rgb = cv2.cvtColor(crop, cv2.COLOR_BGR2RGB)
    img = Image.fromarray(rgb)
    # High-quality square resize; keep alpha-less PNG
    img = img.resize((size, size), Image.Resampling.LANCZOS)
    return img


def main() -> int:
    args = parse_args()
    src = Path(args.image)
    out_dir = Path(args.out)
    if not src.is_file():
        print(f"找不到参考图: {src}", file=sys.stderr)
        print("请把 tiles.jpg 放到项目根目录，或传入路径：", file=sys.stderr)
        print(f'  uv run scripts/extract_tiles.py "路径\\tiles.jpg"', file=sys.stderr)
        return 1

    data = np.fromfile(str(src), dtype=np.uint8)
    bgr = cv2.imdecode(data, cv2.IMREAD_COLOR)
    if bgr is None:
        print(f"无法读取图片: {src}", file=sys.stderr)
        return 1

    boxes = detect_boxes(bgr, pad_frac=args.pad)
    if len(boxes) != len(VALUES):
        print(f"检测到 {len(boxes)} 个区域，期望 {len(VALUES)}", file=sys.stderr)
        return 1

    out_dir.mkdir(parents=True, exist_ok=True)

    if args.preview:
        preview = bgr.copy()
        for i, (x, y, w, h) in enumerate(boxes):
            cv2.rectangle(preview, (x, y), (x + w, y + h), (0, 255, 0), 2)
            cv2.putText(
                preview,
                str(VALUES[i]),
                (x + 4, y + 24),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.7,
                (0, 255, 0),
                2,
                cv2.LINE_AA,
            )
        dbg = out_dir / "_debug_boxes.png"
        cv2.imencode(".png", preview)[1].tofile(str(dbg))
        print(f"debug: {dbg}")

    for value, box in zip(VALUES, boxes):
        img = crop_to_png(bgr, box, OUT_SIZE)
        dest = out_dir / f"{value}.png"
        img.save(dest, format="PNG", optimize=True)
        print(f"saved {dest.name}  box={box}")

    print(f"done → {out_dir.resolve()}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
