import type { EraDef } from '../game/eras'

export class ParticleField {
  private canvas: HTMLCanvasElement
  private ctx: CanvasRenderingContext2D
  private particles: { x: number; y: number; r: number; vx: number; vy: number; a: number }[] = []
  private density = 18
  private raf = 0
  private reduced = false

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('canvas unsupported')
    this.ctx = ctx
    this.reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    this.resize()
    window.addEventListener('resize', () => this.resize())
  }

  setEra(era: EraDef) {
    const coarse = window.matchMedia('(pointer: coarse)').matches
    const narrow = window.matchMedia('(max-width: 640px)').matches
    let density = era.particleDensity
    if (this.reduced) density = Math.min(8, density / 3)
    else if (coarse || narrow) density = Math.round(density * 0.55)
    this.density = density
    this.seed()
  }

  start() {
    if (this.raf) return
    const tick = () => {
      this.draw()
      this.raf = requestAnimationFrame(tick)
    }
    this.raf = requestAnimationFrame(tick)
  }

  stop() {
    cancelAnimationFrame(this.raf)
    this.raf = 0
  }

  private resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    this.canvas.width = Math.floor(window.innerWidth * dpr)
    this.canvas.height = Math.floor(window.innerHeight * dpr)
    this.canvas.style.width = `${window.innerWidth}px`
    this.canvas.style.height = `${window.innerHeight}px`
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    this.seed()
  }

  private seed() {
    const w = window.innerWidth
    const h = window.innerHeight
    this.particles = Array.from({ length: this.density }, () => ({
      x: Math.random() * w,
      y: Math.random() * h,
      r: Math.random() * 2.4 + 0.8,
      vx: (Math.random() - 0.5) * 0.35,
      vy: -Math.random() * 0.45 - 0.08,
      a: Math.random() * 0.55 + 0.25,
    }))
  }

  private draw() {
    const w = window.innerWidth
    const h = window.innerHeight
    const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#e8a45a'
    this.ctx.clearRect(0, 0, w, h)

    for (const p of this.particles) {
      p.x += p.vx
      p.y += p.vy
      if (p.y < -4) {
        p.y = h + 4
        p.x = Math.random() * w
      }
      if (p.x < -4) p.x = w + 4
      if (p.x > w + 4) p.x = -4

      this.ctx.beginPath()
      this.ctx.fillStyle = accent
      this.ctx.globalAlpha = p.a
      this.ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2)
      this.ctx.fill()
    }
    this.ctx.globalAlpha = 1
  }
}
