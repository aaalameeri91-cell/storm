import type { BacktestResult, Metrics } from '@/lib/types'
import { fmtNum, fmtPct } from '@/lib/format'
import { cn } from '@/lib/utils'

interface Props {
  result: BacktestResult
  benchmark: Metrics
  oos: Metrics | null
}

// Turns the raw metrics into a blunt, opinionated verdict. The goal is to push
// back on the natural tendency to fall in love with a good-looking backtest.
export function Verdict({ result, benchmark, oos }: Props) {
  const m = result.metrics
  const checks: { ok: boolean; label: string }[] = [
    { ok: m.cagrPct > benchmark.cagrPct, label: `Beats buy & hold (${fmtPct(m.cagrPct, 1)} vs ${fmtPct(benchmark.cagrPct, 1)} CAGR)` },
    { ok: m.sharpe >= 1, label: `Sharpe ≥ 1.0 (${fmtNum(m.sharpe, 2)})` },
    { ok: m.profitFactor >= 1.3, label: `Profit factor ≥ 1.3 (${fmtNum(m.profitFactor, 2)})` },
    { ok: m.numTrades >= 30, label: `Enough trades to matter (${m.numTrades})` },
    { ok: m.maxDrawdownPct > -35, label: `Drawdown tolerable (${fmtPct(m.maxDrawdownPct, 1)})` },
  ]
  if (oos) {
    checks.push({
      ok: oos.sharpe >= 0.5 && oos.totalReturnPct > 0,
      label: `Holds out-of-sample (OOS Sharpe ${fmtNum(oos.sharpe, 2)}, return ${fmtPct(oos.totalReturnPct, 1)})`,
    })
  }

  const passed = checks.filter((c) => c.ok).length
  const total = checks.length
  const grade =
    passed === total ? 'PROMISING' : passed >= total - 1 ? 'MIXED' : 'WEAK'
  const tone =
    grade === 'PROMISING' ? 'good' : grade === 'MIXED' ? 'warn' : 'bad'

  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span
            className={cn(
              'inline-flex h-9 items-center rounded-md px-3 font-mono text-sm font-semibold',
              tone === 'good' && 'bg-[var(--profit)]/15 text-[var(--profit)]',
              tone === 'warn' && 'bg-primary/15 text-primary',
              tone === 'bad' && 'bg-[var(--loss)]/15 text-[var(--loss)]',
            )}
          >
            {grade}
          </span>
          <span className="text-sm text-muted-foreground">
            {passed}/{total} sanity checks passed
          </span>
        </div>
        <span className="font-mono text-xs text-muted-foreground">
          {result.symbol} · {result.bars} bars
        </span>
      </div>

      <ul className="mt-3 grid gap-1.5 sm:grid-cols-2">
        {checks.map((c) => (
          <li key={c.label} className="flex items-center gap-2 text-sm">
            <span
              className={cn(
                'font-mono',
                c.ok ? 'text-[var(--profit)]' : 'text-[var(--loss)]',
              )}
              aria-hidden
            >
              {c.ok ? '✓' : '✕'}
            </span>
            <span className={cn(c.ok ? 'text-foreground' : 'text-muted-foreground')}>
              {c.label}
            </span>
          </li>
        ))}
      </ul>

      {result.warnings.length > 0 && (
        <div className="mt-3 space-y-1 border-t border-border pt-3">
          {result.warnings.map((w, i) => (
            <p key={i} className="flex gap-2 text-xs text-primary">
              <span aria-hidden>⚠</span>
              <span>{w}</span>
            </p>
          ))}
        </div>
      )}
    </div>
  )
}
