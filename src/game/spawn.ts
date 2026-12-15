import { CELL_COUNT, COLS, ROWS } from './config'
import { createTile, type Tile } from './tiles'

/** Spawn window size including the board max (e.g. max=1024 → 1024…64, not 32). */
const SPAWN_WINDOW = 5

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

/**
 * Allowed spawn values: max and 4 steps down (5 total).
 * Example max=1024 → 1024,512,256,128,64 — never 32 or below.
 */
export function spawnWindow(maxOnBoard: number): number[] {
  const peak = Math.max(2, maxOnBoard)
  const values: number[] = []
  for (let s = 0; s < SPAWN_WINDOW; s++) {
    const v = peak / 2 ** s
    if (v >= 2 && Number.isInteger(v)) values.push(v)
  }
  return values.length ? values : [2]
}

export function rollSpawnValue(maxOnBoard: number): number {
  const values = spawnWindow(maxOnBoard)
  // Prefer mid of window; still allow max, but less often than mid tiers
  const weights = values.map((_, i) => {
    const t = values.length === 1 ? 0.5 : i / (values.length - 1)
    // i=0 is max — moderate; mid heavier; smallest lighter
    if (i === 0) return 0.55
    return 1.2 - t * 0.85
  })
  const total = weights.reduce((s, w) => s + w, 0)
  let r = Math.random() * total
  for (let i = 0; i < values.length; i++) {
    r -= weights[i]
    if (r <= 0) return values[i]
  }
  return values[values.length - 1]
}

/** Every new tile appears from the bottom. */
export function spawnTile(
  board: number[],
): { board: number[]; index: number; value: number } | null {
  const empties = emptyCells(board)
  if (empties.length === 0) return null

  const pool = bottomFirstEmpties(empties)
  const index = pool[Math.floor(Math.random() * pool.length)]
  const value = rollSpawnValue(boardMax(board))
  const next = board.slice()
  next[index] = value
  return { board: next, index, value }
}

/** Start with a single controllable tile on the bottom (2 or 4). */
export function spawnInitialTiles(): Tile[] {
  const board = Array(CELL_COUNT).fill(0)
  const empties = emptyCells(board)
  const pool = bottomFirstEmpties(empties)
  const index = pool[Math.floor(Math.random() * pool.length)]
  const value = Math.random() < 0.55 ? 2 : 4
  return [createTile(value, index)]
}
