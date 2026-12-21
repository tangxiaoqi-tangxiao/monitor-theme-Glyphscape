/// <reference types="node" />
import assert from "node:assert/strict"
import {
  api, backfill, buildNodes, groupsOf, history, reuseNodes, rpc, RpcError, safeNodes, sample, speedHistory,
  throughput, Unwanted, widestGap, type ClientJson, type Node, type StatusJson,
} from "./api.ts"

const NOW = new Date(2026, 11, 20, 12, 0, 0).getTime()
const plusDays = (days: number) => {
  const d = new Date(NOW)
  d.setDate(d.getDate() + days)
  return d.toISOString()
}

const client: ClientJson = {
  uuid: "u-tokyo", name: "东京 · 软银", cpu_name: "AMD EPYC 7B13", virtualization: "kvm", arch: "x86_64",
  cpu_cores: 4, os: "Debian GNU/Linux 13 (trixie)", kernel_version: "6.12.0", region: "🇯🇵",
  public_remark: "晚高峰三网直连", mem_total: 1024, swap_total: 512, disk_total: 2048, weight: 2,
  price: 120, billing_cycle: 365, currency: "￥", expired_at: plusDays(30), group: "亚洲", tags: "prod;ssd",
  traffic_limit: 1000, traffic_limit_type: "max",
}

const status: StatusJson = {
  client: "u-tokyo", time: new Date(NOW - 2_000).toISOString(), online: true, cpu: 12.5,
  load: 0.42, load5: 0.38, load15: 0.31,
  ram: 256, ram_total: 1024, swap: 64, swap_total: 512, disk: 512, disk_total: 2048,
  net_in: 100, net_out: 50, net_total_up: 5000, net_total_down: 8000,
  process: 42, connections: 10, connections_udp: 3, uptime: 1000,
  traffic_cycle_mode: "monthly", traffic_cycle_start: "2026-12-01T00:00:00Z", traffic_cycle_end: "2027-01-01T00:00:00Z",
}

// Komari's client + latest status become the node shape the page draws.
{
  const [node] = buildNodes([client], { "u-tokyo": status }, NOW)
  assert.equal(node.id, "u-tokyo")
  assert.equal(node.name, "东京 · 软银")
  assert.equal(node.online, true)
  assert.equal(node.country, "JP")
  assert.equal(node.currency, "CNY")
  assert.equal(node.billing_cycle, 365)
  assert.equal(node.expires_in, 30)
  assert.equal(node.expires_at, "2027-01-19")
  assert.equal(node.traffic_mode, "max")
  assert.equal(node.total_rx, 8000)
  assert.equal(node.total_tx, 5000)
  assert.equal(node.traffic_base, 1024)
  assert.equal(node.last_seen_ago, 0)
  assert.equal(node.ping, undefined)
  assert.deepEqual(node.metrics, {
    uptime: 1000, cpu: 12.5, load: [0.42, 0.38, 0.31],
    mem_total: 1024, mem_used: 256, swap_total: 512, swap_used: 64, disk_total: 2048, disk_used: 512,
    net_rx: 100, net_tx: 50, total_rx: 8000, total_tx: 5000, tcp: 7, udp: 3, procs: 42,
  })
  assert.equal(node.traffic_cycle_end, "2027-01-01T00:00:00Z")

  // A name in region resolves too, and an unknown currency label is kept.
  const [named] = buildNodes([{ ...client, uuid: "u2", region: "日本", currency: "XYZ", traffic_limit_type: undefined }], {}, NOW)
  assert.equal(named.country, "JP")
  assert.equal(named.currency, "XYZ")
  assert.equal(named.traffic_mode, "sum")
  assert.equal(named.metrics, null)
  assert.equal(named.online, false)
  assert.equal(named.last_seen_ago, null)

  // An offline node keeps its last report and counts the seconds since it.
  const ago = new Date(NOW - 5 * 3600_000).toISOString()
  const [offline] = buildNodes([{ ...client, uuid: "u3" }], { u3: { ...status, online: false, time: ago } }, NOW)
  assert.equal(offline.online, false)
  assert.equal(offline.last_seen_ago, 5 * 3600)
  assert.equal(offline.metrics?.cpu, 12.5)
}

console.log("Komari nodes are normalized")

// A malformed report must not remove every other node from the page.
{
  const node = { id: "a", metrics: { uptime: 100, cpu: 1, load: [0.1, 0.2, 0.3],
    mem_total: 1024, mem_used: 512, swap_total: 0, swap_used: 0, disk_total: 2048, disk_used: 1024,
    net_rx: 10, net_tx: 20, total_rx: 100, total_tx: 200, tcp: 3, udp: 4, procs: 20 } } as Node
  assert.equal(safeNodes([node])[0], node)
  for (const patch of [{ load: null }, { load: [1, "bad", 3] }, { cpu: "bad" }, { net_rx: Infinity }]) {
    const bad = { ...node, metrics: { ...node.metrics!, ...patch } } as unknown as Node
    const result = safeNodes([bad, node])
    assert.equal(result[0].metrics, null)
    assert.equal(result[1], node)
  }
  console.log("invalid live reports are isolated")
}

// A report that says what the last one said keeps the last one's object, load
// averages and all, so its card can skip drawing; a quiet node's count of
// seconds since it was seen does too until it crosses a minute.
{
  const base = buildNodes([client], { "u-tokyo": status }, NOW)[0]
  const copy = () => structuredClone(base)
  const previous = new Map([[base.id, base]])
  assert.equal(reuseNodes(previous, [copy()])[0], base)
  const moved = { ...copy(), metrics: { ...copy().metrics!, load: [0.1, 0.2, 0.4] as [number, number, number] } } as Node
  assert.equal(reuseNodes(previous, [moved])[0], moved)
  const quiet = { ...copy(), metrics: null, online: false, last_seen_ago: 125 } as Node
  const quietBefore = new Map([[quiet.id, quiet]])
  assert.equal(reuseNodes(quietBefore, [{ ...quiet, last_seen_ago: 179 }])[0], quiet)
  const minuteLater = { ...quiet, last_seen_ago: 180 }
  assert.equal(reuseNodes(quietBefore, [minuteLater])[0], minuteLater)
  const neverSeen = { ...quiet, last_seen_ago: null }
  assert.equal(reuseNodes(quietBefore, [neverSeen])[0], neverSeen)
  console.log("unchanged reports keep their objects")
}

// Tabs follow the node order; ungrouped nodes add none.
assert.deepEqual(groupsOf([{ group: "东京" }, { group: "" }, { group: "" }, { group: "香港" }, { group: "东京" }]), ["东京", "香港"])
console.log("groups follow the node order")

// Throughput is kept per node, so any selection of them has its own line, and a
// node that is not reporting adds nothing to it.
{
  const [base] = buildNodes([client], { "u-tokyo": status }, NOW)
  speedHistory.length = 0
  const live = (id: string, rx: number) => ({ ...base, id, online: true, metrics: { ...base.metrics!, net_rx: rx, net_tx: 0 } }) as Node
  sample([live("a", 5), live("b", 7), { ...live("c", 9), online: false }])
  sample([live("b", 1)])
  assert.equal(speedHistory.length, 2)
  assert.deepEqual(throughput(["a", "b", "c"]).map((s) => s.rx), [12, 1])
  assert.deepEqual(throughput(["a"]).map((s) => s.rx), [5, 0])
  assert.deepEqual(throughput([]).map((s) => s.rx), [0, 0])
}
console.log("throughput is kept per node")

// A timeout is retried, since the next attempt may take a live connection; a
// read cut off by it reads as a network failure, never as the browser's message.
{
  let calls = 0
  const timeout = () => new DOMException("signal timed out", "TimeoutError")
  globalThis.fetch = async () => {
    if (++calls < 3) throw timeout()
    return { ok: true, status: 200, json: async () => ({ nodes: [] }) } as unknown as Response
  }
  assert.deepEqual(await api("/nodes"), { nodes: [] })
  assert.equal(calls, 3)
  globalThis.fetch = async () => {
    throw timeout()
  }
  await assert.rejects(api("/nodes"), { status: 0, message: "网络连接失败，稍后再试" })
  globalThis.fetch = async () =>
    ({ ok: false, status: 503, headers: new Headers({ "content-type": "text/plain" }), text: async () => { throw new DOMException("aborted", "AbortError") } }) as unknown as Response
  await assert.rejects(api("/nodes"), { status: 0 })
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => JSON.parse("<html>") }) as unknown as Response
  await assert.rejects(api("/nodes"), { status: 200, message: "收到的不是状态数据，稍后再试" })
  console.log("timeouts are retried and read as network failures")
}

// JSON-RPC: posts to /api/rpc2, unwraps result, and surfaces Komari's error text.
{
  let seen: { method?: string; params?: unknown } = {}
  globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    seen = JSON.parse(String(init?.body))
    return { ok: true, status: 200, json: async () => ({ jsonrpc: "2.0", id: 1, result: { ok: true } }) } as unknown as Response
  }) as unknown as typeof fetch
  assert.deepEqual(await rpc("common:getNodes", { uuid: "x" }), { ok: true })
  assert.equal(seen.method, "common:getNodes")
  assert.deepEqual(seen.params, { uuid: "x" })
  globalThis.fetch = async () =>
    ({ ok: true, status: 200, json: async () => ({ jsonrpc: "2.0", id: 1, error: { code: -32601, message: "Method not found" } }) }) as unknown as Response
  await assert.rejects(rpc("common:missing"), (e: unknown) => e instanceof RpcError && e.code === -32601 && e.message === "Method not found")
  console.log("JSON-RPC results and errors are read")
}

// Foreground priority history queries cut ahead of queued background ones.
{
  const started: string[] = []
  const gates: (() => void)[] = []
  globalThis.fetch = (async (url: string) => {
    started.push(url)
    await new Promise<void>((r) => gates.push(r))
    return { ok: true, status: 200, json: async () => ({}) }
  }) as unknown as typeof fetch
  const p1 = history("/bg1")
  const p2 = history("/bg2")
  const p3 = history("/bg3")
  const p4 = history("/fg", { rank: "high" })
  while (gates.length < 2) await new Promise((r) => setTimeout(r, 1))
  gates.shift()!()
  gates.shift()!()
  await Promise.all([p1, p2])
  while (gates.length < 2) await new Promise((r) => setTimeout(r, 1))
  gates.shift()!()
  gates.shift()!()
  await Promise.all([p3, p4])
  assert.deepEqual(started, ["/api/bg1", "/api/bg2", "/api/fg", "/api/bg3"])
  console.log("priority history queries jump the queue")
}

// The fill waits behind the cards; a card scrolled past before its turn is dropped.
{
  const started: string[] = []
  const gates: (() => void)[] = []
  globalThis.fetch = (async (url: string) => {
    started.push(url)
    await new Promise<void>((r) => gates.push(r))
    return { ok: true, status: 200, json: async () => ({}) }
  }) as unknown as typeof fetch
  let near = true
  const busy = [history("/a"), history("/b")]
  const fill = history("/fill", { rank: "low" })
  const gone = history("/gone", { wanted: () => near })
  const card = history("/card")
  const page = history("/page", { rank: "high" })
  near = false
  const release = async (n: number) => {
    while (gates.length < n) await new Promise((r) => setTimeout(r, 1))
    for (let i = 0; i < n; i++) gates.shift()!()
  }
  await release(2)
  await Promise.all(busy)
  await assert.rejects(gone, Unwanted)
  await release(2)
  await Promise.all([page, card])
  await release(1)
  await fill
  assert.deepEqual(started, ["/api/a", "/api/b", "/api/page", "/api/card", "/api/fill"])
  console.log("history ranks: page, cards, fill; unwanted cards dropped")
}

// The fill is asked for only where the line misses a minute.
{
  speedHistory.length = 0
  const [base] = buildNodes([client], { "u-tokyo": status }, NOW)
  const node = { ...base, online: true }
  const t0 = 1_000_000_000_000
  for (let at = t0; at <= t0 + 600_000; at += 2_000) sample([node], at)
  assert.ok(widestGap(t0, t0 + 601_000) <= 60_000, "a full line has no gap")
  assert.equal(widestGap(t0, t0 + 700_000), 100_000, "a hidden spell at the end")
  speedHistory.splice(100, 60)
  assert.equal(widestGap(t0, t0 + 601_000), 122_000, "a hole in the middle")
  speedHistory.length = 0
  assert.equal(widestGap(t0, t0 + 600_000), 600_000, "an empty line is all gap")
  console.log("the fill looks for gaps first")
}

// A fill asked for while one runs runs after it, not never.
{
  speedHistory.length = 0
  const started: string[] = []
  const gates: (() => void)[] = []
  globalThis.fetch = (async (_url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { params?: { uuid?: string } }
    const uuid = body.params?.uuid ?? ""
    started.push(uuid)
    await new Promise<void>((r) => gates.push(r))
    return {
      ok: true,
      status: 200,
      json: async () => ({ jsonrpc: "2.0", id: 1, result: { records: { [uuid]: [] } } }),
    }
  }) as unknown as typeof fetch
  const now = Date.now()
  const first = backfill(["n1"], now - 600_000, now)
  const second = backfill(["n2"], now - 300_000, now)
  while (gates.length < 1) await new Promise((r) => setTimeout(r, 1))
  assert.equal(started.length, 1, "one fill at a time")
  gates.shift()!()
  for (let i = 0; gates.length < 1; i++) {
    assert.ok(i < 500, "the second fill never started")
    await new Promise((r) => setTimeout(r, 1))
  }
  gates.shift()!()
  await Promise.all([first, second])
  assert.deepEqual(started, ["n1", "n2"])
  console.log("a fill asked for during another runs after it")
}
