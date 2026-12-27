// Creates a demo account with a year of example data, through the running API.
// Usage: npm run dev (in another terminal), then: npm run seed
const API = process.env.API_URL ?? `http://localhost:${process.env.API_PORT ?? 3001}/api`
const DEMO = { email: 'demo@example.test', password: 'demo-ledger-2026' }

let cookie = ''
async function call(method, url, body) {
  const res = await fetch(API + url, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const set = res.headers.get('set-cookie')
  if (set) cookie = set.split(';')[0]
  const data = res.status === 204 ? null : await res.json()
  if (!res.ok) throw Object.assign(new Error(data?.error ?? res.statusText), { status: res.status })
  return data
}

try {
  await call('POST', '/auth/register', DEMO)
} catch (e) {
  if (e.status !== 409) throw e
  console.log('Demo account already exists; leaving its data alone.')
  process.exit(0)
}

const cats = Object.fromEntries((await call('GET', '/categories')).map((c) => [c.name, c.id]))
const budgets = { Housing: 1200, Groceries: 350, 'Bills & utilities': 180, Transport: 120, 'Eating out': 150, Shopping: 150, Subscriptions: 40, Leisure: 100 }
for (const [name, monthlyBudget] of Object.entries(budgets)) await call('PATCH', `/categories/${cats[name]}`, { monthlyBudget })

const now = new Date()
const pad = (n) => String(n).padStart(2, '0')
const start = new Date(now.getFullYear(), now.getMonth() - 11, 1)
const startMonth = `${start.getFullYear()}-${pad(start.getMonth() + 1)}`

for (const [name, amount, dayOfMonth, note] of [
  ['Salary', 3150, 1, 'Salary'], ['Housing', 1150, 1, 'Rent'],
  ['Bills & utilities', 62, 3, 'Electricity'], ['Subscriptions', 10.99, 5, 'Music streaming'],
  ['Bills & utilities', 35, 12, 'Broadband'], ['Subscriptions', 12.99, 18, 'TV streaming'],
]) await call('POST', '/recurring', { categoryId: cats[name], amount, dayOfMonth, note, startMonth })

// Repeatable pseudo-random numbers so every seed looks the same.
let s = 7
const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647)
const spend = [
  ['Groceries', 5, 38, 82, 'Weekly shop'], ['Transport', 4, 12, 34, 'Train'], ['Eating out', 4, 14, 52, 'Dinner'],
  ['Shopping', 2, 18, 95, ''], ['Leisure', 2, 10, 45, 'Cinema'], ['Health', 1, 8, 30, 'Pharmacy'],
]
for (let i = 0; i < 12; i++) {
  const first = new Date(start.getFullYear(), start.getMonth() + i, 1)
  const month = `${first.getFullYear()}-${pad(first.getMonth() + 1)}`
  const lastDay = i === 11 ? now.getDate() : new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
  for (const [name, times, min, max, note] of spend) {
    for (let n = 0; n < times; n++) {
      const day = 1 + Math.floor(rnd() * lastDay)
      const amount = Math.round((min + rnd() * (max - min)) * 100) / 100
      await call('POST', '/transactions', { categoryId: cats[name], amount, date: `${month}-${pad(day)}`, note })
    }
  }
  if (i % 4 === 2) await call('POST', '/transactions', { categoryId: cats.Freelance, amount: 420, date: `${month}-15`, note: 'Side project' })
}
console.log(`Demo account ready: ${DEMO.email} (password is in scripts/seed-demo.mjs)`)
