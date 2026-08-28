'use client'

import { useMemo, useRef, useState } from 'react'
import { fmtDate, fmtDateShort } from '@/lib/format'

export interface ChartSeries {
  name: string
  color: string
  points: { time: number; value: number }[]
}

interface Props {
  series: ChartSeries[]
  height?: number
  splitTime?: number | null
  valueFormat: (v: number) => string
  logScale?: boolean
}

const W = 1000
const PAD_L = 8
const PAD_R = 8
const PAD_T = 12
const PAD_B = 22

export function PerformanceChart({
  series,
  height = 260,
  splitTime,
  valueFormat,
  logScale = false,
}: Props) {
  const H = height
  const [hoverIdx, setHoverIdx] = useState<number | null>(null)
  const wrapRef = useRef<HTMLDivElement>(null)

  const base = series[0]?.points ?? []

  const { min, max } = useMemo(() => {
    let mn = Infinity
    let mx = -Infinity
    for (const s of series) {
      for (const p of s.points) {
        if (p.value < mn) mn = p.value
        if (p.value > mx) mx = p.value
      }
    }
    if (!isFinite(mn)) {
      mn = 0
      mx = 1
    }
    const pad = (mx - mn) * 0.08 || 1
    return { min: mn - pad, max: mx + pad }
  }, [series])

  const tx = (i: number, len: number) =>
    PAD_L + (i / Math.max(1, len - 1)) * (W - PAD_L - PAD_R)

  const ty = (v: number) => {
    if (logScale) {
      const lv = Math.log(Math.max(v, 1e-9))
      const lmin = Math.log(Math.max(min, 1e-9))
      const lmax = Math.log(Math.max(max, 1e-9))
      const t = (lv - lmin) / (lmax - lmin || 1)
      return PAD_T + (1 - t) * (H - PAD_T - PAD_B)
    }
    const t = (v - min) / (max - min || 1)
    return PAD_T + (1 - t) * (H - PAD_T - PAD_B)
  }

  const paths = useMemo(
    () =>
      series.map((s) => {
        const len = s.points.length
        let d = ''
        for (let i = 0; i < len; i++) {
          d += `${i === 0 ? 'M' : 'L'}${tx(i, len).toFixed(2)},${ty(
            s.points[i].value,
          ).toFixed(2)} `
        }
        return d
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [series, min, max, H, logScale],
  )

  const splitX = useMemo(() => {
    if (!splitTime || base.length === 0) return null
    const idx = base.findIndex((p) => p.time >= splitTime)
    if (idx <= 0) return null
    return tx(idx, base.length)
  }, [splitTime, base])

  const gridVals = useMemo(() => {
    const n = 4
    const out: number[] = []
    for (let k = 0; k <= n; k++) out.push(min + ((max - min) * k) / n)
    return out
  }, [min, max])

  const xTicks = useMemo(() => {
    if (base.length === 0) return [] as { x: number; label: string }[]
    const n = Math.min(6, base.length)
    const out: { x: number; label: string }[] = []
    for (let k = 0; k < n; k++) {
      const idx = Math.round((k / (n - 1)) * (base.length - 1))
      out.push({ x: tx(idx, base.length), label: fmtDateShort(base[idx].time) })
    }
    return out
  }, [base])

  function handleMove(e: React.MouseEvent) {
    const rect = wrapRef.current?.getBoundingClientRect()
    if (!rect || base.length === 0) return
    const rel = (e.clientX - rect.left) / rect.width
    const xInView = rel * W
    const frac = (xInView - PAD_L) / (W - PAD_L - PAD_R)
    const idx = Math.round(frac * (base.length - 1))
    setHoverIdx(Math.max(0, Math.min(base.length - 1, idx)))
  }

  const hoverX = hoverIdx != null ? tx(hoverIdx, base.length) : null

  return (
    <div className="relative w-full" ref={wrapRef}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        className="w-full"
        style={{ height }}
        onMouseMove={handleMove}
        onMouseLeave={() => setHoverIdx(null)}
        role="img"
        aria-label="Equity curve chart"
      >
        {gridVals.map((v, k) => (
          <line
            key={k}
            x1={PAD_L}
            x2={W - PAD_R}
            y1={ty(v)}
            y2={ty(v)}
            stroke="var(--border)"
            strokeWidth={0.6}
          />
        ))}

        {splitX != null && (
          <line
            x1={splitX}
            x2={splitX}
            y1={PAD_T}
            y2={H - PAD_B}
            stroke="var(--muted-foreground)"
            strokeWidth={0.8}
            strokeDasharray="4 4"
          />
        )}

        {series.map((s, k) => (
          <path
            key={s.name}
            d={paths[k]}
            fill="none"
            stroke={s.color}
            strokeWidth={k === 0 ? 1.8 : 1.1}
            strokeOpacity={k === 0 ? 1 : 0.7}
            vectorEffect="non-scaling-stroke"
          />
        ))}

        {hoverX != null && (
          <line
            x1={hoverX}
            x2={hoverX}
            y1={PAD_T}
            y2={H - PAD_B}
            stroke="var(--foreground)"
            strokeOpacity={0.4}
            strokeWidth={0.8}
            vectorEffect="non-scaling-stroke"
          />
        )}
        {hoverIdx != null &&
          series.map((s) =>
            s.points[hoverIdx] ? (
              <circle
                key={s.name}
                cx={tx(hoverIdx, s.points.length)}
                cy={ty(s.points[hoverIdx].value)}
                r={2.5}
                fill={s.color}
                vectorEffect="non-scaling-stroke"
              />
            ) : null,
          )}

        {xTicks.map((t, k) => (
          <text
            key={k}
            x={t.x}
            y={H - 6}
            fontSize={10}
            fill="var(--muted-foreground)"
            textAnchor={k === 0 ? 'start' : k === xTicks.length - 1 ? 'end' : 'middle'}
            className="font-mono"
          >
            {t.label}
          </text>
        ))}
      </svg>

      {/* Y axis labels overlaid (non-scaling) */}
      <div className="pointer-events-none absolute inset-0">
        {gridVals.map((v, k) => {
          const top = (ty(v) / H) * 100
          return (
            <span
              key={k}
              className="absolute right-1 -translate-y-1/2 font-mono text-[10px] text-muted-foreground"
              style={{ top: `${top}%` }}
            >
              {valueFormat(v)}
            </span>
          )
        })}
      </div>

      {hoverIdx != null && base[hoverIdx] && (
        <div
          className="pointer-events-none absolute top-2 rounded-md border border-border bg-popover/95 px-3 py-2 font-mono text-xs shadow-lg backdrop-blur"
          style={{
            left: `min(max(${((hoverX ?? 0) / W) * 100}%, 4px), calc(100% - 160px))`,
          }}
        >
          <div className="mb-1 text-muted-foreground">{fmtDate(base[hoverIdx].time)}</div>
          {series.map((s) =>
            s.points[hoverIdx] ? (
              <div key={s.name} className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-1.5">
                  <span className="inline-block h-2 w-2 rounded-full" style={{ background: s.color }} />
                  {s.name}
                </span>
                <span className="tabular-nums text-foreground">
                  {valueFormat(s.points[hoverIdx].value)}
                </span>
              </div>
            ) : null,
          )}
        </div>
      )}
    </div>
  )
}
