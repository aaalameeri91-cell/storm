// Self-contained out-of-sample evaluation for classifier-based strategies.
// Everything here is lookahead-safe: models train only on rows strictly before
// the test region, and P&L realizes the NEXT bar's return for a position taken
// at the current bar's close, net of transaction costs. Used by the offline
// experiment script to compare methodologies honestly.

import type { Bar } from '../types'
import { featureArrays, featuresAt } from './features'

export interface Classifier {
  predict(x: number[]): 0 | 1
  predictProba(x: number[]): number
}

export interface EvalResult {
  trainAccPct: number
  testAccPct: number
  coinRatePct: number
  edgePts: number // testAcc - coinRate
  oosReturnPct: number
  oosSharpe: number
  tradES: number // position changes
  exposurePct: number
  n: number
}

export interface DatasetH {
  X: number[][]
  y: number[]
  barIndex: number[] // underlying bar index for each row
}

// Feature/label dataset with a configurable prediction horizon h: the label is
// whether price is higher h bars ahead. h=1 reproduces MALE5's next-bar target.
export function buildDatasetH(bars: Bar[], horizon = 1): DatasetH {
  const a = featureArrays(bars)
  const X: number[][] = []
  const y: number[] = []
  const barIndex: number[] = []
  for (let i = 0; i < bars.length - horizon; i++) {
    const f = featuresAt(a, i)
    if (!f) continue
    X.push(f)
    y.push(bars[i + horizon].close > bars[i].close ? 1 : 0)
    barIndex.push(i)
  }
  return { X, y, barIndex }
}

class Scaler {
  mean: number[] = []
  std: number[] = []
  fit(X: number[][]): this {
    const n = X.length
    const d = X[0]?.length ?? 0
    this.mean = new Array(d).fill(0)
    this.std = new Array(d).fill(0)
    if (!n) return this
    for (const r of X) for (let j = 0; j < d; j++) this.mean[j] += r[j] / n
    for (const r of X) for (let j = 0; j < d; j++) this.std[j] += (r[j] - this.mean[j]) ** 2 / n
    this.std = this.std.map((v) => Math.sqrt(v) || 1)
    return this
  }
  tf(x: number[]): number[] {
    return x.map((v, j) => (v - this.mean[j]) / (this.std[j] || 1))
  }
  all(X: number[][]): number[][] {
    return X.map((r) => this.tf(r))
  }
}

function acc(yTrue: number[], yPred: number[]): number {
  if (!yTrue.length) return Number.NaN
  let c = 0
  for (let i = 0; i < yTrue.length; i++) if (yTrue[i] === yPred[i]) c++
  return (c / yTrue.length) * 100
}

function coin(y: number[]): number {
  if (!y.length) return 0
  const up = y.filter((v) => v === 1).length
  return (Math.max(up, y.length - up) / y.length) * 100
}

function sharpe(rets: number[]): number {
  if (rets.length < 2) return 0
  const m = rets.reduce((a, b) => a + b, 0) / rets.length
  const v = rets.reduce((a, b) => a + (b - m) ** 2, 0) / (rets.length - 1)
  const sd = Math.sqrt(v)
  return sd > 0 ? (m / sd) * Math.sqrt(252) : 0
}

// Convert a probability to a position with a confidence gate. threshold=0 means
// always in the market; higher values sit flat when the model is unsure.
function posFromProba(p: number, threshold: number): -1 | 0 | 1 {
  if (p >= 0.5 + threshold) return 1
  if (p <= 0.5 - threshold) return -1
  return 0
}

// Realize net-of-cost strategy returns over a set of (barIndex, position) pairs.
function pnl(
  bars: Bar[],
  picks: { bar: number; pos: -1 | 0 | 1 }[],
  costBps: number,
): { rets: number[]; trades: number; exposure: number } {
  const rets: number[] = []
  let prev: -1 | 0 | 1 = 0
  let trades = 0
  let inMarket = 0
  for (const { bar, pos } of picks) {
    if (bar + 1 >= bars.length) continue
    const mkt = bars[bar + 1].close / bars[bar].close - 1
    const change = Math.abs(pos - prev)
    if (change > 0) trades++
    const cost = change * (costBps / 1e4)
    rets.push(pos * mkt - cost)
    if (pos !== 0) inMarket++
    prev = pos
  }
  return { rets, trades, exposure: picks.length ? inMarket / picks.length : 0 }
}

export interface StaticOpts {
  trainFraction: number
  horizon: number
  threshold: number
  costBps: number
}

// Train once on the in-sample split, evaluate on the held-out tail.
export function evalStatic(
  bars: Bar[],
  makeClf: () => Classifier & { fit(X: number[][], y: number[]): unknown },
  opts: StaticOpts,
): EvalResult {
  const ds = buildDatasetH(bars, opts.horizon)
  const split = Math.floor(ds.X.length * opts.trainFraction)
  const Xtr = ds.X.slice(0, split)
  const ytr = ds.y.slice(0, split)
  const Xte = ds.X.slice(split)
  const yte = ds.y.slice(split)
  const teBars = ds.barIndex.slice(split)

  const sc = new Scaler().fit(Xtr)
  const clf = makeClf()
  clf.fit(sc.all(Xtr), ytr)

  const trPred = sc.all(Xtr).map((x) => clf.predict(x))
  const tePred = Xte.map((x) => clf.predict(sc.tf(x)))

  const picks = Xte.map((x, k) => ({
    bar: teBars[k],
    pos: posFromProba(clf.predictProba(sc.tf(x)), opts.threshold),
  }))
  const { rets, trades, exposure } = pnl(bars, picks, opts.costBps)

  return {
    trainAccPct: acc(ytr, trPred),
    testAccPct: acc(yte, tePred),
    coinRatePct: coin(yte),
    edgePts: acc(yte, tePred) - coin(yte),
    oosReturnPct: (rets.reduce((a, b) => a * (1 + b), 1) - 1) * 100,
    oosSharpe: sharpe(rets),
    tradES: trades,
    exposurePct: exposure * 100,
    n: yte.length,
  }
}

export interface WalkOpts {
  window: number // trailing training rows
  step: number // bars predicted before retraining
  horizon: number
  threshold: number
  costBps: number
  warmupFraction: number // where OOS evaluation begins
}

// Walk-forward: repeatedly retrain on a trailing window and predict the next
// step bars. The gold standard for time-series validation — every prediction
// uses only data available at that moment.
export function evalWalkForward(
  bars: Bar[],
  makeClf: () => Classifier & { fit(X: number[][], y: number[]): unknown },
  opts: WalkOpts,
): EvalResult {
  const ds = buildDatasetH(bars, opts.horizon)
  const start = Math.max(opts.window, Math.floor(ds.X.length * opts.warmupFraction))
  const yTrueAll: number[] = []
  const yPredAll: number[] = []
  const picks: { bar: number; pos: -1 | 0 | 1 }[] = []

  for (let t = start; t < ds.X.length; t += opts.step) {
    const from = Math.max(0, t - opts.window)
    const Xtr = ds.X.slice(from, t)
    const ytr = ds.y.slice(from, t)
    if (Xtr.length < 60) continue
    const sc = new Scaler().fit(Xtr)
    const clf = makeClf()
    clf.fit(sc.all(Xtr), ytr)

    const end = Math.min(ds.X.length, t + opts.step)
    for (let k = t; k < end; k++) {
      const xs = sc.tf(ds.X[k])
      yTrueAll.push(ds.y[k])
      yPredAll.push(clf.predict(xs))
      picks.push({ bar: ds.barIndex[k], pos: posFromProba(clf.predictProba(xs), opts.threshold) })
    }
  }

  const { rets, trades, exposure } = pnl(bars, picks, opts.costBps)
  return {
    trainAccPct: Number.NaN,
    testAccPct: acc(yTrueAll, yPredAll),
    coinRatePct: coin(yTrueAll),
    edgePts: acc(yTrueAll, yPredAll) - coin(yTrueAll),
    oosReturnPct: (rets.reduce((a, b) => a * (1 + b), 1) - 1) * 100,
    oosSharpe: sharpe(rets),
    tradES: trades,
    exposurePct: exposure * 100,
    n: yTrueAll.length,
  }
}

export function meanResult(rs: EvalResult[]): EvalResult {
  const k = rs.length || 1
  const avg = (f: (r: EvalResult) => number) => rs.reduce((a, r) => a + f(r), 0) / k
  return {
    trainAccPct: avg((r) => r.trainAccPct),
    testAccPct: avg((r) => r.testAccPct),
    coinRatePct: avg((r) => r.coinRatePct),
    edgePts: avg((r) => r.edgePts),
    oosReturnPct: avg((r) => r.oosReturnPct),
    oosSharpe: avg((r) => r.oosSharpe),
    tradES: avg((r) => r.tradES),
    exposurePct: avg((r) => r.exposurePct),
    n: Math.round(avg((r) => r.n)),
  }
}
