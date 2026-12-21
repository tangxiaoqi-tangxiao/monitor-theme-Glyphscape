// Built on first use. The short style is what gives 香港 rather than
// 中国香港特别行政区; a browser without Intl.DisplayNames gets the code back.
let names: Intl.DisplayNames | null | undefined

/** The country's name as zh-CN writes it, or the code itself where the browser has none. */
export function countryName(code: string): string {
  if (names === undefined) {
    try {
      names = new Intl.DisplayNames(["zh-CN"], { type: "region", style: "short" })
    } catch {
      names = null
    }
  }
  try {
    return names?.of(code.toUpperCase()) ?? code
  } catch {
    // `of` throws on anything that is not a region code, and the hub only checks
    // the length of what an operator types.
    return code
  }
}

const REGIONAL_A = 0x1f1e6
const LETTER_A = 0x41

/** A flag emoji (🇯🇵) as its two-letter region code, or "" for anything else. */
function codeFromEmoji(text: string): string {
  const chars = Array.from(text)
  if (chars.length !== 2) return ""
  const a = chars[0].codePointAt(0) ?? 0
  const b = chars[1].codePointAt(0) ?? 0
  if (a < REGIONAL_A || a > REGIONAL_A + 25 || b < REGIONAL_A || b > REGIONAL_A + 25) return ""
  return String.fromCodePoint(a - REGIONAL_A + LETTER_A, b - REGIONAL_A + LETTER_A)
}

const ALIASES: Record<string, string> = {
  UK: "GB",
  USA: "US",
  "UNITED STATES": "US",
  "UNITED KINGDOM": "GB",
  美国: "US",
  英国: "GB",
  中国: "CN",
  日本: "JP",
  韩国: "KR",
  香港: "HK",
  澳门: "MO",
  台湾: "TW",
  新加坡: "SG",
  德国: "DE",
  法国: "FR",
  荷兰: "NL",
  澳大利亚: "AU",
  加拿大: "CA",
}

let byName: Map<string, string> | null = null

/** Country names (zh-CN and English) to ISO codes, built once from Intl.DisplayNames. */
function nameIndex(): Map<string, string> {
  if (byName) return byName
  const map = new Map<string, string>()
  for (const [alias, code] of Object.entries(ALIASES)) map.set(alias.toUpperCase(), code)
  try {
    if (typeof Intl !== "undefined" && typeof Intl.DisplayNames === "function") {
      const zh = new Intl.DisplayNames(["zh-CN"], { type: "region", style: "short" })
      const en = new Intl.DisplayNames(["en"], { type: "region", style: "long" })
      for (let a = 0; a < 26; a++) {
        for (let b = 0; b < 26; b++) {
          const code = String.fromCharCode(LETTER_A + a, LETTER_A + b)
          for (const display of [zh, en]) {
            try {
              const name = display.of(code)
              if (!name || name === code) continue
              const key = name.toUpperCase()
              // The first code alphabetically usually owns a shared display name;
              // aliases above are what resolve the ambiguous ones.
              if (!map.has(key)) map.set(key, code)
            } catch {
              // Not a region code Intl knows; skip.
            }
          }
        }
      }
    }
  } catch {
    // No Intl.DisplayNames: codes, emoji and aliases still resolve.
  }
  byName = map
  return map
}

/**
 * A Komari node's free-form `region` as an ISO 3166-1 alpha-2 country code:
 * accepts "JP", a flag emoji, or a country name as an operator would write it.
 * "" when it cannot be resolved (or is explicitly unknown).
 */
export function resolveCountry(region: string | null | undefined): string {
  if (!region) return ""
  const text = region.trim()
  if (!text || text === "🇺🇳" || text === "🌐") return ""
  const emoji = codeFromEmoji(text)
  if (emoji) return emoji
  if (/^[A-Za-z]{2}$/.test(text)) {
    const code = text.toUpperCase()
    return code === "UN" ? "" : code
  }
  const index = nameIndex()
  const direct = index.get(text.toUpperCase())
  if (direct) return direct
  // "日本 · Tokyo" or "Tokyo, Japan": try each separator-delimited part.
  for (const part of text.split(/[·,，/|()（）\-—]/)) {
    const hit = index.get(part.trim().toUpperCase())
    if (hit) return hit
  }
  return ""
}
