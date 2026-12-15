import { SIZE, WIN_VALUE } from './config'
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
  return row * SIZE + col
}

function cellAt(tiles: Tile[], i: number): Tile | null {
  return tiles.find((t) => t.index === i) ?? null
}

function lineIndices(dir: Direction, line: number): number[] {
  const cells: number[] = []
  for (let j = 0; j < SIZE; j++) {
    switch (dir) {
      case 'left':
        cells.push(index(line, j))
        break
      case 'right':
        cells.push(index(line, SIZE - 1 - j))
        break
      case 'up':
        cells.push(index(j, line))
        break
      case 'down':
        cells.push(index(SIZE - 1 - j, line))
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

function slideLineTiles(tiles: Tile[], dir: Direction, line: number): LineSlide {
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

    if (b && a.tile.value === b.tile.value) {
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
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      const v = board[index(r, c)]
      if (c + 1 < SIZE && board[index(r, c + 1)] === v) return true
      if (r + 1 < SIZE && board[index(r + 1, c)] === v) return true
    }
  }
  return false
}

export function hasWon(board: number[]): boolean {
  return board.some((v) => v >= WIN_VALUE)
}

/** Move the active tile exactly one cell left/right on the bottom row. */
export function moveActiveHorizontal(
  tiles: Tile[],
  activeId: number,
  dir: 'left' | 'right',
): ActiveShiftResult {
  const active = tiles.find((t) => t.id === activeId)
  if (!active) {
    return { tiles, from: 0, to: 0, moved: false }
  }

  const bottom = SIZE - 1
  const col = active.index % SIZE
  const step = dir === 'left' ? -1 : 1
  const nextCol = col + step
  if (nextCol < 0 || nextCol >= SIZE) {
    return { tiles, from: active.index, to: active.index, moved: false }
  }

  const to = bottom * SIZE + nextCol
  const blocked = tiles.some((t) => t.index === to && t.id !== activeId)
  if (blocked) {
    return { tiles, from: active.index, to: active.index, moved: false }
  }

  const nextTiles = tiles.map((t) =>
    t.id === activeId ? { ...t, index: to } : t,
  )
  return { tiles: nextTiles, from: active.index, to, moved: true }
}

export function moveTiles(
  tiles: Tile[],
  dir: Direction,
  options: { alreadyWon: boolean; continued: boolean } = {
    alreadyWon: false,
    continued: false,
  },
): MoveResult {
  const kept: Tile[] = []
  const motions: TileMotion[] = []
  const mergedAt: number[] = []
  let scoreGain = 0
  let changed = false

  for (let line = 0; line < SIZE; line++) {
    const result = slideLineTiles(tiles, dir, line)
    scoreGain += result.gain
    changed = changed || result.changed
    mergedAt.push(...result.mergedAt)
    motions.push(...result.motions)
    kept.push(...result.tiles)
  }

  if (!changed) {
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

  let nextTiles = kept
  let board = boardFromTiles(nextTiles)
  const spawned = spawnValue(board)
  let spawnedIndex: number | null = null
  let spawnedId: number | null = null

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
 * Find adjacent equal runs and merge them.
 * - Vertical: keep the upper tile
 * - Horizontal: keep the older tile (already on board), so a new 2
 *   placed left of an existing upper-right 2 merges toward the right
 * - 3 in a row/col → value × 4; pair → value × 2
 * Skips the active bottom tile.
 */
export function findAdjacentAutoMerges(
  tiles: Tile[],
  excludeId: number | null,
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

  const commit = (keep: Tile, removes: Tile[], newValue: number) => {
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

  /** Horizontal: keep oldest tile (smaller id = earlier on board) */
  const pickHorizontalKeep = (group: Tile[]): Tile => {
    let best = group[0]
    for (let i = 1; i < group.length; i++) {
      if (group[i].id < best.id) best = group[i]
    }
    return best
  }

  for (const t of sorted) {
    if (!usable(t)) continue

    const row = Math.floor(t.index / SIZE)
    const col = t.index % SIZE

    // Prefer triples so three-in-a-row don't stop at a pair
    if (row + 2 < SIZE) {
      const mid = at.get(t.index + SIZE)
      const low = at.get(t.index + SIZE * 2)
      if (
        usable(mid) &&
        usable(low) &&
        mid.value === t.value &&
        low.value === t.value
      ) {
        // Vertical: always keep the topmost
        commit(t, [mid, low], t.value * 4)
        continue
      }
    }

    if (col + 2 < SIZE) {
      const mid = at.get(t.index + 1)
      const far = at.get(t.index + 2)
      if (
        usable(mid) &&
        usable(far) &&
        Math.floor(mid.index / SIZE) === row &&
        Math.floor(far.index / SIZE) === row &&
        mid.value === t.value &&
        far.value === t.value
      ) {
        const group = [t, mid, far]
        const keep = pickHorizontalKeep(group)
        const removes = group.filter((x) => x.id !== keep.id)
        commit(keep, removes, t.value * 4)
        continue
      }
    }

    // Pairs
    const below = row + 1 < SIZE ? at.get(t.index + SIZE) : undefined
    if (usable(below) && below.value === t.value) {
      commit(t, [below], t.value * 2)
      continue
    }

    const right = col + 1 < SIZE ? at.get(t.index + 1) : undefined
    if (
      usable(right) &&
      Math.floor(right.index / SIZE) === row &&
      right.value === t.value
    ) {
      const keep = pickHorizontalKeep([t, right])
      const gone = keep.id === t.id ? right : t
      commit(keep, [gone], t.value * 2)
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
