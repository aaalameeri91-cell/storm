'use client'

import { useEffect, useRef, useState } from 'react'
import type { Bar } from '@/lib/types'
import type { SymbolInput } from '@/lib/portfolio'
import { parseCsv } from '@/lib/data'
import { fmtDate } from '@/lib/format'
import { Button } from '@/components/ui/button'

interface Props {
  inputs: SymbolInput[]
  overrides: Record<string, Bar[]>
  activeSymbol: string
  onLoad: (bars: Bar[], symbol: string) => void
  onResetAll: () => void
}

export function DataPanel({ inputs, overrides, activeSymbol, onLoad, onResetAll }: Props) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [target, setTarget] = useState(activeSymbol)
  const fileRef = useRef<HTMLInputElement>(null)

  // Keep the target in sync when the user switches instrument tabs.
  useEffect(() => {
    setTarget(activeSymbol)
  }, [activeSymbol])

  function handleParse(raw: string) {
    const res = parseCsv(raw)
    if (res.error) {
      setError(res.error)
      return
    }
    setError(null)
    onLoad(res.bars, target)
    setOpen(false)
    setText('')
  }

  function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => handleParse(String(reader.result))
    reader.readAsText(file)
  }

  const overrideCount = Object.keys(overrides).length

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          {overrideCount === 0
            ? 'All 5 instruments on synthetic data.'
            : `${overrideCount} of ${inputs.length} on real data.`}
        </p>
        <div className="flex gap-2">
          {overrideCount > 0 && (
            <Button variant="secondary" size="sm" onClick={onResetAll}>
              Reset all
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => setOpen((o) => !o)}>
            {open ? 'Cancel' : 'Load data'}
          </Button>
        </div>
      </div>

      {/* Per-symbol status list */}
      <ul className="space-y-1">
        {inputs.map((inp) => {
          const real = overrides[inp.symbol] != null
          const first = inp.bars[0]
          const last = inp.bars[inp.bars.length - 1]
          return (
            <li
              key={inp.symbol}
              className="flex items-center justify-between rounded-md border border-border bg-secondary/30 px-2.5 py-1.5"
            >
              <div className="flex items-center gap-2">
                <span
                  aria-hidden
                  className={`inline-block h-1.5 w-1.5 rounded-full ${real ? 'bg-[var(--profit)]' : 'bg-muted-foreground'}`}
                />
                <span className="font-mono text-xs text-foreground">{inp.symbol}</span>
                <span className="text-[11px] text-muted-foreground">{inp.bars.length} bars</span>
              </div>
              <span className="font-mono text-[10px] text-muted-foreground">
                {real ? 'real' : 'synthetic'}
                {first && last && (
                  <span className="ml-2 hidden sm:inline">
                    {fmtDate(first.time)} → {fmtDate(last.time)}
                  </span>
                )}
              </span>
            </li>
          )
        })}
      </ul>

      {open && (
        <div className="space-y-2 rounded-lg border border-border bg-secondary/40 p-3">
          <div className="flex items-center gap-2">
            <label className="text-xs text-muted-foreground" htmlFor="target-symbol">
              Load into
            </label>
            <select
              id="target-symbol"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              className="rounded-md border border-input bg-background px-2 py-1 font-mono text-xs outline-none focus:ring-1 focus:ring-ring"
            >
              {inputs.map((inp) => (
                <option key={inp.symbol} value={inp.symbol}>
                  {inp.symbol}
                </option>
              ))}
            </select>
            <Button variant="secondary" size="sm" onClick={() => fileRef.current?.click()}>
              Upload .csv
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,text/csv"
              onChange={handleFile}
              className="hidden"
            />
          </div>
          <p className="text-[11px] text-muted-foreground">
            OHLCV CSV (Date,Open,High,Low,Close,Volume — Yahoo/Stooq exports work).
          </p>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={6}
            placeholder={'Date,Open,High,Low,Close,Volume\n2020-01-02,74.06,75.15,73.80,75.09,135480400'}
            spellCheck={false}
            className="w-full resize-y rounded-md border border-input bg-background p-2 font-mono text-xs outline-none focus:ring-1 focus:ring-ring"
          />
          {error && <p className="font-mono text-xs text-[var(--loss)]">{error}</p>}
          <Button size="sm" disabled={!text.trim()} onClick={() => handleParse(text)}>
            Parse &amp; load into {target}
          </Button>
        </div>
      )}
    </div>
  )
}
