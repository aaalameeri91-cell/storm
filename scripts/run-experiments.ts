// Offline experiment runner. Trains/evaluates methodologies across the full
// 5-instrument universe and prints honest out-of-sample results. Run with:
//   npx tsx scripts/run-experiments.ts
//
// Three staged tests: (1) broad sweep of many methods, (2) combine survivors,
// (3) narrow the winner's hyperparameters.

import { UNIVERSE, instrumentBars } from '../lib/instruments'
import { DecisionTreeClassifier } from '../lib/ml/tree'
import { RandomForestClassifier } from '../lib/ml/forest'
import { LogisticRegression } from '../lib/ml/logistic'
import {
  evalStatic,
  evalWalkForward,
  meanResult,
  type EvalResult,
} from '../lib/ml/experiments'

const COST_BPS = 3 // ~1bp commission + 2bp slippage per position change
const barsBySym = UNIVERSE.map((inst) => ({ inst, bars: instrumentBars(inst) }))

function acrossUniverse(run: (bars: ReturnType<typeof instrumentBars>) => EvalResult) {
  return meanResult(barsBySym.map(({ bars }) => run(bars)))
}

function pct(v: number, d = 1) {
  const s = v.toFixed(d)
  return (v >= 0 ? ' ' : '') + s
}

function row(label: string, r: EvalResult) {
  const cols = [
    label.padEnd(30),
    `train ${pct(r.trainAccPct).padStart(6)}%`,
    `test ${pct(r.testAccPct).padStart(6)}%`,
    `coin ${pct(r.coinRatePct).padStart(6)}%`,
    `edge ${pct(r.edgePts).padStart(6)}pts`,
    `oosRet ${pct(r.oosReturnPct).padStart(7)}%`,
    `sharpe ${pct(r.oosSharpe, 2).padStart(6)}`,
    `expo ${pct(r.exposurePct, 0).padStart(4)}%`,
  ]
  console.log(cols.join('  '))
}

function header(title: string) {
  console.log('\n' + '='.repeat(120))
  console.log(title)
  console.log('='.repeat(120))
}

// ---------------------------------------------------------------------------
// TEST 1 — BROAD: many single methodologies, one static 70/30 split.
// ---------------------------------------------------------------------------
header('TEST 1 — BROAD SWEEP (static 70/30 split, next-bar label unless noted)')

const tree = () => new DecisionTreeClassifier({ maxDepth: 4, minSamplesSplit: 20, minSamplesLeaf: 10 })
const treeDeep = () => new DecisionTreeClassifier({ maxDepth: 10, minSamplesSplit: 4, minSamplesLeaf: 2 })
const forest = () => new RandomForestClassifier({ maxDepth: 6, minSamplesSplit: 10, minSamplesLeaf: 5, nTrees: 40, seed: 99 })
const logit = () => new LogisticRegression({ lr: 0.2, epochs: 400, l2: 0.002 })

const base = { trainFraction: 0.7, horizon: 1, threshold: 0, costBps: COST_BPS }

row('Buy & hold benchmark', acrossUniverse((b) => evalStatic(b, () => ({ predict: () => 1 as const, predictProba: () => 1, fit: () => {} }), base)))
row('Decision tree (MALE5 default)', acrossUniverse((b) => evalStatic(b, tree, base)))
row('Decision tree DEEP (overfit)', acrossUniverse((b) => evalStatic(b, treeDeep, base)))
row('Logistic regression (linear)', acrossUniverse((b) => evalStatic(b, logit, base)))
row('Random forest (40 trees)', acrossUniverse((b) => evalStatic(b, forest, base)))
row('Tree + prob gate 0.10', acrossUniverse((b) => evalStatic(b, tree, { ...base, threshold: 0.1 })))
row('Forest + prob gate 0.10', acrossUniverse((b) => evalStatic(b, forest, { ...base, threshold: 0.1 })))
row('Tree, 3-bar horizon', acrossUniverse((b) => evalStatic(b, tree, { ...base, horizon: 3 })))
row('Forest, 5-bar horizon', acrossUniverse((b) => evalStatic(b, forest, { ...base, horizon: 5 })))
row('Tree, WALK-FORWARD', acrossUniverse((b) => evalWalkForward(b, tree, { window: 400, step: 20, horizon: 1, threshold: 0, costBps: COST_BPS, warmupFraction: 0.7 })))
row('Forest, WALK-FORWARD', acrossUniverse((b) => evalWalkForward(b, forest, { window: 400, step: 20, horizon: 1, threshold: 0, costBps: COST_BPS, warmupFraction: 0.7 })))

// ---------------------------------------------------------------------------
// TEST 2 — NARROW: combine the survivors (forest + walk-forward + gating +
// short horizon) and pit them against each other.
// ---------------------------------------------------------------------------
header('TEST 2 — COMBINE SURVIVORS (walk-forward, forest, gating, horizon)')

row('Forest WF + gate 0.08', acrossUniverse((b) => evalWalkForward(b, forest, { window: 400, step: 20, horizon: 1, threshold: 0.08, costBps: COST_BPS, warmupFraction: 0.7 })))
row('Forest WF + gate 0.12', acrossUniverse((b) => evalWalkForward(b, forest, { window: 400, step: 20, horizon: 1, threshold: 0.12, costBps: COST_BPS, warmupFraction: 0.7 })))
row('Forest WF + gate 0.12 + h3', acrossUniverse((b) => evalWalkForward(b, forest, { window: 500, step: 20, horizon: 3, threshold: 0.12, costBps: COST_BPS, warmupFraction: 0.7 })))
row('Forest WF + gate 0.15 + h5', acrossUniverse((b) => evalWalkForward(b, forest, { window: 500, step: 25, horizon: 5, threshold: 0.15, costBps: COST_BPS, warmupFraction: 0.7 })))
row('Tree WF + gate 0.12 + h3', acrossUniverse((b) => evalWalkForward(b, tree, { window: 500, step: 20, horizon: 3, threshold: 0.12, costBps: COST_BPS, warmupFraction: 0.7 })))

// ---------------------------------------------------------------------------
// TEST 3 — FINE-TUNE: narrow the winner's hyperparameters.
// ---------------------------------------------------------------------------
header('TEST 3 — FINE-TUNE WINNER (forest WF, sweep gate x window x trees)')

for (const gate of [0.1, 0.14, 0.18]) {
  for (const window of [400, 600]) {
    for (const nTrees of [40, 80]) {
      const mk = () => new RandomForestClassifier({ maxDepth: 6, minSamplesSplit: 10, minSamplesLeaf: 5, nTrees, seed: 99 })
      row(
        `gate ${gate} win ${window} trees ${nTrees}`,
        acrossUniverse((b) => evalWalkForward(b, mk, { window, step: 20, horizon: 3, threshold: gate, costBps: COST_BPS, warmupFraction: 0.7 })),
      )
    }
  }
}

console.log('\nDone.')
