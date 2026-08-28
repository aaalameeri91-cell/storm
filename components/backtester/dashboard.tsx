'use client'

import { useMemo, useState } from 'react'
import type { Bar, BacktestConfig, Metrics } from '@/lib/types'
import { DEFAULT_CONFIG } from '@/lib/backtest'
import { computeMetrics } from '@/lib/metrics'
import { compileStrategy } from '@/lib/strategy'
import { UNIVERSE, instrumentBars } from '@/lib/instruments'
import { runPortfolio, runPortfolioMapped, type SymbolInput } from '@/lib/portfolio'
import { DEFAULT_PRESET, PRESETS } from '@/lib/presets'
import { trainMale5, DEFAULT_MALE5, type ModelReport, type Male5Config } from '@/lib/ml/male5'
import { fmtCurrency } from '@/lib/format'
import { DataPanel } from './data-panel'
import { LiveFeedPanel } from './live-feed-panel'
import { ConfigPanel } from './config-panel'
import { StrategyEditor } from './strategy-editor'
import { MlControls, ModelReportPanel } from './ml-panel'
import { MetricsGrid } from './metrics-grid'
import { Verdict } from './verdict'
import { TradeLog } from './trade-log'
import { PerformanceChart, type ChartSeries } from './performance-chart'
import { DrawdownChart } from './drawdown-chart'
import { SymbolNav, SymbolBreakdown, PORTFOLIO_VIEW } from './symbol-nav'

// Deterministic base series for each instrument, generated once.
const BASE_BARS: Record<string, Bar[]> = Object.fromEntries(
  UNIVERSE.map((inst) => [inst.symbol, instrumentBars(inst)]),
)

export function Dashboard() {
  // CSV-loaded data per symbol; anything absent falls back to synthetic.
  const [overrides, setOverrides] = useState<Record<string, Bar[]>>({})
  const [view, setView] = useState<string>(PORTFOLIO_VIEW)
  const [mode, setMode] = useState<'code' | 'ml'>('code')
  const [source, setSource] = useState(DEFAULT_PRESET.source)
  const [activePreset, setActivePreset] = useState<string | null>(DEFAULT_PRESET.id)
  const [mlConfig, setMlConfig] = useState<Male5Config>(DEFAULT_MALE5)
  const [config, setConfig] = useState<BacktestConfig>(DEFAULT_CONFIG)
  const [oosSplit, setOosSplit] = useState(30)

  const compiled = useMemo(() => compileStrategy(source), [source])

  const inputs = useMemo<SymbolInput[]>(
    () =>
      UNIVERSE.map((inst) => ({
        symbol: inst.symbol,
        name: inst.name,
        bars: overrides[inst.symbol] ?? BASE_BARS[inst.symbol],
      })),
    [overrides],
  )

  // MALE5 mode: train one model per instrument on the in-sample window (aligned
  // to the OOS split), then run each symbol with its own model.
  const mlModels = useMemo(() => {
    if (mode !== 'ml') return null
    const trainFraction = 1 - oosSplit / 100
    const map = new Map<string, ReturnType<typeof trainMale5>>()
    for (const inp of inputs) {
      map.set(inp.symbol, trainMale5(inp.symbol, inp.bars, trainFraction, mlConfig))
    }
    return map
  }, [mode, inputs, oosSplit, mlConfig])

  const mlReports = useMemo<ModelReport[]>(
    () => (mlModels ? inputs.map((inp) => mlModels.get(inp.symbol)!.report) : []),
    [mlModels, inputs],
  )

  const pf = useMemo(
    () =>
      mode === 'ml' && mlModels
        ? runPortfolioMapped(inputs, (inp) => mlModels.get(inp.symbol)!.strategy, config)
        : runPortfolio(inputs, compiled.fn, config),
    [mode, mlModels, inputs, compiled, config],
  )

  // The result currently on screen: the equal-weight book, or one instrument.
  const active = useMemo(() => {
    if (view === PORTFOLIO_VIEW) {
      return { result: pf.portfolio, benchmark: pf.benchmark, isPortfolio: true }
    }
    const run = pf.perSymbol.find((s) => s.symbol === view) ?? pf.perSymbol[0]
    return { result: run.result, benchmark: run.benchmark, isPortfolio: false }
  }, [view, pf])

  const result = active.result
  const benchmark = active.benchmark

  const oos = useMemo<{ metrics: Metrics; splitTime: number } | null>(() => {
    if (oosSplit <= 0 || result.equity.length < 20) return null
    const splitIdx = Math.floor(result.equity.length * (1 - oosSplit / 100))
    if (splitIdx <= 1 || splitIdx >= result.equity.length - 1) return null
    const splitTime = result.equity[splitIdx].time
    const seg = result.equity.slice(splitIdx)
    const segTrades = result.trades.filter((t) => t.entryTime >= splitTime)
    const exposedBars = seg.filter((p) => p.exposed).length
    const segCfg = { ...config, initialCapital: seg[0].equity }
    return { metrics: computeMetrics(seg, segTrades, segCfg, exposedBars), splitTime }
  }, [result, oosSplit, config])

  const chartSeries: ChartSeries[] = useMemo(
    () => [
      {
        name: 'Strategy',
        color: 'var(--primary)',
        points: result.equity.map((p) => ({ time: p.time, value: p.equity })),
      },
      {
        name: 'Buy & Hold',
        color: 'var(--muted-foreground)',
        points: benchmark.equity.map((p) => ({ time: p.time, value: p.equity })),
      },
    ],
    [result, benchmark],
  )

  function selectPreset(id: string) {
    const p = PRESETS.find((x) => x.id === id)
    if (!p) return
    setSource(p.source)
    setActivePreset(id)
  }

  const viewLabel = active.isPortfolio ? 'Equal-weight portfolio' : `${view} sleeve`

  return (
    <div className="mx-auto max-w-[1400px] px-4 py-6 lg:px-8">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5">
        <div>
          <h1 className="font-mono text-xl font-semibold tracking-tight text-foreground">
            Backtest Lab
          </h1>
          <p className="mt-1 max-w-xl text-sm text-pretty text-muted-foreground">
            Lookahead-safe backtesting across a 5-instrument book. One strategy runs on
            gold, NVDA, SPX, SP500 and crude with capital split equally — so you see
            whether the edge is real or just one lucky symbol.
          </p>
        </div>
        <div className="text-right">
          <div className="font-mono text-2xl tabular-nums text-foreground">
            {fmtCurrency(pf.portfolio.metrics.finalEquity, 0)}
          </div>
          <div className="font-mono text-xs text-muted-foreground">
            book from {fmtCurrency(config.initialCapital, 0)}
          </div>
        </div>
      </header>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        {/* Results column */}
        <div className="order-2 space-y-4 lg:order-1">
          <SymbolNav
            view={view}
            perSymbol={pf.perSymbol}
            portfolioReturn={pf.portfolio.metrics.totalReturnPct}
            onSelect={setView}
          />

          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="font-mono uppercase tracking-wide text-foreground">{viewLabel}</span>
            {!active.isPortfolio && (
              <span>· allocated {fmtCurrency(config.initialCapital / UNIVERSE.length, 0)}</span>
            )}
          </div>

          {result.fatalError ? (
            <FatalBanner message={result.fatalError} />
          ) : (
            <>
              <Verdict result={result} benchmark={benchmark.metrics} oos={oos?.metrics ?? null} />

              {mode === 'ml' && mlReports.length > 0 && (
                <ModelReportPanel
                  reports={mlReports}
                  activeSymbol={active.isPortfolio ? null : view}
                />
              )}

              <MetricsGrid metrics={result.metrics} benchmark={benchmark.metrics} />

              {active.isPortfolio && (
                <SymbolBreakdown perSymbol={pf.perSymbol} onSelect={setView} />
              )}

              <section className="rounded-lg border border-border bg-card p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm text-foreground">Equity Curve</h2>
                  <div className="flex items-center gap-4 font-mono text-xs">
                    <LegendDot color="var(--primary)" label="Strategy" />
                    <LegendDot color="var(--muted-foreground)" label="Buy & Hold" />
                    {oos && (
                      <span className="text-muted-foreground">
                        <span className="mr-1 inline-block h-2 w-2 border-t border-dashed border-muted-foreground align-middle" />
                        OOS split ({oosSplit}%)
                      </span>
                    )}
                  </div>
                </div>
                <PerformanceChart
                  series={chartSeries}
                  splitTime={oos?.splitTime ?? null}
                  valueFormat={(v) => fmtCurrency(v, 0)}
                />
                <div className="mt-4 border-t border-border pt-3">
                  <div className="mb-1 text-xs text-muted-foreground">Drawdown (underwater)</div>
                  <DrawdownChart equity={result.equity} />
                </div>
              </section>

              {oos && <OosCompare full={result.metrics} oos={oos.metrics} split={oosSplit} />}

              <TradeLog trades={result.trades} />
            </>
          )}
        </div>

        {/* Control column */}
        <div className="order-1 space-y-4 lg:order-2">
          <section className="rounded-lg border border-border bg-card p-4">
            <h2 className="mb-3 text-sm text-foreground">Data</h2>
            <DataPanel
              inputs={inputs}
              overrides={overrides}
              activeSymbol={active.isPortfolio ? UNIVERSE[0].symbol : view}
              onLoad={(bars, symbol) =>
                setOverrides((o) => ({ ...o, [symbol]: bars }))
              }
              onResetAll={() => setOverrides({})}
            />
          </section>

          <section className="rounded-lg border border-border bg-card p-4">
            <h2 className="mb-3 text-sm text-foreground">Live MT5 Feed</h2>
            <LiveFeedPanel
              inputs={inputs}
              onLoad={(bars, symbol) => setOverrides((o) => ({ ...o, [symbol]: bars }))}
            />
          </section>

          <section className="rounded-lg border border-border bg-card p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-sm text-foreground">Strategy</h2>
              <div className="flex rounded-md border border-border p-0.5 font-mono text-xs">
                <button
                  type="button"
                  onClick={() => setMode('code')}
                  className={`rounded px-2 py-1 transition-colors ${
                    mode === 'code'
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Code
                </button>
                <button
                  type="button"
                  onClick={() => setMode('ml')}
                  className={`rounded px-2 py-1 transition-colors ${
                    mode === 'ml'
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  ML (MALE5)
                </button>
              </div>
            </div>
            {mode === 'code' ? (
              <StrategyEditor
                source={source}
                activePreset={activePreset}
                compileError={compiled.error}
                onChange={(s) => {
                  setSource(s)
                  setActivePreset(null)
                }}
                onSelectPreset={selectPreset}
              />
            ) : (
              <MlControls
                cfg={mlConfig}
                onChange={(patch) => setMlConfig((p) => ({ ...p, ...patch }))}
              />
            )}
          </section>

          <section className="rounded-lg border border-border bg-card p-4">
            <h2 className="mb-3 text-sm text-foreground">Execution Model</h2>
            <ConfigPanel
              config={config}
              oosSplit={oosSplit}
              onChange={(patch) => setConfig((c) => ({ ...c, ...patch }))}
              onOosChange={setOosSplit}
            />
          </section>
        </div>
      </div>

      <footer className="mt-8 border-t border-border pt-4 text-xs text-pretty text-muted-foreground">
        Capital is split equally across the 5 instruments; the portfolio curve sums the
        per-symbol sleeves. Fills occur at the next bar&apos;s open with slippage;
        commissions apply to notional. Reads past the current bar throw a lookahead
        error. Series are synthetic until you load real OHLCV — never risk capital on a
        backtest alone.
      </footer>
    </div>
  )
}

function FatalBanner({ message }: { message: string }) {
  return (
    <section
      role="alert"
      className="rounded-lg border border-[var(--loss)]/50 bg-[var(--loss)]/10 p-5"
    >
      <div className="flex items-center gap-2 text-[var(--loss)]">
        <span aria-hidden className="text-lg leading-none">
          ⚠
        </span>
        <h2 className="font-mono text-sm font-semibold uppercase tracking-wide">
          Backtest blocked — lookahead detected
        </h2>
      </div>
      <p className="mt-3 text-sm leading-relaxed text-pretty text-foreground">{message}</p>
      <p className="mt-3 text-xs leading-relaxed text-pretty text-muted-foreground">
        No metrics are shown on purpose: a strategy that reads future bars can report any
        return you like. Change the decision to use only <code className="text-foreground">close[i]</code>,{' '}
        <code className="text-foreground">indicators.sma(n)[i]</code>, or earlier indices, then re-run.
      </p>
    </section>
  )
}

function LegendDot({ color, label }: { color: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5 text-muted-foreground">
      <span className="inline-block h-2 w-2 rounded-full" style={{ background: color }} />
      {label}
    </span>
  )
}

function OosCompare({
  full,
  oos,
  split,
}: {
  full: Metrics
  oos: Metrics
  split: number
}) {
  const degraded = oos.sharpe < full.sharpe * 0.6
  return (
    <section className="rounded-lg border border-border bg-card p-4">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm text-foreground">In-Sample vs Out-of-Sample</h2>
        <span className="font-mono text-xs text-muted-foreground">last {split}% held out</span>
      </div>
      <p className="mb-3 text-xs text-pretty text-muted-foreground">
        If the metrics collapse on the held-out slice, the strategy is likely curve-fit
        to the past rather than capturing a real edge.
      </p>
      <div className="grid grid-cols-3 gap-3 font-mono text-sm">
        <div />
        <div className="text-right text-xs uppercase text-muted-foreground">Full</div>
        <div className="text-right text-xs uppercase text-muted-foreground">Out-of-sample</div>

        <OosRow label="Sharpe" a={full.sharpe.toFixed(2)} b={oos.sharpe.toFixed(2)} />
        <OosRow label="Return" a={`${full.totalReturnPct.toFixed(1)}%`} b={`${oos.totalReturnPct.toFixed(1)}%`} />
        <OosRow label="Max DD" a={`${full.maxDrawdownPct.toFixed(1)}%`} b={`${oos.maxDrawdownPct.toFixed(1)}%`} />
        <OosRow label="Trades" a={String(full.numTrades)} b={String(oos.numTrades)} />
      </div>
      {degraded && (
        <p className="mt-3 flex gap-2 border-t border-border pt-3 text-xs text-[var(--loss)]">
          <span aria-hidden>⚠</span>
          Out-of-sample Sharpe is far below in-sample. Treat this edge as unproven.
        </p>
      )}
    </section>
  )
}

function OosRow({ label, a, b }: { label: string; a: string; b: string }) {
  return (
    <>
      <div className="text-muted-foreground">{label}</div>
      <div className="text-right tabular-nums text-foreground">{a}</div>
      <div className="text-right tabular-nums text-foreground">{b}</div>
    </>
  )
}
