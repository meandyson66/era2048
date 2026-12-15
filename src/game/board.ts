import { COLS, ROWS, WIN_VALUE } from './config'
import { spawnTile as spawnValue } from './spawn'
import {
  boardFromTiles,
  cloneTiles,
  createTile,
  type Tile,
  type TileMotion,
} from './tiles'

export type Direction = 'up' | 'down' | 'left' | 'right'

export interface GameSnapshot {
  tiles: Tile[]
  /** Only this bottom tile can slide left/right */
  activeId: number | null
  score: number
  won: boolean
  over: boolean
  continued: boolean
}

export interface MoveResult {
  tiles: Tile[]
  board: number[]
  scoreGain: number
  moved: boolean
  motions: TileMotion[]
  spawnedIndex: number | null
  spawnedId: number | null
  mergedAt: number[]
  won: boolean
  over: boolean
}

export interface ActiveShiftResult {
  tiles: Tile[]
  from: number
  to: number
  moved: boolean
}

export interface AutoMergeEvent {
  keepId: number
  /** One tile for pair merge, two for triple merge */
  removeIds: number[]
  keepFrom: number
  removeFroms: number[]
  to: number
  oldValue: number
  newValue: number
}

function index(row: number, col: number): number {
  return row * COLS + col
}

function cellAt(tiles: Tile[], i: number): Tile | null {
  return tiles.find((t) => t.index === i) ?? null
}

function lineIndices(dir: Direction, line: number): number[] {
  const cells: number[] = []
  const len = dir === 'left' || dir === 'right' ? COLS : ROWS
  for (let j = 0; j < len; j++) {
    switch (dir) {
      case 'left':
        cells.push(index(line, j))
        break
      case 'right':
        cells.push(index(line, COLS - 1 - j))
        break
      case 'up':
        cells.push(index(j, line))
        break
      case 'down':
        cells.push(index(ROWS - 1 - j, line))
        break
    }
  }
  return cells
}

interface LineSlide {
  tiles: Tile[]
  motions: TileMotion[]
  gain: number
  changed: boolean
  mergedAt: number[]
}

function slideLineTiles(
  tiles: Tile[],
  dir: Direction,
  line: number,
  options: { merge?: boolean } = {},
): LineSlide {
  const allowMerge = options.merge !== false
  const cells = lineIndices(dir, line)
  const present = cells
    .map((idx, col) => {
      const tile = cellAt(tiles, idx)
      return tile ? { tile, fromCol: col, fromIndex: idx } : null
    })
    .filter((x): x is { tile: Tile; fromCol: number; fromIndex: number } => x !== null)

  const resultTiles: Tile[] = []
  const motions: TileMotion[] = []
  const mergedAt: number[] = []
  let gain = 0
  let writeCol = 0
  let i = 0
  let changed = false

  while (i < present.length) {
    const a = present[i]
    const b = present[i + 1]
    const toIndex = cells[writeCol]

    if (allowMerge && b && a.tile.value === b.tile.value) {
      const mergedValue = a.tile.value * 2
      const survivor = createTile(mergedValue, toIndex)
      resultTiles.push(survivor)
      mergedAt.push(toIndex)
      gain += mergedValue

      motions.push({
        id: a.tile.id,
        value: a.tile.value,
        from: a.fromIndex,
        to: toIndex,
        merged: false,
        absorbed: true,
        spawn: false,
      })
      motions.push({
        id: b.tile.id,
        value: b.tile.value,
        from: b.fromIndex,
        to: toIndex,
        merged: false,
        absorbed: true,
        spawn: false,
      })
      motions.push({
        id: survivor.id,
        value: mergedValue,
        from: toIndex,
        to: toIndex,
        merged: true,
        absorbed: false,
        spawn: false,
      })

      if (a.fromIndex !== toIndex || b.fromIndex !== toIndex) changed = true
      i += 2
      writeCol += 1
    } else {
      const moved: Tile = { ...a.tile, index: toIndex }
      resultTiles.push(moved)
      motions.push({
        id: a.tile.id,
        value: a.tile.value,
        from: a.fromIndex,
        to: toIndex,
        merged: false,
        absorbed: false,
        spawn: false,
      })
      if (a.fromIndex !== toIndex) changed = true
      i += 1
      writeCol += 1
    }
  }

  return { tiles: resultTiles, motions, gain, changed, mergedAt }
}

export function canMove(board: number[]): boolean {
  if (board.some((v) => v === 0)) return true
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const v = board[index(r, c)]
      if (c + 1 < COLS && board[index(r, c + 1)] === v) return true
      if (r + 1 < ROWS && board[index(r + 1, c)] === v) return true
    }
  }
  return false
}

export function hasWon(board: number[]): boolean {
  return board.some((v) => v >= WIN_VALUE)
}

/** Move the active tile exactly one cell left/right on the bottom row. */
function bottomOccupiedCols(tiles: Tile[], activeId: number): Set<number> {
  const bottom = ROWS - 1
  const occupied = new Set<number>()
  for (const t of tiles) {
    if (t.id === activeId) continue
    if (Math.floor(t.index / COLS) !== bottom) continue
    occupied.add(t.index % COLS)
  }
  return occupied
}

/** Contiguous free columns the active bottom tile can slide across. */
export function activeFreeColRange(
  tiles: Tile[],
  activeId: number,
): { origin: number; min: number; max: number } | null {
  const active = tiles.find((t) => t.id === activeId)
  if (!active) return null
  const origin = active.index % COLS
  const occupied = bottomOccupiedCols(tiles, activeId)
  let min = origin
  while (min > 0 && !occupied.has(min - 1)) min -= 1
  let max = origin
  while (max < COLS - 1 && !occupied.has(max + 1)) max += 1
  return { origin, min, max }
}

export function moveActiveToCol(
  tiles: Tile[],
  activeId: number,
  targetCol: number,
): ActiveShiftResult {
  const active = tiles.find((t) => t.id === activeId)
  if (!active) {
    return { tiles, from: 0, to: 0, moved: false }
  }

  const range = activeFreeColRange(tiles, activeId)
  if (!range) {
    return { tiles, from: active.index, to: active.index, moved: false }
  }

  const col = Math.max(range.min, Math.min(range.max, Math.round(targetCol)))
  const bottom = ROWS - 1
  const to = bottom * COLS + col
  if (to === active.index) {
    return { tiles, from: active.index, to, moved: false }
  }

  const nextTiles = tiles.map((t) =>
    t.id === activeId ? { ...t, index: to } : t,
  )
  return { tiles: nextTiles, from: active.index, to, moved: true }
}

export function moveActiveHorizontal(
  tiles: Tile[],
  activeId: number,
  dir: 'left' | 'right',
): ActiveShiftResult {
  const active = tiles.find((t) => t.id === activeId)
  if (!active) {
    return { tiles, from: 0, to: 0, moved: false }
  }
  const col = active.index % COLS
  return moveActiveToCol(tiles, activeId, col + (dir === 'left' ? -1 : 1))
}

export function moveTiles(
  tiles: Tile[],
  dir: Direction,
  options: {
    alreadyWon: boolean
    continued: boolean
    /** When false, pack/slide only — caller spawns after settle/fuse. */
    spawn?: boolean
  } = {
    alreadyWon: false,
    continued: false,
  },
): MoveResult {
  const kept: Tile[] = []
  const motions: TileMotion[] = []
  const mergedAt: number[] = []
  let scoreGain = 0
  let changed = false
  // Up: pack only — equal tiles stop adjacent, then fuse after a settle pause
  const allowMerge = dir !== 'up'
  const doSpawn = options.spawn !== false

  const lineCount = dir === 'left' || dir === 'right' ? ROWS : COLS
  for (let line = 0; line < lineCount; line++) {
    const result = slideLineTiles(tiles, dir, line, { merge: allowMerge })
    scoreGain += result.gain
    changed = changed || result.changed
    mergedAt.push(...result.mergedAt)
    motions.push(...result.motions)
    kept.push(...result.tiles)
  }

  const packedTiles = changed ? kept : tiles
  const pendingFuse =
    dir === 'up' && findAdjacentAutoMerges(packedTiles, null).length > 0

  if (!changed && !pendingFuse) {
    const board = boardFromTiles(tiles)
    return {
      tiles,
      board,
      scoreGain: 0,
      moved: false,
      motions: [],
      spawnedIndex: null,
      spawnedId: null,
      mergedAt: [],
      won: options.alreadyWon || hasWon(board),
      over: !canMove(board),
    }
  }

  let nextTiles = [...packedTiles]
  let board = boardFromTiles(nextTiles)
  let spawnedIndex: number | null = null
  let spawnedId: number | null = null

  if (doSpawn) {
    const spawned = spawnValue(board)
    if (spawned) {
      board = spawned.board
      spawnedIndex = spawned.index
      const baby = createTile(spawned.value, spawned.index)
      spawnedId = baby.id
      nextTiles = [...nextTiles, baby]
      motions.push({
        id: baby.id,
        value: baby.value,
        from: baby.index,
        to: baby.index,
        merged: false,
        absorbed: false,
        spawn: true,
      })
    }
  }

  const justWon = !options.alreadyWon && hasWon(board)
  const won = options.alreadyWon || justWon
  const blocked = !canMove(board)

  return {
    tiles: nextTiles,
    board,
    scoreGain,
    moved: true,
    motions,
    spawnedIndex,
    spawnedId,
    mergedAt,
    won,
    over: blocked && (won ? options.continued || !justWon : true),
  }
}

export function cloneSnapshot(s: GameSnapshot): GameSnapshot {
  return {
    tiles: cloneTiles(s.tiles),
    activeId: s.activeId,
    score: s.score,
    won: s.won,
    over: s.over,
    continued: s.continued,
  }
}

/**
 * Find adjacent equal tiles and merge them.
 * - Rising tiles (preferKeepIds) absorb every orthogonal same-value neighbor
 *   into their own cell (e.g. left+middle+right with middle rose → fuse at middle → 8)
 * - Remaining line pairs/triples: vertical keeps top; horizontal prefers rose
 * - Result doubles once per absorbed tile (2+2→4, three 2s→8)
 * Skips the active bottom tile.
 */
export function findAdjacentAutoMerges(
  tiles: Tile[],
  excludeId: number | null,
  preferKeepIds: ReadonlySet<number> = new Set(),
): AutoMergeEvent[] {
  const at = new Map(tiles.map((t) => [t.index, t]))
  const used = new Set<number>()
  const events: AutoMergeEvent[] = []
  const sorted = [...tiles].sort((a, b) => a.index - b.index)

  const usable = (tile: Tile | undefined): tile is Tile => {
    if (!tile) return false
    if (excludeId != null && tile.id === excludeId) return false
    if (used.has(tile.id)) return false
    return true
  }

  /** Pair → ×2; each extra same tile doubles again (3×2 → 8). */
  const fusedValue = (keep: Tile, removes: Tile[]) =>
    keep.value * 2 ** removes.length

  const commit = (keep: Tile, removes: Tile[]) => {
    if (!removes.length) return
    const newValue = fusedValue(keep, removes)
    events.push({
      keepId: keep.id,
      removeIds: removes.map((r) => r.id),
      keepFrom: keep.index,
      removeFroms: removes.map((r) => r.index),
      to: keep.index,
      oldValue: keep.value,
      newValue,
    })
    used.add(keep.id)
    for (const r of removes) used.add(r.id)
  }

  const neighbors4 = (tile: Tile): Tile[] => {
    const row = Math.floor(tile.index / COLS)
    const col = tile.index % COLS
    const out: Tile[] = []
    const tryAdd = (index: number) => {
      const n = at.get(index)
      if (usable(n) && n.value === tile.value) out.push(n)
    }
    if (row > 0) tryAdd(tile.index - COLS)
    if (row + 1 < ROWS) tryAdd(tile.index + COLS)
    if (col > 0) tryAdd(tile.index - 1)
    if (col + 1 < COLS) tryAdd(tile.index + 1)
    return out
  }

  /** Horizontal: prefer the tile that just went up (fuse stays on its cell). */
  const pickHorizontalKeep = (group: Tile[]): Tile => {
    const preferred = group.filter((t) => preferKeepIds.has(t.id))
    if (preferred.length) {
      let best = preferred[0]
      for (let i = 1; i < preferred.length; i++) {
        if (preferred[i].id > best.id) best = preferred[i]
      }
      return best
    }
    let best = group[0]
    for (let i = 1; i < group.length; i++) {
      if (group[i].index < best.index || group[i].id < best.id) best = group[i]
    }
    return best
  }

  // Rising tiles first: pull same-number neighbors into their landing cell
  const rose = sorted.filter((t) => preferKeepIds.has(t.id))
  for (const keep of rose) {
    if (!usable(keep)) continue
    const around = neighbors4(keep)
    if (around.length) commit(keep, around)
  }

  for (const t of sorted) {
    if (!usable(t)) continue

    const row = Math.floor(t.index / COLS)
    const col = t.index % COLS

    // Prefer triples so three-in-a-row don't stop at a pair
    if (row + 2 < ROWS) {
      const mid = at.get(t.index + COLS)
      const low = at.get(t.index + COLS * 2)
      if (
        usable(mid) &&
        usable(low) &&
        mid.value === t.value &&
        low.value === t.value
      ) {
        commit(t, [mid, low])
        continue
      }
    }

    if (col + 2 < COLS) {
      const mid = at.get(t.index + 1)
      const far = at.get(t.index + 2)
      if (
        usable(mid) &&
        usable(far) &&
        Math.floor(mid.index / COLS) === row &&
        Math.floor(far.index / COLS) === row &&
        mid.value === t.value &&
        far.value === t.value
      ) {
        const group = [t, mid, far]
        const keep = pickHorizontalKeep(group)
        const removes = group.filter((x) => x.id !== keep.id)
        commit(keep, removes)
        continue
      }
    }

    // Pairs
    const below = row + 1 < ROWS ? at.get(t.index + COLS) : undefined
    if (usable(below) && below.value === t.value) {
      commit(t, [below])
      continue
    }

    const right = col + 1 < COLS ? at.get(t.index + 1) : undefined
    if (
      usable(right) &&
      Math.floor(right.index / COLS) === row &&
      right.value === t.value
    ) {
      const keep = pickHorizontalKeep([t, right])
      const gone = keep.id === t.id ? right : t
      commit(keep, [gone])
    }
  }

  return events
}

export function applyAutoMerges(tiles: Tile[], events: AutoMergeEvent[]): Tile[] {
  if (!events.length) return tiles
  const removed = new Set(events.flatMap((e) => e.removeIds))
  const upgrades = new Map(events.map((e) => [e.keepId, e]))
  return tiles
    .filter((t) => !removed.has(t.id))
    .map((t) => {
      const e = upgrades.get(t.id)
      return e ? { ...t, value: e.newValue, index: e.to } : t
    })
}

export interface CompactShift {
  id: number
  from: number
  to: number
}

/**
 * Pack every column toward the top — no vertical gaps.
 * Active bottom tile stays on the bottom row and is not pulled up.
 */
export function compactTilesUp(
  tiles: Tile[],
  excludeId: number | null,
): { tiles: Tile[]; moved: boolean; shifts: CompactShift[] } {
  const shifts: CompactShift[] = []
  const active = excludeId != null ? tiles.find((t) => t.id === excludeId) : undefined
  const others = tiles.filter((t) => excludeId == null || t.id !== excludeId)

  const columns: Tile[][] = Array.from({ length: COLS }, () => [])
  for (const t of others) {
    columns[t.index % COLS].push(t)
  }

  const next: Tile[] = []
  for (let c = 0; c < COLS; c++) {
    const col = columns[c].sort((a, b) => a.index - b.index)
    const maxRow = active && active.index % COLS === c ? ROWS - 2 : ROWS - 1
    col.forEach((t, i) => {
      const row = Math.min(i, Math.max(0, maxRow))
      const to = row * COLS + c
      if (t.index !== to) shifts.push({ id: t.id, from: t.index, to })
      next.push({ ...t, index: to })
    })
  }
  if (active) next.push({ ...active })
  return { tiles: next, moved: shifts.length > 0, shifts }
}
