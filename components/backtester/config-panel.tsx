'use client'

import type { BacktestConfig } from '@/lib/types'

interface Props {
  config: BacktestConfig
  oosSplit: number
  onChange: (patch: Partial<BacktestConfig>) => void
  onOosChange: (v: number) => void
}

function NumField({
  label,
  value,
  onChange,
  step = 1,
  min,
  max,
  suffix,
}: {
  label: string
  value: number
  onChange: (v: number) => void
  step?: number
  min?: number
  max?: number
  suffix?: string
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs text-muted-foreground">{label}</span>
      <div className="flex items-center rounded-md border border-input bg-background focus-within:ring-1 focus-within:ring-ring">
        <input
          type="number"
          value={Number.isFinite(value) ? value : ''}
          step={step}
          min={min}
          max={max}
          onChange={(e) => onChange(Number(e.target.value))}
          className="w-full bg-transparent px-2.5 py-1.5 font-mono text-sm outline-none"
        />
        {suffix && (
          <span className="pr-2.5 font-mono text-xs text-muted-foreground">{suffix}</span>
        )}
      </div>
    </label>
  )
}

export function ConfigPanel({ config, oosSplit, onChange, onOosChange }: Props) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      <NumField
        label="Initial Capital"
        value={config.initialCapital}
        step={1000}
        min={0}
        suffix="$"
        onChange={(v) => onChange({ initialCapital: v })}
      />
      <NumField
        label="Commission"
        value={config.commissionBps}
        step={0.5}
        min={0}
        suffix="bps"
        onChange={(v) => onChange({ commissionBps: v })}
      />
      <NumField
        label="Slippage"
        value={config.slippageBps}
        step={0.5}
        min={0}
        suffix="bps"
        onChange={(v) => onChange({ slippageBps: v })}
      />
      <NumField
        label="Position Size"
        value={Math.round(config.positionSize * 100)}
        step={5}
        min={1}
        max={100}
        suffix="%"
        onChange={(v) => onChange({ positionSize: v / 100 })}
      />
      <NumField
        label="Risk-Free Rate"
        value={Math.round(config.riskFreeRate * 1000) / 10}
        step={0.5}
        min={0}
        suffix="%"
        onChange={(v) => onChange({ riskFreeRate: v / 100 })}
      />
      <NumField
        label="Out-of-Sample"
        value={oosSplit}
        step={5}
        min={0}
        max={80}
        suffix="%"
        onChange={onOosChange}
      />
      <label className="col-span-2 flex cursor-pointer items-center gap-2 sm:col-span-3">
        <input
          type="checkbox"
          checked={config.allowShorts}
          onChange={(e) => onChange({ allowShorts: e.target.checked })}
          className="h-4 w-4 accent-[var(--primary)]"
        />
        <span className="text-sm text-foreground">Allow short positions</span>
        <span className="text-xs text-muted-foreground">
          (strategy may return -1)
        </span>
      </label>
    </div>
  )
}
