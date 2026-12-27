<script setup lang="ts">
import { ArrowRight, Plus, X } from 'lucide-vue-next'
import { computed, nextTick, ref, watch } from 'vue'
import { api, message } from '../api'
import { categoryIcon } from '../categoryIcons'
import EntryForm from '../components/EntryForm.vue'
import MonthNav from '../components/MonthNav.vue'
import QuickAdd from '../components/QuickAdd.vue'
import SummaryHero from '../components/SummaryHero.vue'
import { dayLabel, longDayLabel, money, monthKey, monthLabel, shiftMonth, sum, todayStr } from '../format'
import { currency, state } from '../store'
import type { EntryInput, Projection, Transaction } from '../types'

const entries = ref<Transaction[]>([])
const loading = ref(true)
const loadError = ref('')
const editing = ref<Transaction | null>(null)
// Projection for the month on screen when it is in the future, otherwise for next month (the teaser).
const projection = ref<Projection | null>(null)
const dialog = ref<HTMLDialogElement>()
const sheet = ref<HTMLDialogElement>()
const sheetForm = ref<InstanceType<typeof QuickAdd>>()

async function load() {
  loading.value = true
  loadError.value = ''
  const month = state.month
  try {
    const ahead = month > monthKey() ? month : month === monthKey() ? shiftMonth(month, 1) : null
    const [rows, forecast] = await Promise.all([
      api<Transaction[]>('GET', `/transactions?month=${month}`),
      ahead ? api<Projection>('GET', `/projection?month=${ahead}`) : null,
    ])
    if (month === state.month) { entries.value = rows; projection.value = forecast }
  } catch (e) {
    loadError.value = message(e)
  } finally {
    loading.value = false
  }
}
watch(() => state.month, load, { immediate: true })

const fmt = (n: number) => money(n, currency())
const whole = (n: number) => money(Math.floor(n), currency()).replace(/[.,]00$/, '')
const isCurrentMonth = computed(() => state.month === monthKey())
const isFuture = computed(() => state.month > monthKey())
/** Set only while a future month is on screen: figures then show what is expected, not what happened. */
const forecast = computed(() => (isFuture.value && projection.value?.month === state.month ? projection.value : null))
const teaser = computed(() => (isCurrentMonth.value && projection.value?.month !== state.month ? projection.value : null))
const defaultDate = computed(() => (isCurrentMonth.value ? todayStr() : `${state.month}-01`))

const earned = computed(() => forecast.value?.totals.earned ?? sum(entries.value.filter((t) => t.kind === 'income').map((t) => t.amount)))
const spent = computed(() => forecast.value?.totals.spent ?? sum(entries.value.filter((t) => t.kind === 'expense').map((t) => t.amount)))
const left = computed(() => sum([earned.value, -spent.value]))

const spentPct = computed(() => (earned.value > 0 ? Math.round((spent.value / earned.value) * 100) : spent.value > 0 ? 100 : 0))

const usage = computed(() => {
  const counts = new Map<number, number>()
  for (const t of entries.value) counts.set(t.categoryId, (counts.get(t.categoryId) ?? 0) + 1)
  return counts
})

const days = computed(() => {
  const groups: { date: string; items: Transaction[] }[] = []
  for (const t of entries.value) {
    const last = groups[groups.length - 1]
    if (last?.date === t.date) last.items.push(t)
    else groups.push({ date: t.date, items: [t] })
  }
  return groups
})

type Status = 'ok' | 'near' | 'over'
const spending = computed(() => state.categories.filter((c) => c.kind === 'expense').map((c) => ({
  id: c.id, name: c.name, budget: c.monthlyBudget,
  spent: forecast.value
    ? forecast.value.categories.find((p) => p.categoryId === c.id)?.projected ?? 0
    : sum(entries.value.filter((t) => t.categoryId === c.id).map((t) => t.amount)),
})))

const basis = (p: Projection) => (p.basisMonths
  ? `your average day-to-day spending over the last ${p.basisMonths === 1 ? 'month' : `${p.basisMonths} months`}`
  : 'no spending history yet')
/** Day-to-day spending still expected in a future month, per category. */
const estimates = computed(() => (forecast.value?.categories ?? []).filter((c) => c.estimate > 0)
  .map((c) => ({ ...c, name: state.categories.find((x) => x.id === c.categoryId)?.name ?? 'Other' }))
  .sort((a, b) => b.estimate - a.estimate))

/** Budgeted categories, worst first. */
const budgeted = computed(() => spending.value.filter((r) => r.budget).map((r) => {
  const ratio = r.spent / r.budget!
  const status: Status = ratio > 1 ? 'over' : ratio >= 0.8 ? 'near' : 'ok'
  const diff = sum([r.budget!, -r.spent])
  return { ...r, ratio, status, text: diff < 0 ? `${fmt(-diff)} over` : `${fmt(diff)} left` }
}).sort((a, b) => b.ratio - a.ratio))
const unbudgeted = computed(() => spending.value.filter((r) => !r.budget && r.spent > 0).sort((a, b) => b.spent - a.spent))

const budgetTotal = computed(() => sum(budgeted.value.map((r) => r.budget!)))
const budgetSpent = computed(() => sum(budgeted.value.map((r) => r.spent)))
const budgetRatio = computed(() => (budgetTotal.value > 0 ? budgetSpent.value / budgetTotal.value : 0))
const budgetStatus = computed<Status>(() => (budgetRatio.value > 1 ? 'over' : budgetRatio.value >= 0.9 ? 'near' : 'ok'))

/** The line under the big figure: budget pacing for the current month, savings rate otherwise. */
const pacing = computed(() => {
  if (forecast.value) return `Recurring items plus ${basis(forecast.value)}`
  if (isCurrentMonth.value && budgetTotal.value > 0) {
    const remaining = sum([budgetTotal.value, -budgetSpent.value])
    if (remaining < 0) return `${fmt(-remaining)} over your total budget`
    const now = new Date()
    const daysLeft = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() - now.getDate()
    if (daysLeft === 0) return `${fmt(remaining)} left in your budgets for today`
    return `${whole(remaining / daysLeft)} a day left in your budgets for the next ${daysLeft} ${daysLeft === 1 ? 'day' : 'days'}`
  }
  if (earned.value > 0) {
    const kept = Math.round((left.value / earned.value) * 100)
    return kept >= 0 ? `${kept}% of income kept` : `${-kept}% more than you earned`
  }
  return ''
})

async function add(entry: EntryInput) {
  const created = await api<Transaction>('POST', '/transactions', entry)
  sheet.value?.close()
  if (created.date.startsWith(state.month)) {
    entries.value = [...entries.value, created].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
  } else {
    state.month = created.date.slice(0, 7)
  }
}

async function openSheet() {
  sheet.value?.showModal()
  await nextTick()
  sheetForm.value?.focus()
}

function edit(t: Transaction) {
  editing.value = t
  dialog.value?.showModal()
}

async function update(entry: EntryInput) {
  await api('PATCH', `/transactions/${editing.value!.id}`, entry)
  dialog.value?.close()
  await load()
}

async function remove() {
  await api('DELETE', `/transactions/${editing.value!.id}`)
  dialog.value?.close()
  await load()
}
</script>

<template>
  <MonthNav />

  <p v-if="loadError" class="banner" role="alert">{{ loadError }} <button class="link" @click="load">Retry</button></p>

  <p v-if="forecast" class="notice">
    <span class="tag">Projection</span>
    This month hasn't started. These figures are what to expect, not what has happened.
  </p>

  <SummaryHero :pct="spentPct" :label="forecast ? (left < 0 ? 'Projected shortfall' : 'Projected left over') : left < 0 ? 'Overspent' : 'Left over'" :amount="fmt(Math.abs(left))"
    :negative="left < 0" :note="pacing" :earned="fmt(earned)" :spent="fmt(spent)" />

  <button v-if="teaser" class="teaser" @click="state.month = teaser.month">
    <span>
      <span class="eyebrow">{{ monthLabel(teaser.month) }} projection</span>
      <strong :class="teaser.totals.left < 0 ? 'ink-out' : 'ink-in'">
        {{ fmt(Math.abs(teaser.totals.left)) }} {{ teaser.totals.left < 0 ? 'short' : 'left over' }}
      </strong>
      <span class="muted">+{{ fmt(teaser.totals.earned) }} in · −{{ fmt(teaser.totals.spent) }} out</span>
    </span>
    <ArrowRight :size="18" aria-hidden="true" />
  </button>

  <QuickAdd layout="bar" :default-date="defaultDate" :usage="usage" :save="add" />

  <div class="month-grid">
    <section class="budgets" aria-labelledby="budgets-title">
      <div class="section-head">
        <h2 id="budgets-title">{{ forecast ? 'Projected against budgets' : 'Budgets' }}</h2>
        <RouterLink to="/budgets" class="quiet-link">Edit</RouterLink>
      </div>
      <p v-if="!budgeted.length && !unbudgeted.length" class="empty">
        Set a monthly limit for a category and it will be tracked here.
      </p>
      <div v-if="budgetTotal > 0" class="budget-row">
        <span class="budget-sum"><span class="num">{{ fmt(budgetSpent) }}</span> {{ forecast ? 'projected' : '' }} of <span class="num">{{ fmt(budgetTotal) }}</span> budgeted</span>
        <div class="track"><span :class="budgetStatus" :style="{ width: Math.min(budgetRatio, 1) * 100 + '%' }"></span></div>
      </div>
      <div v-for="r in budgeted" :key="r.id" class="budget-row">
        <div class="budget-top">
          <span>{{ r.name }}</span>
          <span class="budget-state" :class="r.status">{{ r.text }} <small>of {{ fmt(r.budget!) }}</small></span>
        </div>
        <div class="track"><span :class="r.status" :style="{ width: Math.min(r.ratio, 1) * 100 + '%' }"></span></div>
      </div>
      <div v-for="r in unbudgeted" :key="r.id" class="budget-row plain">
        <span>{{ r.name }}</span>
        <span class="muted num">{{ fmt(r.spent) }} {{ forecast ? 'projected' : 'spent' }}</span>
      </div>
    </section>

    <section class="entries" aria-label="Entries">
      <p v-if="!entries.length && !loading && !forecast" class="empty">
        Nothing recorded for this month yet. Add your salary and your first expense above.
      </p>
      <div v-if="forecast" class="entry-day">
        <h3>Expected recurring</h3>
        <p v-if="!forecast.scheduled.length" class="empty">
          No recurring items are due. Add your salary and bills on the Recurring screen to project them.
        </p>
        <div v-for="s in forecast.scheduled" :key="s.id" class="entry static">
          <span class="entry-icon" :class="{ in: s.kind === 'income' }">
            <component :is="categoryIcon(s.categoryName, s.kind)" :size="18" aria-hidden="true" />
          </span>
          <span class="entry-text">
            <span class="entry-title">{{ s.note || s.categoryName }}</span>
            <span class="entry-note">{{ s.note ? s.categoryName + ' · ' : '' }}due {{ dayLabel(s.date) }}</span>
          </span>
          <span class="entry-amount" :class="s.kind === 'income' ? 'ink-in' : 'ink-out'">
            {{ s.kind === 'income' ? '+' : '−' }}{{ fmt(s.amount) }}
          </span>
        </div>
      </div>
      <div v-if="forecast && estimates.length" class="entry-day">
        <h3>Estimated day-to-day spending</h3>
        <div v-for="c in estimates" :key="c.categoryId" class="entry static">
          <span class="entry-icon"><component :is="categoryIcon(c.name, 'expense')" :size="18" aria-hidden="true" /></span>
          <span class="entry-text">
            <span class="entry-title">{{ c.name }}</span>
            <span class="entry-note">monthly average</span>
          </span>
          <span class="entry-amount muted-amount">about −{{ fmt(c.estimate) }}</span>
        </div>
      </div>
      <h3 v-if="forecast && entries.length" class="group-label">Already recorded</h3>
      <div v-for="day in days" :key="day.date" class="entry-day">
        <h3>{{ longDayLabel(day.date) }}</h3>
        <button v-for="t in day.items" :key="t.id" class="entry" :aria-label="`Edit ${t.categoryName} ${fmt(t.amount)}`" @click="edit(t)">
          <span class="entry-icon" :class="{ in: t.kind === 'income' }">
            <component :is="categoryIcon(t.categoryName, t.kind)" :size="18" aria-hidden="true" />
          </span>
          <span class="entry-text">
            <span class="entry-title">{{ t.categoryName }} <span v-if="t.recurring" class="tag">Recurring</span></span>
            <span v-if="t.note" class="entry-note">{{ t.note }}</span>
          </span>
          <span class="entry-amount" :class="t.kind === 'income' ? 'ink-in' : 'ink-out'">
            {{ t.kind === 'income' ? '+' : '−' }}{{ fmt(t.amount) }}
          </span>
        </button>
      </div>
    </section>
  </div>

  <button class="fab" aria-label="Add entry" @click="openSheet"><Plus :size="26" /></button>

  <dialog ref="sheet" class="sheet">
    <div class="sheet-head">
      <h2>Add an entry</h2>
      <button class="btn btn-icon" aria-label="Close" @click="sheet?.close()"><X :size="20" /></button>
    </div>
    <QuickAdd ref="sheetForm" layout="sheet" :default-date="defaultDate" :usage="usage" :save="add" />
  </dialog>

  <dialog ref="dialog" class="dialog" @close="editing = null">
    <div class="card-head">
      <h2>Edit entry</h2>
      <button class="btn btn-icon" aria-label="Close" @click="dialog?.close()"><X :size="20" /></button>
    </div>
    <EntryForm v-if="editing" id-prefix="edit" :initial="editing" :default-date="defaultDate" submit-label="Save changes" :save="update">
      <template #extra><button type="button" class="btn btn-danger" @click="remove">Delete</button></template>
    </EntryForm>
  </dialog>
</template>
