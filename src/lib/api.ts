import { startTransition, useEffect, useReducer, useState } from "react"

import { readNodesSnapshot, recordNodesSnapshot } from "./admin.ts"
import { resolveCountry } from "./countries.ts"
import { resolveCurrencyISO } from "./cost.ts"
import { daysUntil, parseTime } from "./format.ts"
import { whenStill } from "./still.ts"

/** This billing period's traffic as Komari meters it (`traffic_limit_type`). */
export type TrafficMode = "sum" | "max" | "min" | "up" | "down"

export type Metrics = {
  uptime: number
  cpu: number
  load: [number, number, number]
  mem_total: number
  mem_used: number
  swap_total: number
  swap_used: number
  disk_total: number
  disk_used: number
  net_rx: number
  net_tx: number
  total_rx: number
  total_tx: number
  tcp: number
  udp: number
  procs: number
}

/** The ping statistics Komari attaches to a node's latest status. */
export type PingStat = { name: string; latest: number; avg: number; tail: number; loss: number; min: number; max: number }

export type Node = {
  /** Komari client UUID. */
  id: string
  name: string
  /** Operator weight; lower comes first. */
  sort: number
  online: boolean
  /** ISO 3166-1 alpha-2 resolved from the free-form `region`, or "". */
  country: string
  /** The raw `region` field Komari stores. */
  region: string
  /** Operator group; empty is ungrouped. */
  group: string
  /** Semicolon-separated tags as stored. */
  tags: string
  /** One line the operator wrote for visitors, plain text; empty for none. */
  public_remark: string
  /** Present only when a signed-in operator reads the node list. */
  remark?: string
  /** Partial address Komari sends to guests when that option is enabled. */
  ip?: string
  hostname?: string
  /** Present only when a signed-in operator reads the node list. */
  agent_version?: string
  /** Kept for sinceSeen's fallback; Komari reports last_seen_ago below. */
  last_seen: number
  /** Seconds since the latest report (0 online, null for a node never seen). */
  last_seen_ago: number | null
  metrics: Metrics | null
  os: string
  kernel: string
  arch: string
  virt: string
  cpu_name: string
  cpu_cores: number
  mem_total: number
  swap_total: number
  disk_total: number
  price: number
  /** ISO 4217 code normalised from Komari's free-form currency label. */
  currency: string
  /** Billing cycle in days; -1 is a one-off purchase. */
  billing_cycle: number
  /** Local calendar date (YYYY-MM-DD) the node expires, or null. */
  expires_at: string | null
  /** Whole days until `expires_at`, null without a date. */
  expires_in: number | null
  traffic_limit: number
  traffic_mode: TrafficMode
  /** Bytes are binary units on Komari; kept for the formatters. */
  traffic_base: 1024
  /** This billing period's download / upload, as the traffic ledger reports it. */
  total_rx: number
  total_tx: number
  traffic_cycle_mode?: string
  traffic_cycle_start?: string | null
  traffic_cycle_end?: string | null
  ping?: Record<string, PingStat>
}

/** Every group in use, in the order of the first node carrying it: the operator's node order decides the tab order. */
export function groupsOf(nodes: Pick<Node, "group">[]): string[] {
  return [...new Set(nodes.map((n) => n.group ?? "").filter(Boolean))]
}

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/**
 * Every error the hub answers is one line of plain text written for the reader.
 * Anything else came from something in front of it -- a proxy's error page, a
 * CDN's challenge, an empty 502 -- and is described by its status instead.
 */
async function failure(res: Response): Promise<ApiError> {
  const text = res.headers.get("content-type")?.startsWith("text/plain") ? (await res.text()).trim() : ""
  return new ApiError(
    res.status,
    text || (res.status >= 500 ? `服务暂时无法访问（HTTP ${res.status}），稍后再试` : `请求被拦截（HTTP ${res.status}），稍后再试`),
  )
}

/**
 * How long one attempt may go unanswered. A connection that died without
 * closing, as when a NAT on a phone's path forgets it, holds a request sent over
 * it until TCP gives up: still pending after 300 s in Chrome over HTTP/1.1,
 * which nginx serves unless configured for HTTP/2. Over HTTP/2 Chrome replaces
 * the dead connection after 10 s itself, but only for a request sent once the
 * connection has been idle 10 s; one sent sooner hangs as over HTTP/1.1.
 */
const TIMEOUT = 20_000

/** Further attempts after a timeout; every request here is a read, so repeating one is safe. */
const RETRIES = 6

export async function api<T>(path: string): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(`/api${path}`, { signal: AbortSignal.timeout(TIMEOUT) })
      if (!res.ok) throw await failure(res)
      if (res.status === 204) return undefined as T
      // A 200 carrying HTML is a proxy's page, not the hub's JSON.
      return await res.json().catch((e) => {
        throw e instanceof SyntaxError ? new ApiError(res.status, "收到的不是状态数据，稍后再试") : e
      })
    } catch (e) {
      if (e instanceof ApiError) throw e
      // Anything else failed on the network, the body's read included, where
      // the timeout also applies. Chrome names a timeout before the response
      // TimeoutError and one during the body's read AbortError; nothing else
      // here aborts a request.
      const timedOut = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")
      if (!timedOut || attempt === RETRIES) {
        throw new ApiError(0, "网络连接失败，稍后再试")
      }
    }
  }
}

/** A JSON-RPC 2.0 error answered by `/api/rpc2` (Komari's common/public RPC methods). */
export class RpcError extends Error {
  code: number
  constructor(code: number, message: string) {
    super(message)
    this.code = code
  }
}

type RpcBody<T> = { result?: T; error?: { code?: number; message?: string } }

/**
 * Calls a Komari JSON-RPC 2.0 method at POST /api/rpc2. Used for the common:*
 * read-only methods (`getNodes`, `getNodesLatestStatus`, `getRecords`), which
 * Komari serves to guests and documents alongside its public REST API.
 */
export async function rpc<T>(method: string, params: Record<string, unknown> = {}): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch("/api/rpc2", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        signal: AbortSignal.timeout(TIMEOUT),
      })
      if (!res.ok) {
        const info = (await res.json().catch(() => null)) as RpcBody<T> | null
        const message =
          info?.error?.message ||
          (res.status >= 500 ? `服务暂时无法访问（HTTP ${res.status}），稍后再试` : `请求被拦截（HTTP ${res.status}），稍后再试`)
        throw new RpcError(info?.error?.code ?? res.status, message)
      }
      const body = (await res.json().catch((e) => {
        throw e instanceof SyntaxError ? new RpcError(res.status, "收到的不是状态数据，稍后再试") : e
      })) as RpcBody<T>
      if (body.error) throw new RpcError(body.error.code ?? -32603, body.error.message || "请求失败")
      return body.result as T
    } catch (e) {
      if (e instanceof RpcError) throw e
      const timedOut = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")
      if (!timedOut || attempt >= 2) throw new RpcError(0, "网络连接失败，稍后再试")
    }
  }
}

/**
 * Throughput, one entry per push, of every node that was reporting in it. Kept
 * by node rather than summed: the summary follows whatever the list is narrowed
 * to -- a group, a country, a search -- and draws the line of exactly those
 * nodes, which a sum taken at arrival could not be split back into. Held beside
 * the stream that feeds it rather than in the tile that draws it: the summary
 * unmounts while a node page is open, so a buffer held there would restart
 * empty on every return.
 *
 * Ten minutes, on a time axis: each entry carries when it was taken. Live polls
 * come every two seconds; what came before the page opened, or while it was
 * hidden, is filled from the hub's history (`backfill`), so the line is whole
 * from the first paint and after a return, rather than a sliver growing from
 * the right edge.
 */
export const SPEED_WINDOW = 10 * 60_000
type Speeds = Map<string, { rx: number; tx: number }>
export const speedHistory: { at: number; speeds: Speeds }[] = []

function trimSpeeds(now: number) {
  while (speedHistory.length && speedHistory[0].at < now - SPEED_WINDOW) speedHistory.shift()
}

/**
 * Throughput snapshots that changed since the last call, so the summary can
 * redraw when the history moves without being rebuilt from `nodes` (the backfill
 * filling what came before the page opened, a sample too small for the cards to
 * change). Read after a render that already drew the current history.
 */
let historyVersion = 0
export function speedVersion(): number {
  return historyVersion
}

export function sample(nodes: Node[], at = Date.now()) {
  const speeds: Speeds = new Map()
  for (const n of nodes) {
    if (n.online && n.metrics) speeds.set(n.id, { rx: n.metrics.net_rx, tx: n.metrics.net_tx })
  }
  speedHistory.push({ at, speeds })
  trimSpeeds(at)
  historyVersion++
}

/** The throughput line of the nodes `ids`: their sum in each entry kept, with its time. */
export function throughput(ids: Iterable<string>): { at: number; rx: number; tx: number }[] {
  const wanted = [...ids]
  return speedHistory.map(({ at, speeds }) => {
    const total = { at, rx: 0, tx: 0 }
    for (const id of wanted) {
      const speed = speeds.get(id)
      if (speed) {
        total.rx += speed.rx
        total.tx += speed.tx
      }
    }
    return total
  })
}

// ---------------------------------------------------------------------------
// History queue: foreground (page) queries ahead of background (cards, fill).
// ---------------------------------------------------------------------------

export type HistoryRank = "high" | "normal" | "low"
const RANKS: Record<HistoryRank, number> = { high: 2, normal: 1, low: 0 }
type HistoryJob = { run: () => void; rank: number }
const historyQueue: HistoryJob[] = []
let historyRunning = 0
const HISTORY_AT_ONCE = 2
function historyPump() {
  while (historyRunning < HISTORY_AT_ONCE && historyQueue.length) {
    historyRunning++
    historyQueue.shift()!.run()
  }
}
/** A queued history query given up because its `wanted` said no when its turn came. */
export class Unwanted extends Error {}

function queueHistory<T>(
  _key: string,
  run: () => Promise<T>,
  opts: { rank?: HistoryRank; wanted?: () => boolean } = {},
  attempt = 0,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const start = () => {
      if (opts.wanted && !opts.wanted()) {
        historyRunning--
        historyPump()
        return reject(new Unwanted(_key))
      }
      run()
        .then(resolve, (e: unknown) => {
          const overloaded =
            (e instanceof ApiError && e.status === 503) || (e instanceof RpcError && (e.code === 503 || e.code === -32051))
          if (overloaded && attempt < 3) {
            setTimeout(
              () => queueHistory<T>(_key, run, opts, attempt + 1).then(resolve, reject),
              1500 * (attempt + 1),
            )
          } else reject(e)
        })
        .finally(() => {
          historyRunning--
          historyPump()
        })
    }
    const rank = RANKS[opts.rank ?? "normal"]
    const behind = historyQueue.findIndex((job) => job.rank < rank)
    if (behind < 0) historyQueue.push({ run: start, rank })
    else historyQueue.splice(behind, 0, { run: start, rank })
    historyPump()
  })
}

/** A queued REST history query. */
export function history<T>(path: string, opts: { rank?: HistoryRank; wanted?: () => boolean } = {}): Promise<T> {
  return queueHistory(path, () => api<T>(path), opts)
}

/** A queued JSON-RPC history query (`common:getRecords` for load / ping series). */
export function rpcHistory<T>(
  method: string,
  params: Record<string, unknown>,
  opts: { rank?: HistoryRank; wanted?: () => boolean } = {},
): Promise<T> {
  return queueHistory(`${method} ${JSON.stringify(params)}`, () => rpc<T>(method, params), opts)
}

// ---------------------------------------------------------------------------
// Live polling: common:getNodes + common:getNodesLatestStatus.
// ---------------------------------------------------------------------------

type ClientJson = {
  uuid?: string
  name?: string
  cpu_name?: string
  virtualization?: string
  arch?: string
  cpu_cores?: number
  cpu_physical_cores?: number
  os?: string
  kernel_version?: string
  gpu_name?: string
  ipv4?: string
  ipv6?: string
  region?: string
  remark?: string
  public_remark?: string
  mem_total?: number
  swap_total?: number
  disk_total?: number
  version?: string
  weight?: number
  price?: number
  billing_cycle?: number
  auto_renewal?: boolean
  currency?: string
  expired_at?: string | null
  group?: string
  tags?: string
  hidden?: boolean
  traffic_limit?: number
  traffic_limit_type?: string
}

type StatusJson = {
  client?: string
  time?: string
  cpu?: number
  ram?: number
  ram_total?: number
  swap?: number
  swap_total?: number
  disk?: number
  disk_total?: number
  net_in?: number
  net_out?: number
  net_total_up?: number
  net_total_down?: number
  load?: number
  load5?: number
  load15?: number
  process?: number
  connections?: number
  connections_udp?: number
  online?: boolean
  uptime?: number
  message?: string
  ping?: Record<string, PingStat>
  traffic_cycle_mode?: string
  traffic_cycle_start?: string | null
  traffic_cycle_end?: string | null
}

type NodesAnswer = Record<string, ClientJson> | ClientJson[]
type StatusAnswer = Record<string, StatusJson>

export type { ClientJson, StatusJson }

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0)
const pad2 = (n: number) => String(n).padStart(2, "0")

/** Local calendar date (YYYY-MM-DD) of an RFC3339 timestamp, or null. */
function localDate(iso: string | null | undefined): string | null {
  if (!iso) return null
  const ms = parseTime(iso)
  if (!Number.isFinite(ms)) return null
  const d = new Date(ms)
  if (d.getFullYear() < 1970) return null
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

const TRAFFIC_MODES = new Set<TrafficMode>(["sum", "max", "min", "up", "down"])
function trafficMode(raw: unknown): TrafficMode {
  return typeof raw === "string" && TRAFFIC_MODES.has(raw as TrafficMode) ? (raw as TrafficMode) : "sum"
}

function clientList(answer: NodesAnswer | null | undefined): ClientJson[] {
  if (!answer) return []
  const list = Array.isArray(answer) ? answer : Object.values(answer)
  return list.filter((c): c is ClientJson => !!c && typeof c === "object" && typeof c.uuid === "string" && c.uuid !== "")
}

/**
 * Merges the node list (`common:getNodes`) with the latest statuses
 * (`common:getNodesLatestStatus`) into the shape the page draws. A node with
 * no status has never reported: offline, no metrics, nothing deployed yet.
 */
export function buildNodes(clients: ClientJson[], statuses: StatusAnswer, now = Date.now()): Node[] {
  return clients.map((c) => {
    const id = c.uuid ?? ""
    const s = statuses[id]
    const online = s?.online === true
    const updated = s?.time ? parseTime(s.time) : NaN
    const lastSeenAgo = s ? (online ? 0 : Number.isFinite(updated) ? Math.max(0, Math.round((now - updated) / 1000)) : null) : null
    const metrics: Metrics | null = s
      ? {
          uptime: num(s.uptime),
          cpu: num(s.cpu),
          load: [num(s.load), num(s.load5), num(s.load15)],
          mem_total: num(s.ram_total) || num(c.mem_total),
          mem_used: num(s.ram),
          swap_total: num(s.swap_total) || num(c.swap_total),
          swap_used: num(s.swap),
          disk_total: num(s.disk_total) || num(c.disk_total),
          disk_used: num(s.disk),
          net_rx: num(s.net_in),
          net_tx: num(s.net_out),
          total_rx: num(s.net_total_down),
          total_tx: num(s.net_total_up),
          tcp: Math.max(0, num(s.connections) - num(s.connections_udp)),
          udp: num(s.connections_udp),
          procs: num(s.process),
        }
      : null
    const expiresAt = localDate(c.expired_at)
    const code = resolveCurrencyISO(c.currency) ?? (c.currency ?? "USD")
    const ping: Record<string, PingStat> | undefined =
      s?.ping && typeof s.ping === "object" && Object.keys(s.ping).length ? s.ping : undefined
    return {
      id,
      name: c.name || "未命名节点",
      sort: num(c.weight),
      online,
      country: resolveCountry(c.region),
      region: c.region ?? "",
      group: c.group ?? "",
      tags: c.tags ?? "",
      public_remark: c.public_remark ?? "",
      ...(c.remark ? { remark: c.remark } : {}),
      ...(c.ipv4 || c.ipv6 ? { ip: [c.ipv4, c.ipv6].filter(Boolean).join(" · ") } : {}),
      ...(c.version ? { agent_version: c.version } : {}),
      last_seen: online || !s ? 0 : Number.isFinite(updated) ? Math.floor(updated / 1000) : 0,
      last_seen_ago: lastSeenAgo,
      metrics,
      os: c.os ?? "",
      kernel: c.kernel_version ?? "",
      arch: c.arch ?? "",
      virt: c.virtualization ?? "",
      cpu_name: c.cpu_name ?? "",
      cpu_cores: num(c.cpu_cores),
      mem_total: num(c.mem_total),
      swap_total: num(c.swap_total),
      disk_total: num(c.disk_total),
      price: num(c.price),
      currency: code,
      billing_cycle: num(c.billing_cycle),
      expires_at: expiresAt,
      expires_in: expiresAt ? daysUntil(expiresAt, now) : null,
      traffic_limit: num(c.traffic_limit),
      traffic_mode: trafficMode(c.traffic_limit_type),
      traffic_base: 1024,
      total_rx: num(s?.net_total_down),
      total_tx: num(s?.net_total_up),
      ...(s?.traffic_cycle_mode ? { traffic_cycle_mode: s.traffic_cycle_mode } : {}),
      ...(s?.traffic_cycle_start ? { traffic_cycle_start: s.traffic_cycle_start } : {}),
      ...(s?.traffic_cycle_end ? { traffic_cycle_end: s.traffic_cycle_end } : {}),
      ...(ping ? { ping } : {}),
    }
  })
}

// Past this many reporting nodes the fill is skipped: one request each, and a
// sum missing some of them would draw a dip that never happened.
const BACKFILL_MAX = 48

/**
 * Fills the line between `from` and `to` (ms) from the hub's network history of
 * every node in `ids`, wherever no entry already lies within half a minute of
 * it: the start of the window and any gap, whatever else the line holds. All or
 * nothing: if any node's history fails, nothing is added, for the same reason.
 * A hub that keeps no network history simply adds none.
 */
export async function backfill(ids: string[], from: number, to: number) {
  if (!ids.length || ids.length > BACKFILL_MAX || to - from < 60_000) return
  if (filling) {
    again = [ids, from, to]
    return
  }
  if (widestGap(from, to) <= 60_000) return
  filling = true
  try {
    await fill(ids, from, to)
  } finally {
    filling = false
    const next = again
    again = null
    if (next) await backfill(...next)
  }
}
let filling = false
let again: [string[], number, number] | null = null

/** The longest stretch of the line between `from` and `to` (ms) with no entry on it. */
export function widestGap(from: number, to: number): number {
  let last = from
  let widest = 0
  for (const { at } of speedHistory) {
    if (at < from) continue
    if (at >= to) break
    widest = Math.max(widest, at - last)
    last = at
  }
  return Math.max(widest, to - last)
}

type NetworkRow = { time?: string; net_in?: number; net_out?: number }
type RecordsAnswer<T> = { records?: Record<string, T[]> | T[] }

function pickRecords<T>(answer: RecordsAnswer<T> | null | undefined, id: string): T[] {
  const records = answer?.records
  if (!records) return []
  if (Array.isArray(records)) return records
  const list = records[id]
  return Array.isArray(list) ? list : []
}

async function fill(ids: string[], from: number, to: number) {
  const hours = Math.min(24, Math.max(1, Math.ceil((Date.now() - from) / 3_600_000)))
  const answers: { id: string; records: NetworkRow[] }[] = []
  try {
    const got = await Promise.all(
      ids.map((id) =>
        rpcHistory<RecordsAnswer<NetworkRow>>(
          "common:getRecords",
          { type: "load", uuid: id, load_type: "network", hours, maxCount: 180 },
          { rank: "low" },
        ).then((answer) => ({ id, records: pickRecords(answer, id) })),
      ),
    )
    answers.push(...got)
  } catch {
    return
  }
  const filled = new Map<number, Speeds>()
  for (const { id, records } of answers) {
    for (const r of records) {
      const at = r.time ? parseTime(r.time) : NaN
      if (!Number.isFinite(at) || at < from || at >= to) continue
      if (speedHistory.some((e) => Math.abs(e.at - at) < 30_000)) continue
      let speeds = filled.get(at)
      if (!speeds) filled.set(at, (speeds = new Map()))
      speeds.set(id, { rx: num(r.net_in), tx: num(r.net_out) })
    }
  }
  if (!filled.size) return
  for (const [at, speeds] of filled) speedHistory.push({ at, speeds })
  speedHistory.sort((a, b) => a.at - b.at)
  trimSpeeds(Date.now())
  historyVersion++
}

/** A malformed report must not remove every other node from the page. */
export function safeNodes(nodes: Node[]): Node[] {
  const number = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= 0
  const fields = ["uptime", "cpu", "mem_total", "mem_used", "swap_total", "swap_used", "disk_total", "disk_used",
    "net_rx", "net_tx", "total_rx", "total_tx", "tcp", "udp", "procs"] as const
  return nodes.map((node) => {
    const m = node.metrics
    return !m || (fields.every((key) => number(m[key])) && Array.isArray(m.load) && m.load.length === 3 && m.load.every(number))
      ? node : { ...node, metrics: null }
  })
}

/**
 * Whether two reports of a node say the same thing: every field equal, the
 * metrics and their load averages compared field by field. Three levels deep
 * is all a node has: the node, its metrics, their load averages.
 *
 * `last_seen_ago` alone is compared by the minute: the hub counts it up on
 * every poll for a node that has gone quiet, and the page shows it in minutes
 * at its finest (`uptime`), so a count that has not crossed a minute changes
 * nothing on screen and the offline card is left as drawn.
 */
function same(a: unknown, b: unknown, depth = 3): boolean {
  if (Object.is(a, b)) return true
  if (!depth || typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const keys = Object.keys(a)
  if (keys.length !== Object.keys(b).length) return false
  return keys.every((k) => {
    const x = (a as Record<string, unknown>)[k], y = (b as Record<string, unknown>)[k]
    if (k === "last_seen_ago" && typeof x === "number" && typeof y === "number") return Math.floor(x / 60) === Math.floor(y / 60)
    return same(x, y, depth - 1)
  })
}

/**
 * The nodes of `next`, each replaced by its object in `previous` when nothing
 * in it changed. Every poll parses into all-new objects, so without this no
 * card could tell by identity that its node is as it was, and every card on
 * the page would draw again every two seconds -- an offline one included.
 */
export function reuseNodes(previous: Map<string, Node>, next: Node[]): Node[] {
  return next.map((node) => {
    const old = previous.get(node.id)
    return old && same(old, node) ? old : node
  })
}

const POLL_MS = 2000
const FULL_EVERY = 15 // re-read basic info every 30 s; live status every 2 s
const FAIL_MS = 5000

function errorMessage(e: unknown): string {
  if (e instanceof RpcError && e.code === -32601) return "当前 Komari 版本不支持主题所需的公共 RPC，请升级 Komari 后再试"
  return e instanceof Error ? e.message : String(e)
}

/**
 * Live node list. Polls Komari's documented common RPC methods every two
 * seconds (`getNodesLatestStatus`), re-reading the basic node list once on load
 * and every 30 s (`getNodes`). Pauses while the tab is hidden and catches up
 * immediately on return.
 */
export function useNodes(active = true) {
  const [nodes, setNodes] = useState<Node[] | null>(() => {
    const cached = readNodesSnapshot<Node>()
    if (!cached) return null
    const safe = safeNodes(cached)
    if (speedHistory.length === 0) sample(safe)
    return safe
  })
  const [error, setError] = useState<string | null>(null)
  const [version, pushHistory] = useReducer((n: number) => n + 1, 0)

  useEffect(() => {
    if (!active) return
    let disposed = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let fillTimer: ReturnType<typeof setTimeout> | undefined
    let running = false
    let clients: ClientJson[] | null = null
    let polls = 0
    let gap = true
    let previous = new Map<string, Node>()
    let live: Node[] = []
    let saved = false
    let unsaved: Node[] | null = null

    const record = (list: Node[]) => {
      if (saved) {
        unsaved = list
        return
      }
      saved = true
      recordNodesSnapshot(list)
    }
    const save = () => {
      if (unsaved) recordNodesSnapshot(unsaved)
      unsaved = null
    }

    let filling = false
    const refill = () => {
      // A group or region narrows what is drawn; the fill is the whole fleet's,
      // fetched once the overview is up rather than for one line at the start,
      // so the usual hub history lands behind the first paint instead of holding
      // the page on a skeleton.
      if (filling || disposed) return
      filling = true
      const now = Date.now()
      void backfill(live.map((n) => n.id), now - SPEED_WINDOW, now).finally(() => {
        if (!disposed) pushHistory()
      })
    }
    const receive = (list: Node[]) => {
      const safe = reuseNodes(previous, safeNodes(list))
      previous = new Map(safe.map((n) => [n.id, n]))
      live = safe
      const now = Date.now()
      // Every push feeds the throughput line, not only the first one: the
      // summary's live figures and ten-minute curve read the newest entry here.
      sample(safe, now)
      if (gap) {
        gap = false
        // The summary is committed first, then the history is filled in the
        // background; the fill bumps `speedVersion` and the summary redraws.
        clearTimeout(fillTimer)
        fillTimer = setTimeout(refill, 250)
      }
      const accepted = safe
      // Not mid-way through a palette change, where a full re-render would stall it.
      whenStill("nodes", () => {
        if (disposed) return
        startTransition(() => {
          setNodes(accepted)
          pushHistory()
        })
        setError(null)
      })
      record(accepted)
    }

    const schedule = (delay: number) => {
      clearTimeout(timer)
      if (!disposed && !document.hidden) timer = setTimeout(poll, delay)
    }

    const poll = async () => {
      if (running || disposed || document.hidden) return
      running = true
      let failed = false
      try {
        const full = clients === null || polls % FULL_EVERY === 0
        if (full) {
          const [nodeAnswer, statuses] = await Promise.all([
            rpc<NodesAnswer>("common:getNodes"),
            rpc<StatusAnswer>("common:getNodesLatestStatus"),
          ])
          if (disposed) return
          clients = clientList(nodeAnswer)
          receive(buildNodes(clients, statuses))
        } else {
          const statuses = await rpc<StatusAnswer>("common:getNodesLatestStatus")
          if (disposed) return
          receive(buildNodes(clients!, statuses))
        }
        polls++
      } catch (e) {
        failed = true
        if (!disposed) setError(errorMessage(e))
      } finally {
        running = false
        schedule(failed ? FAIL_MS : POLL_MS)
      }
    }

    const onVisibility = () => {
      if (document.hidden) {
        clearTimeout(timer)
        clearTimeout(fillTimer)
        save()
        gap = true
      } else {
        clearTimeout(timer)
        gap = true
        polls = 0
        void poll()
      }
    }
    document.addEventListener("visibilitychange", onVisibility)
    addEventListener("pagehide", save)
    void poll()

    return () => {
      disposed = true
      clearTimeout(timer)
      clearTimeout(fillTimer)
      document.removeEventListener("visibilitychange", onVisibility)
      removeEventListener("pagehide", save)
      save()
    }
  }, [active])

  return { nodes, error, version }
}
