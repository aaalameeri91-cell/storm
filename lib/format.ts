export function fmtCurrency(x: number, digits = 0): string {
  if (!isFinite(x)) return '—'
  return x.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })
}

export function fmtPct(x: number, digits = 2): string {
  if (!isFinite(x)) return '—'
  const s = x.toFixed(digits)
  return `${x > 0 ? '+' : ''}${s}%`
}

export function fmtNum(x: number, digits = 2): string {
  if (!isFinite(x)) return x > 0 ? '∞' : '—'
  return x.toFixed(digits)
}

export function fmtDate(ms: number): string {
  return new Date(ms).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    timeZone: 'UTC',
  })
}

export function fmtDateShort(ms: number): string {
  return new Date(ms).toLocaleDateString('en-US', {
    month: 'short',
    year: '2-digit',
    timeZone: 'UTC',
  })
}
