import { Router } from 'express'
import type { Request, Response, NextFunction } from 'express'
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { z } from 'zod'
import { pool, q } from './db.ts'
import { HttpError } from './errors.ts'

const scryptAsync = promisify(scrypt) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>
// Cookies are shared by every port on a host, so two copies of the app on one machine need different names.
const COOKIE = process.env.COOKIE_NAME ?? 'sid'
const SESSION_DAYS = 30
export const CURRENCIES = ['GBP', 'EUR', 'USD', 'CHF', 'AUD', 'CAD']

const DEFAULT_CATEGORIES: [string, 'income' | 'expense'][] = [
  ['Salary', 'income'], ['Freelance', 'income'], ['Other income', 'income'],
  ['Housing', 'expense'], ['Groceries', 'expense'], ['Bills & utilities', 'expense'],
  ['Transport', 'expense'], ['Eating out', 'expense'], ['Shopping', 'expense'],
  ['Health', 'expense'], ['Subscriptions', 'expense'], ['Leisure', 'expense'], ['Other', 'expense'],
]

async function hashPassword(password: string) {
  const salt = randomBytes(16)
  const key = await scryptAsync(password, salt, 64)
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`
}

async function verifyPassword(password: string, stored: string) {
  const [, salt, hash] = stored.split('$')
  if (!salt || !hash) return false
  const key = await scryptAsync(password, Buffer.from(salt, 'hex'), 64)
  const expected = Buffer.from(hash, 'hex')
  return key.length === expected.length && timingSafeEqual(key, expected)
}

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')

function readCookie(req: Request, name: string) {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=')
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim()
  }
  return null
}

function setCookie(res: Response, value: string, maxAgeSeconds: number) {
  // Secure cookies need https. On by default in production; COOKIE_SECURE=false is for plain-http local runs.
  const secureOn = process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === 'true' : process.env.NODE_ENV === 'production'
  const secure = secureOn ? '; Secure' : ''
  res.setHeader('Set-Cookie', `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure}`)
}

async function startSession(res: Response, userId: number) {
  const token = randomBytes(32).toString('base64url')
  await q('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, NOW() + INTERVAL ? DAY)', [
    sha256(token), userId, SESSION_DAYS,
  ])
  setCookie(res, token, SESSION_DAYS * 86400)
}

async function sessionUser(req: Request): Promise<number | null> {
  const token = readCookie(req, COOKIE)
  if (!token) return null
  const rows = await q<{ user_id: number }[]>(
    'SELECT user_id FROM sessions WHERE token_hash = ? AND expires_at > NOW()', [sha256(token)])
  return rows[0]?.user_id ?? null
}

/** Reject state-changing requests that come from another site. */
export function sameOrigin(req: Request, _res: Response, next: NextFunction) {
  if (req.method === 'GET' || req.method === 'HEAD') return next()
  // Browsers say where a request came from; this survives a dev or reverse proxy rewriting Host.
  const site = req.headers['sec-fetch-site']
  if (site) return site === 'same-origin' ? next() : next(new HttpError(403, 'Cross-site request blocked.'))
  const origin = req.headers.origin
  if (origin) {
    let host = ''
    try { host = new URL(origin).host } catch { /* malformed origin */ }
    if (host !== req.headers.host) return next(new HttpError(403, 'Cross-site request blocked.'))
  }
  next()
}

export async function requireUser(req: Request, res: Response, next: NextFunction) {
  const userId = await sessionUser(req)
  if (!userId) return next(new HttpError(401, 'Sign in to continue.'))
  res.locals.userId = userId
  next()
}

// Small in-memory limiter for sign-in and sign-up attempts.
const attempts = new Map<string, { count: number; resetAt: number }>()
function rateLimit(req: Request, _res: Response, next: NextFunction) {
  const key = req.ip ?? 'unknown'
  const now = Date.now()
  const entry = attempts.get(key)
  if (!entry || entry.resetAt < now) attempts.set(key, { count: 1, resetAt: now + 15 * 60_000 })
  else if (++entry.count > 20) return next(new HttpError(429, 'Too many attempts. Wait a few minutes and try again.'))
  next()
}

const credentials = z.object({
  email: z.string().trim().toLowerCase().max(254).regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Enter a valid email address.'),
  password: z.string().min(8, 'Use at least 8 characters for the password.').max(200),
})

const userRow = (id: number) =>
  q<{ id: number; email: string; currency: string }[]>('SELECT id, email, currency FROM users WHERE id = ?', [id])
    .then((rows) => rows[0])

export const authRouter = Router()

authRouter.post('/register', rateLimit, async (req, res) => {
  const { email, password } = credentials.parse(req.body)
  const existing = await q<unknown[]>('SELECT id FROM users WHERE email = ?', [email])
  if (existing.length) throw new HttpError(409, 'An account with this email already exists. Sign in instead.')
  const conn = await pool.getConnection()
  let userId: number
  try {
    await conn.beginTransaction()
    const result = await conn.query('INSERT INTO users (email, password_hash) VALUES (?, ?)', [
      email, await hashPassword(password),
    ])
    userId = result.insertId
    await conn.batch('INSERT INTO categories (user_id, name, kind) VALUES (?, ?, ?)',
      DEFAULT_CATEGORIES.map(([name, kind]) => [userId, name, kind]))
    await conn.commit()
  } catch (e) {
    await conn.rollback()
    throw e
  } finally {
    conn.release()
  }
  await startSession(res, userId)
  res.status(201).json(await userRow(userId))
})

authRouter.post('/login', rateLimit, async (req, res) => {
  const parsed = credentials.safeParse(req.body)
  const rows = parsed.success
    ? await q<{ id: number; password_hash: string }[]>('SELECT id, password_hash FROM users WHERE email = ?', [parsed.data.email])
    : []
  const ok = rows[0] && parsed.success && (await verifyPassword(parsed.data.password, rows[0].password_hash))
  if (!ok) throw new HttpError(401, 'That email and password do not match an account.')
  await q('DELETE FROM sessions WHERE expires_at < NOW()')
  await startSession(res, rows[0].id)
  res.json(await userRow(rows[0].id))
})

authRouter.post('/logout', async (req, res) => {
  const token = readCookie(req, COOKIE)
  if (token) await q('DELETE FROM sessions WHERE token_hash = ?', [sha256(token)])
  setCookie(res, '', 0)
  res.status(204).end()
})

authRouter.get('/me', requireUser, async (_req, res) => {
  res.json(await userRow(res.locals.userId))
})

authRouter.patch('/me', requireUser, async (req, res) => {
  const { currency } = z.object({ currency: z.enum(CURRENCIES as [string, ...string[]]) }).parse(req.body)
  await q('UPDATE users SET currency = ? WHERE id = ?', [currency, res.locals.userId])
  res.json(await userRow(res.locals.userId))
})
