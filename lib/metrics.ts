import type { BacktestConfig, EquityPoint, Metrics, Trade } from './types'

// Computes an honest set of performance metrics from the equity curve and the
// completed trades. Win rate is included but deliberately de-emphasized in the
// UI — it is trivial to make high while still losing money.
export function computeMetrics(
  equity: EquityPoint[],
  trades: Trade[],
  cfg: BacktestConfig,
  exposedBars: number,
): Metrics {
  const n = equity.length
  const start = cfg.initialCapital
  const finalEquity = n > 0 ? equity[n - 1].equity : start
  const totalReturn = start > 0 ? finalEquity / start - 1 : 0

  // Period-over-period returns of the equity curve.
  const rets: number[] = []
  for (let i = 1; i < n; i++) {
    const prev = equity[i - 1].equity
    rets.push(prev !== 0 ? equity[i].equity / prev - 1 : 0)
  }

  const ppy = cfg.periodsPerYear
  const years = n > 1 ? (n - 1) / ppy : 0
  const cagr = years > 0 && start > 0 ? Math.pow(finalEquity / start, 1 / years) - 1 : 0

  const mean = avg(rets)
  const sd = stddev(rets, mean)
  const annualVol = sd * Math.sqrt(ppy)

  // Excess return over the per-period risk-free rate.
  const rfPer = cfg.riskFreeRate / ppy
  const excessMean = mean - rfPer
  const sharpe = sd > 0 ? (excessMean / sd) * Math.sqrt(ppy) : 0

  const downside = rets.filter((r) => r < rfPer).map((r) => r - rfPer)
  const downsideDev = Math.sqrt(avg(downside.map((d) => d * d)) || 0)
  const sortino = downsideDev > 0 ? (excessMean / downsideDev) * Math.sqrt(ppy) : 0

  let maxDd = 0
  for (const p of equity) if (p.drawdown < maxDd) maxDd = p.drawdown
  const calmar = maxDd < 0 ? cagr / Math.abs(maxDd) : 0

  const wins = trades.filter((t) => t.netPnl > 0)
  const losses = trades.filter((t) => t.netPnl <= 0)
  const grossWin = sum(wins.map((t) => t.netPnl))
  const grossLoss = Math.abs(sum(losses.map((t) => t.netPnl)))
  const profitFactor = grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? Infinity : 0
  const expectancy = trades.length ? sum(trades.map((t) => t.netPnl)) / trades.length : 0

  return {
    totalReturnPct: totalReturn * 100,
    cagrPct: cagr * 100,
    sharpe,
    sortino,
    maxDrawdownPct: maxDd * 100,
    calmar,
    volatilityPct: annualVol * 100,
    winRatePct: trades.length ? (wins.length / trades.length) * 100 : 0,
    profitFactor,
    expectancy,
    avgWin: wins.length ? grossWin / wins.length : 0,
    avgLoss: losses.length ? -grossLoss / losses.length : 0,
    numTrades: trades.length,
    exposurePct: n ? (exposedBars / n) * 100 : 0,
    finalEquity,
    bestTrade: trades.length ? Math.max(...trades.map((t) => t.netPnl)) : 0,
    worstTrade: trades.length ? Math.min(...trades.map((t) => t.netPnl)) : 0,
    avgBarsHeld: trades.length ? avg(trades.map((t) => t.barsHeld)) : 0,
  }
}

function sum(a: number[]): number {
  let s = 0
  for (const x of a) s += x
  return s
}
function avg(a: number[]): number {
  return a.length ? sum(a) / a.length : 0
}
function stddev(a: number[], mean: number): number {
  if (a.length < 2) return 0
  let v = 0
  for (const x of a) v += (x - mean) * (x - mean)
  return Math.sqrt(v / (a.length - 1))
}
