/// <reference types="node" />
import assert from "node:assert/strict"
import type { Node } from "./api.ts"
import type { Rates } from "./cost.ts"
import { hasStatus, isSortKey, sortNodes } from "./filter.ts"
import { monthUsage } from "./traffic.ts"

const make = (id: string, over: Partial<Node> = {}): Node => ({
  id, name: `n${id}`, sort: Number(id), online: true, country: "", region: "", group: "", tags: "",
  public_remark: "", last_seen: 0, last_seen_ago: 0, metrics: null, os: "", kernel: "", arch: "", virt: "",
  cpu_name: "", cpu_cores: 0, mem_total: 0, swap_total: 0, disk_total: 0, price: 0, currency: "USD",
  billing_cycle: 30, expires_at: null, expires_in: null, traffic_limit: 0, traffic_mode: "sum",
  traffic_base: 1024, total_rx: 0, total_tx: 0, ...over,
})

assert.equal(isSortKey("ping"), true)
assert.equal(isSortKey("unknown"), false)

// Latency order: lowest ms first, then timeouts (Infinity), then nodes with no data,
// with the operator's default order breaking ties.
const nodes = [make("1"), make("2"), make("3"), make("4"), make("5")]
const ranks = new Map<string, number | null>([
  ["1", 240],
  ["2", Infinity],
  ["3", 12],
  ["4", 85],
])
assert.deepEqual(
  sortNodes(nodes, "ping", ranks).map((n) => n.id),
  ["3", "4", "1", "2", "5"],
)

// Price order: a month of each plan in yuan, not the amounts as written. ₩150,000
// over 60 days is ¥375 a month and ranks above ¥30; a currency without a rate
// ranks with the unpriced, after every price that converts.
const rates: Rates = { cny: { USD: 7.1, KRW: 0.005, HKD: 0.91 }, date: "2026-12-09", live: false }
const priced = (id: string, price: number, currency: string, billing_cycle: number): Node =>
  make(id, { price, currency, billing_cycle })
const plans = [
  priced("1", 150000, "KRW", 60),
  priced("2", 50, "HKD", 30),
  priced("3", 30, "CNY", 30),
  priced("4", 49.99, "USD", 365),
  priced("5", 10, "XYZ", 30),
  priced("6", 0, "USD", 30),
]
assert.deepEqual(sortNodes(plans, "price", undefined, rates).map((n) => n.id), ["1", "2", "3", "4", "5", "6"])

// The traffic warning counts what the plan meters, as the card shows it: a
// download-metered plan at 50 % of its quota is not warned about for its uploads.
const metered = make("7", { traffic_limit: 100, traffic_mode: "down", total_rx: 50, total_tx: 40 })
assert.equal(monthUsage(metered), 50)
assert.equal(hasStatus(metered, "traffic"), false)
assert.equal(hasStatus({ ...metered, total_rx: 85 }, "traffic"), true)
assert.equal(monthUsage({ ...metered, traffic_mode: "max", total_tx: 90 }), 90)
assert.equal(monthUsage({ ...metered, traffic_mode: "min", total_tx: 40 }), 40)

// Each traffic_limit_type meters the same totals differently.
const older = { ...make("8"), total_rx: 800, total_tx: 200, traffic_limit: 1000 }
assert.equal(hasStatus({ ...older, traffic_mode: "up" }, "traffic"), false)
assert.equal(hasStatus({ ...older, traffic_mode: "down" }, "traffic"), true)
assert.equal(hasStatus({ ...older, traffic_mode: "max", total_rx: 700 }, "traffic"), false)
assert.equal(hasStatus({ ...older, traffic_mode: "min" }, "traffic"), false)
assert.equal(hasStatus({ ...older, traffic_mode: "sum" }, "traffic"), true)
assert.deepEqual(sortNodes([
  { ...older, id: "a", sort: 1, traffic_mode: "up" },
  { ...older, id: "b", sort: 2, traffic_mode: "down", total_rx: 900, total_tx: 100 },
], "traffic").map((n) => n.id), ["b", "a"])

// Expiry within a week (or already past) counts as expiring; no date does not.
assert.equal(hasStatus(make("e1", { expires_in: 3 }), "expiring"), true)
assert.equal(hasStatus(make("e2", { expires_in: -1 }), "expiring"), true)
assert.equal(hasStatus(make("e3", { expires_in: 10 }), "expiring"), false)
assert.equal(hasStatus(make("e4", { expires_in: null }), "expiring"), false)

// Offline only counts nodes that have reported before; a never-connected node is not offline.
assert.equal(hasStatus(make("o1", { online: false, metrics: { uptime: 1, cpu: 1, load: [0, 0, 0], mem_total: 1, mem_used: 1, swap_total: 0, swap_used: 0, disk_total: 1, disk_used: 1, net_rx: 0, net_tx: 0, total_rx: 0, total_tx: 0, tcp: 0, udp: 0, procs: 0 } }), "offline"), true)
assert.equal(hasStatus(make("o2", { online: false }), "offline"), false)

console.log("filter 校验通过")
