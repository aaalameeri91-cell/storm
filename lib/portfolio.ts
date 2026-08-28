import type { Bar, BacktestConfig, BacktestResult, EquityPoint, StrategyFn, Trade } from './types'
import { runBacktest } from './backtest'
import { computeMetrics } from './metrics'

export interface SymbolInput {
  symbol: string
  name: string
  bars: Bar[]
}

export interface SymbolRun extends SymbolInput {
  result: BacktestResult
  benchmark: BacktestResult
}

export interface PortfolioRun {
  perSymbol: SymbolRun[]
  // Equal-weight aggregate, presented as a BacktestResult so every existing
  // detail component (equity curve, drawdown, trade log, OOS) works unchanged.
  portfolio: BacktestResult
  benchmark: BacktestResult
  fatalError?: string
}

// Runs the same strategy across every instrument with capital split equally,
// then sums the per-symbol equity curves into one portfolio curve.
export function runPortfolio(
  inputs: SymbolInput[],
  strategy: StrategyFn,
  config: BacktestConfig,
): PortfolioRun {
  return runPortfolioMapped(inputs, () => strategy, config)
}

// Like runPortfolio, but each instrument gets its OWN strategy from the factory.
// This is what the MALE5 ML mode needs: a separate model trained per symbol.
export function runPortfolioMapped(
  inputs: SymbolInput[],
  makeStrategy: (input: SymbolInput) => StrategyFn,
  config: BacktestConfig,
): PortfolioRun {
  const n = Math.max(1, inputs.length)
  const perCapital = config.initialCapital / n
  const perCfg: BacktestConfig = { ...config, initialCapital: perCapital }

  const perSymbol: SymbolRun[] = inputs.map((inp) => ({
    ...inp,
    result: runBacktest(inp.bars, makeStrategy(inp), perCfg, inp.symbol),
    benchmark: runBacktest(inp.bars, () => 1, perCfg, inp.symbol),
  }))

  // If the strategy peeks at the future, it fails identically on every symbol.
  // Surface the first fatal message and abort the aggregate.
  const fatal = perSymbol.find((s) => s.result.fatalError)?.result.fatalError
  if (fatal) {
    const empty = perSymbol[0]?.result
    return {
      perSymbol,
      portfolio: emptyAggregate('PORTFOLIO', config.initialCapital, empty, fatal),
      benchmark: emptyAggregate('BENCHMARK', config.initialCapital, empty),
      fatalError: fatal,
    }
  }

  return {
    perSymbol,
    portfolio: aggregate(
      'PORTFOLIO',
      perSymbol.map((s) => s.result),
      config,
    ),
    benchmark: aggregate(
      'BENCHMARK',
      perSymbol.map((s) => s.benchmark),
      config,
    ),
  }
}

function aggregate(
  symbol: string,
  results: BacktestResult[],
  config: BacktestConfig,
): BacktestResult {
  const len = Math.min(...results.map((r) => r.equity.length))
  const points: EquityPoint[] = []

  for (let k = 0; k < len; k++) {
    let equity = 0
    let exposed = false
    for (const r of results) {
      equity += r.equity[k].equity
      if (r.equity[k].exposed) exposed = true
    }
    points.push({ time: results[0].equity[k].time, equity, drawdown: 0, exposed })
  }

  // Recompute drawdown on the combined curve from its own running peak.
  let peak = -Infinity
  for (const p of points) {
    peak = Math.max(peak, p.equity)
    p.drawdown = peak > 0 ? p.equity / peak - 1 : 0
  }

  const trades: Trade[] = results.flatMap((r) => r.trades)
  const exposedBars = points.filter((p) => p.exposed).length
  const metrics = computeMetrics(points, trades, config, exposedBars)

  return {
    equity: points,
    trades,
    metrics,
    warmup: results[0]?.warmup ?? 0,
    bars: results[0]?.bars ?? 0,
    symbol,
    warnings: [],
  }
}

function emptyAggregate(
  symbol: string,
  initialCapital: number,
  template: BacktestResult | undefined,
  fatalError?: string,
): BacktestResult {
  return {
    equity: [],
    trades: [],
    metrics: template?.metrics ?? zeroMetrics(initialCapital),
    warmup: 0,
    bars: template?.bars ?? 0,
    symbol,
    warnings: [],
    fatalError,
  }
}

function zeroMetrics(initialCapital: number): BacktestResult['metrics'] {
  return {
    totalReturnPct: 0,
    cagrPct: 0,
    sharpe: 0,
    sortino: 0,
    maxDrawdownPct: 0,
    calmar: 0,
    volatilityPct: 0,
    winRatePct: 0,
    profitFactor: 0,
    expectancy: 0,
    avgWin: 0,
    avgLoss: 0,
    numTrades: 0,
    exposurePct: 0,
    finalEquity: initialCapital,
    bestTrade: 0,
    worstTrade: 0,
    avgBarsHeld: 0,
  }
}
