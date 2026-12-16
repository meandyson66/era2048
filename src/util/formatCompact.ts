/**
 * Game-style English compact numbers: 1K / 1M / 1B / 1T …
 * Keeps full digits below 1000. Prefers short labels (1024 → 1K).
 */
export function formatCompact(n: number): string {
  const v = Math.max(0, Math.floor(Number.isFinite(n) ? n : 0))
  if (v < 1_000) return String(v)

  const units: { div: number; suffix: string }[] = [
    { div: 1_000_000_000_000, suffix: 'T' },
    { div: 1_000_000_000, suffix: 'B' },
    { div: 1_000_000, suffix: 'M' },
    { div: 1_000, suffix: 'K' },
  ]

  for (const { div, suffix } of units) {
    if (v < div) continue
    const x = v / div
    // Near-integer → drop decimals (1024 → 1K, not 1.02K)
    if (Math.abs(x - Math.round(x)) < 0.035) {
      return `${Math.round(x)}${suffix}`
    }
    const digits = x >= 100 ? 0 : 1
    let s = x.toFixed(digits)
    s = s.replace(/\.0$/, '')
    return `${s}${suffix}`
  }

  return String(v)
}
