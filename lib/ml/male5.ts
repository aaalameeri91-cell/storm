import type { Bar, StrategyFn } from '../types'
import { buildDataset, FEATURE_NAMES, featureVector, StandardScaler } from './features'
import { DecisionTreeClassifier, type TreeParams } from './tree'
import { RandomForestClassifier } from './forest'
import { LogisticRegression } from './logistic'

// Common shape implemented by all three classifiers.
interface Classifier {
  predict(x: number[]): 0 | 1
  predictProba(x: number[]): number
  importances(): number[]
}

export type ModelKind = 'logistic' | 'tree' | 'forest'

export interface Male5Config {
  kind: ModelKind
  // Confidence gate: only take a position when |proba - 0.5| >= gate. Higher =
  // trade less, only on high-conviction bars. This was the most robust lever in
  // testing — you win by sitting out uncertain bars, not by predicting better.
  gate: number
  maxDepth: number
  minSamplesLeaf: number
  nTrees: number
}

// Defaults reflect the experiment outcome: the simple LINEAR model generalized
// best, and a small confidence gate improved risk-adjusted return.
export const DEFAULT_MALE5: Male5Config = {
  kind: 'logistic',
  gate: 0.05,
  maxDepth: 4,
  minSamplesLeaf: 10,
  nTrees: 40,
}

// Kept for backward-compat with the tree hyperparameter controls.
export const DEFAULT_TREE_PARAMS: TreeParams = {
  maxDepth: 4,
  minSamplesSplit: 20,
  minSamplesLeaf: 10,
}

export const MODEL_LABELS: Record<ModelKind, string> = {
  logistic: 'Logistic regression (linear)',
  tree: 'Decision tree',
  forest: 'Random forest',
}

export interface ModelReport {
  symbol: string
  ok: boolean
  error?: string
  kind: ModelKind
  trainAccuracyPct: number
  testAccuracyPct: number
  // Majority-class share on the test slice: the accuracy of always guessing the
  // more common direction. This is the bar a real edge must clear.
  coinRatePct: number
  edgePts: number // testAccuracy - coinRate, in percentage points
  // Share of test bars where the confidence gate let a trade through.
  exposurePct: number
  numTrain: number
  numTest: number
  importances: { name: string; value: number }[]
}

export interface Male5Model {
  strategy: StrategyFn
  report: ModelReport
}

function accuracy(yTrue: number[], yPred: number[]): number {
  if (yTrue.length === 0) return Number.NaN
  let correct = 0
  for (let i = 0; i < yTrue.length; i++) if (yTrue[i] === yPred[i]) correct++
  return (correct / yTrue.length) * 100
}

function flatModel(symbol: string, kind: ModelKind, error: string): Male5Model {
  return {
    strategy: () => 0,
    report: {
      symbol,
      ok: false,
      error,
      kind,
      trainAccuracyPct: 0,
      testAccuracyPct: 0,
      coinRatePct: 0,
      edgePts: 0,
      exposurePct: 0,
      numTrain: 0,
      numTest: 0,
      importances: FEATURE_NAMES.map((name) => ({ name, value: 0 })),
    },
  }
}

function makeClassifier(cfg: Male5Config, X: number[][], y: number[]): Classifier {
  if (cfg.kind === 'logistic') {
    return new LogisticRegression().fit(X, y)
  }
  if (cfg.kind === 'forest') {
    return new RandomForestClassifier({
      nTrees: cfg.nTrees,
      maxDepth: cfg.maxDepth,
      minSamplesSplit: 20,
      minSamplesLeaf: cfg.minSamplesLeaf,
      seed: 12345,
    }).fit(X, y)
  }
  return new DecisionTreeClassifier({
    maxDepth: cfg.maxDepth,
    minSamplesSplit: 20,
    minSamplesLeaf: cfg.minSamplesLeaf,
  }).fit(X, y)
}

// Trains a classifier to predict next-bar direction, the MALE5 classification
// workflow: build X from OHLC-derived features, split train/test, standardize,
// fit, score. Returns a lookahead-safe strategy that reads features through the
// guarded indicator accessors at each bar and only trades when confident.
export function trainMale5(
  symbol: string,
  bars: Bar[],
  trainFraction: number,
  cfg: Male5Config = DEFAULT_MALE5,
): Male5Model {
  const ds = buildDataset(bars)
  if (ds.X.length < 80) {
    return flatModel(symbol, cfg.kind, `Not enough usable rows (${ds.X.length}) to train.`)
  }

  const frac = Math.min(0.9, Math.max(0.5, trainFraction))
  const split = Math.floor(ds.X.length * frac)
  const Xtr = ds.X.slice(0, split)
  const ytr = ds.y.slice(0, split)
  const Xte = ds.X.slice(split)
  const yte = ds.y.slice(split)

  const scaler = new StandardScaler().fit(Xtr)
  const XtrS = scaler.transformAll(Xtr)
  const XteS = scaler.transformAll(Xte)

  const model = makeClassifier(cfg, XtrS, ytr)

  const trainAcc = accuracy(ytr, XtrS.map((x) => model.predict(x)))
  const testAcc = accuracy(yte, XteS.map((x) => model.predict(x)))

  // Exposure: how often the gate lets a trade through on the test slice.
  let traded = 0
  for (const x of XteS) if (Math.abs(model.predictProba(x) - 0.5) >= cfg.gate) traded++
  const exposurePct = yte.length ? (traded / yte.length) * 100 : 0

  const up = yte.filter((v) => v === 1).length
  const coinRate = yte.length ? (Math.max(up, yte.length - up) / yte.length) * 100 : 0

  const imp = model.importances()
  const importances = FEATURE_NAMES.map((name, j) => ({ name, value: imp[j] ?? 0 }))

  // Live strategy: recompute the SAME feature vector from guarded indicators at
  // bar i, standardize, predict probability. Take a position only when the model
  // clears the confidence gate; otherwise stay flat.
  const gate = cfg.gate
  const strategy: StrategyFn = (ctx) => {
    const i = ctx.i
    const f = featureVector(
      ctx.close[i],
      ctx.indicators.rsi(14)[i],
      ctx.indicators.roc(5)[i],
      ctx.indicators.roc(10)[i],
      ctx.indicators.sma(20)[i],
      ctx.indicators.ema(50)[i],
      ctx.indicators.stdev(10)[i],
    )
    if (f.some((v) => !Number.isFinite(v))) return 0
    const p = model.predictProba(scaler.transform(f))
    if (Math.abs(p - 0.5) < gate) return 0
    return p >= 0.5 ? 1 : -1
  }

  return {
    strategy,
    report: {
      symbol,
      ok: true,
      kind: cfg.kind,
      trainAccuracyPct: trainAcc,
      testAccuracyPct: testAcc,
      coinRatePct: coinRate,
      edgePts: testAcc - coinRate,
      exposurePct,
      numTrain: Xtr.length,
      numTest: Xte.length,
      importances,
    },
  }
}
