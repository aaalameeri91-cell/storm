import type {
  Bar,
  BacktestConfig,
  BacktestResult,
  EquityPoint,
  StrategyContext,
  StrategyFn,
  Trade,
} from './types'
import { buildIndicators, guardSeries, LookaheadError } from './strategy'
import { computeMetrics } from './metrics'

export const DEFAULT_CONFIG: BacktestConfig = {
  initialCapital: 100_000,
  commissionBps: 2, // 2 bps per trade
  slippageBps: 5, // 5 bps per fill
  positionSize: 1,
  allowShorts: false,
  periodsPerYear: 252,
  riskFreeRate: 0.04,
}

/**
 * Event-driven backtest with an execution model built to avoid the classic
 * mistakes that make sim results lie:
 *
 *  - Decisions at bar i use ONLY data up to bar i (enforced by a Proxy guard).
 *  - Orders decided at the close of bar i are FILLED at the OPEN of bar i+1.
 *    Never using the same bar's close to both decide and fill removes the
 *    single biggest source of lookahead bias.
 *  - Every fill pays slippage; every trade pays commission on notional.
 *  - Equity is marked-to-market at each bar's close.
 */
export function runBacktest(
  bars: readonly Bar[],
  strategy: StrategyFn,
  cfg: BacktestConfig,
  symbol = 'ASSET',
): BacktestResult {
  const warnings: string[] = []
  const n = bars.length
  const equity: EquityPoint[] = []
  const trades: Trade[] = []

  if (n < 3) {
    return {
      equity,
      trades,
      metrics: emptyMetrics(cfg.initialCapital),
      warmup: 0,
      bars: n,
      symbol,
      warnings: ['Not enough bars to run a backtest.'],
    }
  }

  let decisionIndex = 0
  const indicators = buildIndicators(bars, () => decisionIndex)

  // Raw arrays are for the ENGINE's own bookkeeping (fills, marking). The
  // strategy instead receives lookahead-guarded views so user code physically
  // cannot read a future bar.
  const open = bars.map((b) => b.open)
  const high = bars.map((b) => b.high)
  const low = bars.map((b) => b.low)
  const close = bars.map((b) => b.close)
  const volume = bars.map((b) => b.volume)
  const guarded = guardSeries(bars, () => decisionIndex)

  const slip = cfg.slippageBps / 10_000
  const comm = cfg.commissionBps / 10_000
  const size = Math.max(0, Math.min(1, cfg.positionSize))

  let cash = cfg.initialCapital
  let shares = 0 // signed: positive = long, negative = short
  let currentTarget = 0 // -1, 0, 1
  let entryPrice = 0
  let entryTime = 0
  let entryIndex = 0
  let entrySide: 'long' | 'short' = 'long'
  let entryFees = 0

  let peak = cfg.initialCapital
  let exposedBars = 0

  const markToMarket = (price: number) => cash + shares * price

  for (let i = 0; i < n; i++) {
    decisionIndex = i

    // 1) Fill any order decided on the PREVIOUS bar at THIS bar's open.
    if (i > 0) {
      const desired = currentTarget // target set at close of i-1
      const desiredSignedShares =
        desired === 0
          ? 0
          : (desired * (markToMarket(open[i]) * size)) / open[i]

      // Only long/short flips or open/close cause fills.
      const currentSign = Math.sign(shares)
      const desiredSign = Math.sign(desiredSignedShares)

      if (desiredSign !== currentSign || (desiredSign === 0 && shares !== 0)) {
        // Close existing position first (if any).
        if (shares !== 0) {
          const fillPrice =
            shares > 0 ? open[i] * (1 - slip) : open[i] * (1 + slip)
          const notional = Math.abs(shares) * fillPrice
          const exitFees = notional * comm
          cash += shares * fillPrice - exitFees

          const grossPnl =
            entrySide === 'long'
              ? (fillPrice - entryPrice) * Math.abs(shares)
              : (entryPrice - fillPrice) * Math.abs(shares)
          const fees = entryFees + exitFees
          const netPnl = grossPnl - exitFees // entryFees already paid on entry cash
          const committed = entryPrice * Math.abs(shares)
          trades.push({
            side: entrySide,
            entryTime,
            exitTime: bars[i].time,
            entryPrice,
            exitPrice: fillPrice,
            shares: Math.abs(shares),
            grossPnl,
            fees,
            netPnl: grossPnl - fees,
            returnPct: committed ? ((grossPnl - fees) / committed) * 100 : 0,
            barsHeld: i - entryIndex,
            entryReason: entrySide === 'long' ? 'Long entry' : 'Short entry',
            exitReason: desired === 0 ? 'Flat signal' : 'Reverse signal',
          })
          shares = 0
        }

        // Open new position (if any).
        if (desiredSign !== 0) {
          const fillPrice =
            desiredSign > 0 ? open[i] * (1 + slip) : open[i] * (1 - slip)
          const targetShares = (markToMarket(open[i]) * size) / fillPrice
          const signedShares = desiredSign * targetShares
          const notional = Math.abs(signedShares) * fillPrice
          const openFees = notional * comm
          cash -= signedShares * fillPrice + openFees
          shares = signedShares
          entryPrice = fillPrice
          entryTime = bars[i].time
          entryIndex = i
          entrySide = desiredSign > 0 ? 'long' : 'short'
          entryFees = openFees
        }
      }
    }

    // 2) Mark-to-market at this bar's close and record equity.
    const eq = markToMarket(close[i])
    if (eq > peak) peak = eq
    const exposed = shares !== 0
    if (exposed) exposedBars++
    equity.push({
      time: bars[i].time,
      equity: eq,
      drawdown: peak > 0 ? eq / peak - 1 : 0,
      exposed,
    })

    // 3) Decide target for the NEXT bar using only data up to i.
    if (i < n - 1) {
      const ctx: StrategyContext = {
        i,
        open: guarded.open,
        high: guarded.high,
        low: guarded.low,
        close: guarded.close,
        volume: guarded.volume,
        position: currentTarget,
        indicators,
      }
      let target = 0
      try {
        target = strategy(ctx)
      } catch (e) {
        // Lookahead is FATAL: a strategy that peeks at the future produces a
        // fantasy equity curve, so we abort rather than silently continue.
        if (e instanceof LookaheadError) {
          return {
            equity: [],
            trades: [],
            metrics: emptyMetrics(cfg.initialCapital),
            warmup: 0,
            bars: n,
            symbol,
            fatalError: e.message,
            warnings: [],
          }
        }
        if (warnings.length < 5) {
          warnings.push(
            e instanceof Error ? e.message : 'Strategy threw an error',
          )
        }
        target = currentTarget
      }
      if (!cfg.allowShorts && target < 0) target = 0
      currentTarget = target
    }
  }

  // Force-close any open position at the last close for accounting.
  if (shares !== 0) {
    const last = n - 1
    const fillPrice = close[last]
    const grossPnl =
      entrySide === 'long'
        ? (fillPrice - entryPrice) * Math.abs(shares)
        : (entryPrice - fillPrice) * Math.abs(shares)
    const notional = Math.abs(shares) * fillPrice
    const exitFees = notional * comm
    trades.push({
      side: entrySide,
      entryTime,
      exitTime: bars[last].time,
      entryPrice,
      exitPrice: fillPrice,
      shares: Math.abs(shares),
      grossPnl,
      fees: entryFees + exitFees,
      netPnl: grossPnl - (entryFees + exitFees),
      returnPct: entryPrice
        ? ((grossPnl - (entryFees + exitFees)) /
            (entryPrice * Math.abs(shares))) *
          100
        : 0,
      barsHeld: last - entryIndex,
      entryReason: entrySide === 'long' ? 'Long entry' : 'Short entry',
      exitReason: 'End of data',
    })
  }

  const warmup = firstTradeableIndex(equity, trades)
  const metrics = computeMetrics(equity, trades, cfg, exposedBars)

  if (metrics.numTrades < 30) {
    warnings.push(
      `Only ${metrics.numTrades} trades — too few to trust. Aim for 100+ across varied regimes before believing any metric.`,
    )
  }

  return { equity, trades, metrics, warmup, bars: n, symbol, warnings }
}

function firstTradeableIndex(equity: EquityPoint[], trades: Trade[]): number {
  if (trades.length === 0) return 0
  const first = trades[0].entryTime
  const idx = equity.findIndex((e) => e.time >= first)
  return idx < 0 ? 0 : idx
}

function emptyMetrics(capital: number) {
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
    finalEquity: capital,
    bestTrade: 0,
    worstTrade: 0,
    avgBarsHeld: 0,
  }
}
