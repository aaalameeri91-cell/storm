import type { Bar, CompiledStrategy, Indicators, StrategyFn } from './types'
import { atr, ema, highest, lowest, rsi, roc, sma, stdev } from './indicators'

// A read-only, lookahead-guarded view of a numeric array. Reading any numeric
// index greater than the current decision index `i` throws, which makes it
// impossible for a pasted strategy to "peek" at future bars — the single most
// common reason backtests don't survive live trading.
// Thrown when a strategy reads data from a future bar. Kept as its own class
// so the engine can treat it as FATAL rather than a recoverable per-bar error.
export class LookaheadError extends Error {
  constructor(idx: number, i: number, series: string) {
    super(
      `Lookahead violation: strategy read ${series}[${idx}] while deciding at bar ${i}. ` +
        `You may only use data at or before the current bar (index ≤ ${i}). ` +
        `This is the #1 reason a backtest looks amazing and then fails live.`,
    )
    this.name = 'LookaheadError'
  }
}

function guarded(
  values: readonly number[],
  getI: () => number,
  series = 'data',
): readonly number[] {
  return new Proxy(values as number[], {
    get(target, prop, receiver) {
      if (typeof prop === 'string' && /^-?\d+$/.test(prop)) {
        const idx = Number(prop)
        if (idx > getI()) {
          throw new LookaheadError(idx, getI(), series)
        }
      }
      return Reflect.get(target, prop, receiver)
    },
    set() {
      throw new Error('Strategy data is read-only.')
    },
  }) as readonly number[]
}

export interface GuardedSeries {
  open: readonly number[]
  high: readonly number[]
  low: readonly number[]
  close: readonly number[]
  volume: readonly number[]
}

// Wraps the raw OHLCV arrays in lookahead guards so a strategy cannot read a
// future bar through close[i+1] etc. This is the piece that actually enforces
// the "no peeking" contract on user code.
export function guardSeries(bars: readonly Bar[], getI: () => number): GuardedSeries {
  return {
    open: guarded(bars.map((b) => b.open), getI, 'open'),
    high: guarded(bars.map((b) => b.high), getI, 'high'),
    low: guarded(bars.map((b) => b.low), getI, 'low'),
    close: guarded(bars.map((b) => b.close), getI, 'close'),
    volume: guarded(bars.map((b) => b.volume), getI, 'volume'),
  }
}

// Builds cached, lookahead-guarded indicator accessors for a set of bars.
export function buildIndicators(bars: readonly Bar[], getI: () => number): Indicators {
  const close = bars.map((b) => b.close)
  const cache = new Map<string, readonly number[]>()

  const memo = (key: string, compute: () => number[]): readonly number[] => {
    let v = cache.get(key)
    if (!v) {
      v = guarded(compute(), getI, key)
      cache.set(key, v)
    }
    return v
  }

  return {
    sma: (p) => memo(`sma:${p}`, () => sma(close, p)),
    ema: (p) => memo(`ema:${p}`, () => ema(close, p)),
    rsi: (p) => memo(`rsi:${p}`, () => rsi(close, p)),
    atr: (p) => memo(`atr:${p}`, () => atr(bars, p)),
    stdev: (p) => memo(`stdev:${p}`, () => stdev(close, p)),
    highest: (p) => memo(`highest:${p}`, () => highest(close, p)),
    lowest: (p) => memo(`lowest:${p}`, () => lowest(close, p)),
    roc: (p) => memo(`roc:${p}`, () => roc(close, p)),
  }
}

export { guarded as guardedArray }

// Compiles user-supplied strategy source into a callable. The source is the
// BODY of a function that receives `ctx` and must `return` a target position
// (-1, 0, or 1). Compilation runs in strict mode with no access to closures.
export function compileStrategy(source: string): CompiledStrategy {
  try {
    // eslint-disable-next-line no-new-func
    const raw = new Function(
      'ctx',
      `"use strict";
       const { i, open, high, low, close, volume, position, indicators } = ctx;
       ${source}`,
    ) as StrategyFn

    // Smoke-test that it at least parses and runs against a trivial context
    // is deferred to run time, since it needs real data. Return as-is.
    const fn: StrategyFn = (ctx) => {
      const out = raw(ctx)
      if (typeof out !== 'number' || Number.isNaN(out)) return ctx.position
      // Clamp to {-1, 0, 1}.
      if (out > 0) return 1
      if (out < 0) return -1
      return 0
    }
    return { fn, error: null }
  } catch (e) {
    return {
      fn: () => 0,
      error: e instanceof Error ? e.message : 'Failed to compile strategy',
    }
  }
}
