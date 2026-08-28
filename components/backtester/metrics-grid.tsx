import type { Metrics } from '@/lib/types'
import { fmtCurrency, fmtNum, fmtPct } from '@/lib/format'
import { cn } from '@/lib/utils'

interface Props {
  metrics: Metrics
  benchmark: Metrics
}

type Tone = 'good' | 'bad' | 'neutral'

function Metric({
  label,
  value,
  sub,
  tone = 'neutral',
  big = false,
  hint,
}: {
  label: string
  value: string
  sub?: string
  tone?: Tone
  big?: boolean
  hint?: string
}) {
  return (
    <div className="flex flex-col gap-1 rounded-lg border border-border bg-card p-4">
      <div className="flex items-center justify-between">
        <span className="text-xs uppercase tracking-wide text-muted-foreground">{label}</span>
        {hint && (
          <span
            className="cursor-help text-[10px] text-muted-foreground/60"
            title={hint}
          >
            ⓘ
          </span>
        )}
      </div>
      <span
        className={cn(
          'font-mono tabular-nums',
          big ? 'text-3xl' : 'text-xl',
          tone === 'good' && 'text-[var(--profit)]',
          tone === 'bad' && 'text-[var(--loss)]',
          tone === 'neutral' && 'text-foreground',
        )}
      >
        {value}
      </span>
      {sub && <span className="font-mono text-xs text-muted-foreground">{sub}</span>}
    </div>
  )
}

export function MetricsGrid({ metrics: m, benchmark: b }: Props) {
  const sharpeTone: Tone = m.sharpe >= 1 ? 'good' : m.sharpe < 0.3 ? 'bad' : 'neutral'
  const retTone: Tone = m.totalReturnPct > 0 ? 'good' : 'bad'
  const beatsBench = m.cagrPct > b.cagrPct
  const pfTone: Tone = m.profitFactor >= 1.3 ? 'good' : m.profitFactor < 1 ? 'bad' : 'neutral'

  return (
    <div className="space-y-3">
      {/* Headline row */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Metric
          label="Total Return"
          value={fmtPct(m.totalReturnPct, 1)}
          sub={`Buy & Hold ${fmtPct(b.totalReturnPct, 1)}`}
          tone={retTone}
          big
        />
        <Metric
          label="CAGR"
          value={fmtPct(m.cagrPct, 1)}
          sub={beatsBench ? 'beats benchmark' : 'trails benchmark'}
          tone={beatsBench ? 'good' : 'bad'}
          big
          hint="Compound annual growth rate."
        />
        <Metric
          label="Sharpe"
          value={fmtNum(m.sharpe, 2)}
          sub={`Sortino ${fmtNum(m.sortino, 2)}`}
          tone={sharpeTone}
          big
          hint="Risk-adjusted return. Below ~1 is weak; be skeptical above ~2 in a backtest."
        />
        <Metric
          label="Max Drawdown"
          value={fmtPct(m.maxDrawdownPct, 1)}
          sub={`Calmar ${fmtNum(m.calmar, 2)}`}
          tone={m.maxDrawdownPct < -35 ? 'bad' : 'neutral'}
          big
          hint="Worst peak-to-trough decline. This is the pain you must actually sit through."
        />
      </div>

      {/* Secondary row */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Metric label="Profit Factor" value={fmtNum(m.profitFactor, 2)} tone={pfTone} hint="Gross profit / gross loss. Below 1 loses money." />
        <Metric label="Expectancy" value={fmtCurrency(m.expectancy, 0)} sub="per trade" tone={m.expectancy > 0 ? 'good' : 'bad'} hint="Average net P&L per trade after costs." />
        <Metric label="Trades" value={String(m.numTrades)} sub={`${fmtNum(m.avgBarsHeld, 0)} bars avg`} tone={m.numTrades < 30 ? 'bad' : 'neutral'} hint="Under ~30 trades, none of these numbers are statistically meaningful." />
        <Metric label="Exposure" value={fmtPct(m.exposurePct, 0)} sub="time in market" hint="Fraction of bars with capital deployed. Low exposure inflates Sharpe." />
        <Metric label="Volatility" value={fmtPct(m.volatilityPct, 1)} sub="annualized" />
        <Metric
          label="Win Rate"
          value={fmtPct(m.winRatePct, 0)}
          sub="misleading alone"
          hint="A high win rate with a few catastrophic losers still loses money. Read it next to profit factor."
        />
      </div>
    </div>
  )
}
