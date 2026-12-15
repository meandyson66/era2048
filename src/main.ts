import './styles/tokens.css'
import './styles/layout.css'
import './styles/tiles.css'
import './styles/eras.css'

import { isMuted, playLaunch, playShift, playWin, setMuted, unlockAudio } from './audio/sfx'
import {
  applyAutoMerges,
  canMove,
  cloneSnapshot,
  findAdjacentAutoMerges,
  hasWon,
  moveActiveHorizontal,
  moveTiles,
  type GameSnapshot,
} from './game/board'
import { boardFromTiles, resetTileIds } from './game/tiles'
import { eraForValue, maxTile } from './game/eras'
import { spawnInitialTiles } from './game/spawn'
import { BoardView } from './ui/boardView'
import { Hud } from './ui/hud'
import { createIntro } from './ui/intro'
import { ParticleField } from './ui/particles'

const BEST_KEY = 'era2048-best-8'
const INTRO_KEY = 'era2048-intro-seen'

const app = document.querySelector<HTMLDivElement>('#app')!
app.innerHTML = `
  <div class="atmosphere" aria-hidden="true"></div>
  <canvas id="particles" aria-hidden="true"></canvas>
  <div class="era-flash" aria-hidden="true"></div>
  <div id="stage"></div>
`

const stage = app.querySelector<HTMLDivElement>('#stage')!
const flashEl = app.querySelector<HTMLDivElement>('.era-flash')!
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
let currentEraId = ''
let gameMounted = false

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
  document.documentElement.dataset.era = era.id
  document.body.classList.toggle('singularity-pulse', era.id === 'singularity')
  particles.setEra(era)

  const shifted = forceShift || era.id !== currentEraId
  if (shifted && currentEraId !== '' && era.id !== currentEraId) {
    flashEl.classList.remove('is-on')
    void flashEl.offsetWidth
    flashEl.classList.add('is-on')
    if (era.id === 'singularity') {
      document.body.classList.remove('is-on')
      void document.body.offsetWidth
      document.body.classList.add('is-on')
      window.setTimeout(() => document.body.classList.remove('is-on'), 1400)
    }
  }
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
      body: '2048 已折叠完成。要继续深潜吗？',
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

/** Left/right: only the new bottom tile */
async function shiftActive(dir: 'left' | 'right') {
  if (inputLocked || boardView.isAnimating || !gameMounted) return
  if (state.over || (state.won && !state.continued)) return
  if (state.activeId == null) return

  const result = moveActiveHorizontal(state.tiles, state.activeId, dir)
  if (!result.moved) return

  state.tiles = result.tiles
  inputLocked = true
  playShift()
  await boardView.slideTile(state.activeId, result.from, result.to, state.tiles)
  const active = state.tiles.find((t) => t.id === state.activeId)
  boardView.setActive(state.activeId, active?.index ?? null, active?.value ?? 2, state.tiles)
  inputLocked = false
}

/** Release / up: whole board goes up, then a new controllable tile rises */
async function launchUp() {
  if (inputLocked || boardView.isAnimating || !gameMounted) return
  if (state.over) return
  if (state.won && !state.continued) return

  const result = moveTiles(state.tiles, 'up', {
    alreadyWon: state.won,
    continued: state.continued,
  })
  if (!result.moved) return

  const prevWon = state.won
  previous = cloneSnapshot(state)
  state = {
    tiles: result.tiles,
    activeId: result.spawnedId,
    score: state.score + result.scoreGain,
    won: result.won || state.won,
    over: false,
    continued: state.continued,
  }

  const newlyWon = state.won && !prevWon
  if (newlyWon && !state.continued) {
    state.over = false
  } else {
    state.over = !canMove(board())
  }

  persistBest()
  inputLocked = true
  hud.setScore(state.score, best, result.scoreGain > 0)
  hud.setRewindEnabled(rewindAvailable, previous !== null)
  applyEra()
  playLaunch()
  if (newlyWon) playWin()

  await boardView.playMove(result.motions, state.tiles, result.scoreGain)
  boardView.finishMove(state.tiles, state.activeId)
  await runAutoMergeCascade()
  inputLocked = false
  refreshOverlays()
}

/** Adjacent same values on the board auto-merge (active bottom tile excluded). */
async function runAutoMergeCascade() {
  for (let guard = 0; guard < 48; guard++) {
    const events = findAdjacentAutoMerges(state.tiles, state.activeId)
    if (!events.length) break

    const gain = events.reduce((sum, e) => sum + e.newValue, 0)
    state.tiles = applyAutoMerges(state.tiles, events)
    state.score += gain
    if (!state.won && hasWon(board())) state.won = true

    persistBest()
    hud.setScore(state.score, best, true)
    applyEra()
    await boardView.playAutoMerges(events, state.tiles, state.activeId)
  }

  if (!(state.won && !state.continued)) {
    state.over = !canMove(board())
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
  let lastShiftX = 0
  let pendingUp = false
  // One cell per threshold cross while dragging
  const SHIFT_STEP = 36

  const waitReady = async () => {
    while (inputLocked || boardView.isAnimating) {
      await new Promise<void>((r) => requestAnimationFrame(() => r()))
    }
  }

  const begin = (x: number) => {
    if (inputLocked || boardView.isAnimating || pendingUp) return
    tracking = true
    lastShiftX = x
  }

  const drag = async (x: number) => {
    if (!tracking || inputLocked || boardView.isAnimating) return
    const dx = x - lastShiftX
    if (Math.abs(dx) < SHIFT_STEP) return
    lastShiftX = x
    await shiftActive(dx > 0 ? 'right' : 'left')
  }

  const release = async () => {
    if (!tracking && !pendingUp) return
    tracking = false
    pendingUp = true
    await waitReady()
    await launchUp()
    pendingUp = false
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
      void drag(e.touches[0].clientX)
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
    void drag(e.clientX)
  })

  swipeSurface.addEventListener('pointerup', (e) => {
    if (e.pointerType === 'touch') return
    void release()
  })

  swipeSurface.addEventListener('pointercancel', () => {
    tracking = false
  })

  window.addEventListener(
    'pointermove',
    (e) => {
      if (!gameMounted) return
      const rect = boardHost.getBoundingClientRect()
      if (!rect.width || !rect.height) return
      boardView.setLight((e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height)
    },
    { passive: true },
  )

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

function boot() {
  applyEra(true)
  const seen = localStorage.getItem(INTRO_KEY) === '1'
  if (seen) {
    showGame()
  } else {
    stage.append(createIntro(showGame))
  }
  bindInput()
}

boot()
