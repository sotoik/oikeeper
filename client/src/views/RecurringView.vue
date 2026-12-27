<script setup lang="ts">
import { Pause, Play, Trash2 } from 'lucide-vue-next'
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { api, message } from '../api'
import { categoryIcon } from '../categoryIcons'
import { currencySymbol, money, monthKey, monthLabel, ordinal, sum } from '../format'
import { currency, state } from '../store'
import type { Kind, Recurring } from '../types'

const items = ref<Recurring[]>([])
const error = ref('')
const draft = reactive({ kind: 'expense' as Kind, categoryId: 0, amount: '', note: '', dayOfMonth: '1', startMonth: monthKey() })

const options = computed(() => state.categories.filter((c) => c.kind === draft.kind))
watch(options, (list) => {
  if (!list.some((c) => c.id === draft.categoryId)) draft.categoryId = list[0]?.id ?? 0
}, { immediate: true })

const fmt = (n: number) => money(n, currency())
const net = computed(() => sum([active('income'), -active('expense')]))
const groups = computed(() => ([['income', 'Coming in'], ['expense', 'Going out']] as [Kind, string][])
  .map(([kind, label]) => ({ kind, label, items: items.value.filter((r) => r.kind === kind) }))
  .filter((g) => g.items.length))
const active = (kind: Kind) => sum(items.value.filter((r) => r.active && r.kind === kind).map((r) => r.amount))

async function load() {
  try { items.value = await api<Recurring[]>('GET', '/recurring') } catch (e) { error.value = message(e) }
}
onMounted(load)

async function run(action: () => Promise<unknown>) {
  error.value = ''
  try { await action() } catch (e) { error.value = message(e) }
  await load()
}

function add() {
  const amount = Number(draft.amount)
  if (!(amount > 0)) { error.value = 'Enter an amount above zero.'; return }
  run(async () => {
    await api('POST', '/recurring', {
      categoryId: draft.categoryId, amount, note: draft.note,
      dayOfMonth: Number(draft.dayOfMonth), startMonth: draft.startMonth,
    })
    draft.amount = ''
    draft.note = ''
  })
}

const toggle = (r: Recurring) => run(() => api('PATCH', `/recurring/${r.id}`, { active: !r.active }))
const remove = (r: Recurring) => run(() => api('DELETE', `/recurring/${r.id}`))
</script>

<template>
  <div class="page-head">
    <h1>Recurring</h1>
    <p class="muted">Salary, rent and subscriptions are added to each month on their day, without you typing them in.</p>
  </div>
  <p v-if="error" class="banner" role="alert">{{ error }}</p>

  <section class="hero" aria-label="Recurring summary">
    <div class="hero-left">
      <span class="eyebrow">{{ net < 0 ? 'Short every month' : 'Left every month' }}</span>
      <span class="hero-figure" :class="{ neg: net < 0 }">{{ fmt(Math.abs(net)) }}</span>
      <span class="hero-note">after recurring income and costs, before day-to-day spending</span>
    </div>
    <div class="hero-divider" aria-hidden="true"></div>
    <div class="hero-side">
      <div><span class="eyebrow">Coming in</span><strong class="ink-in">+{{ fmt(active('income')) }}</strong></div>
      <div><span class="eyebrow">Going out</span><strong class="ink-out">−{{ fmt(active('expense')) }}</strong></div>
    </div>
  </section>

  <form class="qa qa-form" novalidate aria-label="Add a recurring item" @submit.prevent="add">
    <div class="seg" role="group" aria-label="Item type">
      <button type="button" :aria-pressed="draft.kind === 'expense'" @click="draft.kind = 'expense'">Spent</button>
      <button type="button" :aria-pressed="draft.kind === 'income'" @click="draft.kind = 'income'">Earned</button>
    </div>
    <label class="day-field">
      Day of month
      <input id="rec-day" v-model="draft.dayOfMonth" type="number" min="1" max="31" step="1" />
    </label>
    <label class="qa-amount">
      <span aria-hidden="true">{{ currencySymbol(currency()) }}</span>
      <input id="rec-amount" v-model="draft.amount" type="number" inputmode="decimal" min="0" step="0.01"
        placeholder="0.00" aria-label="Amount" />
    </label>
    <button class="btn btn-primary qa-submit" type="submit">Add</button>
    <div class="qa-chips" role="group" aria-label="Category">
      <button v-for="c in options" :key="c.id" type="button" class="chip" :aria-pressed="c.id === draft.categoryId"
        @click="draft.categoryId = c.id">{{ c.name }}</button>
    </div>
    <div class="qa-extra">
      <input id="rec-note" v-model="draft.note" maxlength="255" placeholder="Name, e.g. Rent or Netflix (optional)" aria-label="Name" />
      <input id="rec-start" v-model="draft.startMonth" type="month" aria-label="Starting month" />
    </div>
  </form>

  <p v-if="!items.length" class="empty">No recurring items yet. Add your salary or rent to start.</p>
  <section v-for="g in groups" :key="g.kind" class="block">
    <h2 class="group-label">{{ g.label }}</h2>
    <div class="list">
      <div v-for="r in g.items" :key="r.id" class="item" :class="{ paused: !r.active }">
        <span class="entry-icon" :class="{ in: r.kind === 'income' }">
          <component :is="categoryIcon(r.categoryName, r.kind)" :size="18" aria-hidden="true" />
        </span>
        <span class="item-text">
          <span class="entry-title">{{ r.note || r.categoryName }} <span v-if="!r.active" class="tag">Paused</span></span>
          <span class="entry-note">
            {{ r.note ? r.categoryName + ' · ' : '' }}on the {{ ordinal(r.dayOfMonth) }} · since {{ monthLabel(r.startMonth) }}
          </span>
        </span>
        <span class="entry-amount" :class="r.kind === 'income' ? 'ink-in' : 'ink-out'">
          {{ r.kind === 'income' ? '+' : '−' }}{{ fmt(r.amount) }}
        </span>
        <span class="item-actions">
          <button class="btn btn-icon" :aria-label="`${r.active ? 'Pause' : 'Resume'} ${r.note || r.categoryName}`" @click="toggle(r)">
            <component :is="r.active ? Pause : Play" :size="18" />
          </button>
          <button class="btn btn-icon danger" :aria-label="`Delete ${r.note || r.categoryName}`" @click="remove(r)"><Trash2 :size="18" /></button>
        </span>
      </div>
    </div>
  </section>
  <p v-if="items.length" class="hint">Pausing or deleting an item keeps the entries it already added.</p>
</template>
