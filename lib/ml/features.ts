import type { Bar } from '../types'
import { ema, rsi, roc, sma, stdev } from '../indicators'

// Feature set fed to the MALE5-style classifier. All features are CAUSAL: the
// value at bar i uses only data at or before i, so using row i to decide at
// bar i never peeks at the future. Mirrors MALE5's X matrix built from OHLC.
export const FEATURE_NAMES = [
  'RSI(14)',
  'ROC(5)',
  'ROC(10)',
  'Gap vs SMA20',
  'Gap vs EMA50',
  'Volatility(10)',
] as const

// The single source of truth for the feature vector. Both offline training and
// the live per-bar strategy call this, so their math can never drift apart.
export function featureVector(
  close: number,
  rsi14: number,
  roc5: number,
  roc10: number,
  sma20: number,
  ema50: number,
  std10: number,
): number[] {
  return [
    rsi14,
    roc5,
    roc10,
    sma20 ? ((close - sma20) / sma20) * 100 : Number.NaN,
    ema50 ? ((close - ema50) / ema50) * 100 : Number.NaN,
    close ? (std10 / close) * 100 : Number.NaN,
  ]
}

export interface FeatureArrays {
  close: number[]
  rsi14: number[]
  roc5: number[]
  roc10: number[]
  sma20: number[]
  ema50: number[]
  std10: number[]
}

export function featureArrays(bars: Bar[]): FeatureArrays {
  const close = bars.map((b) => b.close)
  return {
    close,
    rsi14: rsi(close, 14),
    roc5: roc(close, 5),
    roc10: roc(close, 10),
    sma20: sma(close, 20),
    ema50: ema(close, 50),
    std10: stdev(close, 10),
  }
}

export function featuresAt(a: FeatureArrays, i: number): number[] | null {
  const f = featureVector(a.close[i], a.rsi14[i], a.roc5[i], a.roc10[i], a.sma20[i], a.ema50[i], a.std10[i])
  return f.some((v) => !Number.isFinite(v)) ? null : f
}

export interface Dataset {
  X: number[][]
  y: number[]
  rowIndex: number[] // bar index each row corresponds to
}

// Supervised dataset: label = next-bar direction (1 = up, 0 = down/flat). The
// label reads bar i+1, which is legitimate for OFFLINE training only — it is
// never used as a live input.
export function buildDataset(bars: Bar[]): Dataset {
  const a = featureArrays(bars)
  const X: number[][] = []
  const y: number[] = []
  const rowIndex: number[] = []
  for (let i = 0; i < bars.length - 1; i++) {
    const f = featuresAt(a, i)
    if (!f) continue
    X.push(f)
    y.push(bars[i + 1].close > bars[i].close ? 1 : 0)
    rowIndex.push(i)
  }
  return { X, y, rowIndex }
}

// Standardization scaler — the equivalent of MALE5's StandardizationScaler.
// Fit on the training split only, then applied to every prediction.
export class StandardScaler {
  mean: number[] = []
  std: number[] = []

  fit(X: number[][]): this {
    const n = X.length
    const d = X[0]?.length ?? 0
    this.mean = new Array(d).fill(0)
    this.std = new Array(d).fill(0)
    if (n === 0) return this
    for (const row of X) for (let j = 0; j < d; j++) this.mean[j] += row[j] / n
    for (const row of X) for (let j = 0; j < d; j++) this.std[j] += (row[j] - this.mean[j]) ** 2 / n
    this.std = this.std.map((v) => Math.sqrt(v) || 1)
    return this
  }

  transform(x: number[]): number[] {
    return x.map((v, j) => (v - this.mean[j]) / (this.std[j] || 1))
  }

  transformAll(X: number[][]): number[][] {
    return X.map((r) => this.transform(r))
  }
}
