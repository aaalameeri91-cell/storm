import type { Bar } from './types'
import { generateSyntheticBars } from './data'

// The instruments the bot trades. Each gets its own deterministic synthetic
// series with a distinct character until you load real OHLCV for it. All series
// share the same length and calendar so their equity curves align by index,
// which is what makes the portfolio aggregation valid.
export interface Instrument {
  symbol: string
  name: string
  seed: number
  startPrice: number
  driftBias: number
  volScale: number
}

export const UNIVERSE: Instrument[] = [
  { symbol: 'GOLDUSD', name: 'Gold Spot / USD', seed: 7, startPrice: 1850, driftBias: 0.0002, volScale: 0.65 },
  { symbol: 'NVDA', name: 'NVIDIA', seed: 13, startPrice: 120, driftBias: 0.0013, volScale: 1.9 },
  { symbol: 'SPX', name: 'S&P 500 Index', seed: 21, startPrice: 4800, driftBias: 0.0004, volScale: 0.85 },
  { symbol: 'SP500', name: 'S&P 500 ETF', seed: 34, startPrice: 480, driftBias: 0.0004, volScale: 0.85 },
  { symbol: 'WTI', name: 'Crude Oil (WTI)', seed: 55, startPrice: 78, driftBias: -0.0001, volScale: 1.5 },
]

export const DEFAULT_BARS = 1500

export function instrumentBars(inst: Instrument, days = DEFAULT_BARS): Bar[] {
  return generateSyntheticBars(days, inst.seed, inst.startPrice, {
    driftBias: inst.driftBias,
    volScale: inst.volScale,
  })
}
