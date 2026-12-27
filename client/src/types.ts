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
