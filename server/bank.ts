// Bank connection: link an account through Enable Banking, fetch its transactions and turn them into entries.
import { Router } from 'express'
import { createHash, randomBytes } from 'node:crypto'
import { z } from 'zod'
import { q } from './db.ts'
import { HttpError } from './errors.ts'
import { today } from './recurring.ts'
import { foldSwaps, parseSwaps, payeeKey } from './payee.ts'
import type { LetterSwaps } from './payee.ts'
import {
  BankError, bankConfigured, closeSession, createSession, fetchTransactions, listBanks, startAuth,
} from './enableBanking.ts'
import type { BankTransaction } from './enableBanking.ts'

export const bankRouter = Router()

const id = z.coerce.number().int().positive()
const MAX_HISTORY_DAYS = 730
const MATCH_DAYS = 10 // a bank payment this close to a recurring entry of the same amount is the same payment

export function bankMessage(e: BankError) {
  if (e.status === 401 || e.status === 403) return 'The bank connection was refused. Check the application ID and key file on the server.'
  if (/EXPIRED|REVOKED|CLOSED/i.test(e.code + e.message)) return 'Access to the bank has expired. Connect the bank again to renew it.'
  if (e.status === 429) return 'The bank limits how often accounts can be read. Try again later.'
  return 'The bank service did not answer as expected. Try again in a few minutes.'
}

const daysAgo = (n: number) => {
  const d = new Date(`${today()}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() - n)
  return d.toISOString().slice(0, 10)
}
const sqlDateTime = (d: Date) => d.toISOString().slice(0, 19).replace('T', ' ')

// Bank transactions still waiting for a category, from accounts that are switched on.
const WAITING = `JOIN bank_accounts a ON a.id = b.account_id AND a.enabled = 1 WHERE b.user_id = ? AND b.status = 'new'`

// ---------- Matching settings (per account, because they depend on the bank) ----------

const prefixList = (text: string) => text.split(',').map((p) => p.trim().toUpperCase()).filter(Boolean)

async function loadSettings(userId: number) {
  const [row] = await q<any[]>('SELECT letter_swaps AS letterSwaps, one_off_prefixes AS oneOffPrefixes FROM bank_settings WHERE user_id = ?', [userId])
  const letterSwaps: string = row?.letterSwaps ?? ''
  return { letterSwaps, swaps: parseSwaps(letterSwaps) as LetterSwaps, oneOffPrefixes: prefixList(row?.oneOffPrefixes ?? '') }
}

bankRouter.put('/settings', async (req, res) => {
  const userId = res.locals.userId
  const body = z.object({
    letterSwaps: z.string().trim().max(500, 'Keep the letter swaps under 500 characters.'),
    oneOffPrefixes: z.array(z.string().trim().min(1).max(40)).max(30, 'Keep it to 30 prefixes.'),
  }).parse(req.body)
  let swaps: LetterSwaps
  try { swaps = parseSwaps(body.letterSwaps) } catch (e: any) { throw new HttpError(400, e.message) }
  const before = (await loadSettings(userId)).swaps
  await q(
    `INSERT INTO bank_settings (user_id, letter_swaps, one_off_prefixes) VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE letter_swaps = VALUES(letter_swaps), one_off_prefixes = VALUES(one_off_prefixes)`,
    [userId, body.letterSwaps, prefixList(body.oneOffPrefixes.join(',')).join(', ')])

  // New swaps change which descriptions count as the same payee: re-key what is stored.
  if (JSON.stringify(before) !== JSON.stringify(swaps)) {
    const rows = await q<{ id: number; label: string; payee: string }[]>('SELECT id, label, payee FROM bank_transactions WHERE user_id = ?', [userId])
    for (const r of rows) {
      const key = payeeKey(r.label, swaps)
      if (key !== r.payee) await q('UPDATE bank_transactions SET payee = ? WHERE id = ?', [key, r.id])
    }
    const rules = await q<{ id: number; label: string }[]>('SELECT id, label FROM bank_rules WHERE user_id = ?', [userId])
    for (const r of rules) {
      const key = foldSwaps(r.label, swaps).toUpperCase()
      if (key === r.label) continue
      const moved = await q('UPDATE IGNORE bank_rules SET label = ? WHERE id = ?', [key, r.id])
      if (!moved.affectedRows) await q('DELETE FROM bank_rules WHERE id = ?', [r.id]) // that payee already has a rule
    }
  }
  res.status(204).end()
})

// ---------- Status ----------

bankRouter.get('/', async (_req, res) => {
  const userId = res.locals.userId
  const connections = await q<any[]>(
    `SELECT id, bank_name AS bankName, bank_country AS bankCountry, valid_until AS validUntil, valid_until < UTC_TIMESTAMP() AS expired
     FROM bank_connections WHERE user_id = ? ORDER BY id`, [userId])
  const accounts = await q<any[]>(
    `SELECT id, connection_id AS connectionId, name, tail, currency, account_type AS accountType, enabled, last_synced_at AS lastSyncedAt
     FROM bank_accounts WHERE user_id = ? AND connection_id IS NOT NULL ORDER BY id`, [userId])
  const [{ n }] = await q<{ n: number }[]>(`SELECT COUNT(*) AS n FROM bank_transactions b ${WAITING}`, [userId])
  const settings = await loadSettings(userId)
  res.json({
    configured: bankConfigured(),
    settings: { letterSwaps: settings.letterSwaps, oneOffPrefixes: settings.oneOffPrefixes },
    connections: connections.map((c) => ({ ...c, expired: Boolean(c.expired), accounts: accounts.filter((a) => a.connectionId === c.id).map((a) => ({ ...a, enabled: Boolean(a.enabled) })) })),
    toReview: n,
  })
})

bankRouter.get('/banks', async (req, res) => {
  const country = z.string().regex(/^[A-Za-z]{2}$/, 'Pick a country.').parse(req.query.country).toUpperCase()
  const banks = await listBanks(country)
  res.json(banks.map((b) => ({ name: b.name, country: b.country, logo: b.logo ?? null })))
})

// ---------- Connecting ----------

bankRouter.post('/connect', async (req, res) => {
  const body = z.object({ name: z.string().min(1).max(120), country: z.string().regex(/^[A-Z]{2}$/) }).parse(req.body)
  const userId = res.locals.userId
  const bank = (await listBanks(body.country)).find((b) => b.name === body.name)
  if (!bank) throw new HttpError(400, 'Pick a bank from the list.')

  const state = randomBytes(24).toString('hex')
  await q('DELETE FROM bank_auth_states WHERE user_id = ? OR created_at < NOW() - INTERVAL 1 DAY', [userId])
  await q('INSERT INTO bank_auth_states (state, user_id, bank_name, bank_country) VALUES (?, ?, ?, ?)', [state, userId, bank.name, bank.country])

  // Ask for the longest access the bank allows (at most 180 days), less a minute of slack.
  const seconds = Math.min(bank.maximum_consent_validity ?? 90 * 86400, 180 * 86400) - 60
  const { url } = await startAuth({ name: bank.name, country: bank.country }, state, new Date(Date.now() + seconds * 1000))
  res.json({ url })
})

bankRouter.post('/callback', async (req, res) => {
  const body = z.object({ code: z.string().min(1).max(2000), state: z.string().regex(/^[0-9a-f]{48}$/) }).parse(req.body)
  const userId = res.locals.userId
  const [pending] = await q<any[]>(
    `SELECT bank_name AS bankName, bank_country AS bankCountry FROM bank_auth_states
     WHERE state = ? AND user_id = ? AND created_at > NOW() - INTERVAL 30 MINUTE`, [body.state, userId])
  if (!pending) throw new HttpError(400, 'This bank approval has expired or was started in another session. Start the connection again.')
  await q('DELETE FROM bank_auth_states WHERE state = ?', [body.state])

  const session = await createSession(body.code)
  if (!session.accounts?.length) {
    throw new HttpError(400, 'The bank approved access but shared no accounts. Start again and select at least one account.')
  }
  const validUntil = session.access?.valid_until ? new Date(session.access.valid_until) : new Date(Date.now() + 90 * 86400_000)
  const r = await q('INSERT INTO bank_connections (user_id, session_id, bank_name, bank_country, valid_until) VALUES (?, ?, ?, ?, ?)',
    [userId, session.session_id, pending.bankName, pending.bankCountry, sqlDateTime(validUntil)])

  for (const a of session.accounts) {
    const iban = a.account_id?.iban ?? ''
    // The same account keeps its identity across reconnections, so its history is not imported twice.
    const identity = (a.identification_hash ?? iban) || a.uid
    await q(
      `INSERT INTO bank_accounts (connection_id, user_id, uid, identity, name, tail, currency, account_type) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE connection_id = VALUES(connection_id), uid = VALUES(uid), name = VALUES(name),
         currency = VALUES(currency), account_type = VALUES(account_type)`,
      [r.insertId, userId, a.uid, identity.slice(0, 80), (a.name ?? a.product ?? '').slice(0, 120), iban.slice(-4), a.currency ?? '',
        (a.cash_account_type ?? '').slice(0, 8)])
  }
  // Older connections to accounts that have all moved to this one are no longer needed.
  await q(
    `DELETE c FROM bank_connections c WHERE c.user_id = ? AND c.id <> ?
     AND NOT EXISTS (SELECT 1 FROM bank_accounts a WHERE a.connection_id = c.id)`, [userId, r.insertId])
  res.status(201).json({ ok: true })
})

// Switch an account off when its payments also show up in another one (a debit card and its current account).
bankRouter.patch('/accounts/:id', async (req, res) => {
  const body = z.object({ enabled: z.boolean() }).parse(req.body)
  await q('UPDATE bank_accounts SET enabled = ? WHERE id = ? AND user_id = ?', [body.enabled ? 1 : 0, id.parse(req.params.id), res.locals.userId])
  res.status(204).end()
})

bankRouter.delete('/connections/:id', async (req, res) => {
  const [c] = await q<any[]>('SELECT id, session_id AS sessionId FROM bank_connections WHERE id = ? AND user_id = ?',
    [id.parse(req.params.id), res.locals.userId])
  if (c) {
    await closeSession(c.sessionId).catch((e) => console.error('Could not close the bank session', e?.message))
    await q('DELETE FROM bank_connections WHERE id = ?', [c.id])
  }
  res.status(204).end()
})

// ---------- Fetching ----------

const clean = (s: string) => s.replace(/\s+/g, ' ').trim()

function describe(t: BankTransaction, kind: 'income' | 'expense') {
  // The other side of the payment: who was paid, or who paid in. Some banks leave it out and only send free text.
  const [party, self] = kind === 'expense' ? [t.creditor?.name, t.debtor?.name] : [t.debtor?.name, t.creditor?.name]
  const text = (t.remittance_information ?? []).filter(Boolean).join(' ')
  return clean(party || text || t.note || self || (kind === 'expense' ? 'Card or account payment' : 'Money received')).slice(0, 255)
}

/** Stable identity for a bank transaction. Banks do not all send an id, so fall back to its contents. */
function externalKey(t: BankTransaction, date: string, seen: Map<string, number>) {
  const ref = t.entry_reference || t.transaction_id
  const base = ref
    ? `ref:${ref}`
    : `row:${date}|${t.transaction_amount.amount}|${t.credit_debit_indicator}|${describe(t, 'expense')}|${(t.remittance_information ?? []).join(' ')}`
  // Two identical rows on one day (two coffees) are different payments: number them.
  const n = seen.get(base) ?? 0
  seen.set(base, n + 1)
  return createHash('sha256').update(n ? `${base}#${n}` : base).digest('hex')
}

async function createEntry(userId: number, row: { id: number; amount: number; bookedOn: string; label: string }, categoryId: number) {
  const r = await q('INSERT INTO transactions (user_id, category_id, amount, occurred_on, note) VALUES (?, ?, ?, ?, ?)',
    [userId, categoryId, row.amount, row.bookedOn, row.label])
  await q(`UPDATE bank_transactions SET status = 'imported', transaction_id = ? WHERE id = ?`, [r.insertId, row.id])
}

const day = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, 'Pick a valid date.')

// Fetches from the start of the current month unless an earlier date is asked for.
// Anything seen on an earlier fetch is skipped, so overlapping ranges are safe.
/**
 * The bank payment is the real version of a recurring item's entry for that month (rent, salary, a phone bill).
 * The entry takes the bank's amount and date; a second payment in the same month (a bill paid in two parts) adds to it.
 * Returns false when the recurring item no longer exists.
 */
async function mergeIntoRecurring(userId: number, row: { id: number; amount: number; bookedOn: string }, recurringId: number) {
  const [rec] = await q<any[]>('SELECT id, category_id AS categoryId, note FROM recurring WHERE id = ? AND user_id = ?', [recurringId, userId])
  if (!rec) return false
  const month = String(row.bookedOn).slice(0, 7)
  const [entry] = await q<{ id: number }[]>('SELECT id FROM transactions WHERE recurring_id = ? AND recurring_month = ?', [rec.id, month])
  let entryId = entry?.id
  if (!entryId) {
    // Not posted yet this month (its day has not come): the bank payment becomes the month's entry.
    const r = await q(
      `INSERT INTO transactions (user_id, category_id, amount, occurred_on, note, recurring_id, recurring_month) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [userId, rec.categoryId, row.amount, row.bookedOn, rec.note, rec.id, month])
    entryId = r.insertId
  } else {
    const [{ n }] = await q<{ n: number }[]>('SELECT COUNT(*) AS n FROM bank_transactions WHERE transaction_id = ?', [entryId])
    if (n) await q('UPDATE transactions SET amount = amount + ? WHERE id = ?', [row.amount, entryId])
    else await q('UPDATE transactions SET amount = ?, occurred_on = ? WHERE id = ?', [row.amount, row.bookedOn, entryId])
  }
  await q(`UPDATE bank_transactions SET status = 'matched', transaction_id = ? WHERE id = ?`, [entryId, row.id])
  return true
}

bankRouter.post('/sync', async (req, res) => {
  const userId = res.locals.userId
  const body = z.object({ from: day.optional() }).parse(req.body ?? {})
  const from = body.from ?? `${today().slice(0, 7)}-01`
  if (from > today()) throw new HttpError(400, 'Pick a date that is not in the future.')
  if (from < daysAgo(MAX_HISTORY_DAYS)) throw new HttpError(400, 'Pick a date within the last two years.')
  const accounts = await q<any[]>(
    `SELECT a.id, a.uid, a.last_synced_at AS lastSyncedAt FROM bank_accounts a
     JOIN bank_connections c ON c.id = a.connection_id
     WHERE a.user_id = ? AND a.enabled = 1 AND c.valid_until > UTC_TIMESTAMP()`, [userId])
  if (!accounts.length) throw new HttpError(400, 'No bank account is switched on, or access has expired.')

  const rules = await q<{ kind: string; payee: string; categoryId: number; recurringId: number | null }[]>(
    'SELECT kind, label AS payee, category_id AS categoryId, recurring_id AS recurringId FROM bank_rules WHERE user_id = ?', [userId])
  const { swaps } = await loadSettings(userId)
  const result = { from, fetched: 0, added: 0, matched: 0, toReview: 0, pending: 0 }

  for (const account of accounts) {
    const rows = await fetchTransactions(account.uid, from)
    const seen = new Map<string, number>()
    // Oldest first, so numbering of identical rows stays the same from one fetch to the next.
    rows.sort((a, b) => String(a.booking_date ?? '').localeCompare(String(b.booking_date ?? '')))

    for (const t of rows) {
      // Pending card payments can still change or disappear; they are picked up once booked.
      if (t.status && t.status !== 'BOOK') { result.pending++; continue }
      const date = (t.booking_date || t.value_date || t.transaction_date || '').slice(0, 10)
      const amount = Math.round(Math.abs(Number(t.transaction_amount?.amount)) * 100) / 100
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !(amount > 0)) continue
      const kind = t.credit_debit_indicator === 'CRDT' ? 'income' : 'expense'
      const label = describe(t, kind)
      result.fetched++

      const inserted = await q(
        `INSERT IGNORE INTO bank_transactions (user_id, account_id, external_key, kind, amount, currency, booked_on, label, payee)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [userId, account.id, externalKey(t, date, seen), kind, amount, t.transaction_amount.currency ?? '', date, label, payeeKey(label, swaps)])
      if (!inserted.affectedRows) continue // seen on an earlier fetch
      const row = { id: inserted.insertId, amount, bookedOn: date, label }

      // Already in the books as a recurring entry (rent, salary)? Link it; do not count it twice.
      const [twin] = await q<{ id: number }[]>(
        `SELECT t.id FROM transactions t JOIN categories c ON c.id = t.category_id
         WHERE t.user_id = ? AND t.recurring_month IS NOT NULL AND c.kind = ? AND t.amount = ?
           AND ABS(DATEDIFF(t.occurred_on, ?)) <= ?
           AND NOT EXISTS (SELECT 1 FROM bank_transactions b WHERE b.transaction_id = t.id)
         ORDER BY ABS(DATEDIFF(t.occurred_on, ?)) LIMIT 1`, [userId, kind, amount, date, MATCH_DAYS, date])
      if (twin) {
        await q(`UPDATE bank_transactions SET status = 'matched', transaction_id = ? WHERE id = ?`, [twin.id, row.id])
        result.matched++
        continue
      }
      const rule = rules.find((r) => r.kind === kind && r.payee === payeeKey(label, swaps))
      if (rule?.recurringId && await mergeIntoRecurring(userId, row, rule.recurringId)) result.matched++
      else if (rule) { await createEntry(userId, row, rule.categoryId); result.added++ } else result.toReview++
    }
    await q('UPDATE bank_accounts SET last_synced_at = UTC_TIMESTAMP() WHERE id = ?', [account.id])
  }
  res.json(result)
})

// ---------- Review: one row per payee ----------

const group = z.object({ payee: z.string().min(1).max(255), kind: z.enum(['income', 'expense']) })

bankRouter.get('/review', async (_req, res) => {
  const rows = await q<any[]>(
    `SELECT b.id, b.kind, b.amount, b.currency, b.booked_on AS date, b.label, b.payee FROM bank_transactions b
     ${WAITING} ORDER BY b.booked_on DESC, b.id DESC LIMIT 5000`, [res.locals.userId])
  const groups = new Map<string, any>()
  for (const r of rows) {
    const key = `${r.kind}|${r.payee}`
    const g = groups.get(key) ?? groups.set(key, { payee: r.payee, kind: r.kind, label: r.label, currency: r.currency, cents: 0, items: [] }).get(key)
    g.cents += Math.round(r.amount * 100)
    g.items.push({ id: r.id, amount: r.amount, date: r.date, label: r.label })
  }
  res.json([...groups.values()]
    .map(({ cents, ...g }) => ({ ...g, total: cents / 100, count: g.items.length }))
    .sort((a, b) => b.count - a.count || b.total - a.total))
})

const waitingFor = (userId: number, g: z.infer<typeof group>) => q<any[]>(
  `SELECT b.id, b.amount, b.booked_on AS bookedOn, b.label FROM bank_transactions b ${WAITING} AND b.kind = ? AND b.payee = ?
   ORDER BY b.booked_on, b.id`,
  [userId, g.kind, g.payee])

// File every waiting payment from this payee: in a category, or merged into a recurring item's entries.
// With remember, later fetches do the same without asking.
bankRouter.post('/review', async (req, res) => {
  const userId = res.locals.userId
  const body = group.extend({ categoryId: id.optional(), recurringId: id.optional(), remember: z.boolean().default(false) }).parse(req.body)
  let categoryId = body.categoryId
  if (body.recurringId) {
    const [rec] = await q<any[]>(
      `SELECT r.category_id AS categoryId FROM recurring r JOIN categories c ON c.id = r.category_id
       WHERE r.id = ? AND r.user_id = ? AND c.kind = ?`, [body.recurringId, userId, body.kind])
    if (!rec) throw new HttpError(400, 'Pick one of your recurring items of the same type.')
    categoryId = rec.categoryId
  } else {
    if (!categoryId) throw new HttpError(400, 'Pick a category or a recurring item.')
    const [category] = await q<any[]>('SELECT id FROM categories WHERE id = ? AND user_id = ? AND kind = ?', [categoryId, userId, body.kind])
    if (!category) throw new HttpError(400, body.kind === 'income' ? 'Pick one of your income categories.' : 'Pick one of your spending categories.')
  }
  const rows = await waitingFor(userId, body)
  for (const row of rows) {
    if (body.recurringId) await mergeIntoRecurring(userId, row, body.recurringId)
    else await createEntry(userId, row, categoryId!)
  }
  if (body.remember) {
    await q(
      `INSERT INTO bank_rules (user_id, kind, label, category_id, recurring_id) VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE category_id = VALUES(category_id), recurring_id = VALUES(recurring_id)`,
      [userId, body.kind, body.payee, categoryId, body.recurringId ?? null])
  }
  res.json({ added: rows.length })
})

bankRouter.post('/review/ignore', async (req, res) => {
  const body = group.parse(req.body)
  const rows = await waitingFor(res.locals.userId, body)
  if (rows.length) await q(`UPDATE bank_transactions SET status = 'ignored' WHERE id IN (?)`, [rows.map((r) => r.id)])
  res.json({ ignored: rows.length })
})
