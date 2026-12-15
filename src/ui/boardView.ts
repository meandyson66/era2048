import { playMerge, playSpawn } from '../audio/sfx'
import type { AutoMergeEvent } from '../game/board'
import { SIZE } from '../game/config'
import type { Tile, TileMotion } from '../game/tiles'

const SLIDE_MS = 220
const ACTIVE_STEP_MS = 130
const FUSE_MS = 480
const MERGE_MS = 560
const SPAWN_MS = 260
const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)'
const SPRING = 'cubic-bezier(0.34, 1.45, 0.64, 1)'

export class BoardView {
  readonly root: HTMLElement
  private scene: HTMLElement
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
    this.scene = host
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

  setLight(nx: number, ny: number) {
    const x = Math.min(1, Math.max(0, nx))
    const y = Math.min(1, Math.max(0, ny))
    this.scene.style.setProperty('--lx', `${(x * 100).toFixed(1)}%`)
    this.scene.style.setProperty('--ly', `${(y * 100).toFixed(1)}%`)
    this.scene.style.setProperty('--tilt-x', `0deg`)
    this.scene.style.setProperty('--tilt-y', `0deg`)
    this.light.style.background = `
      radial-gradient(
        420px 320px at ${x * 100}% ${y * 100}%,
        rgba(255, 236, 200, 0.16),
        transparent 60%
      )
    `
  }

  private cellMetrics() {
    const layer = this.tilesLayer.getBoundingClientRect()
    const wrap = this.root.querySelector('.board-wrap') as HTMLElement
    const gap =
      parseFloat(getComputedStyle(wrap).getPropertyValue('--tile-gap')) ||
      parseFloat(getComputedStyle(wrap).paddingLeft) ||
      4
    const cellW = Math.max(8, (layer.width - gap * (SIZE - 1)) / SIZE)
    const cellH = Math.max(8, (layer.height - gap * (SIZE - 1)) / SIZE)
    return { cellW, cellH, gap }
  }

  private coords(index: number) {
    const { cellW, cellH, gap } = this.cellMetrics()
    const row = Math.floor(index / SIZE)
    const col = index % SIZE
    return {
      cellW,
      cellH,
      /** @deprecated use cellW — kept for call sites needing a single size */
      cell: cellW,
      gap,
      x: col * (cellW + gap),
      y: row * (cellH + gap),
    }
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
    this.spawnBurst(index)
    playSpawn()
  }

  /** Softly morph a tile into the merged value */
  private async fuseInto(el: HTMLElement, newValue: number, index: number) {
    el.classList.remove('is-fusing', 'is-merged', 'is-new')
    this.paintContent(el, newValue)
    el.classList.add('is-merged')
    this.place(el, index, false)
    this.spawnBurst(index)
    playMerge(newValue)
    await wait(MERGE_MS)
    el.classList.remove('is-merged')
  }

  pulseLaunch() {
    this.wrap.classList.remove('is-launch')
    void this.wrap.offsetWidth
    this.wrap.classList.add('is-launch')
    window.setTimeout(() => this.wrap.classList.remove('is-launch'), 420)
  }

  spawnScoreFloat(index: number, amount: number) {
    if (amount <= 0) return
    const { cellW, cellH, x, y } = this.coords(index)
    const el = document.createElement('div')
    el.className = 'fx-float'
    el.textContent = `+${amount}`
    el.style.left = `${x + cellW / 2}px`
    el.style.top = `${y + cellH * 0.15}px`
    this.fxLayer.appendChild(el)
    window.setTimeout(() => el.remove(), 800)
  }

  private spawnBurst(index: number) {
    const { cellW, cellH, x, y } = this.coords(index)
    const el = document.createElement('div')
    el.className = 'fx-burst'
    el.style.left = `${x + cellW / 2}px`
    el.style.top = `${y + cellH / 2}px`
    this.fxLayer.appendChild(el)
    window.setTimeout(() => el.remove(), 520)
  }

  private paintContent(el: HTMLElement, value: number) {
    el.dataset.v = String(value)
    el.dataset.digits = String(String(value).length)
    el.innerHTML = `
      <div class="tile-face">
        <div class="tile-aura" aria-hidden="true"></div>
        <div class="tile-sheen" aria-hidden="true"></div>
        <div class="tile-copy">
          <div class="tile-value">${value}</div>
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
    const col = activeIndex % SIZE
    const row = Math.floor(activeIndex / SIZE)
    let closestRow = -1
    for (const t of this.latestTiles) {
      if (activeId != null && t.id === activeId) continue
      if (t.index % SIZE !== col) continue
      const r = Math.floor(t.index / SIZE)
      if (r < row && r > closestRow) closestRow = r
    }
    if (closestRow < 0) return 0
    const { y, cellH } = this.coords(closestRow * SIZE + col)
    return y + cellH
  }

  /** Shadow length = gap to the tile above (or to the board top if clear). */
  private updateColumnGuide(index: number, value: number, animate: boolean) {
    const { cellW, x, y } = this.coords(index)
    const tipY = this.guideTipY(index, this.latestActiveId)
    const height = Math.max(8, y - tipY)

    this.guide.classList.remove('hidden')
    this.guide.dataset.v = String(value)
    this.guide.style.width = `${cellW}px`
    this.guide.style.height = `${height}px`
    this.guide.style.transition = animate
      ? `transform ${ACTIVE_STEP_MS}ms ${SPRING}, width ${ACTIVE_STEP_MS}ms ${EASE}, height ${ACTIVE_STEP_MS}ms ${EASE}`
      : 'none'
    // Sit on top of the active tile, extending upward only across the gap
    this.guide.style.transform = `translate3d(${x}px, ${tipY}px, 0)`

    // Restart "shadow runs forward" dash toward the tip
    this.guideRunner.classList.remove('is-running')
    void this.guideRunner.offsetWidth
    this.guideRunner.classList.add('is-running')
  }

  renderSync(tiles: Tile[], activeId: number | null = null) {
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
    this.animating = true
    if (tiles) {
      this.latestTiles = tiles
      this.latestActiveId = id
    }
    const el = this.nodes.get(id)
    if (!el) {
      this.animating = false
      return
    }
    const { cellW, cellH, x, y } = this.coords(from)
    el.style.width = `${cellW}px`
    el.style.height = `${cellH}px`
    el.style.transition = 'none'
    el.style.transform = `translate3d(${x}px, ${y}px, 0)`
    void el.offsetWidth
    const next = this.coords(to)
    el.style.transition = `transform ${ACTIVE_STEP_MS}ms ${SPRING}`
    el.style.transform = `translate3d(${next.x}px, ${next.y}px, 0)`
    el.classList.add('is-active')
    const value = Number(el.dataset.v || 2)
    this.updateColumnGuide(to, value, true)
    await wait(ACTIVE_STEP_MS)
    this.animating = false
  }

  async playMove(motions: TileMotion[], finalTiles: Tile[], scoreGain = 0): Promise<void> {
    this.animating = true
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
    const spawnTile = spawns[0] ?? null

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

    if (spawnTile) {
      const el = this.ensureNode(spawnTile.id, spawnTile.value, spawnTile.to)
      this.paintContent(el, spawnTile.value)
      el.classList.remove('is-merged', 'is-ghost', 'is-fusing')
      el.classList.add('is-new')
      await this.riseFromBottom(el, spawnTile.to)
      el.classList.remove('is-new')
    }

    this.renderSync(finalTiles)
    this.animating = false
  }

  finishMove(tiles: Tile[], activeId: number | null) {
    this.renderSync(tiles, activeId)
  }

  async playAutoMerges(
    events: AutoMergeEvent[],
    finalTiles: Tile[],
    activeId: number | null,
  ) {
    if (!events.length) return
    this.animating = true

    for (const e of events) {
      const keep = this.nodes.get(e.keepId)
      for (let i = 0; i < e.removeIds.length; i++) {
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
        this.nodes.get(id)?.classList.add('is-fusing')
      }
    }

    const fusions: Promise<void>[] = []
    for (const e of events) {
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
            const gone = this.nodes.get(id)
            if (!gone) continue
            gone.remove()
            this.nodes.delete(id)
          }
        }
      })(),
      ...fusions,
    ])

    this.renderSync(finalTiles, activeId)
    this.animating = false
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
