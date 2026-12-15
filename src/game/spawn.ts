import { CELL_COUNT, COLS, ROWS } from './config'
import { createTile, type Tile } from './tiles'

/**
 * Hard mode junk band width (below the peak).
 * max=1024 → ceil=256 → 256,128,64,32 — never 512/1024 feed fuel.
 */
const SPAWN_WINDOW = 4

/** Among hardest candidates, keep this fraction then roll. */
const HARD_TOP_FRACTION = 0.1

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
 * Spawn values that clog without feeding the king stack.
 * - Early (≤8): only 2/4 — peak must be merged, never gifted
 * - Later: band from max/4 downward — never max or max/2
 *
 * Example max=1024 → 256,128,64,32
 */
export function spawnWindow(maxOnBoard: number): number[] {
  const peak = Math.max(2, maxOnBoard)

  if (peak <= 2) return [2]
  if (peak <= 4) return [2, 4]
  // Must merge to create 8+; do not spawn the current peak
  if (peak <= 8) return [2, 4]

  const ceil = peak / 4
  const values: number[] = []
  for (let s = 0; s < SPAWN_WINDOW; s++) {
    const v = ceil / 2 ** s
    if (v >= 2 && Number.isInteger(v)) values.push(v)
  }
  return values.length ? values : [2]
}

/**
 * Higher = worse for the player.
 * Goal: jam high columns with unmergeable junk; never hand free doubles into the peak.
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

  // Board / column pressure
  score += height * 5
  score += fill * 32
  if (empties <= 10) score += (11 - empties) * 5
  if (empties <= 5) score += 22

  // Prefer dumping junk under the king / near-king columns
  if (colTop >= maxOnBoard) score += 16
  else if (colTop >= maxOnBoard / 2) score += 10

  // Strongly forbid helpful merges into high tiles
  if (above) {
    if (above === value) {
      score -= above >= maxOnBoard / 2 ? 80 : 36
    } else if (above === value * 2 || value === above * 2) {
      // Near-ladder tease under a high stack is still too helpful
      score -= above >= maxOnBoard / 4 ? 24 : 8
    } else {
      score += 20 + Math.min(14, Math.abs(Math.log2(above) - tier))
    }
  } else if (value * 4 < maxOnBoard) {
    // Empty shaft + small junk = slow grind
    score += 8
  }

  // Horizontal: avoid completing easy pairs next to equals
  const row = Math.floor(index / COLS)
  for (const d of [-1, 1]) {
    const nc = col + d
    if (nc < 0 || nc >= COLS) continue
    const nv = board[row * COLS + nc]
    if (!nv) {
      // Slightly prefer isolating junk away from empty merge lanes when crowded
      if (fill > 0.4) score += 2
      continue
    }
    if (nv === value) score -= nv >= maxOnBoard / 4 ? 28 : 12
    else score += 6
  }

  // Prefer mid/low junk over the top of the allowed band when peak is high
  // (top of band is max/4 — still somewhat useful; bias smaller)
  const bandPos = peakTier - tier
  if (maxOnBoard >= 32) {
    score += Math.min(10, bandPos * 2.5)
    if (value >= maxOnBoard / 4) score -= 6
  }

  // Late game: punish anything that could ladder toward the peak in ≤2 merges
  if (maxOnBoard >= 128 && value >= maxOnBoard / 4) score -= 10
  if (maxOnBoard >= 512 && value >= maxOnBoard / 8) score -= 4

  score += Math.random() * 1.5
  return score
}

export function rollSpawnValue(maxOnBoard: number): number {
  const values = spawnWindow(maxOnBoard)
  // Bias toward smaller junk inside the band
  const weights = values.map((_, i) => 0.55 + i * 0.9)
  const total = weights.reduce((s, w) => s + w, 0)
  let r = Math.random() * total
  for (let i = 0; i < values.length; i++) {
    r -= weights[i]
    if (r <= 0) return values[i]
  }
  return values[values.length - 1]
}

/** Bottom spawn — adversarial junk, never gifts the current peak. */
export function spawnTile(
  board: number[],
): { board: number[]; index: number; value: number } | null {
  const empties = emptyCells(board)
  if (empties.length === 0) return null

  const pool = bottomFirstEmpties(empties)
  const max = boardMax(board)
  const values = spawnWindow(max)

  type Cand = { index: number; value: number; score: number }
  const cands: Cand[] = []
  for (const index of pool) {
    for (const value of values) {
      cands.push({
        index,
        value,
        score: hardshipScore(board, index, value, max),
      })
    }
  }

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
