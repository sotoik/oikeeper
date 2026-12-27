// Minimal client for the Enable Banking API (https://enablebanking.com/docs/api/reference/).
// Every request is signed with a short-lived JWT made from the application's private key.
import { createSign } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { HttpError } from './errors.ts'

const API = 'https://api.enablebanking.com'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

export function bankConfigured() {
  return Boolean(process.env.ENABLE_BANKING_APP_ID && process.env.ENABLE_BANKING_KEY_FILE)
}

let cached: { token: string; expires: number } | null = null

function token() {
  const now = Math.floor(Date.now() / 1000)
  if (cached && cached.expires - 60 > now) return cached.token
  if (!bankConfigured()) throw new HttpError(503, 'The bank connection is not set up on this server.')
  const key = readFileSync(path.resolve(root, process.env.ENABLE_BANKING_KEY_FILE!))
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url')
  const head = b64({ typ: 'JWT', alg: 'RS256', kid: process.env.ENABLE_BANKING_APP_ID })
  const body = b64({ iss: 'enablebanking.com', aud: 'api.enablebanking.com', iat: now, exp: now + 3600 })
  const signature = createSign('RSA-SHA256').update(`${head}.${body}`).sign(key).toString('base64url')
  cached = { token: `${head}.${body}.${signature}`, expires: now + 3600 }
  return cached.token
}

export class BankError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) { super(message); this.status = status; this.code = code }
}

async function call<T>(method: string, pathname: string, body?: unknown): Promise<T> {
  const res = await fetch(API + pathname, {
    method,
    headers: { Authorization: `Bearer ${token()}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30_000),
  })
  const data: any = await res.json().catch(() => ({}))
  if (!res.ok) throw new BankError(res.status, String(data.error ?? data.code ?? ''), String(data.message ?? data.detail ?? res.statusText))
  return data as T
}

export type Aspsp = { name: string; country: string; logo?: string; maximum_consent_validity?: number }
export type BankAccount = {
  uid: string; name?: string; product?: string; currency?: string; cash_account_type?: string
  identification_hash?: string; account_id?: { iban?: string }
}
export type BankTransaction = {
  entry_reference?: string | null
  transaction_id?: string | null
  transaction_amount: { amount: string; currency: string }
  credit_debit_indicator: 'CRDT' | 'DBIT'
  status?: string
  booking_date?: string | null
  value_date?: string | null
  transaction_date?: string | null
  creditor?: { name?: string | null } | null
  debtor?: { name?: string | null } | null
  remittance_information?: string[] | null
  note?: string | null
}

export const listBanks = (country: string) =>
  call<{ aspsps: Aspsp[] }>('GET', `/aspsps?country=${encodeURIComponent(country)}`).then((r) => r.aspsps)

export const startAuth = (aspsp: { name: string; country: string }, state: string, validUntil: Date) =>
  call<{ url: string }>('POST', '/auth', {
    access: { valid_until: validUntil.toISOString() },
    aspsp,
    state,
    redirect_url: process.env.BANK_REDIRECT_URL ?? 'http://localhost:5173/bank/callback',
    psu_type: 'personal',
  })

export const createSession = (code: string) =>
  call<{ session_id: string; accounts: BankAccount[]; access?: { valid_until?: string } }>('POST', '/sessions', { code })

export const closeSession = (sessionId: string) => call<unknown>('DELETE', `/sessions/${encodeURIComponent(sessionId)}`)

export async function fetchTransactions(accountUid: string, dateFrom: string) {
  const all: BankTransaction[] = []
  let key: string | undefined
  for (let page = 0; page < 50; page++) {
    const qs = new URLSearchParams({ date_from: dateFrom, ...(key ? { continuation_key: key } : {}) })
    const r = await call<{ transactions: BankTransaction[]; continuation_key?: string | null }>(
      'GET', `/accounts/${encodeURIComponent(accountUid)}/transactions?${qs}`)
    all.push(...(r.transactions ?? []))
    if (!r.continuation_key) break
    key = r.continuation_key
  }
  return all
}
