/** Soft procedural SFX via Web Audio — no external files. */

let ctx: AudioContext | null = null
let unlocked = false
let muted = false

function ac(): AudioContext | null {
  if (typeof window === 'undefined') return null
  if (!ctx) {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    ctx = new Ctx()
  }
  return ctx
}

export function unlockAudio() {
  const c = ac()
  if (!c) return
  if (c.state === 'suspended') void c.resume()
  unlocked = true
}

export function setMuted(v: boolean) {
  muted = v
}

export function isMuted() {
  return muted
}

function envGain(
  c: AudioContext,
  start: number,
  peak: number,
  attack: number,
  release: number,
): GainNode {
  const g = c.createGain()
  g.gain.setValueAtTime(0.0001, start)
  g.gain.exponentialRampToValueAtTime(peak, start + attack)
  g.gain.exponentialRampToValueAtTime(0.0001, start + attack + release)
  return g
}

function tone(
  freq: number,
  dur: number,
  type: OscillatorType,
  peak = 0.08,
  attack = 0.01,
  detune = 0,
) {
  if (muted || !unlocked) return
  const c = ac()
  if (!c) return
  const t0 = c.currentTime
  const osc = c.createOscillator()
  const g = envGain(c, t0, peak, attack, Math.max(0.04, dur - attack))
  const filter = c.createBiquadFilter()
  filter.type = 'lowpass'
  filter.frequency.value = Math.min(4200, freq * 4)
  osc.type = type
  osc.frequency.value = freq
  osc.detune.value = detune
  osc.connect(filter)
  filter.connect(g)
  g.connect(c.destination)
  osc.start(t0)
  osc.stop(t0 + dur + 0.02)
}

function noiseBurst(dur: number, peak = 0.04) {
  if (muted || !unlocked) return
  const c = ac()
  if (!c) return
  const t0 = c.currentTime
  const len = Math.floor(c.sampleRate * dur)
  const buffer = c.createBuffer(1, len, c.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len)
  const src = c.createBufferSource()
  src.buffer = buffer
  const filter = c.createBiquadFilter()
  filter.type = 'bandpass'
  filter.frequency.value = 900
  filter.Q.value = 0.7
  const g = envGain(c, t0, peak, 0.008, dur)
  src.connect(filter)
  filter.connect(g)
  g.connect(c.destination)
  src.start(t0)
}

/** Soft step when sliding the active tile */
export function playShift() {
  tone(520, 0.07, 'sine', 0.045, 0.005)
  tone(780, 0.05, 'triangle', 0.02, 0.004, 8)
}

/** Whoosh when launching upward */
export function playLaunch() {
  if (muted || !unlocked) return
  const c = ac()
  if (!c) return
  const t0 = c.currentTime
  const osc = c.createOscillator()
  const g = c.createGain()
  osc.type = 'sine'
  osc.frequency.setValueAtTime(180, t0)
  osc.frequency.exponentialRampToValueAtTime(720, t0 + 0.22)
  g.gain.setValueAtTime(0.0001, t0)
  g.gain.exponentialRampToValueAtTime(0.07, t0 + 0.04)
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.28)
  osc.connect(g)
  g.connect(c.destination)
  osc.start(t0)
  osc.stop(t0 + 0.3)
  noiseBurst(0.18, 0.03)
}

/** Soft fusion bloom when two tiles become one */
export function playMerge(value = 4) {
  if (muted || !unlocked) return
  const c = ac()
  if (!c) return
  const t0 = c.currentTime
  const base = 230 + Math.log2(Math.max(2, value)) * 55

  // gentle dissolve smear
  const smear = c.createOscillator()
  const sg = c.createGain()
  smear.type = 'sine'
  smear.frequency.setValueAtTime(base * 1.15, t0)
  smear.frequency.exponentialRampToValueAtTime(base * 0.85, t0 + 0.22)
  sg.gain.setValueAtTime(0.0001, t0)
  sg.gain.exponentialRampToValueAtTime(0.04, t0 + 0.05)
  sg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.28)
  smear.connect(sg)
  sg.connect(c.destination)
  smear.start(t0)
  smear.stop(t0 + 0.3)

  // warm rising triad
  const delays = [0.12, 0.2, 0.28]
  const ratios = [1, 5 / 4, 3 / 2]
  delays.forEach((d, i) => {
    const osc = c.createOscillator()
    const g = c.createGain()
    osc.type = i === 0 ? 'triangle' : 'sine'
    osc.frequency.value = base * ratios[i]
    g.gain.setValueAtTime(0.0001, t0 + d)
    g.gain.exponentialRampToValueAtTime(0.05 - i * 0.01, t0 + d + 0.05)
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.34)
    osc.connect(g)
    g.connect(c.destination)
    osc.start(t0 + d)
    osc.stop(t0 + d + 0.38)
  })
}

/** Soft bloom when a new tile rises */
export function playSpawn() {
  tone(660, 0.12, 'sine', 0.05, 0.01)
  tone(990, 0.1, 'triangle', 0.025, 0.012)
}

/** Gentle chime on era / win moments */
export function playWin() {
  ;[523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
    window.setTimeout(() => tone(f, 0.28, 'sine', 0.06, 0.02), i * 90)
  })
}
