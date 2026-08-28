'use client'

import { useState } from 'react'
import useSWR from 'swr'
import type { Bar, LiveTrade } from '@/lib/types'
import type { SymbolInput } from '@/lib/portfolio'
import { fmtCurrency } from '@/lib/format'
import { Button } from '@/components/ui/button'

interface SymbolSummary {
  symbol: string
  bars: number
  trades: number
  lastSeen: number | null
  lastBarTime: number | null
}

const fetcher = (url: string) => fetch(url).then((r) => r.json())

function ago(ms: number | null): string {
  if (!ms) return '—'
  const s = Math.round((Date.now() - ms) / 1000)
  if (s < 60) return `${s}s ago`
  if (s < 3600) return `${Math.round(s / 60)}m ago`
  return `${Math.round(s / 3600)}h ago`
}

interface Props {
  inputs: SymbolInput[]
  onLoad: (bars: Bar[], symbol: string) => void
}

export function LiveFeedPanel({ inputs, onLoad }: Props) {
  // Poll the ingest summary every 4s so bars/trades from the MT5 EA appear live.
  const { data, error, isLoading } = useSWR<{ symbols: SymbolSummary[] }>(
    '/api/ingest',
    fetcher,
    { refreshInterval: 4000 },
  )
  const [busy, setBusy] = useState<string | null>(null)
  const [tradesFor, setTradesFor] = useState<string | null>(null)

  const symbols = data?.symbols ?? []

  async function loadInto(symbol: string) {
    setBusy(symbol)
    try {
      const res = await fetch(`/api/ingest?symbol=${encodeURIComponent(symbol)}&type=bars`)
      const json = await res.json()
      const bars: Bar[] = json.bars ?? []
      if (bars.length > 0) {
        // Map the incoming symbol onto a universe slot if the name matches,
        // otherwise load into the currently active symbol slot.
        const match = inputs.find((i) => i.symbol.toUpperCase() === symbol.toUpperCase())
        onLoad(bars, match ? match.symbol : inputs[0].symbol)
      }
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            aria-hidden
            className={`inline-block h-1.5 w-1.5 rounded-full ${
              symbols.length > 0 ? 'animate-pulse bg-[var(--profit)]' : 'bg-muted-foreground'
            }`}
          />
          <p className="text-xs text-muted-foreground">
            {isLoading
              ? 'Connecting…'
              : symbols.length === 0
                ? 'Waiting for MT5 bridge…'
                : `${symbols.length} symbol${symbols.length > 1 ? 's' : ''} streaming`}
          </p>
        </div>
        <span className="font-mono text-[10px] text-muted-foreground">polls /api/ingest</span>
      </div>

      {error && (
        <p className="font-mono text-xs text-[var(--loss)]">Endpoint unreachable.</p>
      )}

      {symbols.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-secondary/30 p-3">
          <p className="text-[11px] leading-relaxed text-pretty text-muted-foreground">
            Attach <code className="text-foreground">BacktestLabBridge.mq5</code> to a chart in MT5,
            set the endpoint + token, and whitelist the URL in Tools &gt; Options &gt; Expert
            Advisors. Bars and trades will appear here within a minute.
          </p>
        </div>
      ) : (
        <ul className="space-y-1">
          {symbols.map((s) => (
            <li
              key={s.symbol}
              className="rounded-md border border-border bg-secondary/30 px-2.5 py-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs text-foreground">{s.symbol}</span>
                  <span className="text-[11px] text-muted-foreground">
                    {s.bars} bars · {s.trades} trades
                  </span>
                </div>
                <span className="font-mono text-[10px] text-muted-foreground">{ago(s.lastSeen)}</span>
              </div>
              <div className="mt-1.5 flex gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={s.bars === 0 || busy === s.symbol}
                  onClick={() => loadInto(s.symbol)}
                >
                  {busy === s.symbol ? 'Loading…' : 'Load bars → backtest'}
                </Button>
                {s.trades > 0 && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setTradesFor(tradesFor === s.symbol ? null : s.symbol)}
                  >
                    {tradesFor === s.symbol ? 'Hide trades' : 'View trades'}
                  </Button>
                )}
              </div>
              {tradesFor === s.symbol && <TradeList symbol={s.symbol} />}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function TradeList({ symbol }: { symbol: string }) {
  const { data } = useSWR<{ trades: LiveTrade[] }>(
    `/api/ingest?symbol=${encodeURIComponent(symbol)}&type=trades`,
    fetcher,
    { refreshInterval: 4000 },
  )
  const trades = data?.trades ?? []
  if (trades.length === 0) return null

  return (
    <div className="mt-2 max-h-48 overflow-auto rounded-md border border-border">
      <table className="w-full border-collapse text-left font-mono text-[11px]">
        <thead className="sticky top-0 bg-card text-muted-foreground">
          <tr>
            <th className="px-2 py-1 font-normal">Side</th>
            <th className="px-2 py-1 text-right font-normal">Lots</th>
            <th className="px-2 py-1 text-right font-normal">Open</th>
            <th className="px-2 py-1 text-right font-normal">P&amp;L</th>
            <th className="px-2 py-1 text-right font-normal">Status</th>
          </tr>
        </thead>
        <tbody>
          {trades.map((t) => (
            <tr key={t.ticket} className="border-t border-border">
              <td
                className="px-2 py-1"
                style={{ color: t.side === 'long' ? 'var(--profit)' : 'var(--loss)' }}
              >
                {t.side}
              </td>
              <td className="px-2 py-1 text-right tabular-nums text-foreground">{t.volume}</td>
              <td className="px-2 py-1 text-right tabular-nums text-muted-foreground">
                {t.openPrice}
              </td>
              <td
                className="px-2 py-1 text-right tabular-nums"
                style={{ color: t.profit >= 0 ? 'var(--profit)' : 'var(--loss)' }}
              >
                {fmtCurrency(t.profit)}
              </td>
              <td className="px-2 py-1 text-right text-muted-foreground">
                {t.closeTime ? 'closed' : 'open'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
