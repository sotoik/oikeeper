<script setup lang="ts">
import { Calendar, ChartPie, Coins, Landmark, LogOut, Moon, Repeat, Sun, TrendingUp } from 'lucide-vue-next'
import { useRouter } from 'vue-router'
import { setCurrency, signOut, state, theme, toggleTheme } from './store'

const router = useRouter()
const currencies = ['GBP', 'EUR', 'USD', 'CHF', 'AUD', 'CAD']
const links = [
  { to: '/', label: 'Month', icon: Calendar },
  { to: '/budgets', label: 'Budgets', icon: ChartPie },
  { to: '/recurring', label: 'Recurring', icon: Repeat },
  { to: '/trends', label: 'Trends', icon: TrendingUp },
  { to: '/bank', label: 'Bank', icon: Landmark },
]

const changeCurrency = (e: Event) => setCurrency((e.target as HTMLSelectElement).value)

async function leave() {
  await signOut()
  router.push({ name: 'login' })
}
</script>

<template>
  <div v-if="state.user" class="shell">
    <nav class="side" aria-label="Sections">
      <RouterLink to="/" class="brand"><span class="brand-oi">Oi</span>keeper</RouterLink>
      <div class="side-links">
        <RouterLink v-for="l in links" :key="l.to" :to="l.to">
          <component :is="l.icon" :size="18" aria-hidden="true" /><span>{{ l.label }}</span>
        </RouterLink>
      </div>
      <div class="side-foot">
        <div class="side-currency">
          <Coins :size="16" aria-hidden="true" />
          <label class="sr-only" for="currency">Currency</label>
          <select id="currency" class="select-quiet" :value="state.user.currency" @change="changeCurrency">
            <option v-for="c in currencies" :key="c">{{ c }}</option>
          </select>
        </div>
        <button class="btn btn-ghost theme-toggle" :aria-pressed="theme.value === 'dark'" @click="toggleTheme">
          <component :is="theme.value === 'dark' ? Sun : Moon" :size="16" aria-hidden="true" />
          {{ theme.value === 'dark' ? 'Light mode' : 'Dark mode' }}
        </button>
        <span class="account-email">{{ state.user.email }}</span>
        <button class="btn btn-ghost" @click="leave">Sign out</button>
      </div>
    </nav>
    <div class="main-col">
      <header class="mobile-top">
        <RouterLink to="/" class="brand"><span class="brand-oi">Oi</span>keeper</RouterLink>
        <div>
          <label class="sr-only" for="currency-mobile">Currency</label>
          <select id="currency-mobile" class="select-quiet" :value="state.user.currency" @change="changeCurrency">
            <option v-for="c in currencies" :key="c">{{ c }}</option>
          </select>
          <button class="btn btn-icon" :aria-label="theme.value === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'" @click="toggleTheme">
            <component :is="theme.value === 'dark' ? Sun : Moon" :size="18" />
          </button>
          <button class="btn btn-icon" aria-label="Sign out" @click="leave"><LogOut :size="18" /></button>
        </div>
      </header>
      <main class="page"><RouterView /></main>
    </div>
  </div>
  <RouterView v-else-if="state.loaded" />
</template>
