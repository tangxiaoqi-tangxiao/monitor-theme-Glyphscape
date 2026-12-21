import type { Node } from "./api.ts"
import { daysUntil, parseTime } from "./format.ts"

/** This billing period's raw usage, metered the way the plan's traffic_limit_type says. */
export function monthUsage(node: Pick<Node, "traffic_mode" | "total_rx" | "total_tx">): number {
  const rx = node.total_rx
  const tx = node.total_tx
  switch (node.traffic_mode) {
    case "up":
      return tx
    case "down":
      return rx
    case "max":
      return Math.max(rx, tx)
    case "min":
      return Math.min(rx, tx)
    default:
      return rx + tx
  }
}

export type TrafficReset = {
  /** Local calendar date (YYYY-MM-DD) the billing cycle ends / resets. */
  nextDate: string
  /** Local HH:mm at which that reset happens. */
  clock: string
  /** Whole calendar days until `nextDate`; negative if the hub's cycle is stale. */
  days: number | null
  /** Local calendar date the current billing cycle started. */
  periodStart: string
}

const pad2 = (n: number) => String(n).padStart(2, "0")
const localDate = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
const localClock = (d: Date) => `${pad2(d.getHours())}:${pad2(d.getMinutes())}`

/**
 * Komari's traffic ledger reports the current cycle's start and end timestamps
 * on each node's live status. Formats them as a local reset date and days left.
 */
export function trafficReset(
  node: Pick<Node, "traffic_cycle_start" | "traffic_cycle_end">,
  now = Date.now(),
): TrafficReset | null {
  if (!node.traffic_cycle_end) return null
  const endMs = parseTime(node.traffic_cycle_end)
  if (!Number.isFinite(endMs)) return null
  const end = new Date(endMs)
  const startMs = node.traffic_cycle_start ? parseTime(node.traffic_cycle_start) : NaN
  const start = Number.isFinite(startMs) ? new Date(startMs) : null
  const nextDate = localDate(end)
  return {
    nextDate,
    clock: localClock(end),
    days: daysUntil(nextDate, now),
    periodStart: start ? localDate(start) : "",
  }
}
