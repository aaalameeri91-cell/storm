'use client'

import { useMemo } from 'react'
import type { EquityPoint } from '@/lib/types'

const W = 1000
const H = 110
const PAD_T = 8
const PAD_B = 18
const PAD_L = 8
const PAD_R = 8

// Underwater plot: fractional drawdown from the running peak, always <= 0.
export function DrawdownChart({ equity }: { equity: EquityPoint[] }) {
  const { area, line, worst } = useMemo(() => {
    const len = equity.length
    let mn = 0
    for (const p of equity) if (p.drawdown < mn) mn = p.drawdown
    const tx = (i: number) => PAD_L + (i / Math.max(1, len - 1)) * (W - PAD_L - PAD_R)
    const ty = (v: number) => {
      const t = mn < 0 ? v / mn : 0 // 0 -> top, mn -> bottom
      return PAD_T + t * (H - PAD_T - PAD_B)
    }
    let ln = ''
    let ar = `M${PAD_L},${ty(0)} `
    for (let i = 0; i < len; i++) {
      const x = tx(i).toFixed(2)
      const y = ty(equity[i].drawdown).toFixed(2)
      ln += `${i === 0 ? 'M' : 'L'}${x},${y} `
      ar += `L${x},${y} `
    }
    ar += `L${tx(len - 1)},${ty(0)} Z`
    return { area: ar, line: ln, worst: mn }
  }, [equity])

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      className="w-full"
      style={{ height: H }}
      role="img"
      aria-label="Drawdown chart"
    >
      <path d={area} fill="var(--loss)" fillOpacity={0.18} />
      <path d={line} fill="none" stroke="var(--loss)" strokeWidth={1.1} vectorEffect="non-scaling-stroke" />
      <text x={PAD_L} y={H - 4} fontSize={10} fill="var(--muted-foreground)" className="font-mono">
        max {(worst * 100).toFixed(1)}%
      </text>
    </svg>
  )
}
