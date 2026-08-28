'use client'

import { MODEL_LABELS, type ModelReport, type Male5Config, type ModelKind } from '@/lib/ml/male5'

const MODEL_OPTIONS: { kind: ModelKind; label: string; note: string }[] = [
  { kind: 'logistic', label: 'Logistic', note: 'Recommended' },
  { kind: 'tree', label: 'Tree', note: 'Overfits' },
  { kind: 'forest', label: 'Forest', note: 'Overfits' },
]

// Controls for the MALE5-style classifier. Model choice + confidence gate are
// the two levers that survived the experiment sweep.
export function MlControls({
  cfg,
  onChange,
}: {
  cfg: Male5Config
  onChange: (patch: Partial<Male5Config>) => void
}) {
  return (
    <div className="space-y-4">
      <p className="text-xs leading-relaxed text-pretty text-muted-foreground">
        Predicts next-bar direction from 6 price features (MALE5&apos;s classification workflow),
        trained in-sample and scored out-of-sample. Across a 3-stage sweep, the{' '}
        <span className="text-foreground">linear model won</span> — deeper trees and forests scored
        higher in training but collapsed to a coin flip on unseen data.
      </p>

      <div>
        <div className="mb-1.5 font-mono text-xs text-muted-foreground">Model</div>
        <div className="grid grid-cols-3 gap-1.5">
          {MODEL_OPTIONS.map((opt) => {
            const active = cfg.kind === opt.kind
            return (
              <button
                key={opt.kind}
                type="button"
                onClick={() => onChange({ kind: opt.kind })}
                className={`rounded-md border p-2 text-left transition-colors ${
                  active
                    ? 'border-primary bg-primary/10'
                    : 'border-border hover:border-muted-foreground/40'
                }`}
              >
                <div className="font-mono text-xs text-foreground">{opt.label}</div>
                <div
                  className="mt-0.5 text-[10px]"
                  style={{ color: opt.note === 'Recommended' ? 'var(--profit)' : 'var(--loss)' }}
                >
                  {opt.note}
                </div>
              </button>
            )
          })}
        </div>
      </div>

      <Slider
        label="Confidence gate"
        value={cfg.gate}
        min={0}
        max={0.3}
        step={0.01}
        format={(v) => v.toFixed(2)}
        onChange={(v) => onChange({ gate: v })}
        hint="Only trade when |P(up) − 0.5| clears this. Higher = fewer, higher-conviction trades. The most robust lever in testing."
      />

      {cfg.kind !== 'logistic' && (
        <>
          <Slider
            label="Max depth"
            value={cfg.maxDepth}
            min={2}
            max={8}
            onChange={(v) => onChange({ maxDepth: v })}
            hint="Deeper trees fit training data harder — and usually overfit. Watch train rise while Test (OOS) falls."
          />
          <Slider
            label="Min samples / leaf"
            value={cfg.minSamplesLeaf}
            min={5}
            max={60}
            step={5}
            onChange={(v) => onChange({ minSamplesLeaf: v })}
            hint="Higher values force broader rules and reduce overfitting."
          />
          {cfg.kind === 'forest' && (
            <Slider
              label="Trees"
              value={cfg.nTrees}
              min={10}
              max={80}
              step={10}
              onChange={(v) => onChange({ nTrees: v })}
              hint="More trees reduce variance but never fix a feature set with no real signal."
            />
          )}
        </>
      )}
    </div>
  )
}

function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
  hint,
  format,
}: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  onChange: (v: number) => void
  hint: string
  format?: (v: number) => string
}) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between font-mono text-xs">
        <label className="text-muted-foreground">{label}</label>
        <span className="tabular-nums text-foreground">{format ? format(value) : value}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-[var(--primary)]"
      />
      <p className="mt-1 text-[11px] leading-snug text-muted-foreground">{hint}</p>
    </div>
  )
}

// The model report: per-symbol train/test accuracy and feature importances.
export function ModelReportPanel({
  reports,
  activeSymbol,
}: {
  reports: ModelReport[]
  activeSymbol: string | null // null = portfolio view
}) {
  const focus = activeSymbol ? reports.find((r) => r.symbol === activeSymbol) : null
  const importances = focus
    ? focus.importances
    : averageImportances(reports)

  // Portfolio-level honesty read: average out-of-sample edge over a coin flip.
  const scored = reports.filter((r) => r.ok && Number.isFinite(r.testAccuracyPct))
  const avgEdge = scored.length
    ? scored.reduce((a, r) => a + r.edgePts, 0) / scored.length
    : 0
  const kindLabel = MODEL_LABELS[reports[0]?.kind ?? 'logistic'].toLowerCase()

  return (
    <section className="rounded-lg border border-border bg-card p-4">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm text-foreground">MALE5 Model — Predictive Accuracy</h2>
        <span className="font-mono text-xs text-muted-foreground">{kindLabel} · next-bar direction</span>
      </div>
      <p className="mb-3 text-xs leading-relaxed text-pretty text-muted-foreground">
        Accuracy is % of bars where the predicted direction was correct. The bar to beat is{' '}
        <span className="text-foreground">Coin</span> — always guessing the more common direction.
      </p>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse font-mono text-xs">
          <thead>
            <tr className="border-b border-border text-muted-foreground">
              <th className="py-1.5 pr-2 text-left font-normal">Symbol</th>
              <th className="py-1.5 px-2 text-right font-normal">Train</th>
              <th className="py-1.5 px-2 text-right font-normal">Test (OOS)</th>
              <th className="py-1.5 px-2 text-right font-normal">Coin</th>
              <th className="py-1.5 px-2 text-right font-normal">Edge</th>
              <th className="py-1.5 pl-2 text-right font-normal">Expo</th>
            </tr>
          </thead>
          <tbody>
            {reports.map((r) => {
              const good = r.ok && r.edgePts >= 2
              return (
                <tr
                  key={r.symbol}
                  className={`border-b border-border/50 ${
                    r.symbol === activeSymbol ? 'bg-accent/40' : ''
                  }`}
                >
                  <td className="py-1.5 pr-2 text-left text-foreground">{r.symbol}</td>
                  {r.ok ? (
                    <>
                      <td className="py-1.5 px-2 text-right tabular-nums text-muted-foreground">
                        {r.trainAccuracyPct.toFixed(1)}%
                      </td>
                      <td className="py-1.5 px-2 text-right tabular-nums text-foreground">
                        {r.testAccuracyPct.toFixed(1)}%
                      </td>
                      <td className="py-1.5 px-2 text-right tabular-nums text-muted-foreground">
                        {r.coinRatePct.toFixed(1)}%
                      </td>
                      <td
                        className="py-1.5 px-2 text-right tabular-nums"
                        style={{ color: good ? 'var(--profit)' : 'var(--loss)' }}
                      >
                        {r.edgePts >= 0 ? '+' : ''}
                        {r.edgePts.toFixed(1)}
                      </td>
                      <td className="py-1.5 pl-2 text-right tabular-nums text-muted-foreground">
                        {r.exposurePct.toFixed(0)}%
                      </td>
                    </>
                  ) : (
                    <td colSpan={5} className="py-1.5 px-2 text-right text-muted-foreground">
                      {r.error}
                    </td>
                  )}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <div className="mt-4 border-t border-border pt-3">
        <div className="mb-2 text-xs text-muted-foreground">
          Feature importance {focus ? `— ${focus.symbol}` : '— book average'}
        </div>
        <ImportanceBars importances={importances} />
      </div>

      <p
        className="mt-4 flex gap-2 border-t border-border pt-3 text-xs leading-relaxed text-pretty"
        style={{ color: avgEdge >= 2 ? 'var(--profit)' : 'var(--loss)' }}
      >
        <span aria-hidden>{avgEdge >= 2 ? '›' : '⚠'}</span>
        <span>
          Average out-of-sample edge over a coin flip: {avgEdge >= 0 ? '+' : ''}
          {avgEdge.toFixed(1)} pts.{' '}
          {avgEdge >= 2
            ? 'Marginally above chance — still validate against costs before trusting it.'
            : 'Essentially chance. Predicting daily direction from price alone rarely beats a coin flip, and any tiny edge is eaten by fees and slippage. This is the expected, honest result — not a bug.'}
        </span>
      </p>
    </section>
  )
}

function ImportanceBars({ importances }: { importances: { name: string; value: number }[] }) {
  const max = Math.max(...importances.map((d) => d.value), 1e-9)
  return (
    <div className="space-y-1.5">
      {importances.map((d) => (
        <div key={d.name} className="flex items-center gap-2">
          <div className="w-28 shrink-0 font-mono text-[11px] text-muted-foreground">{d.name}</div>
          <div className="h-3 flex-1 overflow-hidden rounded-sm bg-secondary">
            <div
              className="h-full rounded-sm bg-[var(--primary)]"
              style={{ width: `${(d.value / max) * 100}%` }}
            />
          </div>
          <div className="w-10 shrink-0 text-right font-mono text-[11px] tabular-nums text-foreground">
            {(d.value * 100).toFixed(0)}%
          </div>
        </div>
      ))}
    </div>
  )
}

function averageImportances(reports: ModelReport[]): { name: string; value: number }[] {
  const ok = reports.filter((r) => r.ok)
  if (ok.length === 0) return reports[0]?.importances ?? []
  const names = ok[0].importances.map((d) => d.name)
  return names.map((name, j) => ({
    name,
    value: ok.reduce((a, r) => a + (r.importances[j]?.value ?? 0), 0) / ok.length,
  }))
}
