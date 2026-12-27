const pad = (n: number) => String(n).padStart(2, '0')

export const monthKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`
export const todayStr = () => { const d = new Date(); return `${monthKey(d)}-${pad(d.getDate())}` }

const toDate = (month: string) => { const [y, m] = month.split('-').map(Number); return new Date(y, m - 1, 1) }

export function shiftMonth(month: string, by: number) {
  const d = toDate(month)
  d.setMonth(d.getMonth() + by)
  return monthKey(d)
}

export const monthLabel = (month: string) => toDate(month).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
export const monthShort = (month: string) => toDate(month).toLocaleDateString(undefined, { month: 'short' })

export function dayLabel(date: string) {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
}

export function money(n: number, currency: string, compact = false) {
  return new Intl.NumberFormat(undefined, {
    style: 'currency', currency,
    ...(compact ? { notation: 'compact', maximumFractionDigits: 1 } : {}),
  }).format(n)
}

/** Add amounts in pennies so 0.1 + 0.2 stays 0.3. */
export const sum = (values: number[]) => values.reduce((total, v) => total + Math.round(v * 100), 0) / 100

export function ordinal(n: number) {
  const s = ['th', 'st', 'nd', 'rd'], v = n % 100
  return n + (s[(v - 20) % 10] || s[v] || s[0])
}

export function currencySymbol(currency: string) {
  return new Intl.NumberFormat(undefined, { style: 'currency', currency, currencyDisplay: 'narrowSymbol' })
    .formatToParts(0).find((p) => p.type === 'currency')?.value ?? currency
}

export function longDayLabel(date: string) {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' })
}
