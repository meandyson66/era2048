import { CELL_COUNT } from './config'

export interface Tile {
  id: number
  value: number
  index: number
}

export interface TileMotion {
  id: number
  value: number
  from: number
  to: number
  /** Survives as the merged result */
  merged: boolean
  /** Slides in then disappears (the other half of a merge) */
  absorbed: boolean
  spawn: boolean
}

let nextId = 1

export function resetTileIds() {
  nextId = 1
}

export function createTile(value: number, index: number): Tile {
  return { id: nextId++, value, index }
}

export function boardFromTiles(tiles: Tile[]): number[] {
  const board = Array(CELL_COUNT).fill(0)
  for (const t of tiles) board[t.index] = t.value
  return board
}

export function cloneTiles(tiles: Tile[]): Tile[] {
  return tiles.map((t) => ({ ...t }))
}

export function tilesFromBoard(board: number[]): Tile[] {
  resetTileIds()
  const tiles: Tile[] = []
  board.forEach((value, index) => {
    if (value) tiles.push(createTile(value, index))
  })
  return tiles
}
