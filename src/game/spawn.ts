import { CELL_COUNT, SIZE } from './config'
import { createTile, type Tile } from './tiles'

export function emptyCells(board: number[]): number[] {
  const cells: number[] = []
  for (let i = 0; i < board.length; i++) {
    if (board[i] === 0) cells.push(i)
  }
  return cells
}

function bottomFirstEmpties(empties: number[]): number[] {
  for (let row = SIZE - 1; row >= 0; row--) {
    const rowEmpties = empties.filter((i) => Math.floor(i / SIZE) === row)
    if (rowEmpties.length) return rowEmpties
  }
  return empties
}

/** Every new tile appears from the bottom. */
export function spawnTile(
  board: number[],
): { board: number[]; index: number; value: number } | null {
  const empties = emptyCells(board)
  if (empties.length === 0) return null

  const pool = bottomFirstEmpties(empties)
  const index = pool[Math.floor(Math.random() * pool.length)]
  const value = Math.random() < 0.9 ? 2 : 4
  const next = board.slice()
  next[index] = value
  return { board: next, index, value }
}

/** Start with a single controllable tile on the bottom. */
export function spawnInitialTiles(): Tile[] {
  const board = Array(CELL_COUNT).fill(0)
  const first = spawnTile(board)
  if (!first) return []
  return [createTile(first.value, first.index)]
}
