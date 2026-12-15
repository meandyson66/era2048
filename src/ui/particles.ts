import type { EraDef } from '../game/eras'
import type { ParticleStyle } from '../materials'

type P = {
  x: number
  y: number
  r: number
  vx: number
  vy: number
  a: number
  life: number
  hue: number
}

export class ParticleField {
  private canvas: HTMLCanvasElement
  private ctx: CanvasRenderingContext2D
  private particles: P[] = []
  private density = 18
  private style: ParticleStyle = 'sawdust'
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
    this.style = era.particleStyle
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
    this.particles = Array.from({ length: this.density }, () => this.spawn(w, h, true))
  }

  private spawn(w: number, h: number, anywhere = false): P {
    const style = this.style
    const base: P = {
      x: Math.random() * w,
      y: anywhere ? Math.random() * h : h + Math.random() * 40,
      r: Math.random() * 2.2 + 0.6,
      vx: (Math.random() - 0.5) * 0.4,
      vy: -Math.random() * 0.5 - 0.08,
      a: Math.random() * 0.5 + 0.25,
      life: 1,
      hue: Math.random() * 360,
    }
    if (style === 'sparks') {
      base.vy = -Math.random() * 1.4 - 0.4
      base.vx = (Math.random() - 0.5) * 1.2
      base.r = Math.random() * 1.6 + 0.4
    } else if (style === 'shards') {
      base.r = Math.random() * 3 + 1
      base.vx = (Math.random() - 0.5) * 0.8
      base.vy = -Math.random() * 0.7 - 0.1
    } else if (style === 'dust') {
      base.vy = -Math.random() * 0.25 - 0.04
      base.r = Math.random() * 1.8 + 0.5
    }
    return base
  }

  private draw() {
    const w = window.innerWidth
    const h = window.innerHeight
    const accent =
      getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#c4a574'
    this.ctx.clearRect(0, 0, w, h)

    for (const p of this.particles) {
      p.x += p.vx
      p.y += p.vy
      if (this.style === 'sparks') p.vy += 0.02
      if (this.style === 'shards') p.hue += 1.5

      if (p.y < -8 || p.y > h + 40 || p.x < -20 || p.x > w + 20) {
        Object.assign(p, this.spawn(w, h))
      }

      this.ctx.globalAlpha = p.a
      if (this.style === 'shards') {
        this.ctx.fillStyle = `hsl(${p.hue}, 85%, 70%)`
        this.ctx.beginPath()
        this.ctx.moveTo(p.x, p.y - p.r)
        this.ctx.lineTo(p.x + p.r * 0.7, p.y + p.r * 0.5)
        this.ctx.lineTo(p.x - p.r * 0.7, p.y + p.r * 0.5)
        this.ctx.closePath()
        this.ctx.fill()
      } else if (this.style === 'sparks') {
        this.ctx.strokeStyle = accent
        this.ctx.lineWidth = 1.2
        this.ctx.beginPath()
        this.ctx.moveTo(p.x, p.y)
        this.ctx.lineTo(p.x - p.vx * 4, p.y - p.vy * 4)
        this.ctx.stroke()
      } else {
        this.ctx.fillStyle = accent
        this.ctx.beginPath()
        this.ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2)
        this.ctx.fill()
      }
    }
    this.ctx.globalAlpha = 1
  }
}
