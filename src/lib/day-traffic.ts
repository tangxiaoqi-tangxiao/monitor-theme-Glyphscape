import { rpc } from "./api.ts"
import { parseTime } from "./format.ts"

export type DayPoint = {
  time?: string
  net_in?: number
  net_out?: number
  net_total_up?: number
  net_total_down?: number
}

export type DayRecords = { records?: Record<string, DayPoint[]> | DayPoint[] }

export type DayTraffic = { rx: number; tx: number }

const nonNegative = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null

/**
 * Today's traffic from Komari's network history.
 *
 * The history carries the agent's monotonic byte counters (`net_total_down` /
 * `net_total_up`) beside the per-second rates. When those counters exist, the
 * total is the sum of positive deltas from the last point at or before local
 * midnight; a lower reading is treated as a reboot (counter reset) and its new
 * value is the delta. If a server only returns rates, each sample's rate is
 * integrated over the gap to the next sample instead, capped to a few typical
 * bucket widths so a stretch offline is not filled with traffic.
 */
export function computeDayTraffic(rows: DayPoint[], dayStart: number, now: number): DayTraffic {
  const points = rows
    .map((row) => ({
      ts: parseTime(row.time),
      down: nonNegative(row.net_total_down),
      up: nonNegative(row.net_total_up),
      rx: nonNegative(row.net_in) ?? 0,
      tx: nonNegative(row.net_out) ?? 0,
    }))
    .filter((p) => Number.isFinite(p.ts))
    .sort((a, b) => a.ts - b.ts)

  const totals = points.filter((p) => p.down !== null || p.up !== null)
  if (totals.length >= 2) {
    let base = -1
    for (let i = 0; i < totals.length; i++) {
      if (totals[i].ts <= dayStart) base = i
    }
    if (base < 0) base = totals.findIndex((p) => p.ts >= dayStart)
    if (base < 0) return { rx: 0, tx: 0 }
    let rx = 0
    let tx = 0
    let prevDown = totals[base].down
    let prevUp = totals[base].up
    const baseTs = totals[base].ts
    for (let i = base + 1; i < totals.length; i++) {
      const p = totals[i]
      if (p.ts <= baseTs || p.ts <= dayStart) continue
      if (p.down !== null) {
        if (prevDown !== null) rx += p.down >= prevDown ? p.down - prevDown : p.down
        prevDown = p.down
      }
      if (p.up !== null) {
        if (prevUp !== null) tx += p.up >= prevUp ? p.up - prevUp : p.up
        prevUp = p.up
      }
    }
    return { rx, tx }
  }

  // Rates only: integrate over each sample's share of the local day.
  const inDay = points.filter((p) => p.ts >= dayStart)
  if (!inDay.length) return { rx: 0, tx: 0 }
  const gaps: number[] = []
  for (let i = 1; i < points.length; i++) {
    const gap = (points[i].ts - points[i - 1].ts) / 1000
    if (gap > 0) gaps.push(gap)
  }
  gaps.sort((a, b) => a - b)
  const typical = gaps.length ? gaps[gaps.length >> 1] : 60
  let rx = 0
  let tx = 0
  for (let i = 0; i < inDay.length; i++) {
    const p = inDay[i]
    const next = i + 1 < inDay.length ? inDay[i + 1].ts : Math.min(now, p.ts + typical * 1000)
    const dt = Math.max(0, Math.min(typical * 3, (next - p.ts) / 1000))
    rx += p.rx * dt
    tx += p.tx * dt
  }
  return { rx: Math.round(rx), tx: Math.round(tx) }
}

/**
 * Fetches today's download / upload bytes for a node. Starts an hour before
 * local midnight so the last counter before the day boundary is available as
 * the baseline; sample resolution follows the range (about 1–2 minutes for a
 * normal day). Returns null when the node has no network history at all.
 */
export async function fetchDayTraffic(uuid: string, now = Date.now()): Promise<DayTraffic | null> {
  const start = new Date(now)
  start.setHours(0, 0, 0, 0)
  const dayStart = start.getTime()
  const answer = await rpc<DayRecords>("common:getRecords", {
    type: "load",
    uuid,
    load_type: "network",
    start: new Date(dayStart - 3_600_000).toISOString(),
    end: new Date(now).toISOString(),
    maxCount: 720,
  })
  const raw = answer?.records
  const rows = Array.isArray(raw) ? raw : raw && Array.isArray(raw[uuid]) ? raw[uuid] : []
  if (!rows.length) return null
  return computeDayTraffic(rows, dayStart, now)
}
