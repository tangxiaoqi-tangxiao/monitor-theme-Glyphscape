// Session-persisted node list, so a reload paints the last figures at once
// instead of a skeleton, and a visit to a node page returns without a flash.
const NODES_KEY = "inkpond:nodes"

let nodesSnapshot: unknown[] | null = null

function writeSession(key: string, value: unknown) {
  try {
    if (typeof sessionStorage !== "undefined") sessionStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Storage may be disabled for the site.
  }
}

/** Records the latest normalized node list for immediate mount on reload. */
export function recordNodesSnapshot(nodes: unknown[]) {
  nodesSnapshot = nodes
  writeSession(NODES_KEY, nodes)
}

/** Returns the in-memory or session-cached node list, if any. */
export function readNodesSnapshot<T>(): T[] | null {
  if (nodesSnapshot) return nodesSnapshot as T[]
  try {
    const raw = typeof sessionStorage !== "undefined" ? sessionStorage.getItem(NODES_KEY) : null
    const cached = raw ? JSON.parse(raw) : null
    return Array.isArray(cached) ? (cached as T[]) : null
  } catch {
    return null
  }
}
