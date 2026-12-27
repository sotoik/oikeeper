import { Router } from 'express'
import { z } from 'zod'
import { q } from './db.ts'
import { HttpError } from './errors.ts'
import { applyRecurring, dueDate, nextMonth, today } from './recurring.ts'

export const apiRouter = Router()

const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Month must look like 2026-12.')
const date = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, 'Pick a valid date.')
  .refine((s) => !Number.isNaN(Date.parse(s)), 'Pick a valid date.')
const amount = z.number({ error: 'Enter an amount.' }).positive('The amount must be more than zero.')
  .max(999_999_999, 'That amount is too large.').transform((n) => Math.round(n * 100) / 100)
const note = z.string().trim().max(255, 'Keep the note under 255 characters.').default('')
const id = z.coerce.number().int().positive()
const name = z.string().trim().min(1, 'Give the category a name.').max(60, 'Keep the name under 60 characters.')
const budget = z.number().min(0).max(999_999_999).nullable().transform((n) => (n ? Math.round(n * 100) / 100 : null))

async function ownCategory(userId: number, categoryId: number) {
  const rows = await q<unknown[]>('SELECT id FROM categories WHERE id = ? AND user_id = ?', [categoryId, userId])
  if (!rows.length) throw new HttpError(400, 'Pick one of your categories.')
}

const duplicate = (e: any) => e?.code === 'ER_DUP_ENTRY'

// ---------- Categories ----------

const CATEGORY_COLS = 'id, name, kind, monthly_budget AS monthlyBudget'

apiRouter.get('/categories', async (_req, res) => {
  res.json(await q(`SELECT ${CATEGORY_COLS} FROM categories WHERE user_id = ? ORDER BY kind, name`, [res.locals.userId]))
})

apiRouter.post('/categories', async (req, res) => {
  const body = z.object({ name, kind: z.enum(['income', 'expense']), monthlyBudget: budget.default(null) }).parse(req.body)
  try {
    const r = await q('INSERT INTO categories (user_id, name, kind, monthly_budget) VALUES (?, ?, ?, ?)', [
      res.locals.userId, body.name, body.kind, body.kind === 'expense' ? body.monthlyBudget : null,
    ])
    res.status(201).json((await q(`SELECT ${CATEGORY_COLS} FROM categories WHERE id = ?`, [r.insertId]))[0])
  } catch (e) {
    if (duplicate(e)) throw new HttpError(409, `You already have a category called "${body.name}".`)
    throw e
  }
})

apiRouter.patch('/categories/:id', async (req, res) => {
  const catId = id.parse(req.params.id)
  const body = z.object({ name: name.optional(), monthlyBudget: budget.optional() }).parse(req.body)
  const sets: string[] = []
  const params: unknown[] = []
  if (body.name !== undefined) { sets.push('name = ?'); params.push(body.name) }
  if (body.monthlyBudget !== undefined) { sets.push('monthly_budget = ?'); params.push(body.monthlyBudget) }
  if (sets.length) {
    try {
      await q(`UPDATE categories SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`, [...params, catId, res.locals.userId])
    } catch (e) {
      if (duplicate(e)) throw new HttpError(409, `You already have a category called "${body.name}".`)
      throw e
    }
  }
  const rows = await q<unknown[]>(`SELECT ${CATEGORY_COLS} FROM categories WHERE id = ? AND user_id = ?`, [catId, res.locals.userId])
  if (!rows.length) throw new HttpError(404, 'Category not found.')
  res.json(rows[0])
})

apiRouter.delete('/categories/:id', async (req, res) => {
  const catId = id.parse(req.params.id)
  const [used] = await q<{ n: number }[]>(
    `SELECT (SELECT COUNT(*) FROM transactions WHERE category_id = ? AND user_id = ?)
          + (SELECT COUNT(*) FROM recurring WHERE category_id = ? AND user_id = ?) AS n`,
    [catId, res.locals.userId, catId, res.locals.userId])
  if (used.n > 0) throw new HttpError(409, 'This category still has entries or recurring items. Move or delete those first.')
  await q('DELETE FROM categories WHERE id = ? AND user_id = ?', [catId, res.locals.userId])
  res.status(204).end()
})

// ---------- Transactions ----------

const TX_SELECT = `SELECT t.id, t.category_id AS categoryId, c.name AS categoryName, c.kind, t.amount,
    t.occurred_on AS date, t.note, t.recurring_month IS NOT NULL AS recurring
  FROM transactions t JOIN categories c ON c.id = t.category_id`

const txBody = z.object({ categoryId: id, amount, date, note })

const txById = async (txId: number, userId: number) => {
  const rows = await q<any[]>(`${TX_SELECT} WHERE t.id = ? AND t.user_id = ?`, [txId, userId])
  if (!rows.length) throw new HttpError(404, 'Entry not found.')
  return { ...rows[0], recurring: !!rows[0].recurring }
}

apiRouter.get('/transactions', async (req, res) => {
  const m = month.parse(req.query.month)
  await applyRecurring(res.locals.userId)
  const rows = await q<any[]>(
    `${TX_SELECT} WHERE t.user_id = ? AND t.occurred_on >= ? AND t.occurred_on < ? ORDER BY t.occurred_on DESC, t.id DESC`,
    [res.locals.userId, `${m}-01`, `${nextMonth(m)}-01`])
  res.json(rows.map((r) => ({ ...r, recurring: !!r.recurring })))
})

apiRouter.post('/transactions', async (req, res) => {
  const body = txBody.parse(req.body)
  await ownCategory(res.locals.userId, body.categoryId)
  const r = await q('INSERT INTO transactions (user_id, category_id, amount, occurred_on, note) VALUES (?, ?, ?, ?, ?)', [
    res.locals.userId, body.categoryId, body.amount, body.date, body.note,
  ])
  res.status(201).json(await txById(r.insertId, res.locals.userId))
})

apiRouter.patch('/transactions/:id', async (req, res) => {
  const txId = id.parse(req.params.id)
  const body = txBody.parse(req.body)
  await ownCategory(res.locals.userId, body.categoryId)
  await q('UPDATE transactions SET category_id = ?, amount = ?, occurred_on = ?, note = ? WHERE id = ? AND user_id = ?', [
    body.categoryId, body.amount, body.date, body.note, txId, res.locals.userId,
  ])
  res.json(await txById(txId, res.locals.userId))
})

apiRouter.delete('/transactions/:id', async (req, res) => {
  await q('DELETE FROM transactions WHERE id = ? AND user_id = ?', [id.parse(req.params.id), res.locals.userId])
  res.status(204).end()
})

// ---------- Recurring items ----------

const REC_SELECT = `SELECT r.id, r.category_id AS categoryId, c.name AS categoryName, c.kind, r.amount, r.note,
    r.day_of_month AS dayOfMonth, r.start_month AS startMonth, r.active
  FROM recurring r JOIN categories c ON c.id = r.category_id`

const recBody = z.object({
  categoryId: id, amount, note,
  dayOfMonth: z.number().int().min(1, 'Day must be between 1 and 31.').max(31, 'Day must be between 1 and 31.'),
  startMonth: month,
})

const recById = async (recId: number, userId: number) => {
  const rows = await q<any[]>(`${REC_SELECT} WHERE r.id = ? AND r.user_id = ?`, [recId, userId])
  if (!rows.length) throw new HttpError(404, 'Recurring item not found.')
  return { ...rows[0], active: !!rows[0].active }
}

apiRouter.get('/recurring', async (_req, res) => {
  const rows = await q<any[]>(`${REC_SELECT} WHERE r.user_id = ? ORDER BY c.kind, r.day_of_month, r.id`, [res.locals.userId])
  res.json(rows.map((r) => ({ ...r, active: !!r.active })))
})

apiRouter.post('/recurring', async (req, res) => {
  const body = recBody.parse(req.body)
  await ownCategory(res.locals.userId, body.categoryId)
  const r = await q(
    'INSERT INTO recurring (user_id, category_id, amount, note, day_of_month, start_month) VALUES (?, ?, ?, ?, ?, ?)',
    [res.locals.userId, body.categoryId, body.amount, body.note, body.dayOfMonth, body.startMonth])
  await applyRecurring(res.locals.userId)
  res.status(201).json(await recById(r.insertId, res.locals.userId))
})

apiRouter.patch('/recurring/:id', async (req, res) => {
  const recId = id.parse(req.params.id)
  const body = z.object({ active: z.boolean() }).parse(req.body)
  const current = await recById(recId, res.locals.userId)
  if (body.active && !current.active) {
    // Resuming skips the paused months instead of back-filling them.
    await q(
      `UPDATE recurring SET active = 1,
         last_generated_month = GREATEST(COALESCE(last_generated_month, ''), ?) WHERE id = ? AND user_id = ?`,
      [nextMonth(today().slice(0, 7), -1), recId, res.locals.userId])
  } else {
    await q('UPDATE recurring SET active = ? WHERE id = ? AND user_id = ?', [body.active ? 1 : 0, recId, res.locals.userId])
  }
  await applyRecurring(res.locals.userId)
  res.json(await recById(recId, res.locals.userId))
})

apiRouter.delete('/recurring/:id', async (req, res) => {
  await q('DELETE FROM recurring WHERE id = ? AND user_id = ?', [id.parse(req.params.id), res.locals.userId])
  res.status(204).end()
})

// ---------- Summary for trends ----------

apiRouter.get('/summary', async (req, res) => {
  const range = z.object({ from: month, to: month }).parse(req.query)
  await applyRecurring(res.locals.userId)
  res.json(await q(
    `SELECT DATE_FORMAT(t.occurred_on, '%Y-%m') AS month, t.category_id AS categoryId, SUM(t.amount) AS total
     FROM transactions t
     WHERE t.user_id = ? AND t.occurred_on >= ? AND t.occurred_on < ?
     GROUP BY month, t.category_id`,
    [res.locals.userId, `${range.from}-01`, `${nextMonth(range.to)}-01`]))
})

// ---------- Projection for a future month ----------
// Income: entries already recorded for that month plus recurring income still to post.
// Spending per category: recurring costs plus day-to-day spending, estimated as the average of
// non-recurring spending over the last three complete months (or what is already recorded, if higher).

apiRouter.get('/projection', async (req, res) => {
  const m = month.parse(req.query.month)
  const userId = res.locals.userId
  await applyRecurring(userId)
  const current = today().slice(0, 7)
  const cents = (n: number) => Math.round(n * 100)

  const scheduled = await q<any[]>(
    `SELECT r.id, r.category_id AS categoryId, c.name AS categoryName, c.kind, r.amount, r.note, r.day_of_month AS dayOfMonth
     FROM recurring r JOIN categories c ON c.id = r.category_id
     WHERE r.user_id = ? AND r.active = 1 AND r.start_month <= ?
       AND (r.last_generated_month IS NULL OR r.last_generated_month < ?)
     ORDER BY r.day_of_month, r.id`, [userId, m, m])

  const window = [`${nextMonth(current, -3)}-01`, `${current}-01`]
  const [{ n: basisMonths }] = await q<{ n: number }[]>(
    `SELECT COUNT(DISTINCT DATE_FORMAT(occurred_on, '%Y-%m')) AS n FROM transactions
     WHERE user_id = ? AND occurred_on >= ? AND occurred_on < ?`, [userId, ...window])
  const history = basisMonths ? await q<{ categoryId: number; total: number }[]>(
    `SELECT t.category_id AS categoryId, SUM(t.amount) AS total
     FROM transactions t JOIN categories c ON c.id = t.category_id
     WHERE t.user_id = ? AND c.kind = 'expense' AND t.recurring_month IS NULL AND t.occurred_on >= ? AND t.occurred_on < ?
     GROUP BY t.category_id`, [userId, ...window]) : []

  const actual = await q<{ categoryId: number; kind: string; oneOff: number; recurring: number }[]>(
    `SELECT t.category_id AS categoryId, c.kind,
       SUM(CASE WHEN t.recurring_month IS NULL THEN t.amount ELSE 0 END) AS oneOff,
       SUM(CASE WHEN t.recurring_month IS NULL THEN 0 ELSE t.amount END) AS recurring
     FROM transactions t JOIN categories c ON c.id = t.category_id
     WHERE t.user_id = ? AND t.occurred_on >= ? AND t.occurred_on < ?
     GROUP BY t.category_id, c.kind`, [userId, `${m}-01`, `${nextMonth(m)}-01`])

  // Everything below is in pennies.
  const spend = new Map<number, { fixed: number; oneOff: number; average: number }>()
  const slot = (id: number) => spend.get(id) ?? spend.set(id, { fixed: 0, oneOff: 0, average: 0 }).get(id)!
  let earned = 0
  for (const a of actual) {
    if (a.kind === 'income') earned += cents(a.oneOff) + cents(a.recurring)
    else { slot(a.categoryId).fixed += cents(a.recurring); slot(a.categoryId).oneOff += cents(a.oneOff) }
  }
  for (const s of scheduled) {
    if (s.kind === 'income') earned += cents(s.amount)
    else slot(s.categoryId).fixed += cents(s.amount)
  }
  for (const h of history) slot(h.categoryId).average = Math.round(cents(h.total) / basisMonths)

  const categories = [...spend].map(([categoryId, v]) => ({
    categoryId,
    projected: (v.fixed + Math.max(v.average, v.oneOff)) / 100,
    estimate: Math.max(v.average - v.oneOff, 0) / 100, // day-to-day spending still expected
  }))
  const spent = categories.reduce((total, c) => total + cents(c.projected), 0)

  res.json({
    month: m,
    basisMonths,
    scheduled: scheduled.map((s) => ({ ...s, date: dueDate(m, s.dayOfMonth) })),
    categories,
    totals: { earned: earned / 100, spent: spent / 100, left: (earned - spent) / 100 },
  })
})
