<script setup lang="ts">
import { ChevronLeft, ChevronRight } from 'lucide-vue-next'
import { computed, ref, watch } from 'vue'
import { api, message } from '../api'
import { categoryIcon } from '../categoryIcons'
import SummaryHero from '../components/SummaryHero.vue'
import { money, monthLabel, monthShort, sum } from '../format'
import { currency, state } from '../store'
import type { SummaryRow } from '../types'

const year = ref(Number(state.month.slice(0, 4)))
const rows = ref<SummaryRow[]>([])
const error = ref('')

watch(year, async (y) => {
  error.value = ''
  try { rows.value = await api<SummaryRow[]>('GET', `/summary?from=${y}-01&to=${y}-12`) } catch (e) { error.value = message(e) }
}, { immediate: true })

const fmt = (n: number) => money(n, currency())
const kindOf = computed(() => new Map(state.categories.map((c) => [c.id, c.kind])))

const months = computed(() => Array.from({ length: 12 }, (_, i) => {
  const key = `${year.value}-${String(i + 1).padStart(2, '0')}`
  const mine = rows.value.filter((r) => r.month === key)
  const earned = sum(mine.filter((r) => kindOf.value.get(r.categoryId) === 'income').map((r) => r.total))
  const spent = sum(mine.filter((r) => kindOf.value.get(r.categoryId) === 'expense').map((r) => r.total))
  return { key, earned, spent, left: sum([earned, -spent]), any: mine.length > 0 }
}))

const totals = computed(() => {
  const earned = sum(months.value.map((m) => m.earned)), spent = sum(months.value.map((m) => m.spent))
  return { earned, spent, left: sum([earned, -spent]) }
})
const spentPct = computed(() => (totals.value.earned > 0 ? Math.round((totals.value.spent / totals.value.earned) * 100) : totals.value.spent > 0 ? 100 : 0))
const activeMonths = computed(() => months.value.filter((m) => m.any).length)
const rate = (left: number, earned: number) => (earned > 0 ? `${Math.round((left / earned) * 100)}%` : '–')

const topCategories = computed(() => {
  const list = state.categories.filter((c) => c.kind === 'expense').map((c) => ({
    id: c.id, name: c.name, total: sum(rows.value.filter((r) => r.categoryId === c.id).map((r) => r.total)),
  })).filter((c) => c.total > 0).sort((a, b) => b.total - a.total)
  const top = list[0]?.total ?? 1
  return list.map((c) => ({ ...c, ratio: c.total / top, average: c.total / Math.max(activeMonths.value, 1) }))
})

// Chart geometry: one scale for both series, gridlines at round values.
const W = 760, H = 280, PAD = { l: 56, r: 12, t: 14, b: 30 }
/** A round gridline step that covers the largest value in at most five lines. */
function niceStep(v: number) {
  if (v <= 0) return 25
  const p = 10 ** Math.floor(Math.log10(v / 4))
  return [1, 2, 2.5, 5, 10].map((s) => s * p).find((s) => s * 4 >= v)!
}
const chart = computed(() => {
  const top = Math.max(...months.value.flatMap((m) => [m.earned, m.spent]))
  const step = niceStep(top), lines = Math.max(1, Math.ceil(top / step)), max = step * lines
  const plotH = H - PAD.t - PAD.b, slot = (W - PAD.l - PAD.r) / 12, bar = Math.min(18, slot / 2 - 5)
  const y = (v: number) => PAD.t + plotH * (1 - v / max)
  return {
    ticks: Array.from({ length: lines + 1 }, (_, i) => ({ y: y(step * i), label: money(step * i, currency(), true) })),
    bars: months.value.map((m, i) => {
      const cx = PAD.l + slot * i + slot / 2
      return {
        ...m, cx, label: monthShort(m.key),
        earned: { x: cx - bar - 1.5, y: y(m.earned), h: plotH - (y(m.earned) - PAD.t), w: bar },
        spent: { x: cx + 1.5, y: y(m.spent), h: plotH - (y(m.spent) - PAD.t), w: bar },
        title: `${monthLabel(m.key)}: earned ${fmt(m.earned)}, spent ${fmt(m.spent)}`,
      }
    }),
    base: PAD.t + plotH,
  }
})
</script>

<template>
  <div class="month-nav">
    <button class="btn btn-icon" aria-label="Previous year" @click="year--"><ChevronLeft :size="22" /></button>
    <h1>{{ year }}</h1>
    <button class="btn btn-icon" aria-label="Next year" @click="year++"><ChevronRight :size="22" /></button>
  </div>
  <p v-if="error" class="banner" role="alert">{{ error }}</p>

  <SummaryHero :pct="spentPct" :label="totals.left < 0 ? 'Overspent' : 'Saved'" :amount="fmt(Math.abs(totals.left))"
    :negative="totals.left < 0"
    :note="activeMonths ? `Savings rate ${rate(totals.left, totals.earned)} over ${activeMonths} ${activeMonths === 1 ? 'month' : 'months'}` : 'Nothing recorded this year yet'"
    :earned="fmt(totals.earned)" :spent="fmt(totals.spent)" />

  <section class="panel chart-panel">
    <div class="section-head">
      <h2>Earned and spent by month</h2>
      <span class="legend"><span class="key key-in"></span>Earned <span class="key key-out"></span>Spent</span>
    </div>
    <div class="chart-wrap">
      <svg :viewBox="`0 0 ${W} ${H}`" class="chart" role="img" :aria-label="`Earned and spent per month in ${year}`">
        <g v-for="t in chart.ticks" :key="t.y">
          <line :x1="PAD.l" :x2="W - PAD.r" :y1="t.y" :y2="t.y" class="grid" />
          <text :x="PAD.l - 8" :y="t.y + 4" text-anchor="end" class="axis">{{ t.label }}</text>
        </g>
        <g v-for="b in chart.bars" :key="b.key" class="bar-group" @click="state.month = b.key; $router.push('/')">
          <title>{{ b.title }}</title>
          <rect :x="b.cx - 26" :y="PAD.t" width="52" :height="chart.base - PAD.t" rx="8" class="hit" />
          <rect :x="b.earned.x" :y="b.earned.y" :width="b.earned.w" :height="b.earned.h" rx="4" class="bar-in" />
          <rect :x="b.spent.x" :y="b.spent.y" :width="b.spent.w" :height="b.spent.h" rx="4" class="bar-out" />
          <text :x="b.cx" :y="H - 8" text-anchor="middle" class="axis">{{ b.label }}</text>
        </g>
      </svg>
    </div>
  </section>

  <div class="split even">
    <section class="block" aria-labelledby="months-title">
      <div class="section-head"><h2 id="months-title">Month by month</h2></div>
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>Month</th><th>Earned</th><th>Spent</th><th>Left over</th><th>Kept</th></tr></thead>
          <tbody>
            <tr v-for="m in months" :key="m.key" :class="{ dim: !m.any }">
              <td><RouterLink to="/" class="link" @click="state.month = m.key">{{ monthShort(m.key) }}</RouterLink></td>
              <td>{{ fmt(m.earned) }}</td>
              <td>{{ fmt(m.spent) }}</td>
              <td :class="m.left < 0 ? 'ink-out' : ''">{{ fmt(m.left) }}</td>
              <td>{{ rate(m.left, m.earned) }}</td>
            </tr>
          </tbody>
          <tfoot>
            <tr><td>Total</td><td>{{ fmt(totals.earned) }}</td><td>{{ fmt(totals.spent) }}</td>
              <td :class="totals.left < 0 ? 'ink-out' : ''">{{ fmt(totals.left) }}</td><td>{{ rate(totals.left, totals.earned) }}</td></tr>
          </tfoot>
        </table>
      </div>
    </section>

    <section class="block" aria-labelledby="where-title">
      <div class="section-head">
        <h2 id="where-title">Where it went</h2>
        <span class="muted">{{ year }} total · monthly average</span>
      </div>
      <p v-if="!topCategories.length" class="empty">No spending recorded in {{ year }}.</p>
      <div class="list">
        <div v-for="c in topCategories" :key="c.id" class="item">
          <span class="entry-icon"><component :is="categoryIcon(c.name, 'expense')" :size="18" aria-hidden="true" /></span>
          <span class="item-text" style="gap: 8px">
            <span class="budget-top">
              <span>{{ c.name }}</span>
              <span class="num">{{ fmt(c.total) }} <span class="muted">· {{ fmt(c.average) }}</span></span>
            </span>
            <span class="track"><span :style="{ width: c.ratio * 100 + '%' }"></span></span>
          </span>
        </div>
      </div>
    </section>
  </div>
</template>
