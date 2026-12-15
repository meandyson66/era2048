export type EraId =
  | 'ember'
  | 'bronze'
  | 'steam'
  | 'neon'
  | 'orbit'
  | 'singularity'

export interface EraDef {
  id: EraId
  name: string
  minValue: number
  whisper: string
  particleDensity: number
}

export const ERAS: EraDef[] = [
  {
    id: 'ember',
    name: '燧火',
    minValue: 2,
    whisper: '余烬里，时间刚学会燃烧。',
    particleDensity: 18,
  },
  {
    id: 'bronze',
    name: '青铜',
    minValue: 8,
    whisper: '金属记住了火的形状。',
    particleDensity: 22,
  },
  {
    id: 'steam',
    name: '蒸汽',
    minValue: 32,
    whisper: '齿轮咬合，雾气推开世纪。',
    particleDensity: 28,
  },
  {
    id: 'neon',
    name: '霓虹',
    minValue: 128,
    whisper: '光开始书写自己的语言。',
    particleDensity: 36,
  },
  {
    id: 'orbit',
    name: '轨道',
    minValue: 512,
    whisper: '星尘沿着沉默的弧线坠落。',
    particleDensity: 42,
  },
  {
    id: 'singularity',
    name: '奇点',
    minValue: 2048,
    whisper: '所有时代叠进同一瞬。',
    particleDensity: 12,
  },
]

export function eraForValue(value: number): EraDef {
  let current = ERAS[0]
  for (const era of ERAS) {
    if (value >= era.minValue) current = era
  }
  return current
}

export function maxTile(board: number[]): number {
  return board.reduce((m, v) => Math.max(m, v), 0)
}
