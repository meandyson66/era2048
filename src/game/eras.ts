import {
  ageForValue,
  getMaterialConfig,
  type MaterialAgeDef,
  type MaterialAgeId,
} from '../materials'

/** Material ages drive both theme and HUD copy. */
export type EraId = MaterialAgeId
export type EraDef = MaterialAgeDef

export const ERAS: EraDef[] = getMaterialConfig().ages

export function eraForValue(value: number): EraDef {
  return ageForValue(value)
}

export function maxTile(board: number[]): number {
  return board.reduce((m, v) => Math.max(m, v), 0)
}
