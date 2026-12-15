import { CELL_COUNT, COLS, ROWS } from './config'
import { createTile, type Tile } from './tiles'

/**
 * Hard mode junk band width (below the peak).
 * max=1024 → ceil=128 → 128,64,32,16 — never 256+/512/1024 feed fuel.
 */
const SPAWN_WINDOW = 4

/** Among hardest candidates, keep this fraction then roll. */
const HARD_TOP_FRACTION = 0.05

export function emptyCells(board: number[]): number[] {
  const cells: number[] = []
  for (let i = 0; i < board.length; i++) {
    if (board[i] === 0) cells.push(i)
  }
  return cells
}

function bottomFirstEmpties(empties: number[]): number[] {
  for (let row = ROWS - 1; row >= 0; row--) {
    const rowEmpties = empties.filter((i) => Math.floor(i / COLS) === row)
    if (rowEmpties.length) return rowEmpties
  }
  return empties
}

function boardMax(board: number[]): number {
  let m = 0
  for (const v of board) if (v > m) m = v
  return m
}

function boardFill(board: number[]): number {
  let n = 0
  for (const v of board) if (v) n += 1
  return n
}

function columnHeight(board: number[], col: number): number {
  let h = 0
  for (let row = 0; row < ROWS; row++) {
    if (board[row * COLS + col]) h += 1
  }
  return h
}

function columnPeak(board: number[], col: number): number {
  let peak = 0
  for (let row = 0; row < ROWS; row++) {
    const v = board[row * COLS + col]
    if (v > peak) peak = v
  }
  return peak
}

/** Nearest occupied cell above `index` in the same column. */
function tileAbove(board: number[], index: number): number {
  const col = index % COLS
  const row = Math.floor(index / COLS)
  for (let r = row - 1; r >= 0; r--) {
    const v = board[r * COLS + col]
    if (v) return v
  }
  return 0
}

/**
 * After the next up-pack, a bottom spawn settles at this row
 * (column stacks from the top with no gaps).
 */
function landRowAfterUp(board: number[], col: number): number {
  return Math.min(ROWS - 1, columnHeight(board, col))
}

/**
 * True if this spawn would fuse for free on the next up
 * (same number above, or same number beside the landing cell).
 */
export function isEasyFuseSpawn(
  board: number[],
  index: number,
  value: number,
): boolean {
  const col = index % COLS
  const above = tileAbove(board, index)
  if (above === value) return true

  const landRow = landRowAfterUp(board, col)
  for (const d of [-1, 1]) {
    const nc = col + d
    if (nc < 0 || nc >= COLS) continue
    // Beside landing cell after pack
    if (board[landRow * COLS + nc] === value) return true
    // Beside current spawn row (before pack, still a free side merge)
    const spawnRow = Math.floor(index / COLS)
    if (board[spawnRow * COLS + nc] === value) return true
    // Beside the tile we will sit under (sideways absorb into that stack)
    if (landRow > 0 && board[(landRow - 1) * COLS + nc] === value) return true
  }

  return false
}

/**
 * Spawn values that clog without feeding the king stack.
 * - Early (≤8): only 2/4 — peak must be merged, never gifted
 * - Peak ≥32: band from max/8 downward — never max, max/2, or max/4
 *
 * Example max=1024 → 128,64,32,16
 */
export function spawnWindow(maxOnBoard: number): number[] {
  const peak = Math.max(2, maxOnBoard)

  if (peak <= 2) return [2]
  if (peak <= 4) return [2, 4]
  // Must merge to create 8+; do not spawn the current peak
  if (peak <= 8) return [2, 4]
  // Mid: still conservative — no half-peak gifts
  if (peak <= 16) return [2, 4]

  const ceil = peak / 8
  const values: number[] = []
  for (let s = 0; s < SPAWN_WINDOW; s++) {
    const v = ceil / 2 ** s
    if (v >= 2 && Number.isInteger(v)) values.push(v)
  }
  return values.length ? values : [2]
}

/**
 * Higher = worse for the player.
 * Goal: unmergeable junk under high stacks; never gift easy fuses.
 */
function hardshipScore(
  board: number[],
  index: number,
  value: number,
  maxOnBoard: number,
): number {
  const col = index % COLS
  const empties = emptyCells(board).length
  const fill = boardFill(board) / CELL_COUNT
  const height = columnHeight(board, col)
  const above = tileAbove(board, index)
  const colTop = columnPeak(board, col)
  const tier = Math.log2(Math.max(2, value))
  const peakTier = Math.log2(Math.max(2, maxOnBoard))

  let score = 0

  // Hard reject path should already filter these; keep as extreme penalty
  if (isEasyFuseSpawn(board, index, value)) score -= 200

  // Board / column pressure
  score += height * 6
  score += fill * 36
  if (empties <= 10) score += (11 - empties) * 6
  if (empties <= 5) score += 26

  // Prefer dumping junk under the king / near-king columns
  if (colTop >= maxOnBoard) score += 22
  else if (colTop >= maxOnBoard / 2) score += 14

  if (above) {
    const gap = Math.abs(Math.log2(above) - tier)
    // Bigger mismatch = worse for the player (can't fuse, clogs the shaft)
    score += 18 + Math.min(20, gap * 8)
    // Near-ladder values under a high tile are still somewhat useful later
    if (above === value * 2 || value === above * 2) score -= 18
    if (above === value * 4 || value === above * 4) score -= 8
  } else if (value * 8 < maxOnBoard) {
    score += 10
  }

  // Horizontal mismatch at landing / spawn row
  const landRow = landRowAfterUp(board, col)
  const spawnRow = Math.floor(index / COLS)
  for (const d of [-1, 1]) {
    const nc = col + d
    if (nc < 0 || nc >= COLS) continue
    for (const r of [landRow, spawnRow]) {
      const nv = board[r * COLS + nc]
      if (!nv) {
        if (fill > 0.4) score += 2
        continue
      }
      if (nv === value) score -= 40
      else score += 6 + Math.min(10, Math.abs(Math.log2(nv) - tier))
    }
  }

  // Prefer smaller junk inside the allowed band
  const bandPos = peakTier - tier
  if (maxOnBoard >= 32) {
    score += Math.min(14, bandPos * 3)
    if (value >= maxOnBoard / 8) score -= 10
  }

  if (maxOnBoard >= 128 && value >= maxOnBoard / 8) score -= 14
  if (maxOnBoard >= 512 && value >= maxOnBoard / 16) score -= 8

  score += Math.random() * 1.2
  return score
}

export function rollSpawnValue(maxOnBoard: number): number {
  const values = spawnWindow(maxOnBoard)
  const weights = values.map((_, i) => 0.35 + i * 1.35)
  const total = weights.reduce((s, w) => s + w, 0)
  let r = Math.random() * total
  for (let i = 0; i < values.length; i++) {
    r -= weights[i]
    if (r <= 0) return values[i]
  }
  return values[values.length - 1]
}

/** Bottom spawn — adversarial junk that avoids easy fuses with the stack above. */
export function spawnTile(
  board: number[],
): { board: number[]; index: number; value: number } | null {
  const empties = emptyCells(board)
  if (empties.length === 0) return null

  const pool = bottomFirstEmpties(empties)
  const max = boardMax(board)
  const values = spawnWindow(max)

  type Cand = { index: number; value: number; score: number }
  const all: Cand[] = []
  for (const index of pool) {
    for (const value of values) {
      all.push({
        index,
        value,
        score: hardshipScore(board, index, value, max),
      })
    }
  }

  // Prefer spawns that cannot free-fuse after the next up
  const hard = all.filter((c) => !isEasyFuseSpawn(board, c.index, c.value))
  const cands = hard.length ? hard : all
  if (!cands.length) return null

  cands.sort((a, b) => b.score - a.score)
  const topN = Math.max(1, Math.ceil(cands.length * HARD_TOP_FRACTION))
  const pickFrom = boardFill(board) / CELL_COUNT > 0.45 ? Math.min(2, topN) : topN
  const pick = cands[Math.floor(Math.random() * pickFrom)]

  const next = board.slice()
  next[pick.index] = pick.value
  return { board: next, index: pick.index, value: pick.value }
}

/** Always start from 2 — no free 4 opener. */
export function spawnInitialTiles(): Tile[] {
  const board = Array(CELL_COUNT).fill(0)
  const empties = emptyCells(board)
  const pool = bottomFirstEmpties(empties)
  const index = pool[Math.floor(Math.random() * pool.length)]
  return [createTile(2, index)]
}
