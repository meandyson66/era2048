export type MaterialAgeId = 'wood' | 'stone' | 'metal' | 'diamond'
export type MaterialKind = 'wood' | 'stone' | 'metal' | 'diamond'
export type ParticleStyle = 'sawdust' | 'dust' | 'sparks' | 'shards'

export interface MaterialAgeDef {
  id: MaterialAgeId
  name: string
  minValue: number
  maxValue: number
  whisper: string
  particleDensity: number
  particleStyle: ParticleStyle
  accent: string
  ink: string
  boardVoid: string
  glow: string
  /** Optional external background texture (preferred over procedural). */
  texturePath?: string
}

export interface TileMaterialDef {
  name: string
  age: MaterialAgeId
  kind: MaterialKind
  base: string
  mid: string
  dark: string
  grain: string
  edge: string
  ink: string
  stroke: string
  glow: string
  bevel: number
  aurora?: boolean
  /** Optional external tile texture (preferred over procedural). */
  texturePath?: string
}

export interface MaterialConfig {
  version: number
  title: string
  tileSize: number
  backgroundSize: number
  externalTextureRoots: {
    tiles: string
    backgrounds: string
  }
  ages: MaterialAgeDef[]
  tiles: Record<string, TileMaterialDef>
}

export interface ResolvedTileMaterial {
  value: number
  def: TileMaterialDef
  textureUrl: string
  /** True when texture already contains engraved digits (photo assets). */
  bakedDigits: boolean
}
