<script setup lang="ts">
import { Trash2 } from 'lucide-vue-next'
import { computed, reactive, ref } from 'vue'
import { api, message } from '../api'
import { categoryIcon } from '../categoryIcons'
import { currencySymbol, money, sum } from '../format'
import { currency, loadCategories, state } from '../store'
import type { Category, Kind } from '../types'

const error = ref('')
const draft = reactive({ name: '', kind: 'expense' as Kind, budget: '' })

const expenses = computed(() => state.categories.filter((c) => c.kind === 'expense'))
const incomes = computed(() => state.categories.filter((c) => c.kind === 'income'))
const total = computed(() => sum(expenses.value.map((c) => c.monthlyBudget ?? 0)))
const limited = computed(() => expenses.value.filter((c) => c.monthlyBudget).length)
const symbol = computed(() => currencySymbol(currency()))

async function run(action: () => Promise<unknown>) {
  error.value = ''
  try { await action() } catch (e) { error.value = message(e) }
  await loadCategories().catch(() => {})
}

function saveBudget(c: Category, raw: string) {
  const value = raw.trim() === '' ? null : Number(raw)
  if (value !== null && !(value >= 0)) { error.value = 'A budget must be zero or more.'; return }
  if (value === c.monthlyBudget) return
  run(() => api('PATCH', `/categories/${c.id}`, { monthlyBudget: value }))
}

function rename(c: Category, raw: string) {
  const name = raw.trim()
  if (!name || name === c.name) return
  run(() => api('PATCH', `/categories/${c.id}`, { name }))
}

const remove = (c: Category) => run(() => api('DELETE', `/categories/${c.id}`))

function add() {
  run(async () => {
    await api('POST', '/categories', {
      name: draft.name, kind: draft.kind,
      monthlyBudget: draft.kind === 'expense' && draft.budget !== '' ? Number(draft.budget) : null,
    })
    draft.name = ''
    draft.budget = ''
  })
}
</script>

<template>
  <div class="page-head">
    <h1>Budgets</h1>
    <p class="muted">Set a monthly limit for any spending category. Leave it blank for no limit.</p>
  </div>
  <p v-if="error" class="banner" role="alert">{{ error }}</p>

  <section class="hero" aria-label="Budget summary">
    <div class="hero-left">
      <span class="eyebrow">Monthly budget</span>
      <span class="hero-figure">{{ money(total, currency()) }}</span>
      <span class="hero-note">
        {{ limited }} of {{ expenses.length }} spending {{ expenses.length === 1 ? 'category has' : 'categories have' }} a limit
      </span>
    </div>
  </section>

  <div class="split">
    <section class="block" aria-labelledby="spending-title">
      <div class="section-head"><h2 id="spending-title">Spending categories</h2></div>
      <div class="list">
        <div v-for="c in expenses" :key="c.id" class="item">
          <span class="entry-icon"><component :is="categoryIcon(c.name, c.kind)" :size="18" aria-hidden="true" /></span>
          <span class="item-text">
            <input class="input-quiet" :value="c.name" :aria-label="`Name of ${c.name}`" maxlength="60"
              @change="rename(c, ($event.target as HTMLInputElement).value)" />
          </span>
          <label class="money-input">
            <span aria-hidden="true">{{ symbol }}</span>
            <input type="number" min="0" step="1" placeholder="No limit" :value="c.monthlyBudget ?? ''"
              :aria-label="`Monthly budget for ${c.name}`"
              @change="saveBudget(c, ($event.target as HTMLInputElement).value)" />
          </label>
          <button class="btn btn-icon danger" :aria-label="`Delete ${c.name}`" @click="remove(c)"><Trash2 :size="18" /></button>
        </div>
      </div>
    </section>

    <div class="block" style="gap: 40px">
      <form class="panel" @submit.prevent="add">
        <h2>Add a category</h2>
        <div class="seg" role="group" aria-label="Category type">
          <button type="button" :aria-pressed="draft.kind === 'expense'" @click="draft.kind = 'expense'">Spending</button>
          <button type="button" :aria-pressed="draft.kind === 'income'" @click="draft.kind = 'income'">Income</button>
        </div>
        <div class="field">
          <label for="cat-name">Name</label>
          <input id="cat-name" v-model="draft.name" maxlength="60" required />
        </div>
        <div v-if="draft.kind === 'expense'" class="field">
          <label for="cat-budget">Monthly budget <span class="optional">optional</span></label>
          <input id="cat-budget" v-model="draft.budget" class="num" type="number" min="0" step="1" />
        </div>
        <button class="btn btn-primary" type="submit">Add category</button>
      </form>

      <section class="block" aria-labelledby="income-title">
        <div class="section-head"><h2 id="income-title">Income categories</h2></div>
        <div class="list">
          <div v-for="c in incomes" :key="c.id" class="item">
            <span class="entry-icon in"><component :is="categoryIcon(c.name, c.kind)" :size="18" aria-hidden="true" /></span>
            <span class="item-text">
              <input class="input-quiet" :value="c.name" :aria-label="`Name of ${c.name}`" maxlength="60"
                @change="rename(c, ($event.target as HTMLInputElement).value)" />
            </span>
            <button class="btn btn-icon danger" :aria-label="`Delete ${c.name}`" @click="remove(c)"><Trash2 :size="18" /></button>
          </div>
        </div>
      </section>
    </div>
  </div>
</template>
