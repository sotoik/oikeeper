import { q } from './db.ts'

const pad = (n: number) => String(n).padStart(2, '0')

export function nextMonth(month: string, by = 1) {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(y, m - 1 + by, 1)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`
}

export function today() {
  const d = new Date()
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function dueDate(month: string, day: number) {
  const [y, m] = month.split('-').map(Number)
  const lastDay = new Date(y, m, 0).getDate()
  return `${month}-${pad(Math.min(day, lastDay))}`
}

type Rule = {
  id: number; category_id: number; amount: number; note: string
  day_of_month: number; start_month: string; last_generated_month: string | null
}

/**
 * Turn active recurring items into real entries for every month whose due
 * date has arrived. Each rule remembers the last month it generated, so an
 * entry the user deletes is not created again.
 */
export async function applyRecurring(userId: number) {
  const now = today()
  const currentMonth = now.slice(0, 7)
  const rules = await q<Rule[]>('SELECT * FROM recurring WHERE user_id = ? AND active = 1', [userId])
  for (const rule of rules) {
    let month = rule.last_generated_month ? nextMonth(rule.last_generated_month) : rule.start_month
    if (month < rule.start_month) month = rule.start_month
    let last = rule.last_generated_month
    while (month <= currentMonth) {
      const date = dueDate(month, rule.day_of_month)
      if (date > now) break
      await q(
        `INSERT IGNORE INTO transactions (user_id, category_id, amount, occurred_on, note, recurring_id, recurring_month)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [userId, rule.category_id, rule.amount, date, rule.note, rule.id, month])
      last = month
      month = nextMonth(month)
    }
    if (last !== rule.last_generated_month) {
      await q('UPDATE recurring SET last_generated_month = ? WHERE id = ?', [last, rule.id])
    }
  }
}
