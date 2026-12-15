import './styles/tokens.css'
import './styles/layout.css'
import './styles/tiles.css'
import './styles/eras.css'
import './styles/materials.css'

import { isMuted, playLaunch, playShift, playWin, setMuted, unlockAudio } from './audio/sfx'
import {
  activeFreeColRange,
  applyAutoMerges,
  canMove,
  cloneSnapshot,
  compactTilesUp,
  findAdjacentAutoMerges,
  hasWon,
  moveActiveHorizontal,
  moveActiveToCol,
  moveTiles,
  type GameSnapshot,
} from './game/board'
import { COLS, ROWS, WIN_VALUE } from './game/config'
import { boardFromTiles, createTile, resetTileIds } from './game/tiles'
import { eraForValue, maxTile } from './game/eras'
import { spawnInitialTiles, spawnTile } from './game/spawn'
import {
  applyAgeTheme,
  ensureMaterialsReady,
  MaterialAtmosphere,
} from './materials'
import { BoardView } from './ui/boardView'
import { Hud } from './ui/hud'
import { createIntro } from './ui/intro'
import { ParticleField } from './ui/particles'

const BEST_KEY = 'era2048-best-8x12'
const INTRO_KEY = 'era2048-intro-seen'

const splashSrc = `${import.meta.env.BASE_URL}splash/era2048-splash.png`

const app = document.querySelector<HTMLDivElement>('#app')!
app.innerHTML = `
  <div class="atmosphere material-atmosphere" aria-hidden="true"></div>
  <canvas id="particles" aria-hidden="true"></canvas>
  <div class="era-flash" aria-hidden="true"></div>
  <div class="materials-boot" id="materials-boot">
    <div class="materials-boot-brand">
      <img class="materials-boot-logo" src="${splashSrc}" alt="Era2048" width="512" height="512" decoding="async" />
      <div
        class="materials-boot-load"
        role="progressbar"
        aria-valuemin="0"
        aria-valuemax="100"
        aria-valuenow="0"
        aria-label="材质加载进度"
      >
        <div class="materials-boot-track">
          <div class="materials-boot-fill" id="materials-boot-fill"></div>
        </div>
        <div class="materials-boot-meta">
          <span id="materials-boot-label">锻造材质中…</span>
          <span id="materials-boot-pct">0%</span>
        </div>
      </div>
    </div>
  </div>
  <div id="stage"></div>
`

const stage = app.querySelector<HTMLDivElement>('#stage')!
const flashEl = app.querySelector<HTMLDivElement>('.era-flash')!
const bootEl = app.querySelector<HTMLDivElement>('#materials-boot')!
const bootFill = app.querySelector<HTMLDivElement>('#materials-boot-fill')!
const bootPct = app.querySelector<HTMLSpanElement>('#materials-boot-pct')!
const bootLabel = app.querySelector<HTMLSpanElement>('#materials-boot-label')!
const bootLoad = app.querySelector<HTMLDivElement>('.materials-boot-load')!

function setBootProgress(ratio: number, loaded?: number, total?: number) {
  const pct = Math.max(0, Math.min(100, Math.round(ratio * 100)))
  bootFill.style.width = `${pct}%`
  bootPct.textContent = `${pct}%`
  bootLoad.setAttribute('aria-valuenow', String(pct))
  if (total && total > 0 && loaded != null) {
    bootLabel.textContent = pct >= 100 ? '准备就绪' : `锻造材质中… ${loaded}/${total}`
  } else {
    bootLabel.textContent = pct >= 100 ? '准备就绪' : '锻造材质中…'
  }
}
const atmosphere = new MaterialAtmosphere(app.querySelector('.atmosphere')!)
const particles = new ParticleField(app.querySelector('#particles')!)
particles.start()

function freshState(): GameSnapshot {
  resetTileIds()
  const tiles = spawnInitialTiles()
  return {
    tiles,
    activeId: tiles[0]?.id ?? null,
    score: 0,
    won: false,
    over: false,
    continued: false,
  }
}

let state: GameSnapshot = freshState()
let best = Number(localStorage.getItem(BEST_KEY) || 0)
let previous: GameSnapshot | null = null
let rewindAvailable = true
let inputLocked = false
/** True only during the upward board slide (not during fuses). */
let launchLocked = false
/** True while background fuse cascade runs — blocks another launch, not left/right. */
let mergeBusy = false
let currentEraId = ''
let gameMounted = false

/** Keep the live controllable tile when cascade rewrites `state.tiles`. */
function withLiveActive(tiles: typeof state.tiles): typeof state.tiles {
  if (state.activeId == null) return tiles
  const live = state.tiles.find((t) => t.id === state.activeId)
  if (!live) return tiles
  if (!tiles.some((t) => t.id === live.id)) return [...tiles, live]
  return tiles.map((t) => (t.id === live.id ? { ...live } : t))
}

const hud = new Hud()
const boardHost = document.createElement('div')
const boardView = new BoardView(boardHost)
const gameScreen = document.createElement('section')
gameScreen.className = 'screen game-screen hidden'
gameScreen.innerHTML = `<div class="game"></div>`
const gameRoot = gameScreen.querySelector('.game')!
gameRoot.append(hud.root, boardHost)
stage.append(gameScreen)

boardView.setLight(0.35, 0.28)

function board() {
  return boardFromTiles(state.tiles)
}

function applyEra(forceShift = false) {
  const top = maxTile(board()) || 2
  const era = eraForValue(top)
  applyAgeTheme(era)
  particles.setEra(era)

  const shifted = forceShift || era.id !== currentEraId
  if (shifted && currentEraId !== '' && era.id !== currentEraId) {
    flashEl.classList.remove('is-on')
    void flashEl.offsetWidth
    flashEl.classList.add('is-on')
  }
  atmosphere.setAge(era, shifted && currentEraId !== '')
  const shouldAnimateLine = shifted && currentEraId !== ''
  currentEraId = era.id
  hud.setEraLine(`${era.name} · ${era.whisper}`, shouldAnimateLine)
}

function persistBest() {
  if (state.score > best) {
    best = state.score
    localStorage.setItem(BEST_KEY, String(best))
  }
}

function refreshOverlays() {
  if (state.over) {
    boardView.showOverlay({
      title: '时间停滞',
      body: '没有可折叠的缝隙了。',
      actions: [{ id: 'restart', label: '再来一局', primary: true }],
    })
    return
  }

  if (state.won && !state.continued) {
    boardView.showOverlay({
      title: '抵达奇点',
      body: `${WIN_VALUE} 已折叠完成。要继续深潜吗？`,
      actions: [
        { id: 'continue', label: '继续', primary: true },
        { id: 'restart', label: '新局' },
      ],
    })
    return
  }

  boardView.hideOverlay()
}

function syncHud(bumpScore = false) {
  hud.setScore(state.score, best, bumpScore)
  hud.setRewindEnabled(rewindAvailable, previous !== null)
  applyEra()
  refreshOverlays()
  const active = state.activeId != null ? state.tiles.find((t) => t.id === state.activeId) : null
  boardView.setActive(state.activeId, active?.index ?? null, active?.value ?? 2, state.tiles)
}

function renderSync() {
  boardView.renderSync(state.tiles, state.activeId)
  syncHud()
}

async function newGame() {
  state = freshState()
  previous = null
  rewindAvailable = true
  inputLocked = true
  currentEraId = ''
  applyEra(true)
  syncHud()
  await boardView.renderRising(state.tiles, state.activeId)
  inputLocked = false
  syncHud()
}

function rewind() {
  if (!rewindAvailable || !previous || inputLocked || boardView.isAnimating) return
  state = cloneSnapshot(previous)
  previous = null
  rewindAvailable = false
  currentEraId = ''
  applyEra(true)
  renderSync()
}

/** Left/right: only the new bottom tile (allowed during background merges). */
async function shiftActive(dir: 'left' | 'right') {
  if (launchLocked || inputLocked || !gameMounted) return
  if (state.over || (state.won && !state.continued)) return
  if (state.activeId == null) return

  const result = moveActiveHorizontal(state.tiles, state.activeId, dir)
  if (!result.moved) return

  state.tiles = result.tiles
  playShift()
  await boardView.slideTile(state.activeId, result.from, result.to, state.tiles)
  const active = state.tiles.find((t) => t.id === state.activeId)
  boardView.setActive(state.activeId, active?.index ?? null, active?.value ?? 2, state.tiles)
}

/** Release / up: slide, spawn immediately, fuse in background (left/right stays free). */
async function launchUp() {
  if (launchLocked || mergeBusy || inputLocked || !gameMounted) return
  if (state.over) return
  if (state.won && !state.continued) return

  const result = moveTiles(state.tiles, 'up', {
    alreadyWon: state.won,
    continued: state.continued,
    spawn: false,
  })
  if (!result.moved) return

  const prevWon = state.won
  previous = cloneSnapshot(state)
  state = {
    tiles: result.tiles,
    activeId: null,
    score: state.score + result.scoreGain,
    won: result.won || state.won,
    over: false,
    continued: state.continued,
  }

  persistBest()
  launchLocked = true
  hud.setScore(state.score, best, false)
  hud.setRewindEnabled(rewindAvailable, previous !== null)
  applyEra()
  playLaunch()

  try {
    await boardView.playMove(result.motions, state.tiles, result.scoreGain)
    boardView.finishMove(state.tiles, null)
  } finally {
    launchLocked = false
  }

  const roseIds = new Set<number>()
  for (const m of result.motions) {
    if (m.spawn || m.absorbed) continue
    if (m.from !== m.to) roseIds.add(m.id)
  }

  await new Promise<void>((r) => window.setTimeout(r, 36))

  // Spawn immediately — player can slide while fuses run
  const spawned = spawnTile(boardFromTiles(state.tiles))
  if (spawned) {
    const baby = createTile(spawned.value, spawned.index)
    state.tiles = [...state.tiles, baby]
    state.activeId = baby.id
    boardView.playSpawn(baby.id, baby.value, baby.index)
  }

  mergeBusy = true
  void (async () => {
    try {
      await runAutoMergeCascade(roseIds)
      if (!state.won && hasWon(board())) state.won = true
      const newlyWon = state.won && !prevWon
      if (newlyWon) playWin()
      if (newlyWon && !state.continued) {
        state.over = false
      } else if (!(state.won && !state.continued)) {
        state.over = !canMove(board())
      }
      boardView.finishMove(state.tiles, state.activeId)
      refreshOverlays()
    } finally {
      mergeBusy = false
    }
  })()
}

/** Background cascade — preserves live active tile; does not lock left/right. */
async function runAutoMergeCascade(preferKeepIds: Set<number> = new Set()) {
  const prefer = new Set(preferKeepIds)

  for (let guard = 0; guard < 48; guard++) {
    const packed = compactTilesUp(state.tiles, state.activeId)
    if (packed.moved) {
      for (const s of packed.shifts) prefer.add(s.id)
      state.tiles = withLiveActive(packed.tiles)
      await boardView.playCompacts(packed.shifts, state.tiles, state.activeId)
    }

    const events = findAdjacentAutoMerges(state.tiles, state.activeId, prefer)
    if (!events.length) break

    const gain = events.reduce((sum, e) => sum + e.newValue, 0)
    state.tiles = withLiveActive(applyAutoMerges(state.tiles, events))
    state.score += gain
    if (!state.won && hasWon(board())) state.won = true

    for (const e of events) prefer.add(e.keepId)

    persistBest()
    hud.setScore(state.score, best, true)
    applyEra()
    await boardView.playAutoMerges(events, state.tiles, state.activeId)
  }

  const finalPack = compactTilesUp(state.tiles, state.activeId)
  if (finalPack.moved) {
    state.tiles = withLiveActive(finalPack.tiles)
    await boardView.playCompacts(finalPack.shifts, state.tiles, state.activeId)
  }
}

function bindInput() {
  const armAudio = () => unlockAudio()
  window.addEventListener('pointerdown', armAudio, { once: true })
  window.addEventListener('keydown', armAudio, { once: true })
  window.addEventListener('touchstart', armAudio, { once: true })

  window.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
      e.preventDefault()
      void shiftActive('left')
      return
    }
    if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
      e.preventDefault()
      void shiftActive('right')
      return
    }
    if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W' || e.key === ' ') {
      e.preventDefault()
      void launchUp()
    }
  })

  let tracking = false
  let pendingUp = false
  let originFingerX = 0
  let originTileX = 0
  let originCol = 0
  let dragMinCol = 0
  let dragMaxCol = COLS - 1
  let dragLogicalCol = 0
  let dragValue = 2

  const waitReady = async () => {
    while (launchLocked || inputLocked) {
      await new Promise<void>((r) => requestAnimationFrame(() => r()))
    }
  }

  const begin = (x: number) => {
    // Allow drag during background merges; only block during the up-slide
    if (launchLocked || inputLocked) return
    if (state.activeId == null) return
    const active = state.tiles.find((t) => t.id === state.activeId)
    if (!active) return
    const range = activeFreeColRange(state.tiles, state.activeId)
    if (!range) return

    tracking = true
    originFingerX = x
    originTileX = boardView.getIndexX(active.index)
    originCol = range.origin
    dragMinCol = range.min
    dragMaxCol = range.max
    dragLogicalCol = range.origin
    dragValue = active.value
  }

  const drag = (x: number) => {
    if (!tracking || launchLocked || inputLocked) return
    if (state.activeId == null) return

    const pitch = boardView.getColumnPitch()
    if (pitch <= 0) return

    const bottom = ROWS - 1
    const minX = boardView.getIndexX(bottom * COLS + dragMinCol)
    const maxX = boardView.getIndexX(bottom * COLS + dragMaxCol)
    const pixelX = Math.max(minX, Math.min(maxX, originTileX + (x - originFingerX)))

    const logicalCol = Math.max(
      dragMinCol,
      Math.min(dragMaxCol, Math.round(originCol + (x - originFingerX) / pitch)),
    )
    boardView.dragActivePixel(
      state.activeId,
      pixelX,
      bottom * COLS + logicalCol,
      dragValue,
    )

    if (logicalCol !== dragLogicalCol) {
      const result = moveActiveToCol(state.tiles, state.activeId, logicalCol)
      if (result.moved) {
        state.tiles = result.tiles
        dragLogicalCol = logicalCol
        playShift()
      }
    }
  }

  const release = async () => {
    if (!tracking && !pendingUp) return
    const wasTracking = tracking
    tracking = false

    if (wasTracking && state.activeId != null) {
      const active = state.tiles.find((t) => t.id === state.activeId)
      if (active) {
        boardView.settleActive(state.activeId, active.index, active.value, state.tiles)
      }
    }

    // Don't hold pendingUp across the whole fuse cascade — that blocked the next drag
    if (mergeBusy || launchLocked) return
    pendingUp = true
    await waitReady()
    pendingUp = false
    void launchUp()
  }

  const swipeSurface = gameScreen

  swipeSurface.addEventListener(
    'touchstart',
    (e) => {
      const t = e.target as HTMLElement
      if (t.closest('button')) return
      if (e.touches.length !== 1) return
      begin(e.touches[0].clientX)
    },
    { passive: true },
  )

  swipeSurface.addEventListener(
    'touchmove',
    (e) => {
      if (!tracking) return
      e.preventDefault()
      drag(e.touches[0].clientX)
    },
    { passive: false },
  )

  swipeSurface.addEventListener('touchend', () => void release(), { passive: true })
  swipeSurface.addEventListener('touchcancel', () => {
    tracking = false
  })

  swipeSurface.addEventListener('pointerdown', (e) => {
    const t = e.target as HTMLElement
    if (t.closest('button')) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    if (e.pointerType === 'touch') return
    begin(e.clientX)
    swipeSurface.setPointerCapture(e.pointerId)
  })

  swipeSurface.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return
    if (!tracking) return
    drag(e.clientX)
  })

  swipeSurface.addEventListener('pointerup', (e) => {
    if (e.pointerType === 'touch') return
    void release()
  })

  swipeSurface.addEventListener('pointercancel', () => {
    tracking = false
  })

  window.addEventListener('resize', () => {
    if (gameMounted) boardView.renderSync(state.tiles, state.activeId)
  })
}

hud.onRewind(rewind)
hud.onNewGame(() => void newGame())
hud.onMuteToggle(() => {
  unlockAudio()
  setMuted(!isMuted())
  return isMuted()
})
boardView.onOverlayAction((id) => {
  if (id === 'restart') void newGame()
  if (id === 'continue') {
    state.continued = true
    state.over = !canMove(board())
    renderSync()
  }
})

function showGame() {
  localStorage.setItem(INTRO_KEY, '1')
  const intro = stage.querySelector('.intro-screen')
  intro?.remove()
  gameScreen.classList.remove('hidden')
  gameMounted = true
  void newGame()
}

function markNativeShell() {
  try {
    const cap = (
      window as unknown as {
        Capacitor?: { isNativePlatform?: () => boolean }
      }
    ).Capacitor
    if (cap?.isNativePlatform?.()) {
      document.documentElement.classList.add('is-native')
    }
  } catch {
    /* web */
  }
}

function bindViewportFit() {
  const relayout = () => {
    if (!gameMounted) return
    boardView.renderSync(state.tiles, state.activeId)
  }
  // Android WebView viewport can change without a window resize
  window.visualViewport?.addEventListener('resize', relayout)
  window.visualViewport?.addEventListener('scroll', relayout)
  window.addEventListener('orientationchange', () => {
    window.setTimeout(relayout, 80)
  })
}

async function boot() {
  markNativeShell()
  bindViewportFit()
  setBootProgress(0)
  try {
    await ensureMaterialsReady(({ ratio, loaded, total }) => {
      setBootProgress(ratio, loaded, total)
    })
    setBootProgress(1)
  } catch (err) {
    console.error(err)
    bootLabel.textContent = '加载出错，正在进入…'
  }
  bootEl.remove()
  applyEra(true)
  const seen = localStorage.getItem(INTRO_KEY) === '1'
  if (seen) {
    showGame()
  } else {
    stage.append(createIntro(showGame))
  }
  bindInput()
}

void boot()
