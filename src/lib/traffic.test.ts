import assert from "node:assert/strict"

import type { Node } from "./api.ts"
import { computeDayTraffic } from "./day-traffic.ts"
import { monthUsage, trafficReset } from "./traffic.ts"

const baseNode = (over: Partial<Node> = {}): Node => ({
  id: "u1", name: "n", sort: 1, online: true, country: "JP", region: "JP", group: "", tags: "",
  public_remark: "", last_seen: 0, last_seen_ago: 0, metrics: null, os: "", kernel: "", arch: "", virt: "",
  cpu_name: "", cpu_cores: 1, mem_total: 1, swap_total: 0, disk_total: 1, price: 0, currency: "CNY",
  billing_cycle: 30, expires_at: null, expires_in: null, traffic_limit: 0, traffic_mode: "sum",
  traffic_base: 1024, total_rx: 300, total_tx: 700, ...over,
})

// monthUsage follows Komari's traffic_limit_type over the current cycle totals.
assert.equal(monthUsage(baseNode({ traffic_mode: "sum" })), 1000)
assert.equal(monthUsage(baseNode({ traffic_mode: "up" })), 700)
assert.equal(monthUsage(baseNode({ traffic_mode: "down" })), 300)
assert.equal(monthUsage(baseNode({ traffic_mode: "max" })), 700)
assert.equal(monthUsage(baseNode({ traffic_mode: "min" })), 300)

// The ledger's cycle start/end become a local reset date, clock and day count.
const now = new Date(2026, 11, 19, 12, 0, 0).getTime()
const start = new Date(2026, 11, 1, 0, 0, 0).toISOString()
const end = new Date(2026, 11, 31, 23, 59, 0).toISOString()
assert.deepEqual(
  trafficReset({ traffic_cycle_start: start, traffic_cycle_end: end }, now),
  { nextDate: "2026-12-31", clock: "23:59", days: 12, periodStart: "2026-12-01" },
)
assert.deepEqual(
  trafficReset({ traffic_cycle_start: null, traffic_cycle_end: new Date(2026, 11, 25, 8, 30, 0).toISOString() }, now),
  { nextDate: "2026-12-25", clock: "08:30", days: 6, periodStart: "" },
)

// Missing or unparsable cycle timestamps leave the row out.
assert.equal(trafficReset({ traffic_cycle_start: start, traffic_cycle_end: null }, now), null)
assert.equal(trafficReset({ traffic_cycle_start: start, traffic_cycle_end: "不是日期" }, now), null)

// A cycle end already in the past reports negative days rather than guessing the next one.
assert.equal(
  trafficReset({ traffic_cycle_start: start, traffic_cycle_end: new Date(2026, 11, 10, 0, 0, 0).toISOString() }, now)?.days,
  -9,
)

// Today's traffic from cumulative agent counters: delta from local midnight's
// baseline; a lower reading means a reboot (counter reset) and adds its value.
{
  const dayStart = new Date(2026, 11, 20, 0, 0, 0).getTime()
  const at = (min: number) => new Date(dayStart + min * 60_000).toISOString()
  assert.deepEqual(
    computeDayTraffic([
      { time: at(-1), net_total_down: 1000, net_total_up: 200 },
      { time: at(0), net_total_down: 1200, net_total_up: 240 },
      { time: at(60), net_total_down: 5000, net_total_up: 900 },
    ], dayStart, dayStart + 2 * 3600e3),
    { rx: 3800, tx: 660 },
  )
  assert.deepEqual(
    computeDayTraffic([
      { time: at(0), net_total_down: 1000, net_total_up: 200 },
      { time: at(60), net_total_down: 1500, net_total_up: 240 },
      { time: at(120), net_total_down: 300, net_total_up: 50 },
      { time: at(180), net_total_down: 600, net_total_up: 100 },
    ], dayStart, dayStart + 4 * 3600e3),
    { rx: 1100, tx: 140 },
  )
  // Without a point at midnight, the last point before it is the baseline and
  // samples at or before midnight are not counted again.
  assert.deepEqual(
    computeDayTraffic([
      { time: at(-10), net_total_down: 500, net_total_up: 100 },
      { time: at(30), net_total_down: 800, net_total_up: 160 },
      { time: at(90), net_total_down: 1100, net_total_up: 190 },
    ], dayStart, dayStart + 2 * 3600e3),
    { rx: 600, tx: 90 },
  )
  // Rates are integrated when the server returns no cumulative counters.
  assert.deepEqual(
    computeDayTraffic([
      { time: at(0), net_in: 100, net_out: 50 },
      { time: at(1), net_in: 200, net_out: 100 },
    ], dayStart, dayStart + 90_000),
    { rx: 12000, tx: 6000 },
  )
  assert.deepEqual(computeDayTraffic([], dayStart, dayStart + 3600e3), { rx: 0, tx: 0 })
}

console.log("traffic 校验通过")
