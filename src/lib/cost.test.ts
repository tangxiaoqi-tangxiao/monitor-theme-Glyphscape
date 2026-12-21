// The price figures: run with `npm test`, as format.test.ts is.
import { convert, cycleMonths, monthly, remaining, resolveCurrencyISO, sum, type Rates } from "./cost.ts"
import { keepRates, mergeRates, sameRates, withBuiltIn } from "./rates.ts"

let failed = 0
function eq(got: unknown, want: unknown, what: string) {
  const [a, b] = [JSON.stringify(got), JSON.stringify(want)]
  if (a !== b) {
    failed++
    console.error(`✗ ${what}\n    得到 ${a}\n    期望 ${b}`)
  }
}
const near = (got: number | null, want: number, what: string) =>
  eq(got === null ? null : Math.round(got * 100) / 100, want, what)

const plan = (price: number, billing_cycle: number, currency = "USD") => ({ price, billing_cycle, currency })

eq(cycleMonths(365), 12, "年付周期")
eq(cycleMonths(90), 3, "季付周期")
eq(cycleMonths(30), 1, "月付周期")
eq(cycleMonths(60), 2, "其余天数按月折算")
eq(cycleMonths(-1), 0, "一次性没有周期")
eq(Number.isNaN(cycleMonths(0)), true, "零天是不认识的周期")

near(monthly(plan(120, 365)), 10, "年付摊到每月")
near(monthly(plan(30, 90)), 10, "季付摊到每月")
eq(monthly(plan(0, 30)), null, "免费的节点不计入")
eq(monthly(plan(120, -1)), null, "一次性不是每月的支出")
eq(monthly(plan(120, 0)), null, "不认识的周期不计入")

// A year is 365.25 days here, so a full yearly term is worth its price.
near(remaining(plan(120, 365), 365.25), 120, "整期剩余等于价格")
near(remaining(plan(120, 365), 36.525), 12, "剩十分之一就值十分之一")
near(remaining(plan(10, 30), 365.25), 120, "预付一年的月付值十二个月")
eq(remaining(plan(120, 365), 0), null, "今天到期，没有剩余")
eq(remaining(plan(120, 365), -3), null, "已过期，没有剩余")
eq(remaining(plan(120, 365), null), null, "没有到期日，无从折算")
eq(remaining(plan(120, 365), undefined), null, "旧 hub 没给天数")
eq(remaining(plan(120, -1), 100), null, "一次性不折算")
eq(remaining(plan(0, 365), 100), null, "免费的不折算")

// Komari's free-form currency label normalises to ISO 4217 where possible.
eq(resolveCurrencyISO("￥"), "CNY", "全角人民币符号")
eq(resolveCurrencyISO("¥"), "CNY", "人民币符号")
eq(resolveCurrencyISO("$"), "USD", "美元符号")
eq(resolveCurrencyISO("HK$"), "HKD", "港币符号")
eq(resolveCurrencyISO("eur"), "EUR", "三字母代码不分大小写")
eq(resolveCurrencyISO("港币"), null, "不认识的货币不猜")
eq(resolveCurrencyISO(""), "USD", "留空按 Komari 默认美元")

const rates = { date: "2026-11-11", live: true, cny: { USD: 7, EUR: 8 } }
eq(convert(10, "USD", rates), { cny: 70, usd: 10 }, "美元原样保留，人民币按汇率")
eq(convert(70, "CNY", rates), { cny: 70, usd: 10 }, "人民币换成美元")
eq(convert(1, "eur", rates), { cny: 8, usd: 8 / 7 }, "其他货币经人民币换算，代码不分大小写")
eq(convert(1, "GBP", rates), null, "不知道汇率的不换算")
eq(convert(1, "CNY", { ...rates, cny: {} }), null, "没有美元汇率时什么都不换算")
const items = [{ currency: "USD", amount: 10 }, { currency: "CNY", amount: 30 }, { currency: "GBP", amount: 2 }, { currency: "GBP", amount: 1 }]
eq(sum(items, rates), { cny: 100, usd: 10 + 30 / 7, count: 2, missing: ["GBP"] }, "合计两种货币，换算不了的列出来")
eq(sum([], rates), { cny: 0, usd: 0, count: 0, missing: [] }, "没有价格就没有合计")

// The same day's rates read back keep the object in hand; a fuller set the
// same day, or a changed value, replaces it.
const day: Rates = { cny: { USD: 7.1, HKD: 0.91 }, date: "2026-12-09", live: true }
eq(sameRates(day, { ...day, cny: { ...day.cny } }), true, "同一天同一组汇率")
eq(sameRates(day, { ...day, cny: { ...day.cny, KRW: 0.005 } }), false, "同一天、币种更全")
eq(sameRates(day, { ...day, cny: { USD: 7.2, HKD: 0.91 } }), false, "同一天、数值不同")
eq(sameRates(day, { ...day, date: "2026-12-10" }), false, "换了一天")
eq(sameRates(day, { ...day, live: false }), false, "实时与内置")

// Sources merged per currency: the newest rate of each, the rest kept.
const ecb: Rates = { cny: { USD: 7.2, EUR: 7.8 }, date: "2026-12-13", live: true }
const mirror: Rates = { cny: { USD: 7.1, EUR: 7.7, TWD: 0.22, VND: 0.00028 }, date: "2026-12-12", live: true }
const merged = mergeRates([mirror, ecb])
eq(merged?.date, "2026-12-13", "日期取最新")
eq(merged?.cny, { USD: 7.2, EUR: 7.8, TWD: 0.22, VND: 0.00028 }, "每个币种取最新，缺的由旧数据补上")
eq(mergeRates([{ ...ecb, cny: { USD: 7.3 } }, ecb])?.cny.USD, 7.3, "同一天以排在前面的来源为准")
eq(mergeRates([]), null, "没有来源")

// Only live rates are stored; the built-in table fills in at use. Stored with
// them, it took their date and beat a source a day behind.
const kept = keepRates(ecb, { ...mirror, cny: { ...mirror.cny, TWD: 0.25 } })
eq(kept.cny.TWD, 0.25, "昨天的实时汇率保留")
eq(kept.cny.USD, 7.2, "今天的答复优先于昨天的")
eq(kept.cny.AED, undefined, "内置表不进存储")
const ecbOnly = keepRates(ecb, null)
eq(withBuiltIn(ecbOnly).cny.TWD, 0.2033, "用的时候由内置表补上")
eq(keepRates({ ...mirror, cny: { ...mirror.cny, TWD: 0.25 } }, ecbOnly).cny.TWD, 0.25, "晚一天的来源补上真实汇率，不被内置值挡住")
eq(withBuiltIn(kept).cny.USD, 7.2, "实时汇率优先于内置表")

if (failed) {
  console.error(`\n${failed} 项不通过`)
  throw new Error("cost 校验未通过")
}
console.log("cost 校验通过")
