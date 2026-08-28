'use client'

import { useState } from 'react'
import type { Trade } from '@/lib/types'
import { fmtCurrency, fmtDate, fmtNum, fmtPct } from '@/lib/format'
import { cn } from '@/lib/utils'

export function TradeLog({ trades }: { trades: Trade[] }) {
  const [showAll, setShowAll] = useState(false)
  const rows = showAll ? trades : trades.slice(-25).reverse()
  const ordered = showAll ? [...trades].reverse() : rows

  if (trades.length === 0) {
    return (
      <p className="rounded-lg border border-border bg-card p-6 text-center text-sm text-muted-foreground">
        No trades were generated. The strategy stayed flat the entire period.
      </p>
    )
  }

  return (
    <div className="rounded-lg border border-border bg-card">
      <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
        <span className="text-sm text-foreground">
          Trade Log <span className="text-muted-foreground">({trades.length})</span>
        </span>
        {trades.length > 25 && (
          <button
            onClick={() => setShowAll((s) => !s)}
            className="text-xs text-primary hover:underline"
          >
            {showAll ? 'Show recent 25' : `Show all ${trades.length}`}
          </button>
        )}
      </div>
      <div className="max-h-[420px] overflow-auto">
        <table className="w-full border-collapse text-left font-mono text-xs">
          <thead className="sticky top-0 bg-card">
            <tr className="border-b border-border text-muted-foreground">
              <th className="px-3 py-2 font-medium">Side</th>
              <th className="px-3 py-2 font-medium">Entry</th>
              <th className="px-3 py-2 font-medium">Exit</th>
              <th className="px-3 py-2 text-right font-medium">In</th>
              <th className="px-3 py-2 text-right font-medium">Out</th>
              <th className="px-3 py-2 text-right font-medium">Bars</th>
              <th className="px-3 py-2 text-right font-medium">Net P&L</th>
              <th className="px-3 py-2 text-right font-medium">Return</th>
              <th className="px-3 py-2 font-medium">Exit reason</th>
            </tr>
          </thead>
          <tbody>
            {ordered.map((t, i) => {
              const win = t.netPnl > 0
              return (
                <tr
                  key={`${t.entryTime}-${i}`}
                  className="border-b border-border/50 last:border-0 hover:bg-secondary/40"
                >
                  <td className="px-3 py-1.5">
                    <span
                      className={cn(
                        'rounded px-1.5 py-0.5 text-[10px] uppercase',
                        t.side === 'long'
                          ? 'bg-[var(--profit)]/15 text-[var(--profit)]'
                          : 'bg-[var(--loss)]/15 text-[var(--loss)]',
                      )}
                    >
                      {t.side}
                    </span>
                  </td>
                  <td className="px-3 py-1.5 text-muted-foreground">{fmtDate(t.entryTime)}</td>
                  <td className="px-3 py-1.5 text-muted-foreground">{fmtDate(t.exitTime)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{fmtNum(t.entryPrice, 2)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{fmtNum(t.exitPrice, 2)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums text-muted-foreground">{t.barsHeld}</td>
                  <td
                    className={cn(
                      'px-3 py-1.5 text-right tabular-nums',
                      win ? 'text-[var(--profit)]' : 'text-[var(--loss)]',
                    )}
                  >
                    {fmtCurrency(t.netPnl, 0)}
                  </td>
                  <td
                    className={cn(
                      'px-3 py-1.5 text-right tabular-nums',
                      win ? 'text-[var(--profit)]' : 'text-[var(--loss)]',
                    )}
                  >
                    {fmtPct(t.returnPct, 1)}
                  </td>
                  <td className="px-3 py-1.5 text-muted-foreground">{t.exitReason}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
