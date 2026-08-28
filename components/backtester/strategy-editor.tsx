'use client'

import { PRESETS } from '@/lib/presets'
import { cn } from '@/lib/utils'

interface Props {
  source: string
  activePreset: string | null
  compileError: string | null
  onChange: (source: string) => void
  onSelectPreset: (id: string) => void
}

export function StrategyEditor({
  source,
  activePreset,
  compileError,
  onChange,
  onSelectPreset,
}: Props) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-1.5">
        {PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => onSelectPreset(p.id)}
            className={cn(
              'rounded-md border px-2.5 py-1 text-xs transition-colors',
              activePreset === p.id
                ? 'border-primary bg-primary/15 text-primary'
                : 'border-border bg-secondary text-secondary-foreground hover:border-primary/50',
            )}
            title={p.description}
          >
            {p.name}
          </button>
        ))}
      </div>

      <div className="relative">
        <textarea
          value={source}
          onChange={(e) => onChange(e.target.value)}
          spellCheck={false}
          rows={14}
          className={cn(
            'w-full resize-y rounded-lg border bg-background p-3 font-mono text-[13px] leading-relaxed text-foreground outline-none focus:ring-1 focus:ring-ring',
            compileError ? 'border-[var(--loss)]' : 'border-input',
          )}
          aria-label="Strategy source code"
        />
      </div>

      {compileError ? (
        <p className="rounded-md border border-[var(--loss)]/40 bg-[var(--loss)]/10 px-3 py-2 font-mono text-xs text-[var(--loss)]">
          {compileError}
        </p>
      ) : (
        <details className="rounded-md border border-border bg-secondary/50 px-3 py-2 text-xs text-muted-foreground">
          <summary className="cursor-pointer select-none text-foreground">
            Strategy contract
          </summary>
          <div className="mt-2 space-y-1.5 leading-relaxed">
            <p>
              Your code is the body of a function that runs once per bar and must{' '}
              <code className="text-primary">return</code> a target position:{' '}
              <code className="text-primary">1</code> long,{' '}
              <code className="text-primary">0</code> flat,{' '}
              <code className="text-primary">-1</code> short.
            </p>
            <p>
              Available: <code>i</code> (current bar index),{' '}
              <code>open/high/low/close/volume</code> (arrays),{' '}
              <code>position</code> (current target),{' '}
              <code>indicators.sma/ema/rsi/atr/stdev/highest/lowest/roc(period)</code>.
            </p>
            <p className="text-primary">
              Reading any data past bar <code>i</code> throws a lookahead error —
              this is enforced, not advisory. Orders fill at the next bar&apos;s open.
            </p>
          </div>
        </details>
      )}
    </div>
  )
}
