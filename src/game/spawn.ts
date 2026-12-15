import { CELL_COUNT, COLS, ROWS } from './config'
import { createTile, type Tile } from './tiles'

/** Among hardest position candidates, keep this fraction then roll. */
const HARD_TOP_FRACTION = 0.08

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

function countValue(board: number[], value: number): number {
  let n = 0
  for (const v of board) if (v === value) n += 1
  return n
}

/** Lowest positive tile currently on the board. */
function boardMinValue(board: number[]): number | null {
  let m = Infinity
  for (const v of board) {
    if (v > 0 && v < m) m = v
  }
  return Number.isFinite(m) ? m : null
}

/** Board already has this value → a new one can eventually fuse with it. */
export function hasFuseOpportunity(board: number[], value: number): boolean {
  return countValue(board, value) >= 1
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
    if (board[landRow * COLS + nc] === value) return true
    const spawnRow = Math.floor(index / COLS)
    if (board[spawnRow * COLS + nc] === value) return true
    if (landRow > 0 && board[(landRow - 1) * COLS + nc] === value) return true
  }

  return false
}

/**
 * Upper bound of the spawn band (never gifts the peak or half-peak).
 * Mid-game uses max/4 so the pool is not stuck on {2,4}; late uses max/8.
 */
function spawnCeil(peak: number): number {
  if (peak <= 4) return 2
  if (peak <= 16) return 4
  if (peak <= 64) return peak / 4 // 32→8, 64→16
  return peak / 8 // 128→16 … 512→64 … 1024→128
}

/**
 * Lower bound rises with the peak so late game is not flooded with 2/4.
 * Example peak=512 → floor 16 (band 64,32,16); peak=1024 → floor 32.
 */
function spawnFloor(peak: number): number {
  if (peak <= 32) return 2
  if (peak <= 128) return 4
  if (peak <= 256) return 8
  if (peak <= 512) return 16
  if (peak <= 1024) return 32
  if (peak <= 2048) return 64
  return Math.max(2, peak / 32)
}

/**
 * Spawn band: every power of two from spawnFloor … spawnCeil.
 * Example max=32 → 8,4,2; max=512 → 64,32,16; max=1024 → 128,64,32
 */
export function spawnWindow(maxOnBoard: number): number[] {
  const peak = Math.max(2, maxOnBoard)
  const ceil = spawnCeil(peak)
  const floor = Math.min(spawnFloor(peak), ceil)
  const values: number[] = []
  for (let v = ceil; v >= floor; v /= 2) {
    if (Number.isInteger(v) && v >= 2) values.push(v)
  }
  return values.length ? values : [floor]
}

/** Prefer a wider early pool once the board has a few tiles (avoid pure-2 softlock). */
export function spawnValuesForBoard(board: number[], maxOnBoard: number): number[] {
  const peak = Math.max(2, boardMax(board), maxOnBoard)
  let values = spawnWindow(peak)
  // Softlock break: if peak is still 2 but board already has several 2s, allow 4
  if (peak <= 2 && (boardFill(board) >= 2 || countValue(board, 2) >= 2)) {
    values = [2, 4]
  }
  return values
}

/**
 * Position score only. Higher = more adversarial placement.
 */
function positionScore(
  board: number[],
  index: number,
  value: number,
  maxOnBoard: number,
  rescue: boolean,
): number {
  const col = index % COLS
  const empties = emptyCells(board).length
  const fill = boardFill(board) / CELL_COUNT
  const height = columnHeight(board, col)
  const above = tileAbove(board, index)
  const colTop = columnPeak(board, col)
  const tier = Math.log2(Math.max(2, value))

  let score = 0
  const easy = isEasyFuseSpawn(board, index, value)

  if (rescue) {
    if (easy) score += 100
    else score -= 40
  } else if (easy) {
    score -= 200
  }

  score += height * 5
  score += fill * 28
  if (empties <= 10) score += (11 - empties) * 5
  if (empties <= 5) score += 20

  if (!rescue) {
    if (colTop >= maxOnBoard) score += 16
    else if (colTop >= maxOnBoard / 2) score += 10
  }

  if (above) {
    if (rescue && above === value) score += 50
    else {
      const gap = Math.abs(Math.log2(above) - tier)
      score += 12 + Math.min(16, gap * 6)
      if (above === value * 2 || value === above * 2) score -= 14
    }
  }

  const landRow = landRowAfterUp(board, col)
  const spawnRow = Math.floor(index / COLS)
  for (const d of [-1, 1]) {
    const nc = col + d
    if (nc < 0 || nc >= COLS) continue
    for (const r of [landRow, spawnRow]) {
      const nv = board[r * COLS + nc]
      if (!nv) continue
      if (nv === value) score += rescue ? 45 : -36
      else score += 4 + Math.min(8, Math.abs(Math.log2(nv) - tier))
    }
  }

  score += Math.random() * 2
  return score
}

/** Recent spawns — used to stop one value (esp. 2) from dominating. */
const recentSpawns: number[] = []
const RECENT_CAP = 10

function rememberSpawn(value: number) {
  recentSpawns.push(value)
  while (recentSpawns.length > RECENT_CAP) recentSpawns.shift()
}

/**
 * Fair pick across the band: under-represented values get higher weight;
 * never repeat the same value 3 times in a row when alternatives exist.
 */
function pickBalancedValue(board: number[], values: number[]): number {
  if (values.length === 1) return values[0]

  let pool = values
  const last = recentSpawns[recentSpawns.length - 1]
  const prev = recentSpawns[recentSpawns.length - 2]
  // Break streaks of 2+ identical spawns
  if (last != null && last === prev) {
    const others = values.filter((v) => v !== last)
    if (others.length) pool = others
  }

  const weights = pool.map((v) => {
    const recentHit = recentSpawns.reduce((n, x) => n + (x === v ? 1 : 0), 0)
    const onBoard = countValue(board, v)
    // Inverse recent frequency + slight board balance; keep every value alive
    return 1.15 / (1 + recentHit * 1.6) / (1 + onBoard * 0.12)
  })
  const total = weights.reduce((s, w) => s + w, 0)
  let r = Math.random() * total
  for (let i = 0; i < pool.length; i++) {
    r -= weights[i]
    if (r <= 0) return pool[i]
  }
  return pool[pool.length - 1]
}

/** Occasional rescue so a lone board-min does not stay forever unmergeable. */
function shouldRescueThisSpawn(board: number[]): boolean {
  const min = boardMinValue(board)
  if (min == null) return false
  // Don't rescue-spam when the board is already flooded with that min
  const n = countValue(board, min)
  const fillShare = n / Math.max(1, boardFill(board))
  if (fillShare >= 0.45) return false
  if (n === 1) return Math.random() < 0.22
  if (n % 2 === 1 && n <= 3) return Math.random() < 0.08
  return false
}

export function rollSpawnValue(maxOnBoard: number): number {
  return pickBalancedValue([], spawnWindow(maxOnBoard))
}

/** Bottom spawn — every band value can appear; placement stays adversarial. */
export function spawnTile(
  board: number[],
): { board: number[]; index: number; value: number } | null {
  const empties = emptyCells(board)
  if (empties.length === 0) return null

  const pool = bottomFirstEmpties(empties)
  const max = boardMax(board)
  const values = spawnValuesForBoard(board, max)
  if (!values.length) return null

  const peak = Math.max(2, max)
  const rescueMin = boardMinValue(board)
  const strandedBelowFloor =
    rescueMin != null &&
    rescueMin < spawnFloor(peak) &&
    countValue(board, rescueMin) >= 1 &&
    countValue(board, rescueMin) <= 2
  const wantRescue =
    shouldRescueThisSpawn(board) &&
    rescueMin != null &&
    (values.includes(rescueMin) || strandedBelowFloor) &&
    // Never rescue into a tiny-streak when other band values exist
    !(
      rescueMin === recentSpawns[recentSpawns.length - 1] &&
      values.some((v) => v !== rescueMin)
    )

  const value = wantRescue ? rescueMin! : pickBalancedValue(board, values)
  const rescue = wantRescue && value === rescueMin

  type Cand = { index: number; score: number }
  const scored: Cand[] = pool.map((index) => ({
    index,
    score: positionScore(board, index, value, max, rescue),
  }))

  let cands = scored
  if (rescue) {
    const easy = scored.filter((c) => isEasyFuseSpawn(board, c.index, value))
    if (easy.length) cands = easy
  } else {
    const hard = scored.filter((c) => !isEasyFuseSpawn(board, c.index, value))
    if (hard.length) cands = hard
  }

  cands.sort((a, b) => b.score - a.score)
  const topN = Math.max(1, Math.ceil(cands.length * HARD_TOP_FRACTION))
  const pickFrom = boardFill(board) / CELL_COUNT > 0.45 ? Math.min(2, topN) : topN
  const pick = cands[Math.floor(Math.random() * pickFrom)]

  rememberSpawn(value)
  const next = board.slice()
  next[pick.index] = value
  return { board: next, index: pick.index, value }
}

/** Always start from 2 — no free 4 opener. */
export function spawnInitialTiles(): Tile[] {
  const board = Array(CELL_COUNT).fill(0)
  const empties = emptyCells(board)
  const pool = bottomFirstEmpties(empties)
  const index = pool[Math.floor(Math.random() * pool.length)]
  return [createTile(2, index)]
}
