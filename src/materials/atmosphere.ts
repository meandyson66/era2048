import type { MaterialAgeDef } from './types'
import { resolveBackgroundUrl } from './registry'

/** Dual-layer crossfade for era background plates. */
export class MaterialAtmosphere {
  private a: HTMLElement
  private b: HTMLElement
  private usingA = true
  private currentId = ''

  constructor(host: HTMLElement) {
    host.classList.add('material-atmosphere')
    host.innerHTML = `
      <div class="mat-layer is-front" aria-hidden="true"></div>
      <div class="mat-layer" aria-hidden="true"></div>
    `
    this.a = host.children[0] as HTMLElement
    this.b = host.children[1] as HTMLElement
  }

  setAge(age: MaterialAgeDef, animate: boolean) {
    const url = resolveBackgroundUrl(age.id)
    if (!url) return

    if (age.id === this.currentId && this.front().style.backgroundImage) return

    const front = this.front()
    const back = this.back()

    back.style.backgroundImage = `url("${url}")`
    back.style.opacity = '0'
    void back.offsetWidth

    if (!animate || !this.currentId) {
      front.style.backgroundImage = `url("${url}")`
      front.style.opacity = '1'
      back.style.opacity = '0'
      this.currentId = age.id
      return
    }

    back.style.transition = 'opacity 1100ms ease'
    front.style.transition = 'opacity 1100ms ease'
    back.style.opacity = '1'
    front.style.opacity = '0'
    this.usingA = !this.usingA
    this.currentId = age.id

    // After swap, layers flip roles; ensure new front stays opaque
    window.setTimeout(() => {
      this.front().style.opacity = '1'
      this.back().style.opacity = '0'
    }, 1150)
  }

  private front() {
    return this.usingA ? this.a : this.b
  }

  private back() {
    return this.usingA ? this.b : this.a
  }
}
