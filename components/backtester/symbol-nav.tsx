'use client'

import type { SymbolRun } from '@/lib/portfolio'
import type { Metrics } from '@/lib/types'
import { fmtPct } from '@/lib/format'
import { cn } from '@/lib/utils'

export const PORTFOLIO_VIEW = 'PORTFOLIO'

interface NavProps {
  view: string
  perSymbol: SymbolRun[]
  portfolioReturn: number
  onSelect: (view: string) => void
}

// Tab strip: the equal-weight Portfolio plus one tab per instrument, each
// showing its own total return so you can spot the winners/losers at a glance.
export function SymbolNav({ view, perSymbol, portfolioReturn, onSelect }: NavProps) {
  return (
    <div className="flex flex-wrap gap-1.5">
      <Tab
        active={view === PORTFOLIO_VIEW}
        label="Portfolio"
        value={portfolioReturn}
        onClick={() => onSelect(PORTFOLIO_VIEW)}
      />
      {perSymbol.map((s) => (
        <Tab
          key={s.symbol}
          active={view === s.symbol}
          label={s.symbol}
          value={s.result.fatalError ? null : s.result.metrics.totalReturnPct}
          onClick={() => onSelect(s.symbol)}
        />
      ))}
    </div>
  )
}

function Tab({
  active,
  label,
  value,
  onClick,
}: {
  active: boolean
  label: string
  value: number | null
  onClick: () => void
}) {
  const tone =
    value === null
      ? 'text-muted-foreground'
      : value >= 0
        ? 'text-[var(--profit)]'
        : 'text-[var(--loss)]'
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex flex-col items-start rounded-md border px-3 py-1.5 text-left transition-colors',
        active
          ? 'border-primary/60 bg-primary/10'
          : 'border-border bg-secondary/40 hover:bg-secondary',
      )}
    >
      <span className="font-mono text-xs font-medium text-foreground">{label}</span>
      <span className={cn('font-mono text-[11px] tabular-nums', tone)}>
        {value === null ? '—' : fmtPct(value)}
      </span>
    </button>
  )
}

// A dense comparison table: one row per instrument so you can see which symbols
// the strategy actually works on vs. which are dragging the book down.
export function SymbolBreakdown({
  perSymbol,
  onSelect,
}: {
  perSymbol: SymbolRun[]
  onSelect: (view: string) => void
}) {
  return (
    <section className="rounded-lg border border-border bg-card p-4">
      <h2 className="mb-3 text-sm text-foreground">Per-Symbol Breakdown</h2>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] border-collapse font-mono text-xs">
          <thead>
            <tr className="border-b border-border text-muted-foreground">
              <th className="py-2 text-left font-normal">Symbol</th>
              <th className="py-2 text-right font-normal">Return</th>
              <th className="py-2 text-right font-normal">Sharpe</th>
              <th className="py-2 text-right font-normal">Max DD</th>
              <th className="py-2 text-right font-normal">Trades</th>
              <th className="py-2 text-right font-normal">vs B&amp;H</th>
            </tr>
          </thead>
          <tbody>
            {perSymbol.map((s) => (
              <Row key={s.symbol} run={s} onClick={() => onSelect(s.symbol)} />
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-[11px] leading-relaxed text-pretty text-muted-foreground">
        Click a row to drill into that instrument. A strategy that only works on one
        symbol is usually curve-fit — look for an edge that holds across several.
      </p>
    </section>
  )
}

function Row({ run, onClick }: { run: SymbolRun; onClick: () => void }) {
  if (run.result.fatalError) {
    return (
      <tr className="border-b border-border/50">
        <td className="py-2 text-left text-foreground">{run.symbol}</td>
        <td colSpan={5} className="py-2 text-right text-[var(--loss)]">
          blocked — lookahead
        </td>
      </tr>
    )
  }
  const m: Metrics = run.result.metrics
  const bh = run.benchmark.metrics.totalReturnPct
  const edge = m.totalReturnPct - bh
  return (
    <tr
      className="cursor-pointer border-b border-border/50 hover:bg-secondary/50"
      onClick={onClick}
    >
      <td className="py-2 text-left">
        <span className="text-foreground">{run.symbol}</span>{' '}
        <span className="text-muted-foreground">{run.name}</span>
      </td>
      <td className={cn('py-2 text-right tabular-nums', tone(m.totalReturnPct))}>
        {fmtPct(m.totalReturnPct)}
      </td>
      <td className="py-2 text-right tabular-nums text-foreground">{m.sharpe.toFixed(2)}</td>
      <td className="py-2 text-right tabular-nums text-[var(--loss)]">
        {m.maxDrawdownPct.toFixed(1)}%
      </td>
      <td className="py-2 text-right tabular-nums text-foreground">{m.numTrades}</td>
      <td className={cn('py-2 text-right tabular-nums', tone(edge))}>
        {edge >= 0 ? '+' : ''}
        {edge.toFixed(1)}%
      </td>
    </tr>
  )
}

function tone(v: number) {
  return v >= 0 ? 'text-[var(--profit)]' : 'text-[var(--loss)]'
}
