// A minimal CART decision-tree classifier — the native TypeScript equivalent of
// MALE5's CDecisionTreeClassifier. Binary classification (next-bar direction),
// Gini impurity, deterministic (no randomness), with impurity-decrease feature
// importances. Sized for ~1k rows x ~6 features, which is what the backtester
// feeds it.

export interface TreeParams {
  maxDepth: number
  minSamplesSplit: number
  minSamplesLeaf: number
}

interface TreeNode {
  leaf: boolean
  proba: number // P(class = 1) at this node
  prediction: 0 | 1
  feature: number
  threshold: number
  left: TreeNode | null
  right: TreeNode | null
}

function classCounts(y: number[], idx: number[]): [number, number] {
  let c0 = 0
  let c1 = 0
  for (const i of idx) (y[i] === 1 ? c1++ : c0++)
  return [c0, c1]
}

function gini(c0: number, c1: number): number {
  const total = c0 + c1
  if (total === 0) return 0
  const p0 = c0 / total
  const p1 = c1 / total
  return 1 - p0 * p0 - p1 * p1
}

export class DecisionTreeClassifier {
  private root: TreeNode | null = null
  private nFeatures = 0
  private importancesRaw: number[] = []
  leaves = 0
  depth = 0

  constructor(private params: TreeParams) {}

  fit(X: number[][], y: number[]): this {
    this.nFeatures = X[0]?.length ?? 0
    this.importancesRaw = new Array(this.nFeatures).fill(0)
    this.leaves = 0
    this.depth = 0
    const idx = X.map((_, i) => i)
    this.root = this.build(X, y, idx, 0)
    return this
  }

  private build(X: number[][], y: number[], idx: number[], depth: number): TreeNode {
    this.depth = Math.max(this.depth, depth)
    const [c0, c1] = classCounts(y, idx)
    const total = c0 + c1
    const proba = total ? c1 / total : 0
    const makeLeaf = (): TreeNode => {
      this.leaves++
      return {
        leaf: true,
        proba,
        prediction: proba >= 0.5 ? 1 : 0,
        feature: -1,
        threshold: 0,
        left: null,
        right: null,
      }
    }

    // Stop: pure node, depth cap, or too few samples to split.
    if (c0 === 0 || c1 === 0) return makeLeaf()
    if (depth >= this.params.maxDepth) return makeLeaf()
    if (total < this.params.minSamplesSplit) return makeLeaf()

    const parentImpurity = gini(c0, c1)
    let best = {
      feature: -1,
      threshold: 0,
      gain: 0,
      left: [] as number[],
      right: [] as number[],
    }

    for (let f = 0; f < this.nFeatures; f++) {
      // Sort sample indices by this feature's value.
      const sorted = [...idx].sort((a, b) => X[a][f] - X[b][f])
      for (let s = 0; s < sorted.length - 1; s++) {
        const v = X[sorted[s]][f]
        const vNext = X[sorted[s + 1]][f]
        if (v === vNext) continue // no valid split between equal values
        const threshold = (v + vNext) / 2
        const left = sorted.slice(0, s + 1)
        const right = sorted.slice(s + 1)
        if (left.length < this.params.minSamplesLeaf) continue
        if (right.length < this.params.minSamplesLeaf) continue
        const [l0, l1] = classCounts(y, left)
        const [r0, r1] = classCounts(y, right)
        const wl = left.length / total
        const wr = right.length / total
        const gain = parentImpurity - (wl * gini(l0, l1) + wr * gini(r0, r1))
        if (gain > best.gain) {
          best = { feature: f, threshold, gain, left, right }
        }
      }
    }

    if (best.feature === -1 || best.gain <= 1e-9) return makeLeaf()

    // Accumulate importance weighted by samples reaching this node.
    this.importancesRaw[best.feature] += total * best.gain

    return {
      leaf: false,
      proba,
      prediction: proba >= 0.5 ? 1 : 0,
      feature: best.feature,
      threshold: best.threshold,
      left: this.build(X, y, best.left, depth + 1),
      right: this.build(X, y, best.right, depth + 1),
    }
  }

  predictProba(x: number[]): number {
    let node = this.root
    while (node && !node.leaf) {
      node = x[node.feature] <= node.threshold ? node.left : node.right
    }
    return node ? node.proba : 0
  }

  predict(x: number[]): 0 | 1 {
    return this.predictProba(x) >= 0.5 ? 1 : 0
  }

  // Normalized Gini importances (sum to 1). All-zero if the tree is a stump.
  importances(): number[] {
    const sum = this.importancesRaw.reduce((a, b) => a + b, 0)
    if (sum <= 0) return this.importancesRaw.map(() => 0)
    return this.importancesRaw.map((v) => v / sum)
  }
}
