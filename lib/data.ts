import type { Bar } from './types'

export interface ParseResult {
  bars: Bar[]
  error: string | null
  rows: number
}

// Parses OHLCV CSV. Accepts common header names (case-insensitive) and the
// Date,Open,High,Low,Close,Volume format exported by Yahoo Finance / Stooq.
// If a header row is missing it assumes Date,Open,High,Low,Close,Volume order.
export function parseCsv(text: string): ParseResult {
  const lines = text
    .trim()
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0)
  if (lines.length < 2) {
    return { bars: [], error: 'CSV needs a header and at least one data row.', rows: 0 }
  }

  const first = splitRow(lines[0])
  const looksLikeHeader = first.some((c) => /[a-zA-Z]/.test(c))
  const header = looksLikeHeader ? first.map((c) => c.trim().toLowerCase()) : null
  const startRow = looksLikeHeader ? 1 : 0

  const col = (names: string[], fallback: number) => {
    if (!header) return fallback
    for (const nm of names) {
      const idx = header.indexOf(nm)
      if (idx >= 0) return idx
    }
    return fallback
  }

  const iDate = col(['date', 'timestamp', 'time', 'datetime'], 0)
  const iOpen = col(['open', 'o'], 1)
  const iHigh = col(['high', 'h'], 2)
  const iLow = col(['low', 'l'], 3)
  const iClose = col(['close', 'adj close', 'adjclose', 'c'], 4)
  const iVol = col(['volume', 'vol', 'v'], 5)

  const bars: Bar[] = []
  for (let r = startRow; r < lines.length; r++) {
    const cells = splitRow(lines[r])
    if (cells.length < 5) continue
    const time = parseTime(cells[iDate])
    const open = Number(cells[iOpen])
    const high = Number(cells[iHigh])
    const low = Number(cells[iLow])
    const close = Number(cells[iClose])
    const volume = Number(cells[iVol] ?? '0')
    if (
      Number.isNaN(time) ||
      !isFinite(open) ||
      !isFinite(high) ||
      !isFinite(low) ||
      !isFinite(close)
    ) {
      continue
    }
    bars.push({ time, open, high, low, close, volume: isFinite(volume) ? volume : 0 })
  }

  if (bars.length === 0) {
    return { bars: [], error: 'No valid rows parsed. Expected Date,Open,High,Low,Close,Volume.', rows: 0 }
  }
  bars.sort((a, b) => a.time - b.time)
  return { bars, error: null, rows: bars.length }
}

function splitRow(line: string): string[] {
  return line.split(',').map((c) => c.trim())
}

function parseTime(s: string): number {
  const t = Date.parse(s)
  if (!Number.isNaN(t)) return t
  const num = Number(s)
  if (!Number.isNaN(num)) return num > 1e12 ? num : num * 1000
  return NaN
}

export function toCsv(bars: Bar[]): string {
  const head = 'Date,Open,High,Low,Close,Volume'
  const rows = bars.map((b) => {
    const d = new Date(b.time).toISOString().slice(0, 10)
    return `${d},${r(b.open)},${r(b.high)},${r(b.low)},${r(b.close)},${Math.round(b.volume)}`
  })
  return [head, ...rows].join('\n')
}
function r(x: number) {
  return Math.round(x * 100) / 100
}

// Deterministic PRNG so the demo dataset is reproducible.
function mulberry32(seed: number) {
  let a = seed
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Generates a synthetic daily OHLCV series with alternating trend/chop regimes
// and occasional shocks — useful for smoke-testing a strategy across conditions
// before you feed it real data. NOT a substitute for real market data.
export interface SyntheticOptions {
  // Added to each regime's daily drift — lets an instrument trend harder (NVDA)
  // or barely drift (gold).
  driftBias?: number
  // Multiplies each regime's daily volatility — crude/NVDA are jumpier than SPX.
  volScale?: number
}

export function generateSyntheticBars(
  days = 1500,
  seed = 42,
  startPrice = 100,
  opts: SyntheticOptions = {},
): Bar[] {
  const driftBias = opts.driftBias ?? 0
  const volScale = opts.volScale ?? 1
  const rnd = mulberry32(seed)
  const gauss = () => {
    let u = 0
    let v = 0
    while (u === 0) u = rnd()
    while (v === 0) v = rnd()
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
  }

  const bars: Bar[] = []
  let price = startPrice
  // Start ~ (days) trading days ago, weekdays only.
  let date = new Date()
  date.setUTCHours(0, 0, 0, 0)
  date.setUTCDate(date.getUTCDate() - Math.ceil(days * 1.5))

  let regime = 0
  let regimeLeft = 0
  let drift = 0
  let vol = 0.01

  for (let i = 0; i < days; i++) {
    // advance to next weekday
    do {
      date.setUTCDate(date.getUTCDate() + 1)
    } while (date.getUTCDay() === 0 || date.getUTCDay() === 6)

    if (regimeLeft <= 0) {
      regime = Math.floor(rnd() * 3) // 0 up-trend, 1 down-trend, 2 chop
      regimeLeft = 40 + Math.floor(rnd() * 120)
      drift = (regime === 0 ? 0.0008 : regime === 1 ? -0.0007 : 0.0) + driftBias
      vol = (regime === 2 ? 0.016 : 0.011) * volScale
    }
    regimeLeft--

    // rare shock
    const shock = rnd() < 0.01 ? gauss() * vol * 4 : 0
    const ret = drift + gauss() * vol + shock
    const open = price
    const close = Math.max(1, open * (1 + ret))
    const hi = Math.max(open, close) * (1 + Math.abs(gauss()) * vol * 0.6)
    const lo = Math.min(open, close) * (1 - Math.abs(gauss()) * vol * 0.6)
    const volume = Math.round(1_000_000 * (1 + Math.abs(gauss()) * 0.8))
    bars.push({
      time: date.getTime(),
      open: round2(open),
      high: round2(hi),
      low: round2(lo),
      close: round2(close),
      volume,
    })
    price = close
  }
  return bars
}
function round2(x: number) {
  return Math.round(x * 100) / 100
}
