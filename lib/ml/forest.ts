// Random forest: bootstrap-aggregated decision trees with per-tree feature
// bagging. Reduces the single tree's variance (the overfitting we watched in
// MALE5 mode) by averaging many decorrelated trees. Deterministic given a seed.

import { DecisionTreeClassifier, type TreeParams } from './tree'

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export interface ForestParams extends TreeParams {
  nTrees: number
  // Columns sampled per tree. Defaults to round(sqrt(d)) like sklearn.
  maxFeatures?: number
  seed?: number
}

export class RandomForestClassifier {
  private trees: DecisionTreeClassifier[] = []
  private cols: number[][] = [] // feature-column subset used by each tree
  private nFeatures = 0
  private importancesAcc: number[] = []

  constructor(private params: ForestParams) {}

  fit(X: number[][], y: number[]): this {
    const n = X.length
    this.nFeatures = X[0]?.length ?? 0
    this.importancesAcc = new Array(this.nFeatures).fill(0)
    const rand = mulberry32(this.params.seed ?? 12345)
    const mtry =
      this.params.maxFeatures ?? Math.max(1, Math.round(Math.sqrt(this.nFeatures)))
    this.trees = []
    this.cols = []

    for (let t = 0; t < this.params.nTrees; t++) {
      // Bootstrap sample (sample n rows with replacement).
      const rowsX: number[][] = []
      const rowsY: number[] = []
      for (let i = 0; i < n; i++) {
        const r = Math.floor(rand() * n)
        rowsX.push(X[r])
        rowsY.push(y[r])
      }
      // Feature subset for this tree.
      const allCols = Array.from({ length: this.nFeatures }, (_, j) => j)
      for (let j = allCols.length - 1; j > 0; j--) {
        const k = Math.floor(rand() * (j + 1))
        ;[allCols[j], allCols[k]] = [allCols[k], allCols[j]]
      }
      const cols = allCols.slice(0, mtry).sort((a, b) => a - b)
      const proj = rowsX.map((row) => cols.map((c) => row[c]))

      const tree = new DecisionTreeClassifier(this.params).fit(proj, rowsY)
      const imp = tree.importances()
      cols.forEach((c, k) => (this.importancesAcc[c] += imp[k] ?? 0))
      this.trees.push(tree)
      this.cols.push(cols)
    }
    return this
  }

  predictProba(x: number[]): number {
    if (this.trees.length === 0) return 0
    let sum = 0
    for (let t = 0; t < this.trees.length; t++) {
      const proj = this.cols[t].map((c) => x[c])
      sum += this.trees[t].predictProba(proj)
    }
    return sum / this.trees.length
  }

  predict(x: number[]): 0 | 1 {
    return this.predictProba(x) >= 0.5 ? 1 : 0
  }

  importances(): number[] {
    const sum = this.importancesAcc.reduce((a, b) => a + b, 0)
    if (sum <= 0) return this.importancesAcc.map(() => 0)
    return this.importancesAcc.map((v) => v / sum)
  }
}
