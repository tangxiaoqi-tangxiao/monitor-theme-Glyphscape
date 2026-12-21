import { rpcHistory, Unwanted, type HistoryRank } from "@/lib/api"
import { parseTime } from "@/lib/format"

export type DetailPoint = {
  ts: number
  cpu: number
  mem_used: number
  disk_used: number
  net_rx: number
  net_tx: number
  cpu_max?: number
  net_rx_max?: number
  net_tx_max?: number
  minutes?: number
  swap_used?: number
  tcp?: number
  udp?: number
  procs?: number
}

export type DetailPingPoint = {
  task_id: number
  ts: number
  latency: number | null
  band?: [number, number]
  loss?: number
}

export type DetailHistory = {
  metrics: DetailPoint[]
  ping: DetailPingPoint[]
  probes: Record<string, string>
  loss?: Record<string, number>
  step?: number
}

export type DetailTabKey = "resources" | "latency"

export type LoadedDetail = {
  node: string
  hours: number
  attempt: number
  history: DetailHistory
  failed: string
  at: number
}

export const EMPTY_HISTORY: DetailHistory = { metrics: [], ping: [], probes: {} }

const HISTORY_CACHE = new Map<string, LoadedDetail>()
const HISTORY_CACHE_MAX = 16

type InflightEntry = {
  promise: Promise<DetailHistory>
  refs: number
}
const INFLIGHT = new Map<string, InflightEntry>()

const cacheKey = (nodeId: string, tab: DetailTabKey, hours: number) => `${nodeId}:${tab}:${hours}`

export function estimateDetailPoints(tab: DetailTabKey, hours: number, measuredWidth?: number): number {
  const vw = typeof innerWidth === "number" ? innerWidth : 1280
  const across = measuredWidth || Math.max(200, Math.min(vw, 1320) - (vw >= 640 ? 98 : 66))
  const panel = tab === "resources" && vw >= 1024 ? (across - 40) / 2 : across
  const per = tab === "resources" && hours >= 24 ? 2 : 1
  return Math.min(1440, Math.max(60, Math.round(panel / per)))
}

/** Pure side-effect-free lookup safe to call during render (does not touch LRU order). */
export function peekHistoryCache(nodeId: string, tab: DetailTabKey, hours: number): LoadedDetail | undefined {
  return HISTORY_CACHE.get(cacheKey(nodeId, tab, hours))
}

export function readHistoryCache(nodeId: string, tab: DetailTabKey, hours: number): LoadedDetail | undefined {
  const key = cacheKey(nodeId, tab, hours)
  const hit = HISTORY_CACHE.get(key)
  if (!hit) return undefined
  HISTORY_CACHE.delete(key)
  HISTORY_CACHE.set(key, hit)
  return hit
}

export function writeHistoryCache(tab: DetailTabKey, entry: LoadedDetail) {
  if (entry.failed) return
  const key = cacheKey(entry.node, tab, entry.hours)
  HISTORY_CACHE.delete(key)
  HISTORY_CACHE.set(key, entry)
  if (HISTORY_CACHE.size > HISTORY_CACHE_MAX) {
    const oldest = HISTORY_CACHE.keys().next().value
    if (oldest !== undefined) HISTORY_CACHE.delete(oldest)
  }
}

// ---- Komari records → the chart rows this theme draws ---------------------

type RawPingRecord = { task_id?: number; time?: string; value?: number; client?: string }
type RawPingTask = { id?: number; name?: string; loss?: number }
type PingAnswer = { records?: RawPingRecord[]; tasks?: RawPingTask[] }

type RawLoadRecord = {
  time?: string
  cpu?: number
  ram?: number
  swap?: number
  disk?: number
  net_in?: number
  net_out?: number
  process?: number
  connections?: number
  connections_udp?: number
}
type LoadAnswer = { records?: Record<string, RawLoadRecord[]> | RawLoadRecord[]; from?: string; to?: string }

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0)
const ms = (t: string | undefined): number | null => {
  if (!t) return null
  const v = parseTime(t)
  return Number.isFinite(v) ? v : null
}

function medianStep(times: number[], fallback: number): number {
  const unique = [...new Set(times)].sort((a, b) => a - b)
  if (unique.length < 2) return fallback
  const gaps: number[] = []
  for (let i = 1; i < unique.length; i++) {
    const gap = (unique[i] - unique[i - 1]) / 1000
    if (gap > 0) gaps.push(gap)
  }
  if (!gaps.length) return fallback
  gaps.sort((a, b) => a - b)
  return Math.max(1, Math.round(gaps[gaps.length >> 1]))
}

export function parsePingHistory(answer: PingAnswer | null | undefined): DetailHistory {
  const tasks = Array.isArray(answer?.tasks) ? answer.tasks : []
  const probes: Record<string, string> = {}
  const loss: Record<string, number> = {}
  for (const t of tasks) {
    if (typeof t.id !== "number") continue
    probes[t.id] = t.name || `探测 ${t.id}`
    loss[t.id] = typeof t.loss === "number" && Number.isFinite(t.loss) ? t.loss : 0
  }
  const ping: DetailPingPoint[] = []
  for (const r of answer?.records ?? []) {
    if (typeof r.task_id !== "number") continue
    const at = ms(r.time)
    if (at === null) continue
    const value = typeof r.value === "number" && Number.isFinite(r.value) ? r.value : -1
    ping.push({ task_id: r.task_id, ts: at / 1000, latency: value < 0 ? null : value })
  }
  ping.sort((a, b) => a.ts - b.ts)
  return { metrics: [], ping, probes, loss, step: medianStep(ping.map((p) => p.ts * 1000), 60) }
}

export function parseLoadHistory(answer: LoadAnswer | null | undefined, nodeId: string): DetailHistory {
  const raw = answer?.records
  const records = Array.isArray(raw) ? raw : raw && Array.isArray(raw[nodeId]) ? raw[nodeId] : []
  const metrics: DetailPoint[] = []
  for (const r of records) {
    const at = ms(r.time)
    if (at === null) continue
    const connections = num(r.connections)
    const udp = num(r.connections_udp)
    metrics.push({
      ts: at / 1000,
      cpu: num(r.cpu),
      mem_used: num(r.ram),
      swap_used: num(r.swap),
      disk_used: num(r.disk),
      net_rx: num(r.net_in),
      net_tx: num(r.net_out),
      tcp: Math.max(0, connections - udp),
      udp,
      procs: num(r.process),
    })
  }
  metrics.sort((a, b) => a.ts - b.ts)
  return { metrics, ping: [], probes: {}, step: medianStep(metrics.map((m) => m.ts * 1000), 60) }
}

/**
 * Fetches a node's Komari history for one tab and window through
 * `common:getRecords`, which downsamples to `points` per series server-side.
 * Resources use load records; latency uses ping records and their task summary.
 */
export function requestDetailHistory(
  nodeId: string,
  tab: DetailTabKey,
  hours: number,
  points: number,
  opts: { rank?: HistoryRank; wanted?: () => boolean } = {},
): Promise<DetailHistory> {
  const h = Math.max(1, Math.round(hours))
  if (tab === "latency") {
    return rpcHistory<PingAnswer>(
      "common:getRecords",
      { type: "ping", uuid: nodeId, hours: h, maxCount: Math.min(4000, Math.max(60, points * 3)) },
      opts,
    ).then(parsePingHistory)
  }
  return rpcHistory<LoadAnswer>(
    "common:getRecords",
    { type: "load", uuid: nodeId, hours: h, maxCount: Math.min(4000, Math.max(60, points * 2)) },
    opts,
  ).then((answer) => parseLoadHistory(answer, nodeId))
}

/**
 * Fetches or attaches to an in-flight history query for `(nodeId, tab, hours)`.
 * Callers receive a `release()` callback; if every caller releases before the
 * queue starts the request, `history()` drops it with `Unwanted`.
 */
export function acquireDetailHistory(
  nodeId: string,
  tab: DetailTabKey,
  hours: number,
  measuredWidth?: number,
): { promise: Promise<DetailHistory>; release: () => void } {
  const key = cacheKey(nodeId, tab, hours)
  let entry = INFLIGHT.get(key)
  if (entry) {
    entry.refs++
  } else {
    const points = estimateDetailPoints(tab, hours, measuredWidth)
    const created: InflightEntry = {
      refs: 1,
      promise: Promise.resolve(EMPTY_HISTORY),
    }
    created.promise = requestDetailHistory(nodeId, tab, hours, points, {
      rank: "high",
      wanted: () => created.refs > 0,
    })
      .then((answer) => {
        writeHistoryCache(tab, { node: nodeId, hours, attempt: 0, history: answer, failed: "", at: Date.now() })
        return answer
      })
      .finally(() => {
        if (INFLIGHT.get(key) === created) INFLIGHT.delete(key)
      })
    INFLIGHT.set(key, created)
    entry = created
  }
  const activeEntry = entry
  let released = false
  return {
    promise: activeEntry.promise,
    release: () => {
      if (released) return
      released = true
      activeEntry.refs = Math.max(0, activeEntry.refs - 1)
    },
  }
}

/** Warms the cache for `(nodeId, tab, hours)` ahead of navigation or tab switch. */
export function prefetchDetailHistory(nodeId: string, tab: DetailTabKey = "resources", hours = 6): () => void {
  const hit = HISTORY_CACHE.get(cacheKey(nodeId, tab, hours))
  const every = Math.max(60, hit?.history.step ?? 60) * 1_000
  if (hit && Date.now() - hit.at < every) return () => {}
  const { promise, release } = acquireDetailHistory(nodeId, tab, hours)
  void promise.catch((e: unknown) => {
    if (!(e instanceof Unwanted)) {
      // Errors are surfaced by NodeDetail if the user actually opens the page.
    }
  })
  return release
}

// One module-scoped mouse-dwell slot: only one card/row can sit under a pointer
// at a time, and scrolling cancels any pending dwell so wheel passes cost zero.
let dwellTimer: ReturnType<typeof setTimeout> | undefined
let dwellCancel: (() => void) | null = null
let dwellKey = ""
let scrollWired = false

function ensureScrollCancel() {
  if (scrollWired || typeof addEventListener !== "function") return
  scrollWired = true
  addEventListener("scroll", () => cancelIntentPrefetch(), { passive: true, capture: true })
}

export function cancelIntentPrefetch(id?: string, tab?: DetailTabKey, hours?: number) {
  if (id !== undefined && tab !== undefined) {
    if (hours !== undefined ? dwellKey !== `${id}:${tab}:${hours}` : !dwellKey.startsWith(`${id}:${tab}:`)) return
  }
  clearTimeout(dwellTimer)
  dwellTimer = undefined
  dwellCancel?.()
  dwellCancel = null
  dwellKey = ""
}

export function onIntentEnter(pointerType: string, id: string, tab: DetailTabKey = "resources", hours = 6) {
  if (pointerType !== "mouse") return
  ensureScrollCancel()
  const key = `${id}:${tab}:${hours}`
  if (dwellKey === key && (dwellTimer !== undefined || dwellCancel !== null)) return
  cancelIntentPrefetch()
  dwellKey = key
  dwellTimer = setTimeout(() => {
    dwellTimer = undefined
    dwellCancel = prefetchDetailHistory(id, tab, hours)
  }, 160)
}

export function onIntentDown(pointerType: string, button: number, id: string, tab: DetailTabKey = "resources", hours = 6) {
  if (pointerType !== "mouse" || button !== 0) return
  clearTimeout(dwellTimer)
  dwellTimer = undefined
  dwellCancel = null
  dwellKey = ""
  // Kept alive past pointerup: NodeDetail attaches to this exact in-flight promise.
  void prefetchDetailHistory(id, tab, hours)
}
