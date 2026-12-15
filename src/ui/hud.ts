/** Compact HUD numbers so 10-digit scores do not blow the fixed score boxes. */
function formatScore(n: number): string {
  const v = Math.max(0, Math.floor(Number.isFinite(n) ? n : 0))
  if (v < 10_000) return String(v)
  if (v < 100_000_000) {
    const w = v / 10_000
    const digits = w >= 100 ? 0 : w >= 10 ? 1 : 2
    return `${w.toFixed(digits)}万`
  }
  const y = v / 100_000_000
  const digits = y >= 100 ? 0 : y >= 10 ? 1 : 2
  return `${y.toFixed(digits)}亿`
}

export class Hud {
  readonly root: HTMLElement
  private scoreEl: HTMLElement
  private bestEl: HTMLElement
  private rewindBtn: HTMLButtonElement
  private muteBtn: HTMLButtonElement
  private scoreRaw = 0

  constructor() {
    this.root = document.createElement('div')
    this.root.className = 'hud'
    this.root.innerHTML = `
      <div class="scores">
        <div class="score-box"><span>分数</span><strong data-score>0</strong></div>
        <div class="score-box"><span>最高</span><strong data-best>0</strong></div>
      </div>
      <div class="toolbar">
        <button class="btn btn-hud" type="button" data-mute title="音效">音效</button>
        <button class="btn btn-hud" type="button" data-rewind title="回溯">回溯</button>
        <button class="btn btn-hud" type="button" data-new title="新局">新局</button>
      </div>
    `
    this.scoreEl = this.root.querySelector('[data-score]')!
    this.bestEl = this.root.querySelector('[data-best]')!
    this.rewindBtn = this.root.querySelector('[data-rewind]')!
    this.muteBtn = this.root.querySelector('[data-mute]')!
  }

  setScore(score: number, best: number, bump = false) {
    const prev = this.scoreRaw
    this.scoreRaw = score
    this.scoreEl.textContent = formatScore(score)
    this.scoreEl.title = String(Math.max(0, Math.floor(score)))
    this.bestEl.textContent = formatScore(best)
    this.bestEl.title = String(Math.max(0, Math.floor(best)))
    if (bump && score > prev) {
      const box = this.scoreEl.closest('.score-box')
      box?.classList.remove('is-bump')
      void (box as HTMLElement | null)?.offsetWidth
      box?.classList.add('is-bump')
      window.setTimeout(() => box?.classList.remove('is-bump'), 420)
    }
  }

  setEraLine(_text: string, _shift = false) {
    // Top bar is minimal — era atmosphere still updates via CSS / particles
  }

  setRewindEnabled(available: boolean, hasPrevious: boolean) {
    this.rewindBtn.disabled = !(available && hasPrevious)
    // Keep label width stable — swapping 回溯/已用 was shifting the toolbar
    this.rewindBtn.textContent = '回溯'
    this.rewindBtn.title = available ? '回溯' : '本局已用完回溯'
  }

  onRewind(handler: () => void) {
    this.rewindBtn.addEventListener('click', handler)
  }

  onNewGame(handler: () => void) {
    this.root.querySelector('[data-new]')!.addEventListener('click', () => handler())
  }

  onMuteToggle(handler: () => boolean) {
    this.muteBtn.addEventListener('click', () => {
      const muted = handler()
      this.muteBtn.textContent = muted ? '静音' : '音效'
    })
  }
}
