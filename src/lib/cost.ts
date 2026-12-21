// What a node costs, what is left of what has been paid for it, and both in
// the two currencies this theme counts in: renminbi and US dollars. Kept free
// of imports so `npm test` can run it under Node as it stands.

type Priced = { price: number; currency: string; billing_cycle: number }

/**
 * Months a billing cycle buys. Komari stores the cycle in days: known plan
 * lengths are calendar months (a year is 12 months), everything else is taken
 * as 30 days to the month; -1 is a one-off purchase, and 0/unknown is NaN.
 */
export function cycleMonths(days: number): number {
  if (days === -1) return 0
  if (!Number.isFinite(days) || days <= 0) return NaN
  if (days >= 27 && days <= 32) return 1
  if (days >= 87 && days <= 95) return 3
  if (days >= 175 && days <= 185) return 6
  if (days >= 360 && days <= 370) return 12
  if (days >= 720 && days <= 750) return 24
  if (days >= 1080 && days <= 1150) return 36
  if (days >= 1800 && days <= 1850) return 60
  return days / 30
}

/**
 * The price spread over the months it buys, which is what makes a yearly plan
 * comparable with a monthly one. null for a free node and for a one-off
 * purchase, which recurs in no month.
 */
export function monthly(node: Priced): number | null {
  const months = cycleMonths(node.billing_cycle)
  return node.price > 0 && months > 0 ? node.price / months : null
}

/** A month as a share of a year, so twelve of them are one year whichever months they are. */
const DAYS_PER_MONTH = 365.25 / 12

/**
 * The share of the current price that the days until expiry are worth: what the
 * node would fetch if its remaining term were sold on. null where there is
 * nothing to prorate -- no price, a one-off purchase, no expiry date -- and once
 * the term has run out.
 *
 * Not capped at the price: a monthly plan paid a year ahead is worth twelve of
 * its months.
 */
export function remaining(node: Priced, days: number | null | undefined): number | null {
  const months = cycleMonths(node.billing_cycle)
  if (!(node.price > 0) || !(months > 0) || days == null || !(days > 0)) return null
  return (node.price * days) / (months * DAYS_PER_MONTH)
}

/**
 * Komari lets an operator type a currency as a symbol or a code ("￥", "$",
 * "HK$", "CNY", "USD", …). Normalised to ISO 4217 so conversion and Intl money
 * formatting agree; null for a label with no known ISO code.
 */
const SYMBOL_TO_ISO: Record<string, string> = {
  $: "USD", "US$": "USD", USD: "USD",
  "¥": "CNY", "￥": "CNY", RMB: "CNY", CNY: "CNY", "CN¥": "CNY", "CN￥": "CNY", 元: "CNY",
  "€": "EUR", EUR: "EUR",
  "£": "GBP", GBP: "GBP",
  "HK$": "HKD", HKD: "HKD",
  "NT$": "TWD", TWD: "TWD",
  "JP¥": "JPY", "JP￥": "JPY", JPY: "JPY", 円: "JPY",
  "S$": "SGD", SGD: "SGD",
  "C$": "CAD", "CA$": "CAD", CAD: "CAD",
  "A$": "AUD", "AU$": "AUD", AUD: "AUD",
  "NZ$": "NZD", NZD: "NZD",
  "₩": "KRW", KRW: "KRW",
  "₽": "RUB", RUB: "RUB",
  "₺": "TRY", TRY: "TRY",
  "₹": "INR", INR: "INR",
  RM: "MYR", MYR: "MYR",
  "฿": "THB", THB: "THB",
  "₫": "VND", VND: "VND",
  RP: "IDR", IDR: "IDR",
}

export function resolveCurrencyISO(raw: string | null | undefined): string | null {
  const text = (raw ?? "").trim()
  if (!text) return "USD"
  const upper = text.toUpperCase()
  return SYMBOL_TO_ISO[text] ?? SYMBOL_TO_ISO[upper] ?? (/^[A-Z]{3}$/.test(upper) ? upper : null)
}

/**
 * Exchange rates: how many renminbi one unit of each currency buys, by
 * upper-case code. `date` is the day the source published them; `live` is
 * false for the table built into the theme, used when no source answers.
 */
export type Rates = { cny: Record<string, number>; date: string; live: boolean }

/** An amount in both counting currencies. */
export type Both = { cny: number; usd: number }

/** `amount` of `currency` in renminbi and in dollars, or null where the rate is unknown. */
export function convert(amount: number, currency: string, rates: Rates): Both | null {
  const code = currency.toUpperCase()
  const per = code === "CNY" ? 1 : rates.cny[code]
  const usd = rates.cny.USD
  if (!(per > 0) || !(usd > 0)) return null
  const cny = amount * per
  // An amount already in dollars stays exactly what was typed.
  return { cny, usd: code === "USD" ? amount : cny / usd }
}

/**
 * Amounts added up in both currencies. A currency with no known rate cannot be
 * added in; its code is listed under `missing` rather than guessed at.
 */
export function sum(items: { amount: number; currency: string }[], rates: Rates): Both & { count: number; missing: string[] } {
  const total = { cny: 0, usd: 0, count: 0, missing: [] as string[] }
  for (const item of items) {
    const both = convert(item.amount, item.currency, rates)
    if (!both) {
      if (!total.missing.includes(item.currency)) total.missing.push(item.currency)
      continue
    }
    total.cny += both.cny
    total.usd += both.usd
    total.count++
  }
  return total
}
