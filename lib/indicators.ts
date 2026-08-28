import type { Bar } from './types'

// All indicator functions return arrays aligned 1:1 with the input bars.
// Positions before enough data is available are filled with NaN so that a
// strategy can detect "not ready yet" and stay flat.

export function sma(values: readonly number[], period: number): number[] {
  const out = new Array(values.length).fill(NaN)
  if (period <= 0) return out
  let sum = 0
  for (let i = 0; i < values.length; i++) {
    sum += values[i]
    if (i >= period) sum -= values[i - period]
    if (i >= period - 1) out[i] = sum / period
  }
  return out
}

export function ema(values: readonly number[], period: number): number[] {
  const out = new Array(values.length).fill(NaN)
  if (period <= 0) return out
  const k = 2 / (period + 1)
  let prev = NaN
  for (let i = 0; i < values.length; i++) {
    if (i < period - 1) continue
    if (Number.isNaN(prev)) {
      // Seed with an SMA of the first `period` values.
      let sum = 0
      for (let j = i - period + 1; j <= i; j++) sum += values[j]
      prev = sum / period
    } else {
      prev = values[i] * k + prev * (1 - k)
    }
    out[i] = prev
  }
  return out
}

export function rsi(values: readonly number[], period: number): number[] {
  const out = new Array(values.length).fill(NaN)
  if (period <= 0 || values.length < period + 1) return out
  let avgGain = 0
  let avgLoss = 0
  for (let i = 1; i <= period; i++) {
    const change = values[i] - values[i - 1]
    if (change >= 0) avgGain += change
    else avgLoss -= change
  }
  avgGain /= period
  avgLoss /= period
  out[period] = 100 - 100 / (1 + avgGain / (avgLoss || 1e-10))
  for (let i = period + 1; i < values.length; i++) {
    const change = values[i] - values[i - 1]
    const gain = change > 0 ? change : 0
    const loss = change < 0 ? -change : 0
    avgGain = (avgGain * (period - 1) + gain) / period
    avgLoss = (avgLoss * (period - 1) + loss) / period
    out[i] = 100 - 100 / (1 + avgGain / (avgLoss || 1e-10))
  }
  return out
}

export function atr(bars: readonly Bar[], period: number): number[] {
  const out = new Array(bars.length).fill(NaN)
  if (period <= 0 || bars.length < period + 1) return out
  const tr = new Array(bars.length).fill(NaN)
  tr[0] = bars[0].high - bars[0].low
  for (let i = 1; i < bars.length; i++) {
    const h = bars[i].high
    const l = bars[i].low
    const pc = bars[i - 1].close
    tr[i] = Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc))
  }
  let sum = 0
  for (let i = 1; i <= period; i++) sum += tr[i]
  let prev = sum / period
  out[period] = prev
  for (let i = period + 1; i < bars.length; i++) {
    prev = (prev * (period - 1) + tr[i]) / period
    out[i] = prev
  }
  return out
}

export function stdev(values: readonly number[], period: number): number[] {
  const out = new Array(values.length).fill(NaN)
  if (period <= 1) return out
  for (let i = period - 1; i < values.length; i++) {
    let mean = 0
    for (let j = i - period + 1; j <= i; j++) mean += values[j]
    mean /= period
    let variance = 0
    for (let j = i - period + 1; j <= i; j++) {
      const d = values[j] - mean
      variance += d * d
    }
    out[i] = Math.sqrt(variance / period)
  }
  return out
}

export function highest(values: readonly number[], period: number): number[] {
  const out = new Array(values.length).fill(NaN)
  for (let i = period - 1; i < values.length; i++) {
    let m = -Infinity
    for (let j = i - period + 1; j <= i; j++) m = Math.max(m, values[j])
    out[i] = m
  }
  return out
}

export function lowest(values: readonly number[], period: number): number[] {
  const out = new Array(values.length).fill(NaN)
  for (let i = period - 1; i < values.length; i++) {
    let m = Infinity
    for (let j = i - period + 1; j <= i; j++) m = Math.min(m, values[j])
    out[i] = m
  }
  return out
}

export function roc(values: readonly number[], period: number): number[] {
  const out = new Array(values.length).fill(NaN)
  for (let i = period; i < values.length; i++) {
    const past = values[i - period]
    out[i] = past === 0 ? NaN : ((values[i] - past) / past) * 100
  }
  return out
}
