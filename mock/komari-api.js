// A stand-in Komari server for theme previews, run in the visitor's browser:
// loaded first in the theme's own page, it answers the public endpoints the
// theme reads -- POST /api/rpc2 (common:getNodes, common:getNodesLatestStatus,
// common:getRecords), GET /api/public and GET /api/me -- from generated data in
// Komari's own shapes. Values follow the clock, so the 2-second poll sees them
// move. Nothing here reaches the network: the demo site is static files only.
// Wrapped in a function so no name leaks into the theme's scope.

(() => {
  "use strict"

  const GiB = 1 << 30
  const HOUR = 3600e3
  const DAY = 24 * HOUR
  const OFFLINE_FOR = 5 * HOUR
  const HISTORY_DAYS = 30

  // Deterministic noise in [0, 1) from integers, so a metric at a given second
  // is the same for every request.
  function noise(...xs) {
    let h = 2166136261
    for (const x of xs) h = Math.imul(h ^ (x | 0), 16777619) ^ (h >>> 13)
    return ((h >>> 0) % 100000) / 100000
  }

  // name, region, group, cycle days, currency, price, expires (days from today or null), remark, state
  const SEED = [
    ["东京 · 软银", "JP", "亚洲", 30, "¥", 29.9, 12, "晚高峰三网直连", "ok"],
    ["香港 · CMI", "HK", "亚洲", 90, "HK$", 120, 0, "今天到期", "ok"],
    ["新加坡", "SG", "亚洲", 365, "$", 49.99, -3, "", "offline"],
    ["首尔", "KR", "亚洲", 60, "₩", 150000, 900, "", "ok"],
    ["洛杉矶 · CN2 GIA", "US", "美洲", 365, "$", 39.9, 397, "晚高峰三网直连", "ok"],
    ["圣何塞", "US", "美洲", -1, "$", 120, null, "", "ok"],
    ["达拉斯 · 一个名字特别特别长的节点用来测试截断", "US", "美洲", 30, "$", 5, 40, "", "ok"],
    ["法兰克福", "DE", "欧洲", 730, "€", 79, 500, "", "ok"],
    ["阿姆斯特丹", "NL", "欧洲", 180, "€", 18, 60, "", "fresh"],
    ["伦敦", "GB", "欧洲", 365, "£", 99, 1000, "", "ok"],
    ["悉尼", "AU", "", 30, "A$", 8.5, 20, "", "ok"],
    ["家里的 NAS", "CN", "", -1, "¥", 0, null, "", "ok"],
  ]
  const TRAFFIC_TYPES = ["sum", "max", "down", "up", "min"]
  const NODES = Array.from({ length: 30 }, (_, i) => {
    const seed = SEED[i % SEED.length]
    const n = i + 1
    return {
      index: i,
      n,
      seed,
      name: i < SEED.length ? seed[0] : `${seed[0]} ${Math.floor(i / SEED.length) + 1}`,
      uuid: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    }
  })
  const byUuid = new Map(NODES.map((node) => [node.uuid, node]))

  function sizes(id) {
    return {
      memTotal: (1 + Math.floor(noise(id, 6) * 8)) * GiB,
      diskTotal: (20 + Math.floor(noise(id, 7) * 200)) * GiB,
    }
  }

  function trafficLimit(id) {
    if (id % 6 === 0) return 0
    return [512, 1024, 2048, 256, 1024][id % 5] * GiB
  }

  function plusDays(days, now) {
    return new Date(now + days * DAY).toISOString()
  }

  // A billing-cycle window that differs per node: some end in days, some in months.
  function cycleOf(node, now) {
    const cycleDays = node.seed[3]
    if (cycleDays <= 0) return null
    const elapsedDays = (node.n * 7) % Math.max(1, cycleDays - 7)
    const start = now - elapsedDays * DAY
    return {
      mode: "monthly",
      start: new Date(start).toISOString(),
      end: new Date(start + cycleDays * DAY).toISOString(),
      progress: Math.min(1, (now - start) / (cycleDays * DAY)),
    }
  }

  // Cycle traffic totals up to `t`; metered later by traffic_limit_type.
  function trafficTotals(node, t) {
    const cycle = cycleOf(node, t)
    const progress = cycle ? cycle.progress : 1
    const limit = trafficLimit(node.n)
    const meter = limit > 0 ? limit * (0.5 + 1.0 * noise(node.n, 8)) : 180 * GiB * (0.3 + noise(node.n, 8))
    const metered = meter * progress
    return {
      down: Math.round(metered * 0.72),
      up: Math.round(metered * 0.28),
      cycle,
    }
  }

  // Monotonic agent byte counters used by history records (the live status
  // above reports cycle totals via the traffic ledger instead).
  const TRAFFIC_EPOCH = Date.UTC(2026, 0, 1)
  function cumulativeTraffic(id, t) {
    const sec = Math.max(0, (t - TRAFFIC_EPOCH) / 1000)
    const downRate = 45_000 + 180_000 * noise(id, 31)
    const upRate = downRate * (0.28 + 0.2 * noise(id, 32))
    return { down: Math.round(downRate * sec), up: Math.round(upRate * sec) }
  }

  // A metric sample for node `id` at second `t`.
  function sample(id, t) {
    const day = Math.sin(((t % 86400) / 86400) * 2 * Math.PI)
    const n = (k) => noise(id, k, Math.floor(t / 2))
    const cpu = Math.min(100, 5 + 20 * (1 + day) * noise(id, 1) + 15 * n(2))
    const rx = Math.round((2e5 + 3e6 * noise(id, 3) * (1 + day)) * (0.5 + n(4)))
    const tx = Math.round(rx * (0.3 + noise(id, 5)))
    return { cpu, rx, tx }
  }

  function effectiveTime(state, now) {
    return state === "offline" ? now - OFFLINE_FOR : now
  }

  // `common:getNodes`: Komari's Client objects, keyed by uuid.
  function clientsMap(now) {
    const out = {}
    for (const node of NODES) {
      const [name, region, group, cycleDays, currency, price, expires, remark] = node.seed
      const { memTotal, diskTotal } = sizes(node.n)
      out[node.uuid] = {
        uuid: node.uuid,
        name: node.name,
        cpu_name: "AMD EPYC 9654 96-Core Processor",
        virtualization: node.n % 5 === 0 ? "none" : "kvm",
        arch: "x86_64",
        cpu_cores: 1 + (node.n % 4),
        cpu_physical_cores: 1 + (node.n % 2),
        os: "Debian GNU/Linux 13 (trixie)",
        kernel_version: "6.12.0-amd64",
        gpu_name: "",
        region,
        public_remark: remark,
        mem_total: memTotal,
        swap_total: GiB,
        disk_total: diskTotal,
        weight: node.n,
        price,
        billing_cycle: cycleDays,
        auto_renewal: false,
        currency,
        expired_at: expires === null ? null : plusDays(expires, now),
        group,
        tags: node.n % 4 === 0 ? "production;ssd" : "",
        hidden: false,
        traffic_limit: trafficLimit(node.n),
        traffic_limit_type: TRAFFIC_TYPES[node.index % TRAFFIC_TYPES.length],
        created_at: new Date(now - node.n * DAY).toISOString(),
        updated_at: new Date(now - 3600e3).toISOString(),
      }
    }
    return out
  }

  // `common:getNodesLatestStatus`: latest reports keyed by uuid. A node that
  // never reported is absent, as on a real server.
  function latestStatus(now) {
    const out = {}
    for (const node of NODES) {
      const state = node.seed[8]
      if (state === "fresh") continue
      const id = node.n
      const t = effectiveTime(state, now)
      const { memTotal, diskTotal } = sizes(id)
      const s = sample(id, t)
      const online = state !== "offline"
      const totals = trafficTotals(node, t)
      const totalConnections = 20 + id
      const udp = 5 + (id % 3)
      out[node.uuid] = {
        client: node.uuid,
        time: new Date(online ? now : now - OFFLINE_FOR).toISOString(),
        cpu: s.cpu,
        ram: Math.round(memTotal * (0.2 + 0.5 * noise(id, 9))),
        ram_total: memTotal,
        swap: Math.round(GiB * (0.08 + 0.04 * noise(id, 13))),
        swap_total: GiB,
        disk: Math.round(diskTotal * (0.1 + 0.8 * noise(id, 10))),
        disk_total: diskTotal,
        net_in: s.rx,
        net_out: s.tx,
        net_total_down: totals.down,
        net_total_up: totals.up,
        load: s.cpu / 50,
        load5: s.cpu / 60,
        load15: s.cpu / 70,
        process: 90 + id,
        connections: totalConnections,
        connections_udp: udp,
        online,
        uptime: 86400 * 30 + id * 3600 + (Math.floor(now / 1000) % 86400),
        ...(totals.cycle
          ? {
              traffic_cycle_mode: totals.cycle.mode,
              traffic_cycle_start: totals.cycle.start,
              traffic_cycle_end: totals.cycle.end,
            }
          : {}),
        ping: {},
      }
    }
    return out
  }

  function sampleEvenly(arr, k) {
    if (k <= 0) return []
    if (k >= arr.length) return arr
    if (k === 1) return [arr[arr.length - 1]]
    const out = []
    for (let i = 0; i < k; i++) out.push(arr[Math.round((i * (arr.length - 1)) / (k - 1))])
    return out
  }

  function recordTime(ts) {
    return new Date(ts).toISOString()
  }

  // `common:getRecords` type=load: full Record rows (or the network projection).
  function loadRecords(uuid, hours, maxCount, loadType, now, startMs, endMs) {
    const node = byUuid.get(uuid)
    if (!node) return { records: {}, count: 0 }
    const state = node.seed[8]
    if (state === "fresh") return { records: {}, count: 0 }
    const until = state === "offline" ? now - OFFLINE_FOR : now
    const toMs = Number.isFinite(endMs) ? Math.min(endMs, now) : now
    const fromMs = Number.isFinite(startMs) ? startMs : now - hours * HOUR
    const spanHours = Math.max(1 / 60, (toMs - fromMs) / HOUR)
    const step = spanHours <= 6 ? 60 : spanHours <= 24 ? 120 : spanHours <= 168 ? 600 : 1800
    const fromSec = Math.floor(fromMs / 1000)
    const toSec = Math.floor(Math.min(toMs, until) / 1000)
    const start = Math.ceil(fromSec / step) * step
    const { memTotal, diskTotal } = sizes(node.n)
    let rows = []
    for (let ts = start; ts <= toSec; ts += step) {
      const s = sample(node.n, ts)
      const cum = cumulativeTraffic(node.n, ts * 1000)
      const base = {
        time: recordTime(ts * 1000),
        cpu: s.cpu,
        ram: Math.round(memTotal * (0.3 + 0.2 * noise(node.n, ts, 12))),
        ram_total: memTotal,
        swap: Math.round(GiB * (0.08 + 0.04 * noise(node.n, ts, 13))),
        swap_total: GiB,
        disk: Math.round(diskTotal * (0.1 + 0.8 * noise(node.n, 10))),
        disk_total: diskTotal,
        net_in: s.rx,
        net_out: s.tx,
        net_total_down: cum.down,
        net_total_up: cum.up,
      }
      if (loadType && loadType !== "all") {
        // The flat projection `publicGetRecordsByUUID` serves for a named load_type.
        rows.push({ client: uuid, ...base })
      } else {
        rows.push({
          client: uuid,
          ...base,
          gpu: 0,
          load: s.cpu / 50,
          temp: Math.round(35 + 8 * noise(node.n, ts, 17)),
          process: 90 + node.n,
          connections: 20 + node.n,
          connections_udp: 5 + (node.n % 3),
        })
      }
    }
    if (maxCount > 0 && rows.length > maxCount) rows = sampleEvenly(rows, maxCount)
    return { records: { [uuid]: rows }, count: rows.length, from: new Date(fromSec * 1000).toISOString(), to: new Date(toSec * 1000).toISOString() }
  }

  const PING_TASKS = [
    { id: 1, weight: 0, name: "电信", default_on: true, type: "icmp", interval: 60 },
    { id: 2, weight: 1, name: "联通", default_on: true, type: "icmp", interval: 60 },
    { id: 3, weight: 2, name: "移动", default_on: true, type: "icmp", interval: 60 },
  ]

  // `common:getRecords` type=ping: flat PingRecords + a per-task summary.
  function pingRecords(uuid, hours, maxCount, taskId, now) {
    const node = byUuid.get(uuid)
    const empty = { count: 0, records: [], basic_info: [], tasks: [] }
    if (!node) return empty
    const state = node.seed[8]
    if (state === "fresh") return { ...empty, tasks: PING_TASKS.map((t) => ({ ...t, clients: [uuid], loss: 0, min: 0, max: 0, avg: 0, latest: -1, total: 0 })) }
    const until = state === "offline" ? now - OFFLINE_FOR : now
    const step = hours <= 1 ? 60 : hours <= 6 ? 120 : hours <= 24 ? 300 : hours <= 168 ? 1800 : 3600
    const nowSec = Math.floor(now / 1000)
    const toSec = Math.floor(Math.min(now, until) / 1000)
    const start = Math.ceil((nowSec - hours * 3600) / step) * step
    const end = Math.floor(toSec / step) * step
    const tasks = []
    const all = []
    for (const task of PING_TASKS) {
      if (taskId && task.id !== taskId) continue
      const rows = []
      const valid = []
      for (let ts = start; ts <= end; ts += step) {
        const lost = noise(node.n, ts, task.id) < 0.03
        let value = -1
        if (!lost) {
          const base = 30 * task.id + 40 * noise(node.n, task.id)
          const evening = Math.max(0, Math.cos(((((ts / 3600 + 8) % 24) - 21) / 24) * 2 * Math.PI)) ** 3
          const burst = Math.max(0, Math.sin((2 * Math.PI * ts) / (2700 + 600 * noise(node.n, task.id, 3)) + 6 * noise(node.n, task.id, 4)) ** 6)
          value = Math.round(base * (1 + 0.35 * evening * noise(node.n, task.id, 5) + 0.45 * burst * noise(node.n, task.id, 6)) + 10 * noise(node.n, ts, task.id, 1))
          valid.push(value)
        }
        rows.push({ task_id: task.id, time: recordTime(ts * 1000), value, client: uuid })
      }
      const total = rows.length
      const loss = total ? ((total - valid.length) / total) * 100 : 0
      const sorted = [...valid].sort((a, b) => a - b)
      const min = sorted.length ? sorted[0] : 0
      const max = sorted.length ? sorted[sorted.length - 1] : 0
      const avg = valid.length ? valid.reduce((a, b) => a + b, 0) / valid.length : 0
      const latest = rows.length ? rows[rows.length - 1].value : -1
      tasks.push({ ...task, clients: [uuid], loss, min, max, avg, latest, total })
      all.push(...rows)
    }
    let records = all
    if (maxCount > 0 && all.length > maxCount) {
      const byTask = new Map()
      for (const r of all) {
        if (!byTask.has(r.task_id)) byTask.set(r.task_id, [])
        byTask.get(r.task_id).push(r)
      }
      const per = Math.max(1, Math.floor(maxCount / byTask.size))
      records = [...byTask.values()].flatMap((rows) => sampleEvenly(rows, per))
      records.sort((a, b) => Date.parse(a.time) - Date.parse(b.time))
    }
    return { count: records.length, records, basic_info: [], tasks }
  }

  function rpcHandle(request) {
    const { id, method, params = {} } = request || {}
    try {
      if (method === "common:getNodes") {
        const map = clientsMap(Date.now())
        return { jsonrpc: "2.0", id, result: params.uuid ? map[params.uuid] : map }
      }
      if (method === "common:getNodesLatestStatus") {
        const now = Date.now()
        const map = latestStatus(now)
        if (params.uuid) return { jsonrpc: "2.0", id, result: map[params.uuid] }
        if (Array.isArray(params.uuids)) {
          const subset = {}
          for (const uuid of params.uuids) if (map[uuid]) subset[uuid] = map[uuid]
          return { jsonrpc: "2.0", id, result: subset }
        }
        return { jsonrpc: "2.0", id, result: map }
      }
      if (method === "common:getRecords") {
        const now = Date.now()
        const type = params.type || "load"
        const hours = Math.max(1, Math.min(24 * HISTORY_DAYS, Math.round(Number(params.hours) || 1)))
        const maxCount = Number.isFinite(Number(params.maxCount)) ? Number(params.maxCount) : 4000
        if (type === "ping") {
          return { jsonrpc: "2.0", id, result: pingRecords(params.uuid, hours, maxCount, Number(params.task_id) || 0, now) }
        }
        if (type === "load") {
          const loadType = typeof params.load_type === "string" ? params.load_type : ""
          if (!params.uuid) return { jsonrpc: "2.0", id, error: { code: -32602, message: "uuid is required" } }
          const parsedEnd = params.end ? Date.parse(params.end) : NaN
          const endMs = Number.isFinite(parsedEnd) ? parsedEnd : now
          const parsedStart = params.start ? Date.parse(params.start) : NaN
          const startMs = Number.isFinite(parsedStart) ? parsedStart : endMs - hours * HOUR
          return { jsonrpc: "2.0", id, result: loadRecords(params.uuid, hours, maxCount, loadType, now, startMs, endMs) }
        }
        return { jsonrpc: "2.0", id, error: { code: -32602, message: "Invalid type, expected 'load' or 'ping'" } }
      }
      return { jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } }
    } catch (e) {
      return { jsonrpc: "2.0", id, error: { code: -32603, message: String((e && e.message) || e) } }
    }
  }

  // ---- routing ----

  const json = (status, body) => ({ status, type: "application/json; charset=utf-8", body: JSON.stringify(body) })
  const text = (status, body) => ({ status, type: "text/plain; charset=utf-8", body })

  function answer(method, url, body) {
    if (url.origin !== location.origin || !url.pathname.startsWith("/api/")) return null
    const path = url.pathname
    if (path === "/api/rpc2") {
      if (method !== "POST") return text(405, "只接受 POST")
      let parsed
      try {
        parsed = JSON.parse(String(body || ""))
      } catch {
        return json(200, { jsonrpc: "2.0", id: null, error: { code: -32700, message: "invalid json" } })
      }
      if (Array.isArray(parsed)) return json(200, parsed.map(rpcHandle))
      return json(200, rpcHandle(parsed))
    }
    if (method !== "GET") return text(403, "这是主题预览站，不能修改设置")
    if (path === "/api/me") return json(200, { username: "Guest", logged_in: false })
    if (path === "/api/public") {
      let settings = {}
      try {
        const saved = localStorage.getItem("demo:config")
        if (saved) settings = JSON.parse(saved) || {}
      } catch {
        settings = {}
      }
      return json(200, {
        status: "success",
        message: "",
        data: {
          sitename: "主题预览",
          description: "Komari 主题预览",
          custom_head: "",
          custom_body: "",
          oauth_enable: false,
          oauth_provider: "github",
          disable_password_login: false,
          cors_origin_check_enabled: true,
          record_enabled: true,
          record_preserve_time: HISTORY_DAYS * 24,
          ping_record_preserve_time: HISTORY_DAYS * 24,
          private_site: false,
          theme: "inkpond",
          theme_settings: settings,
        },
      })
    }
    if (path === "/api/nodes") return json(200, { status: "success", message: "", data: Object.values(clientsMap(Date.now())) })
    return text(404, "主题预览站没有这个接口")
  }

  // Against the document's base, as the browser resolves a relative address.
  const resolve = (url) => new URL(url, document.baseURI)

  // Read off the arguments rather than through `new Request`, which would take
  // the body of a Request passed in and leave nothing for the native fetch.
  const nativeFetch = window.fetch
  window.fetch = function fetch(input, init) {
    let a = null
    try {
      const request = input instanceof Request ? input : null
      a = answer(init?.method ?? request?.method ?? "GET", resolve(request ? request.url : String(input)), init?.body)
    } catch {
      a = null
    }
    if (!a) return nativeFetch.call(this, input, init)
    return Promise.resolve(new Response(a.body, { status: a.status, headers: { "content-type": a.type } }))
  }

  // Themes link to Komari's admin, which a static preview does not have: stop
  // /admin before the theme starts so it does not render its public page there.
  if (/^\/admin(\/|$)/.test(location.pathname)) {
    window.stop()
    document.documentElement.innerHTML = "<head><meta charset=utf-8><meta name=viewport content='width=device-width'></head>"
      + "<body style='font:15px/1.6 system-ui,sans-serif;padding:16px'>这是主题预览站，没有 Komari 后台。把主题装到你自己的 Komari 上，再在那里登录。</body>"
  }
})()
