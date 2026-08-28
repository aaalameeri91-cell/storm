export interface Preset {
  id: string
  name: string
  description: string
  source: string
}

// Each preset's `source` is the BODY of the strategy function. It receives a
// lookahead-guarded ctx and must `return` a target position: 1 (long),
// 0 (flat), or -1 (short). Indicators return arrays aligned to the bars.
export const PRESETS: Preset[] = [
  {
    id: 'buy-hold',
    name: 'Buy & Hold',
    description: 'The benchmark. Any strategy that cannot beat this net of costs is not worth trading.',
    source: `// Always long. This is your baseline to beat.
return 1`,
  },
  {
    id: 'sma-cross',
    name: 'SMA Crossover (50/200)',
    description: 'Classic trend follower. Long when the fast average is above the slow average.',
    source: `// Golden/death cross. Long-only trend following.
const fast = indicators.sma(50)
const slow = indicators.sma(200)
if (Number.isNaN(fast[i]) || Number.isNaN(slow[i])) return 0
return fast[i] > slow[i] ? 1 : 0`,
  },
  {
    id: 'rsi-meanrev',
    name: 'RSI Mean Reversion',
    description: 'Buy oversold, exit when it normalizes. Works in chop, bleeds in strong trends.',
    source: `// Enter long when RSI(2) is deeply oversold, exit when it recovers.
const r = indicators.rsi(2)
const trend = indicators.sma(200)
if (Number.isNaN(r[i]) || Number.isNaN(trend[i])) return 0
// Only buy dips when price is above the long-term trend.
if (close[i] > trend[i] && r[i] < 10) return 1
if (r[i] > 60) return 0
return position // otherwise hold current position`,
  },
  {
    id: 'donchian',
    name: 'Donchian Breakout (20)',
    description: 'Turtle-style breakout. Long on new 20-bar highs, out on 10-bar lows.',
    source: `// Breakout entry, trailing channel exit.
const hi = indicators.highest(20)
const lo = indicators.lowest(10)
if (Number.isNaN(hi[i]) || Number.isNaN(lo[i])) return 0
if (close[i] >= hi[i]) return 1
if (close[i] <= lo[i]) return 0
return position`,
  },
]

export const DEFAULT_PRESET = PRESETS[1]
