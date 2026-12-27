export type Kind = 'income' | 'expense'
export type User = { id: number; email: string; currency: string }
export type Category = { id: number; name: string; kind: Kind; monthlyBudget: number | null }
export type Transaction = {
  id: number; categoryId: number; categoryName: string; kind: Kind
  amount: number; date: string; note: string; recurring: boolean
}
export type Recurring = {
  id: number; categoryId: number; categoryName: string; kind: Kind
  amount: number; note: string; dayOfMonth: number; startMonth: string; active: boolean
}
export type SummaryRow = { month: string; categoryId: number; total: number }
export type EntryInput = { categoryId: number; amount: number; date: string; note: string }
export type Projection = {
  month: string
  basisMonths: number
  scheduled: { id: number; categoryId: number; categoryName: string; kind: Kind; amount: number; note: string; date: string }[]
  categories: { categoryId: number; projected: number; estimate: number }[]
  totals: { earned: number; spent: number; left: number }
}
export type BankStatus = {
  configured: boolean
  toReview: number
  settings: { letterSwaps: string; oneOffPrefixes: string[] }
  connections: {
    id: number; bankName: string; bankCountry: string; validUntil: string; expired: boolean
    accounts: { id: number; name: string; tail: string; currency: string; accountType: string; enabled: boolean; lastSyncedAt: string | null }[]
  }[]
}
export type BankOption = { name: string; country: string; logo: string | null }
export type BankGroup = {
  payee: string; kind: Kind; label: string; currency: string; total: number; count: number
  items: { id: number; amount: number; date: string; label: string }[]
}
export type SyncResult = { from: string; fetched: number; added: number; matched: number; toReview: number; pending: number }
