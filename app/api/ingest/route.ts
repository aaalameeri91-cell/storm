import { type NextRequest, NextResponse } from 'next/server'
import type { Bar, LiveTrade } from '@/lib/types'
import {
  checkAuth,
  getBars,
  getTrades,
  ingestBars,
  ingestTrades,
  summary,
} from '@/lib/live-store'

// The in-memory store requires a single persistent process, so pin this route
// to the Node runtime rather than edge.
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function tokenFrom(req: NextRequest): string | null {
  const header = req.headers.get('x-ingest-token')
  if (header) return header
  const auth = req.headers.get('authorization')
  if (auth?.toLowerCase().startsWith('bearer ')) return auth.slice(7).trim()
  return null
}

// Accepts epoch seconds OR milliseconds and normalizes to ms.
function toMs(n: unknown): number {
  const v = Number(n)
  if (!Number.isFinite(v)) return NaN
  return v > 1e12 ? v : v * 1000
}

function normalizeSide(s: unknown): 'long' | 'short' {
  const v = String(s).toLowerCase()
  if (v === 'sell' || v === 'short' || v === '1') return 'short'
  return 'long'
}

function normalizeBars(raw: unknown): Bar[] {
  if (!Array.isArray(raw)) return []
  const out: Bar[] = []
  for (const r of raw) {
    const time = toMs(r?.time ?? r?.t ?? r?.date)
    const open = Number(r?.open ?? r?.o)
    const high = Number(r?.high ?? r?.h)
    const low = Number(r?.low ?? r?.l)
    const close = Number(r?.close ?? r?.c)
    const volume = Number(r?.volume ?? r?.v ?? 0)
    if (![time, open, high, low, close].every(Number.isFinite)) continue
    out.push({ time, open, high, low, close, volume: Number.isFinite(volume) ? volume : 0 })
  }
  return out
}

function normalizeTrades(raw: unknown, symbol: string): LiveTrade[] {
  if (!Array.isArray(raw)) return []
  const out: LiveTrade[] = []
  for (const r of raw) {
    const ticket = String(r?.ticket ?? r?.id ?? '').trim()
    if (!ticket) continue
    const openTime = toMs(r?.openTime ?? r?.open_time ?? r?.time)
    if (!Number.isFinite(openTime)) continue
    const closeRaw = r?.closeTime ?? r?.close_time
    const closeTime = closeRaw == null ? null : toMs(closeRaw)
    const closePriceRaw = r?.closePrice ?? r?.close_price ?? r?.close
    out.push({
      ticket,
      symbol,
      side: normalizeSide(r?.side ?? r?.type),
      volume: Number(r?.volume ?? r?.lots ?? 0) || 0,
      openPrice: Number(r?.openPrice ?? r?.open_price ?? r?.price) || 0,
      closePrice: closePriceRaw == null ? null : Number(closePriceRaw),
      openTime,
      closeTime: closeTime != null && Number.isFinite(closeTime) ? closeTime : null,
      profit: Number(r?.profit ?? r?.pnl ?? 0) || 0,
      receivedAt: Date.now(),
    })
  }
  return out
}

export async function POST(req: NextRequest) {
  const auth = checkAuth(tokenFrom(req))
  if (!auth.ok) {
    return NextResponse.json({ ok: false, error: auth.reason }, { status: 401 })
  }

  let body: Record<string, unknown>
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON body.' }, { status: 400 })
  }

  const symbol = String(body.symbol ?? '').trim()
  if (!symbol) {
    return NextResponse.json({ ok: false, error: 'Missing "symbol".' }, { status: 400 })
  }

  const bars = normalizeBars(body.bars)
  const trades = normalizeTrades(body.trades, symbol.toUpperCase())

  if (bars.length === 0 && trades.length === 0) {
    return NextResponse.json(
      { ok: false, error: 'No valid bars or trades in payload.' },
      { status: 400 },
    )
  }

  const barsAdded = bars.length ? ingestBars(symbol, bars) : 0
  const tradesAdded = trades.length ? ingestTrades(symbol, trades) : 0

  return NextResponse.json({
    ok: true,
    symbol: symbol.toUpperCase(),
    barsAdded,
    tradesAdded,
  })
}

// Read side for the app UI. Auth is not required to read in dev; the data is
// non-sensitive market data the user just pushed. Writes remain protected.
export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl
  const symbol = searchParams.get('symbol')
  const type = searchParams.get('type')

  if (!symbol) {
    return NextResponse.json({ ok: true, symbols: summary() })
  }
  if (type === 'trades') {
    return NextResponse.json({ ok: true, symbol: symbol.toUpperCase(), trades: getTrades(symbol) })
  }
  return NextResponse.json({ ok: true, symbol: symbol.toUpperCase(), bars: getBars(symbol) })
}
