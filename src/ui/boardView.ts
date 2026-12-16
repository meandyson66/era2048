import { playMerge, playSpawn } from '../audio/sfx'
import type { AutoMergeEvent, CompactShift } from '../game/board'
import { COLS, ROWS } from '../game/config'
import type { Tile, TileMotion } from '../game/tiles'
import { resolveTileMaterial } from '../materials'
import { formatCompact } from '../util/formatCompact'

const SLIDE_MS = 140
/** Keyboard / discrete nudge only — drag uses finger follow */
const ACTIVE_STEP_MS = 80
const FUSE_MS = 280
const MERGE_MS = 320
const SPAWN_MS = 160
const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)'
const SPRING = 'cubic-bezier(0.34, 1.45, 0.64, 1)'
/** Horizontal nudge — smooth ease, no spring overshoot */
const SLIDE_SIDE = 'cubic-bezier(0.22, 0.9, 0.3, 1)'

/** Relative luminance → light ink needs inverted carve shadows. */
function inkTone(ink: string): 'light' | 'dark' {
  const m = ink.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i)
  if (!m) return 'light'
  let h = m[1]
  if (h.length === 3) h = h.split('').map((c) => c + c).join('')
  const r = parseInt(h.slice(0, 2), 16) / 255
  const g = parseInt(h.slice(2, 4), 16) / 255
  const b = parseInt(h.slice(4, 6), 16) / 255
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b
  return y >= 0.45 ? 'light' : 'dark'
}

export class BoardView {
  readonly root: HTMLElement
  private wrap: HTMLElement
  private tilesLayer: HTMLElement
  private fxLayer: HTMLElement
  private overlay: HTMLElement
  private light: HTMLElement
  private guide: HTMLElement
  private guideRunner: HTMLElement
  private nodes = new Map<number, HTMLElement>()
  private animating = false
  private latestTiles: Tile[] = []
  private latestActiveId: number | null = null

  constructor(host: HTMLElement) {
    this.root = host
    host.className = 'board-scene'
    host.innerHTML = `
      <div class="board-wrap">
        <div class="board-light" aria-hidden="true"></div>
        <div class="board-spacer" aria-hidden="true"></div>
        <div class="column-guide hidden" aria-hidden="true">
          <div class="column-guide-fill"></div>
          <div class="column-guide-runner"></div>
        </div>
        <div class="tiles-layer"></div>
        <div class="fx-layer" aria-hidden="true"></div>
        <div class="overlay hidden"></div>
      </div>
    `
    this.wrap = host.querySelector('.board-wrap')!
    this.tilesLayer = host.querySelector('.tiles-layer')!
    this.fxLayer = host.querySelector('.fx-layer')!
    this.overlay = host.querySelector('.overlay')!
    this.light = host.querySelector('.board-light')!
    this.guide = host.querySelector('.column-guide')!
    this.guideRunner = host.querySelector('.column-guide-runner')!
    window.addEventListener('resize', () => {
      if (this.animating) return
      this.renderSync(this.latestTiles, this.latestActiveId)
    })
  }

  get isAnimating() {
    return this.animating
  }

  setLight(_nx: number, _ny: number) {
    // Pointer glow disabled
    this.light.style.background = 'none'
  }

  /**
   * Fill the board area completely (no top/bottom letterboxing).
   * Width and height may differ slightly on tall phones so the bottom row
   * sits on the board edge instead of floating above empty space.
   */
  private cellMetrics() {
    const layer = this.tilesLayer.getBoundingClientRect()
    const wrap = this.root.querySelector('.board-wrap') as HTMLElement
    const gap =
      parseFloat(getComputedStyle(wrap).getPropertyValue('--tile-gap')) ||
      parseFloat(getComputedStyle(wrap).paddingLeft) ||
      3
    const w = Math.max(1, layer.width)
    const h = Math.max(1, layer.height)
    const cellW = Math.max(8, (w - gap * (COLS - 1)) / COLS)
    const cellH = Math.max(8, (h - gap * (ROWS - 1)) / ROWS)
    return {
      cell: Math.min(cellW, cellH),
      cellW,
      cellH,
      gapX: gap,
      gapY: gap,
      padX: 0,
      padY: 0,
    }
  }

  private coords(index: number) {
    const { cellW, cellH, gapX, gapY, padX, padY } = this.cellMetrics()
    const row = Math.floor(index / COLS)
    const col = index % COLS
    return {
      cell: Math.min(cellW, cellH),
      cellW,
      cellH,
      gapX,
      gapY,
      padX,
      padY,
      x: padX + col * (cellW + gapX),
      y: padY + row * (cellH + gapY),
    }
  }

  /** Distance between adjacent column left edges. */
  getColumnPitch(): number {
    const { cellW, gapX } = this.cellMetrics()
    return cellW + gapX
  }

  getIndexX(index: number): number {
    return this.coords(index).x
  }

  /**
   * Finger-follow: place active tile at pixel X on its row.
   * Guide uses nearest logical column for tip height.
   */
  dragActivePixel(id: number, pixelX: number, logicalIndex: number, value: number) {
    const el = this.nodes.get(id)
    if (!el) return
    const { cellW, cellH, y } = this.coords(logicalIndex)
    el.style.width = `${cellW}px`
    el.style.height = `${cellH}px`
    el.style.transition = 'none'
    el.style.transform = `translate3d(${pixelX}px, ${y}px, 0)`
    el.classList.add('is-active')
    this.latestActiveId = id
    this.updateColumnGuideAt(pixelX, logicalIndex, value)
  }

  /** Snap active tile to a board index without animation lock. */
  settleActive(id: number, index: number, value: number, tiles?: Tile[]) {
    if (tiles) this.latestTiles = tiles
    this.latestActiveId = id
    const el = this.nodes.get(id)
    if (!el) return
    this.place(el, index, false)
    el.classList.add('is-active')
    this.updateColumnGuide(index, value, false)
  }

  private place(el: HTMLElement, index: number, animate: boolean) {
    const { cellW, cellH, x, y } = this.coords(index)
    el.style.width = `${cellW}px`
    el.style.height = `${cellH}px`
    el.style.opacity = '1'
    el.style.transition = animate ? `transform ${SLIDE_MS}ms ${EASE}` : 'none'
    el.style.transform = `translate3d(${x}px, ${y}px, 0)`
  }

  /** Rise into the cell from below the board */
  private async riseFromBottom(el: HTMLElement, index: number) {
    const { cellW, cellH, x, y } = this.coords(index)
    el.style.width = `${cellW}px`
    el.style.height = `${cellH}px`
    el.style.transition = 'none'
    el.style.opacity = '0'
    el.style.transform = `translate3d(${x}px, ${y + cellH * 1.55}px, 0) scale(0.86)`
    void el.offsetWidth
    el.style.transition = `transform ${SPAWN_MS}ms ${SPRING}, opacity ${SPAWN_MS * 0.7}ms ease`
    el.style.opacity = '1'
    el.style.transform = `translate3d(${x}px, ${y}px, 0) scale(1)`
    await wait(SPAWN_MS)
    this.spawnBurst(index, Number(el.dataset.v || 2))
    playSpawn()
  }

  /** Softly morph a tile into the merged value */
  private async fuseInto(el: HTMLElement, newValue: number, index: number) {
    el.classList.remove('is-fusing', 'is-merged', 'is-new')
    this.paintContent(el, newValue)
    el.classList.add('is-merged')
    this.place(el, index, false)
    this.spawnBurst(index, newValue)
    playMerge(newValue)
    await wait(MERGE_MS)
    el.classList.remove('is-merged')
  }

  pulseLaunch() {
    this.wrap.classList.remove('is-launch')
    void this.wrap.offsetWidth
    this.wrap.classList.add('is-launch')
    window.setTimeout(() => this.wrap.classList.remove('is-launch'), 280)
  }

  spawnScoreFloat(index: number, amount: number) {
    if (amount <= 0) return
    const { cellW, cellH, x, y } = this.coords(index)
    const el = document.createElement('div')
    el.className = 'fx-float'
    el.textContent = `+${formatCompact(amount)}`
    el.style.left = `${x + cellW / 2}px`
    el.style.top = `${y + cellH * 0.15}px`
    this.fxLayer.appendChild(el)
    window.setTimeout(() => el.remove(), 800)
  }

  private spawnBurst(index: number, value = 2) {
    const { cellW, cellH, x, y } = this.coords(index)
    const el = document.createElement('div')
    el.className = 'fx-burst'
    el.dataset.material = resolveTileMaterial(value).def.kind
    el.style.left = `${x + cellW / 2}px`
    el.style.top = `${y + cellH / 2}px`
    this.fxLayer.appendChild(el)
    window.setTimeout(() => el.remove(), 520)
  }

  private paintContent(el: HTMLElement, value: number) {
    const mat = resolveTileMaterial(value)
    const label = formatCompact(value)
    const abbreviated = label !== String(value)
    el.dataset.v = String(value)
    // Compact labels: keep nearly as large as short raw numbers (1K ≈ 2-digit size)
    const digitKey = abbreviated
      ? label.length <= 2
        ? 2
        : label.length <= 3
          ? 2
          : label.length <= 4
            ? 3
            : 4
      : Math.min(6, String(value).length)
    el.dataset.digits = String(digitKey)
    if (abbreviated) el.dataset.compact = '1'
    else delete el.dataset.compact
    el.dataset.material = mat.def.kind
    el.dataset.matName = mat.def.name
    el.dataset.inkTone = inkTone(mat.def.ink)
    el.setAttribute('aria-label', String(value))
    el.setAttribute('title', String(value))
    el.style.setProperty('--tile-face', mat.def.base)
    el.style.setProperty('--tile-edge', mat.def.edge)
    el.style.setProperty('--tile-ink', mat.def.ink)
    el.style.setProperty('--tile-stroke-color', mat.def.stroke)
    el.style.setProperty('--tile-glow', mat.def.glow)
    // Photo engravings only when label matches raw value; otherwise hide tex
    // so old "1024" carve does not ghost under "1K".
    const baked = Boolean(mat.textureUrl && mat.bakedDigits && !abbreviated)
    const useTex = Boolean(mat.textureUrl && (!mat.bakedDigits || !abbreviated))
    if (useTex) {
      if (baked) el.dataset.bakedDigits = '1'
      else delete el.dataset.bakedDigits
      el.style.setProperty('--tile-tex', `url("${mat.textureUrl}")`)
    } else {
      delete el.dataset.bakedDigits
      el.style.removeProperty('--tile-tex')
    }
    el.innerHTML = `
      <div class="tile-face">
        <div class="tile-mat" aria-hidden="true"></div>
        <div class="tile-sheen" aria-hidden="true"></div>
        <div class="tile-copy" ${baked ? 'hidden' : ''}>
          <div class="tile-value">${label}</div>
        </div>
      </div>
    `
  }

  private ensureNode(id: number, value: number, index: number): HTMLElement {
    let el = this.nodes.get(id)
    if (!el) {
      el = document.createElement('div')
      el.className = 'tile'
      el.dataset.id = String(id)
      // Stagger loops so neighboring tiles don't pulse in sync
      el.style.setProperty('--fx-delay', `${(id % 8) * 0.17}s`)
      this.paintContent(el, value)
      this.tilesLayer.appendChild(el)
      this.nodes.set(id, el)
      this.place(el, index, false)
    }
    return el
  }

  setActive(
    activeId: number | null,
    index: number | null = null,
    value = 2,
    tiles?: Tile[],
  ) {
    if (tiles) this.latestTiles = tiles
    this.latestActiveId = activeId
    for (const [id, el] of this.nodes) {
      el.classList.toggle('is-active', id === activeId)
    }
    if (activeId != null && index != null) {
      this.updateColumnGuide(index, value, false)
    } else {
      this.hideColumnGuide()
    }
  }

  private hideColumnGuide() {
    this.guide.classList.add('hidden')
    this.guideRunner.classList.remove('is-running')
  }

  /** Nearest tile above in the same column → shadow tip stops just under it */
  private guideTipY(activeIndex: number, activeId: number | null): number {
    const col = activeIndex % COLS
    const row = Math.floor(activeIndex / COLS)
    let closestRow = -1
    for (const t of this.latestTiles) {
      if (activeId != null && t.id === activeId) continue
      if (t.index % COLS !== col) continue
      const r = Math.floor(t.index / COLS)
      if (r < row && r > closestRow) closestRow = r
    }
    if (closestRow < 0) return 0
    const { y, cellH } = this.coords(closestRow * COLS + col)
    return y + cellH
  }

  /** Shadow length = gap to the tile above (or to the board top if clear). */
  private updateColumnGuide(index: number, value: number, animate: boolean) {
    const { x } = this.coords(index)
    this.updateColumnGuideAt(x, index, value, animate)
  }

  private updateColumnGuideAt(
    x: number,
    logicalIndex: number,
    value: number,
    animate = false,
  ) {
    const { cellW, y } = this.coords(logicalIndex)
    const tipY = this.guideTipY(logicalIndex, this.latestActiveId)
    const height = Math.max(8, y - tipY)

    this.guide.classList.remove('hidden')
    this.guide.dataset.v = String(value)
    this.guide.style.width = `${cellW}px`
    this.guide.style.height = `${height}px`
    this.guide.style.transition = animate
      ? `transform ${ACTIVE_STEP_MS}ms ${SLIDE_SIDE}, width ${ACTIVE_STEP_MS}ms ${EASE}, height ${ACTIVE_STEP_MS}ms ${EASE}`
      : 'none'
    this.guide.style.transform = `translate3d(${x}px, ${tipY}px, 0)`

    if (!animate) {
      this.guideRunner.classList.remove('is-running')
      return
    }
    this.guideRunner.classList.remove('is-running')
    void this.guideRunner.offsetWidth
    this.guideRunner.classList.add('is-running')
  }

  renderSync(
    tiles: Tile[],
    activeId: number | null = null,
    options: { softActive?: boolean } = {},
  ) {
    this.latestTiles = tiles
    this.latestActiveId = activeId
    const keep = new Set(tiles.map((t) => t.id))
    for (const [id, el] of this.nodes) {
      if (!keep.has(id)) {
        el.remove()
        this.nodes.delete(id)
      }
    }
    for (const tile of tiles) {
      const el = this.ensureNode(tile.id, tile.value, tile.index)
      this.paintContent(el, tile.value)
      el.classList.remove('is-new', 'is-merged', 'is-ghost')
      // Keep finger-drag transform on the controllable tile during background fuses
      if (options.softActive && activeId != null && tile.id === activeId) {
        el.classList.add('is-active')
        continue
      }
      this.place(el, tile.index, false)
    }
    const active = activeId != null ? tiles.find((t) => t.id === activeId) : null
    this.setActive(activeId, active?.index ?? null, active?.value ?? 2, tiles)
  }

  async renderRising(tiles: Tile[], activeId: number | null = null) {
    this.animating = true
    this.renderSync([])
    for (const tile of tiles) {
      const el = this.ensureNode(tile.id, tile.value, tile.index)
      this.paintContent(el, tile.value)
      el.classList.add('is-new')
      await this.riseFromBottom(el, tile.index)
      el.classList.remove('is-new')
    }
    this.renderSync(tiles, activeId)
    this.animating = false
  }

  async slideTile(id: number, from: number, to: number, tiles?: Tile[]) {
    // Do not set animating — horizontal nudges must stay free during background fuses
    if (tiles) {
      this.latestTiles = tiles
      this.latestActiveId = id
    }
    const el = this.nodes.get(id)
    if (!el) return
    const { cellW, cellH, x, y } = this.coords(from)
    el.style.width = `${cellW}px`
    el.style.height = `${cellH}px`
    el.style.transition = 'none'
    el.style.transform = `translate3d(${x}px, ${y}px, 0)`
    void el.offsetWidth
    const next = this.coords(to)
    el.style.transition = `transform ${ACTIVE_STEP_MS}ms ${SLIDE_SIDE}`
    el.style.transform = `translate3d(${next.x}px, ${next.y}px, 0)`
    el.classList.add('is-active')
    const value = Number(el.dataset.v || 2)
    this.updateColumnGuide(to, value, true)
    await wait(ACTIVE_STEP_MS)
  }

  async playMove(motions: TileMotion[], finalTiles: Tile[], scoreGain = 0): Promise<void> {
    this.animating = true
    this.hideColumnGuide()
    this.pulseLaunch()

    const absorbed = motions.filter((m) => m.absorbed)
    const movers = motions.filter((m) => !m.merged && !m.spawn)
    const merges = motions.filter((m) => m.merged)
    const spawns = motions.filter((m) => m.spawn)

    for (const m of movers) {
      const el = this.ensureNode(m.id, m.value, m.from)
      el.classList.remove('is-new', 'is-merged')
      if (m.absorbed) el.classList.add('is-ghost')
      this.paintContent(el, m.value)
      this.place(el, m.from, false)
    }

    void this.tilesLayer.offsetWidth
    for (const m of movers) {
      const el = this.nodes.get(m.id)
      if (!el) continue
      this.place(el, m.to, true)
    }

    const mergedIds = new Set(merges.map((m) => m.id))
    const spawnIds = new Set(spawns.map((m) => m.id))

    // Soft fuse: both halves blend together at the landing cell
    for (const m of absorbed) {
      const el = this.nodes.get(m.id)
      if (!el) continue
      el.classList.add('is-fusing')
    }

    const withoutSpawn = finalTiles.filter((t) => !spawnIds.has(t.id))
    for (const tile of withoutSpawn) {
      if (mergedIds.has(tile.id)) continue
      const el = this.ensureNode(tile.id, tile.value, tile.index)
      this.paintContent(el, tile.value)
      el.classList.remove('is-new', 'is-merged', 'is-ghost', 'is-fusing')
      this.place(el, tile.index, false)
    }

    const fuseJobs: Promise<void>[] = []
    for (const id of mergedIds) {
      const tile = finalTiles.find((t) => t.id === id)
      if (!tile) continue
      let el = this.nodes.get(id)
      if (!el) {
        el = this.ensureNode(id, tile.value / 2 || 2, tile.index)
        this.place(el, tile.index, false)
      }
      fuseJobs.push(this.fuseInto(el, tile.value, tile.index))
    }

    if (absorbed.length || fuseJobs.length) {
      await Promise.all([
        (async () => {
          await wait(absorbed.length ? FUSE_MS : SLIDE_MS)
          for (const m of absorbed) {
            const el = this.nodes.get(m.id)
            if (!el) continue
            el.remove()
            this.nodes.delete(m.id)
          }
        })(),
        ...fuseJobs,
      ])
    } else {
      await wait(SLIDE_MS)
    }

    if (scoreGain > 0) {
      const focus =
        (merges[0] && finalTiles.find((t) => t.id === merges[0].id)) ||
        finalTiles.find((t) => mergedIds.has(t.id))
      if (focus) this.spawnScoreFloat(focus.index, scoreGain)
    }

    for (const spawn of spawns) {
      const el = this.ensureNode(spawn.id, spawn.value, spawn.to)
      this.paintContent(el, spawn.value)
      el.classList.remove('is-merged', 'is-ghost', 'is-fusing')
      el.classList.add('is-new')
      await this.riseFromBottom(el, spawn.to)
      el.classList.remove('is-new')
    }

    this.renderSync(finalTiles)
    this.animating = false
  }

  finishMove(tiles: Tile[], activeId: number | null) {
    this.renderSync(tiles, activeId)
  }

  /**
   * Place the new controllable tile immediately so the player can slide it
   * while fuses still play above. Optional short rise is cosmetic only.
   */
  playSpawn(id: number, value: number, index: number) {
    const el = this.ensureNode(id, value, index)
    this.paintContent(el, value)
    el.classList.remove('is-merged', 'is-ghost', 'is-fusing', 'is-new')
    this.place(el, index, false)
    el.classList.add('is-active')
    this.setActive(id, index, value)
    playSpawn()
  }

  /** Background fuse FX — must not lock left/right control of the bottom tile. */
  async playAutoMerges(
    events: AutoMergeEvent[],
    finalTiles: Tile[],
    activeId: number | null,
  ) {
    if (!events.length) return

    for (const e of events) {
      if (activeId != null && (e.keepId === activeId || e.removeIds.includes(activeId))) {
        continue
      }
      const keep = this.nodes.get(e.keepId)
      for (let i = 0; i < e.removeIds.length; i++) {
        if (activeId != null && e.removeIds[i] === activeId) continue
        const gone = this.nodes.get(e.removeIds[i])
        if (!gone) continue
        this.place(gone, e.removeFroms[i], false)
        void gone.offsetWidth
        this.place(gone, e.to, true)
      }
      if (keep) this.place(keep, e.keepFrom, false)
    }
    await wait(ACTIVE_STEP_MS)

    for (const e of events) {
      for (const id of e.removeIds) {
        if (activeId != null && id === activeId) continue
        this.nodes.get(id)?.classList.add('is-fusing')
      }
    }

    const fusions: Promise<void>[] = []
    for (const e of events) {
      if (activeId != null && e.keepId === activeId) continue
      const keep = this.nodes.get(e.keepId)
      if (keep) {
        this.spawnScoreFloat(e.to, e.newValue)
        fusions.push(this.fuseInto(keep, e.newValue, e.to))
      }
    }

    await Promise.all([
      (async () => {
        await wait(FUSE_MS)
        for (const e of events) {
          for (const id of e.removeIds) {
            if (activeId != null && id === activeId) continue
            const gone = this.nodes.get(id)
            if (!gone) continue
            gone.remove()
            this.nodes.delete(id)
          }
        }
      })(),
      ...fusions,
    ])

    this.renderSync(finalTiles, activeId, { softActive: true })
  }

  /** Background pack FX — does not lock bottom-tile control. */
  async playCompacts(
    shifts: CompactShift[],
    finalTiles: Tile[],
    activeId: number | null,
  ) {
    const filtered =
      activeId == null ? shifts : shifts.filter((s) => s.id !== activeId)
    if (!filtered.length) {
      this.renderSync(finalTiles, activeId, { softActive: true })
      return
    }
    for (const s of filtered) {
      const el = this.nodes.get(s.id)
      if (!el) continue
      this.place(el, s.from, false)
    }
    void this.tilesLayer.offsetWidth
    for (const s of filtered) {
      const el = this.nodes.get(s.id)
      if (!el) continue
      this.place(el, s.to, true)
    }
    await wait(SLIDE_MS)
    this.renderSync(finalTiles, activeId, { softActive: true })
  }

  showOverlay(content: { title: string; body: string; actions: { label: string; id: string; primary?: boolean }[] }) {
    this.overlay.classList.remove('hidden')
    this.overlay.innerHTML = `
      <div>
        <h2>${content.title}</h2>
        <p>${content.body}</p>
        <div class="overlay-actions">
          ${content.actions
            .map(
              (a) =>
                `<button class="btn ${a.primary ? '' : 'btn-ghost'}" type="button" data-action="${a.id}">${a.label}</button>`,
            )
            .join('')}
        </div>
      </div>
    `
  }

  hideOverlay() {
    this.overlay.classList.add('hidden')
    this.overlay.innerHTML = ''
  }

  onOverlayAction(handler: (id: string) => void) {
    this.overlay.addEventListener('click', (e) => {
      const target = e.target as HTMLElement
      const btn = target.closest('[data-action]') as HTMLElement | null
      if (btn?.dataset.action) handler(btn.dataset.action)
    })
  }
}

function wait(ms: number) {
  return new Promise<void>((resolve) => window.setTimeout(resolve, ms))
}
