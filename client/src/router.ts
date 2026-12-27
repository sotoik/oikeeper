import { createRouter, createWebHistory } from 'vue-router'
import { ensureLoaded, state } from './store'
import AuthView from './views/AuthView.vue'
import MonthView from './views/MonthView.vue'

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/login', name: 'login', component: AuthView },
    { path: '/', name: 'month', component: MonthView },
    { path: '/budgets', name: 'budgets', component: () => import('./views/BudgetsView.vue') },
    { path: '/recurring', name: 'recurring', component: () => import('./views/RecurringView.vue') },
    { path: '/trends', name: 'trends', component: () => import('./views/TrendsView.vue') },
    { path: '/bank', name: 'bank', component: () => import('./views/BankView.vue') },
    { path: '/bank/callback', name: 'bank-callback', component: () => import('./views/BankCallbackView.vue') },
    { path: '/privacy', name: 'privacy', component: () => import('./views/LegalView.vue'), meta: { public: true } },
    { path: '/terms', name: 'terms', component: () => import('./views/LegalView.vue'), meta: { public: true } },
    { path: '/:rest(.*)', redirect: '/' },
  ],
})

router.beforeEach(async (to) => {
  await ensureLoaded()
  if (to.meta.public) return
  if (!state.user && to.name !== 'login') return { name: 'login' }
  if (state.user && to.name === 'login') return { name: 'month' }
})
