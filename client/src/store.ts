import { reactive } from 'vue'
import { api } from './api'
import { monthKey } from './format'
import type { Category, User } from './types'

export const state = reactive({
  user: null as User | null,
  loaded: false,
  categories: [] as Category[],
  month: monthKey(),
})

let loading: Promise<void> | null = null

/** Find out once whether there is a signed-in session. */
export function ensureLoaded() {
  loading ??= api<User>('GET', '/auth/me')
    .then(async (user) => { state.user = user; await loadCategories() })
    .catch(() => { state.user = null })
    .finally(() => { state.loaded = true })
  return loading
}

export async function loadCategories() {
  state.categories = await api<Category[]>('GET', '/categories')
}

export async function signIn(mode: 'login' | 'register', email: string, password: string) {
  state.user = await api<User>('POST', `/auth/${mode}`, { email, password })
  state.month = monthKey()
  await loadCategories()
}

export async function signOut() {
  await api('POST', '/auth/logout').catch(() => {})
  state.user = null
  state.categories = []
}

export async function setCurrency(currency: string) {
  state.user = await api<User>('PATCH', '/auth/me', { currency })
}

export const currency = () => state.user?.currency ?? 'GBP'

// Theme: light by default, remembered per browser.
function savedTheme(): 'light' | 'dark' {
  try { return localStorage.getItem('oikeeper-theme') === 'dark' ? 'dark' : 'light' } catch { return 'light' }
}
export const theme = reactive({ value: savedTheme() })

export function toggleTheme() {
  theme.value = theme.value === 'dark' ? 'light' : 'dark'
  document.documentElement.dataset.theme = theme.value
  try { localStorage.setItem('oikeeper-theme', theme.value) } catch { /* storage unavailable: applies for this visit only */ }
}
