// Logistic regression via batch gradient descent — a LINEAR baseline. If a
// linear model matches the trees out-of-sample, the trees' extra complexity is
// buying overfitting, not signal. Assumes standardized inputs.

export interface LogisticParams {
  lr: number
  epochs: number
  l2: number
}

export const DEFAULT_LOGISTIC: LogisticParams = { lr: 0.1, epochs: 300, l2: 0.001 }

function sigmoid(z: number): number {
  if (z >= 0) return 1 / (1 + Math.exp(-z))
  const e = Math.exp(z)
  return e / (1 + e)
}

export class LogisticRegression {
  private w: number[] = []
  private b = 0

  constructor(private params: LogisticParams = DEFAULT_LOGISTIC) {}

  fit(X: number[][], y: number[]): this {
    const n = X.length
    const d = X[0]?.length ?? 0
    this.w = new Array(d).fill(0)
    this.b = 0
    if (n === 0) return this

    for (let epoch = 0; epoch < this.params.epochs; epoch++) {
      const gw = new Array(d).fill(0)
      let gb = 0
      for (let i = 0; i < n; i++) {
        let z = this.b
        for (let j = 0; j < d; j++) z += this.w[j] * X[i][j]
        const err = sigmoid(z) - y[i]
        for (let j = 0; j < d; j++) gw[j] += (err * X[i][j]) / n
        gb += err / n
      }
      for (let j = 0; j < d; j++) {
        this.w[j] -= this.params.lr * (gw[j] + this.params.l2 * this.w[j])
      }
      this.b -= this.params.lr * gb
    }
    return this
  }

  predictProba(x: number[]): number {
    let z = this.b
    for (let j = 0; j < this.w.length; j++) z += this.w[j] * x[j]
    return sigmoid(z)
  }

  predict(x: number[]): 0 | 1 {
    return this.predictProba(x) >= 0.5 ? 1 : 0
  }

  // |weight| as a crude importance proxy (inputs are standardized).
  importances(): number[] {
    const abs = this.w.map((v) => Math.abs(v))
    const sum = abs.reduce((a, b) => a + b, 0)
    return sum > 0 ? abs.map((v) => v / sum) : abs
  }
}
