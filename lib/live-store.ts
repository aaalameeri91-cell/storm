import type { Bar, LiveTrade } from './types'

// ─────────────────────────────────────────────────────────────────────────
// In-memory ingest store.
//
// This lives in module scope, which means it survives across requests WHILE the
// same Node process is alive — true in the v0 preview (one long-running dev
// server) and good enough to test the MT5 -> app bridge end to end.
//
// It does NOT survive on Vercel's serverless runtime, where each request can
// hit a fresh instance. For production, swap the Maps below for a database
// (Neon is the recommended next step) — the read/write functions are the only
// call sites, so the rest of the app doesn't change.
// ─────────────────────────────────────────────────────────────────────────

const MAX_BARS = 5000 // per symbol
const MAX_TRADES = 2000 // per symbol

const barsBySymbol = new Map<string, Bar[]>()
const tradesBySymbol = new Map<string, Map<string, LiveTrade>>() // ticket-keyed for dedupe
const lastSeen = new Map<string, number>() // symbol -> epoch ms of last ingest

// Verifies the caller's token. Uses INGEST_TOKEN when set; otherwise, only in
// non-production, accepts a well-known dev token so the preview works out of
// the box. Production with no token configured rejects everything.
export function checkAuth(token: string | null): { ok: boolean; reason?: string } {
  const configured = process.env.INGEST_TOKEN
  if (configured) {
    return token === configured ? { ok: true } : { ok: false, reason: 'Invalid ingest token.' }
  }
  if (process.env.NODE_ENV === 'production') {
    return { ok: false, reason: 'INGEST_TOKEN is not set on the server.' }
  }
  return token === 'DEV-LOCAL'
    ? { ok: true }
    : { ok: false, reason: 'Dev mode: use token "DEV-LOCAL" or set INGEST_TOKEN.' }
}

// Merges incoming bars into the per-symbol series, de-duplicating by timestamp
// and keeping the series sorted and capped.
export function ingestBars(symbol: string, incoming: Bar[]): number {
  const sym = symbol.toUpperCase()
  const existing = barsBySymbol.get(sym) ?? []
  const byTime = new Map<number, Bar>()
  for (const b of existing) byTime.set(b.time, b)
  for (const b of incoming) byTime.set(b.time, b) // newer wins on collision
  const merged = [...byTime.values()].sort((a, b) => a.time - b.time)
  const capped = merged.slice(-MAX_BARS)
  barsBySymbol.set(sym, capped)
  lastSeen.set(sym, Date.now())
  return incoming.length
}

// Upserts live trades by ticket so re-sends (e.g. an open trade that later
// closes) update in place rather than duplicating.
export function ingestTrades(symbol: string, incoming: LiveTrade[]): number {
  const sym = symbol.toUpperCase()
  const map = tradesBySymbol.get(sym) ?? new Map<string, LiveTrade>()
  for (const t of incoming) {
    map.set(t.ticket, { ...t, symbol: sym, receivedAt: Date.now() })
  }
  // Cap by most recent openTime.
  if (map.size > MAX_TRADES) {
    const trimmed = [...map.values()]
      .sort((a, b) => a.openTime - b.openTime)
      .slice(-MAX_TRADES)
    map.clear()
    for (const t of trimmed) map.set(t.ticket, t)
  }
  tradesBySymbol.set(sym, map)
  lastSeen.set(sym, Date.now())
  return incoming.length
}

export function getBars(symbol: string): Bar[] {
  return barsBySymbol.get(symbol.toUpperCase()) ?? []
}

export function getTrades(symbol: string): LiveTrade[] {
  const map = tradesBySymbol.get(symbol.toUpperCase())
  return map ? [...map.values()].sort((a, b) => b.openTime - a.openTime) : []
}

export interface SymbolSummary {
  symbol: string
  bars: number
  trades: number
  lastSeen: number | null
  lastBarTime: number | null
}

export function summary(): SymbolSummary[] {
  const symbols = new Set<string>([...barsBySymbol.keys(), ...tradesBySymbol.keys()])
  return [...symbols].map((symbol) => {
    const bars = barsBySymbol.get(symbol) ?? []
    return {
      symbol,
      bars: bars.length,
      trades: tradesBySymbol.get(symbol)?.size ?? 0,
      lastSeen: lastSeen.get(symbol) ?? null,
      lastBarTime: bars.length ? bars[bars.length - 1].time : null,
    }
  })
}
