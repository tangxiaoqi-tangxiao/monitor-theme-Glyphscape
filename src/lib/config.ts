import manifest from "../../komari-theme.json"

/** The settings declared in komari-theme.json, as this theme reads them. */
export type Config = {
  notice: string
  show_summary: boolean
  show_globe: boolean
  show_toolbar: boolean
  color_mode: "auto" | "light" | "dark"
  footer: string
  show_price: boolean
  show_cost: boolean
  primary_currency: "CNY" | "USD"
  live_rates: boolean
  show_ping: boolean
  ping_probes: string
  ping_hours: "1" | "6" | "24"
  pond: boolean
  scene: "pond" | "wraith"
  pond_feed: boolean
  pond_fish: "auto" | "few" | "many"
}

type Field = {
  key?: string
  type: string
  default?: unknown
  options?: string
}

type Configuration = {
  type?: string
  data?: Field[]
}

// Group headings (`type: "title"`) hold no value.
const fields = (((manifest as { configuration?: Configuration }).configuration?.data ?? []) as Field[])
  .filter((f) => typeof f.key === "string" && f.key !== "" && f.type !== "title")

/**
 * The panel's own check of a value against its declaration. A saved value may
 * date from an older version of this theme -- another type, an option since
 * removed, a number now out of range -- and one that no longer fits counts as
 * never saved.
 */
function fits(field: Field, value: unknown): boolean {
  switch (field.type) {
    case "switch":
      return typeof value === "boolean"
    case "number":
      return typeof value === "number" && Number.isFinite(value)
    case "select": {
      const options = (field.options ?? "").split(",").map((s) => s.trim()).filter(Boolean)
      return typeof value === "string" && options.includes(value)
    }
    default:
      return typeof value === "string"
  }
}

const pick = (saved: Record<string, unknown>) =>
  Object.fromEntries(fields.map((f) => [f.key!, fits(f, saved[f.key!]) ? saved[f.key!] : f.default])) as Config

/** What the page shows until the hub's public settings arrive, and whenever they are missing. */
export const DEFAULTS = pick({})

const CACHE_KEY = "inkpond:config"

/** Last validated settings saved in this browser, for immediate mount across reloads. */
export function cachedConfig(): Config | null {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(CACHE_KEY) : null
    if (!raw) return null
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === "object" ? pick(parsed as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/**
 * Reads the operator's settings out of the `theme_settings` Komari publishes
 * through `/api/public` (`data.theme_settings`). Missing or malformed fields
 * fall back to the defaults declared in komari-theme.json.
 */
export function settingsFrom(publicInfo: unknown): Config {
  const info = publicInfo && typeof publicInfo === "object" ? (publicInfo as { theme_settings?: unknown }) : null
  const saved = info?.theme_settings
  const cfg = pick(saved && typeof saved === "object" && !Array.isArray(saved) ? (saved as Record<string, unknown>) : {})
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(CACHE_KEY, JSON.stringify(cfg))
  } catch {
    // Storage may be disabled for the site.
  }
  return cfg
}
