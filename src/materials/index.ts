export type {
  MaterialAgeDef,
  MaterialAgeId,
  MaterialConfig,
  MaterialKind,
  ParticleStyle,
  ResolvedTileMaterial,
  TileMaterialDef,
} from './types'
export {
  ageForValue,
  applyAgeTheme,
  ensureMaterialsReady,
  getMaterialConfig,
  getTileDef,
  listTileValues,
  resolveBackgroundUrl,
  resolveTileMaterial,
  setExternalBackgroundTexture,
  setExternalTileTexture,
} from './registry'
export type { MaterialsProgress } from './registry'
export { MaterialAtmosphere } from './atmosphere'
