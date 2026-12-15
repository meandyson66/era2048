import { fbm, hash2, mixRgb, parseHex, valueNoise } from './noise'
import type { MaterialAgeDef, TileMaterialDef } from './types'

function makeCanvas(size: number): OffscreenCanvas | HTMLCanvasElement {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(size, size)
  const c = document.createElement('canvas')
  c.width = size
  c.height = size
  return c
}

async function canvasToObjectUrl(
  canvas: OffscreenCanvas | HTMLCanvasElement,
): Promise<string> {
  if ('convertToBlob' in canvas) {
    const blob = await canvas.convertToBlob({ type: 'image/png' })
    return URL.createObjectURL(blob)
  }
  const blob = await new Promise<Blob>((resolve, reject) => {
    ;(canvas as HTMLCanvasElement).toBlob(
      (b) => (b ? resolve(b) : reject(new Error('toBlob failed'))),
      'image/png',
    )
  })
  return URL.createObjectURL(blob)
}

function bevelShade(
  x: number,
  y: number,
  size: number,
  amount: number,
): number {
  const n = Math.min(x, y, size - 1 - x, size - 1 - y) / (size * 0.12)
  const edge = Math.max(0, 1 - n)
  const light = (x + y) / (size * 2)
  return 1 - edge * amount * 0.55 + (light - 0.5) * amount * 0.2
}

function paintWood(
  ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D,
  size: number,
  def: TileMaterialDef,
  seed: number,
) {
  const img = ctx.createImageData(size, size)
  const data = img.data
  const base = parseHex(def.base)
  const mid = parseHex(def.mid)
  const dark = parseHex(def.dark)
  const grain = parseHex(def.grain)

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = x / size
      const ny = y / size
      const warp = fbm(nx * 3.2, ny * 1.4, 4, seed) * 0.35
      const rings = Math.sin((nx * 7.5 + warp * 4 + fbm(nx * 1.2, ny * 2.4, 3, seed + 3) * 1.6) * Math.PI * 2)
      const fiber = valueNoise(nx * 48, ny * 8 + warp * 10, seed + 7)
      const pore = valueNoise(nx * 90, ny * 90, seed + 11)
      let t = 0.45 + rings * 0.22 + fiber * 0.18
      t = Math.min(1, Math.max(0, t))
      let rgb = mixRgb(dark, mid, t)
      rgb = mixRgb(rgb, base, 0.35 + fiber * 0.25)
      if (pore > 0.78) rgb = mixRgb(rgb, grain, 0.35)
      const shade = bevelShade(x, y, size, def.bevel)
      const i = (y * size + x) * 4
      data[i] = Math.min(255, Math.max(0, rgb[0] * shade))
      data[i + 1] = Math.min(255, Math.max(0, rgb[1] * shade))
      data[i + 2] = Math.min(255, Math.max(0, rgb[2] * shade))
      data[i + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)

  // Soft top sheen
  const g = ctx.createLinearGradient(0, 0, 0, size * 0.45)
  g.addColorStop(0, 'rgba(255,255,255,0.22)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, size, size * 0.45)
}

function paintStone(
  ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D,
  size: number,
  def: TileMaterialDef,
  seed: number,
) {
  const img = ctx.createImageData(size, size)
  const data = img.data
  const base = parseHex(def.base)
  const mid = parseHex(def.mid)
  const dark = parseHex(def.dark)
  const speck = parseHex(def.grain)

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = x / size
      const ny = y / size
      const n1 = fbm(nx * 6, ny * 6, 5, seed)
      const n2 = fbm(nx * 18, ny * 18, 3, seed + 5)
      const crack = Math.abs(valueNoise(nx * 4, ny * 4, seed + 9) - 0.5)
      let rgb = mixRgb(dark, mid, n1)
      rgb = mixRgb(rgb, base, 0.25 + n2 * 0.35)
      if (hash2(x >> 2, y >> 2, seed) > 0.86) rgb = mixRgb(rgb, speck, 0.55)
      if (crack < 0.03) rgb = mixRgb(rgb, dark, 0.65)
      const shade = bevelShade(x, y, size, def.bevel)
      const i = (y * size + x) * 4
      data[i] = Math.min(255, Math.max(0, rgb[0] * shade))
      data[i + 1] = Math.min(255, Math.max(0, rgb[1] * shade))
      data[i + 2] = Math.min(255, Math.max(0, rgb[2] * shade))
      data[i + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
}

function paintMetal(
  ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D,
  size: number,
  def: TileMaterialDef,
  seed: number,
) {
  const img = ctx.createImageData(size, size)
  const data = img.data
  const base = parseHex(def.base)
  const mid = parseHex(def.mid)
  const dark = parseHex(def.dark)
  const hi = parseHex(def.grain)

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = x / size
      const ny = y / size
      // Brushed lines + anisotropic band
      const brush = valueNoise(nx * 2, ny * 120, seed) * 0.55 + valueNoise(nx * 8, ny * 40, seed + 2) * 0.45
      const band = Math.sin((nx * 1.2 + ny * 0.15 + brush * 0.08) * Math.PI * 2) * 0.5 + 0.5
      let rgb = mixRgb(dark, mid, brush)
      rgb = mixRgb(rgb, base, 0.35 + band * 0.25)
      if (band > 0.72) rgb = mixRgb(rgb, hi, (band - 0.72) * 1.6)
      const shade = bevelShade(x, y, size, def.bevel)
      const i = (y * size + x) * 4
      data[i] = Math.min(255, Math.max(0, rgb[0] * shade))
      data[i + 1] = Math.min(255, Math.max(0, rgb[1] * shade))
      data[i + 2] = Math.min(255, Math.max(0, rgb[2] * shade))
      data[i + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)

  const gloss = ctx.createLinearGradient(0, 0, size, size * 0.35)
  gloss.addColorStop(0, 'rgba(255,255,255,0.34)')
  gloss.addColorStop(0.45, 'rgba(255,255,255,0.05)')
  gloss.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = gloss
  ctx.fillRect(0, 0, size, size)
}

function paintDiamond(
  ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D,
  size: number,
  def: TileMaterialDef,
  seed: number,
) {
  const base = parseHex(def.base)
  const mid = parseHex(def.mid)
  const dark = parseHex(def.dark)
  const hi = parseHex(def.grain)

  const bg = ctx.createRadialGradient(size * 0.35, size * 0.3, size * 0.05, size * 0.5, size * 0.55, size * 0.75)
  bg.addColorStop(0, `rgb(${hi.join(',')})`)
  bg.addColorStop(0.35, `rgb(${base.join(',')})`)
  bg.addColorStop(0.75, `rgb(${mid.join(',')})`)
  bg.addColorStop(1, `rgb(${dark.join(',')})`)
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, size, size)

  const facets = 10 + Math.floor(hash2(seed, 3, seed) * 6)
  ctx.save()
  ctx.translate(size / 2, size / 2)
  for (let i = 0; i < facets; i++) {
    const ang = (i / facets) * Math.PI * 2 + hash2(i, seed, 9) * 0.2
    const r1 = size * (0.12 + hash2(i, 1, seed) * 0.18)
    const r2 = size * (0.28 + hash2(i, 2, seed) * 0.28)
    ctx.rotate(ang)
    const g = ctx.createLinearGradient(-r2, 0, r2, r1)
    const a = 0.08 + hash2(i, 4, seed) * 0.22
    g.addColorStop(0, `rgba(${hi[0]},${hi[1]},${hi[2]},${a})`)
    g.addColorStop(0.5, `rgba(${base[0]},${base[1]},${base[2]},${a * 0.4})`)
    g.addColorStop(1, `rgba(${dark[0]},${dark[1]},${dark[2]},0)`)
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.lineTo(r2, -r1 * 0.35)
    ctx.lineTo(r2 * 0.55, r1)
    ctx.closePath()
    ctx.fill()
  }
  ctx.restore()

  if (def.aurora) {
    for (let k = 0; k < 5; k++) {
      const cx = size * (0.2 + hash2(k, 1, seed) * 0.6)
      const cy = size * (0.2 + hash2(k, 2, seed) * 0.6)
      const rg = ctx.createRadialGradient(cx, cy, 0, cx, cy, size * 0.28)
      const hue = (k * 70) % 360
      rg.addColorStop(0, `hsla(${hue}, 90%, 70%, 0.35)`)
      rg.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = rg
      ctx.fillRect(0, 0, size, size)
    }
  }

  // Specular glints
  for (let i = 0; i < 18; i++) {
    const gx = hash2(i, 20, seed) * size
    const gy = hash2(i, 21, seed) * size
    const gr = 2 + hash2(i, 22, seed) * 7
    const gg = ctx.createRadialGradient(gx, gy, 0, gx, gy, gr)
    gg.addColorStop(0, 'rgba(255,255,255,0.85)')
    gg.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = gg
    ctx.fillRect(gx - gr, gy - gr, gr * 2, gr * 2)
  }
}

export async function generateTileTexture(
  value: number,
  def: TileMaterialDef,
  size: number,
): Promise<string> {
  const canvas = makeCanvas(size)
  const ctx = canvas.getContext('2d') as
    | OffscreenCanvasRenderingContext2D
    | CanvasRenderingContext2D
    | null
  if (!ctx) throw new Error('2d context unavailable')

  const seed = value * 97 + 13
  if (def.kind === 'wood') paintWood(ctx, size, def, seed)
  else if (def.kind === 'stone') paintStone(ctx, size, def, seed)
  else if (def.kind === 'metal') paintMetal(ctx, size, def, seed)
  else paintDiamond(ctx, size, def, seed)

  // Rounded soft vignette to match candy/block feel
  ctx.globalCompositeOperation = 'source-over'
  const vig = ctx.createRadialGradient(size / 2, size / 2, size * 0.35, size / 2, size / 2, size * 0.72)
  vig.addColorStop(0, 'rgba(0,0,0,0)')
  vig.addColorStop(1, 'rgba(0,0,0,0.18)')
  ctx.fillStyle = vig
  ctx.fillRect(0, 0, size, size)

  return canvasToObjectUrl(canvas)
}

export async function generateBackgroundTexture(
  age: MaterialAgeDef,
  size: number,
): Promise<string> {
  const canvas = makeCanvas(size)
  const ctx = canvas.getContext('2d') as
    | OffscreenCanvasRenderingContext2D
    | CanvasRenderingContext2D
    | null
  if (!ctx) throw new Error('2d context unavailable')

  const seed = age.id.length * 131 + age.minValue
  const sample: TileMaterialDef = {
    name: age.name,
    age: age.id,
    kind: age.id === 'diamond' ? 'diamond' : age.id === 'metal' ? 'metal' : age.id === 'stone' ? 'stone' : 'wood',
    base: age.accent,
    mid: age.accent,
    dark: '#101018',
    grain: age.ink,
    edge: '#000',
    ink: age.ink,
    stroke: '#000',
    glow: age.glow,
    bevel: 0.35,
    aurora: age.id === 'diamond',
  }

  // Darker ambient plate
  const g = ctx.createLinearGradient(0, 0, size, size)
  g.addColorStop(0, '#0a0a10')
  g.addColorStop(1, '#121018')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, size, size)

  if (sample.kind === 'wood') paintWood(ctx, size, { ...sample, base: '#5a3d24', mid: '#3a2616', dark: '#1a100a', grain: '#2a1810' }, seed)
  else if (sample.kind === 'stone') paintStone(ctx, size, { ...sample, base: '#3a444c', mid: '#242c32', dark: '#101418', grain: '#6a7880' }, seed)
  else if (sample.kind === 'metal') paintMetal(ctx, size, { ...sample, base: '#4a5058', mid: '#2a3038', dark: '#12161c', grain: '#8a98a8' }, seed)
  else paintDiamond(ctx, size, { ...sample, base: '#2a3a68', mid: '#152040', dark: '#080c1c', grain: '#a0d0ff' }, seed)

  ctx.fillStyle = 'rgba(0,0,0,0.42)'
  ctx.fillRect(0, 0, size, size)

  const glow = ctx.createRadialGradient(size * 0.5, size * 0.2, 0, size * 0.5, size * 0.35, size * 0.7)
  glow.addColorStop(0, age.glow)
  glow.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, size, size)

  return canvasToObjectUrl(canvas)
}
