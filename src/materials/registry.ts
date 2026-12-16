import rawConfig from '../../2048_material_config.json'
import { generateBackgroundTexture, generateTileTexture } from './generateTextures'
import type {
  MaterialAgeDef,
  MaterialAgeId,
  MaterialConfig,
  ResolvedTileMaterial,
  TileMaterialDef,
} from './types'

const config = rawConfig as MaterialConfig

const tileOverrides = new Map<number, string>()
const bgOverrides = new Map<MaterialAgeId, string>()
const tileUrls = new Map<number, string>()
const bgUrls = new Map<MaterialAgeId, string>()
/** Values whose loaded texture already contains engraved digits. */
const bakedDigitTiles = new Set<number>()

let ready: Promise<void> | null = null

export type MaterialsProgress = {
  loaded: number
  total: number
  /** 0–1 */
  ratio: number
}

function isNativeApp(): boolean {
  try {
    const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } })
      .Capacitor
    return Boolean(cap?.isNativePlatform?.())
  } catch {
    return false
  }
}

/** Resolve config paths like `/textures/...` against Vite `base` / Capacitor origin. */
function resolveAssetPath(path: string): string {
  if (!path) return path
  if (/^(https?:|data:|blob:)/i.test(path)) return path
  const cleaned = path.replace(/^\//, '')
  const base = import.meta.env.BASE_URL || '/'
  // Relative builds: resolve against the page folder so CSS url() and subpath
  // hosts ( /game/ ) do not look under /assets/textures.
  if (base === './' || base === '.' || base === '') {
    try {
      const page = new URL(window.location.href)
      if (!page.pathname.endsWith('/')) {
        page.pathname = page.pathname.replace(/\/[^/]*$/, '/')
      }
      return new URL(cleaned, page.href).href
    } catch {
      return `./${cleaned}`
    }
  }
  const prefix = base.endsWith('/') ? base : `${base}/`
  return `${prefix}${cleaned}`
}

export function getMaterialConfig(): MaterialConfig {
  return config
}

export function listTileValues(): number[] {
  return Object.keys(config.tiles)
    .map(Number)
    .sort((a, b) => a - b)
}

export function getTileDef(value: number): TileMaterialDef {
  const exact = config.tiles[String(value)]
  if (exact) return exact
  // Clamp to nearest defined lower power-of-two style entry
  const values = listTileValues()
  let pick = values[0]
  for (const v of values) {
    if (v <= value) pick = v
  }
  return config.tiles[String(pick)]
}

export function ageForValue(value: number): MaterialAgeDef {
  let current = config.ages[0]
  for (const age of config.ages) {
    if (value >= age.minValue) current = age
  }
  return current
}

/** Replace procedural tile texture with an external URL (or null to clear). */
export function setExternalTileTexture(value: number, url: string | null) {
  if (url) tileOverrides.set(value, url)
  else tileOverrides.delete(value)
}

/** Replace procedural background texture with an external URL (or null to clear). */
export function setExternalBackgroundTexture(age: MaterialAgeId, url: string | null) {
  if (url) bgOverrides.set(age, url)
  else bgOverrides.delete(age)
}

function tryLoadExternal(path: string): Promise<string | null> {
  return new Promise((resolve) => {
    const img = new Image()
    const resolved = resolveAssetPath(path)
    // Cache-bust on web only — query strings break Capacitor Android asset lookup
    const url = isNativeApp()
      ? resolved
      : `${resolved}${resolved.includes('?') ? '&' : '?'}v=${Date.now()}`
    img.onload = () => resolve(url)
    img.onerror = () => resolve(null)
    img.src = url
  })
}

function externalTilePath(value: number): string {
  return config.externalTextureRoots.tiles.replace('{value}', String(value))
}

function externalBgPath(age: MaterialAgeId): string {
  return config.externalTextureRoots.backgrounds.replace('{age}', age)
}

export async function ensureMaterialsReady(
  onProgress?: (progress: MaterialsProgress) => void,
): Promise<void> {
  const report = (loaded: number, total: number) => {
    const safeTotal = Math.max(1, total)
    const clamped = Math.min(loaded, safeTotal)
    onProgress?.({
      loaded: clamped,
      total: safeTotal,
      ratio: clamped / safeTotal,
    })
  }

  if (ready) {
    report(1, 1)
    return ready
  }

  ready = (async () => {
    const coarse =
      typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches
    const tileSize = coarse
      ? Math.min(512, config.tileSize || 1024)
      : config.tileSize || 1024
    const bgSize = coarse
      ? Math.min(1024, config.backgroundSize || 2048)
      : config.backgroundSize || 2048

    bakedDigitTiles.clear()

    const tileValues = listTileValues()
    const ages = config.ages
    const total = tileValues.length + ages.length
    let loaded = 0
    report(0, total)

    const tick = () => {
      loaded += 1
      report(loaded, total)
    }

    await Promise.all(
      tileValues.map(async (value) => {
        try {
          if (tileOverrides.has(value)) {
            tileUrls.set(value, tileOverrides.get(value)!)
            bakedDigitTiles.add(value)
            return
          }
          const def = getTileDef(value)
          const candidates = [def.texturePath, externalTilePath(value)].filter(
            (p): p is string => Boolean(p),
          )
          for (const path of candidates) {
            const hit = await tryLoadExternal(path)
            if (hit) {
              tileUrls.set(value, hit)
              bakedDigitTiles.add(value)
              return
            }
          }
          const url = await generateTileTexture(value, def, tileSize)
          tileUrls.set(value, url)
        } finally {
          tick()
        }
      }),
    )

    await Promise.all(
      ages.map(async (age) => {
        try {
          if (bgOverrides.has(age.id)) {
            bgUrls.set(age.id, bgOverrides.get(age.id)!)
            return
          }
          const candidates = [age.texturePath, externalBgPath(age.id)].filter(
            (p): p is string => Boolean(p),
          )
          for (const path of candidates) {
            const hit = await tryLoadExternal(path)
            if (hit) {
              bgUrls.set(age.id, hit)
              return
            }
          }
          const url = await generateBackgroundTexture(age, bgSize)
          bgUrls.set(age.id, url)
        } finally {
          tick()
        }
      }),
    )

    report(total, total)
  })()
  return ready
}

export function resolveTileMaterial(value: number): ResolvedTileMaterial {
  const def = getTileDef(value)
  const values = listTileValues()
  let key = values[0]
  for (const v of values) {
    if (v <= value) key = v
  }
  const textureUrl =
    tileOverrides.get(value) ||
    tileOverrides.get(key) ||
    tileUrls.get(value) ||
    tileUrls.get(key) ||
    ''
  // Only hide overlay digits when this exact value has a baked texture
  // (sum-merges like 6 must show the real number, not a neighbor's engraving).
  const bakedDigits = bakedDigitTiles.has(value) || tileOverrides.has(value)
  return { value, def, textureUrl, bakedDigits }
}

export function resolveBackgroundUrl(ageId: MaterialAgeId): string {
  return bgOverrides.get(ageId) || bgUrls.get(ageId) || ''
}

export function applyAgeTheme(age: MaterialAgeDef) {
  const root = document.documentElement
  root.dataset.era = age.id
  root.style.setProperty('--accent', age.accent)
  root.style.setProperty('--ink', age.ink)
  root.style.setProperty('--glow', age.glow)
  root.style.setProperty('--board-void', age.boardVoid)
  root.style.setProperty('--tile-ink', age.ink)
  const bg = resolveBackgroundUrl(age.id)
  if (bg) root.style.setProperty('--era-bg', `url("${bg}")`)
}
