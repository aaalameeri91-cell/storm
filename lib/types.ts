// Core domain types for the backtesting engine.

export interface Bar {
  time: number // epoch ms of the bar's timestamp (typically the session date)
  open: number
  high: number
  low: number
  close: number
  volume: number
}

// A completed round-trip trade (entry -> exit).
export interface Trade {
  side: 'long' | 'short'
  entryTime: number
  exitTime: number
  entryPrice: number // fill price incl. slippage
  exitPrice: number // fill price incl. slippage
  shares: number
  grossPnl: number
  fees: number
  netPnl: number
  returnPct: number // net return on capital committed to this trade
  barsHeld: number
  entryReason: string
  exitReason: string
}

// A trade as reported by a live terminal (MT5). Distinct from the backtest
// Trade shape: it carries the broker ticket and the platform's own P&L so we
// can reconcile the bot's actual fills against what the backtest expected.
export interface LiveTrade {
  ticket: string // broker order/deal ticket, used to dedupe
  symbol: string
  side: 'long' | 'short'
  volume: number // lots
  openPrice: number
  closePrice: number | null // null while still open
  openTime: number // epoch ms
  closeTime: number | null // epoch ms, null while open
  profit: number // account-currency P&L as reported by the terminal
  receivedAt: number // when our endpoint recorded it
}

export interface EquityPoint {
  time: number
  equity: number // total account value marked-to-market at bar close
  drawdown: number // fractional drawdown from running peak (<= 0)
  exposed: boolean // was capital in the market during this bar
}

export interface BacktestConfig {
  initialCapital: number
  // Commission per trade as a fraction of traded notional (e.g. 0.0005 = 5 bps).
  commissionBps: number
  // Slippage applied to every fill as a fraction of price (e.g. 0.0005 = 5 bps).
  slippageBps: number
  // Fraction of equity to deploy per position (0-1). 1 = fully invested.
  positionSize: number
  // Allow short positions (target of -1). If false, negative targets clamp to 0.
  allowShorts: boolean
  // Trading days per year, used to annualize returns/vol. 252 for US equities.
  periodsPerYear: number
  // Annual risk-free rate (decimal) used in Sharpe/Sortino.
  riskFreeRate: number
}

export interface Metrics {
  totalReturnPct: number
  cagrPct: number
  sharpe: number
  sortino: number
  maxDrawdownPct: number
  calmar: number
  volatilityPct: number // annualized
  winRatePct: number
  profitFactor: number
  expectancy: number // avg net pnl per trade, in currency
  avgWin: number
  avgLoss: number
  numTrades: number
  exposurePct: number // fraction of bars with capital deployed
  finalEquity: number
  bestTrade: number
  worstTrade: number
  avgBarsHeld: number
}

export interface BacktestResult {
  equity: EquityPoint[]
  trades: Trade[]
  metrics: Metrics
  warmup: number
  bars: number
  symbol: string
  warnings: string[]
  // Set when the backtest was aborted (e.g. lookahead violation). When present,
  // equity/trades/metrics are empty and the result must not be trusted.
  fatalError?: string
}

// The context passed to a user strategy at each decision point. Every array is
// lookahead-guarded: reading an index beyond `i` throws.
export interface StrategyContext {
  i: number
  open: readonly number[]
  high: readonly number[]
  low: readonly number[]
  close: readonly number[]
  volume: readonly number[]
  position: number // current target position: -1, 0, or 1
  indicators: Indicators
}

export interface Indicators {
  sma: (period: number) => readonly number[]
  ema: (period: number) => readonly number[]
  rsi: (period: number) => readonly number[]
  atr: (period: number) => readonly number[]
  stdev: (period: number) => readonly number[]
  highest: (period: number) => readonly number[]
  lowest: (period: number) => readonly number[]
  roc: (period: number) => readonly number[]
}

// A strategy returns a target position (-1, 0, 1) using only data up to i.
export type StrategyFn = (ctx: StrategyContext) => number

export interface CompiledStrategy {
  fn: StrategyFn
  error: string | null
}
