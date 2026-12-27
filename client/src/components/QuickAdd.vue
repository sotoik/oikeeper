<script setup lang="ts">
import { ChevronDown, MessageSquarePlus } from 'lucide-vue-next'
import { computed, ref, watch } from 'vue'
import { currencySymbol, dayLabel, todayStr } from '../format'
import { currency, state } from '../store'
import type { EntryInput, Kind } from '../types'

const props = defineProps<{
  layout: 'bar' | 'sheet'
  defaultDate: string
  /** How often each category was used this month, to put the common ones first. */
  usage: Map<number, number>
  save: (entry: EntryInput) => Promise<void>
}>()

const kind = ref<Kind>('expense')
const amount = ref('')
const categoryId = ref(0)
const date = ref(props.defaultDate)
const note = ref('')
const showNote = ref(false)
const error = ref('')
const busy = ref(false)
const amountInput = ref<HTMLInputElement>()
const dateInput = ref<HTMLInputElement>()

const chips = computed(() => state.categories.filter((c) => c.kind === kind.value)
  .sort((a, b) => (props.usage.get(b.id) ?? 0) - (props.usage.get(a.id) ?? 0) || a.name.localeCompare(b.name)))

watch(() => props.defaultDate, (d) => { date.value = d })
watch([kind, () => state.categories], () => {
  if (!chips.value.some((c) => c.id === categoryId.value)) categoryId.value = chips.value[0]?.id ?? 0
}, { immediate: true })

const dateLabel = computed(() => (date.value === todayStr() ? 'Today' : dayLabel(date.value)))

function pickDate() {
  const el = dateInput.value
  if (!el) return
  try { el.showPicker() } catch { el.focus() }
}

async function submit() {
  const value = Number(amount.value)
  if (!(value > 0)) { error.value = 'Enter an amount above zero.'; amountInput.value?.focus(); return }
  if (!categoryId.value) { error.value = 'Pick a category.'; return }
  busy.value = true
  error.value = ''
  try {
    await props.save({ categoryId: categoryId.value, amount: value, date: date.value, note: note.value })
    amount.value = ''
    note.value = ''
    showNote.value = false
    if (props.layout === 'bar') amountInput.value?.focus()
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Could not save. Try again.'
  } finally {
    busy.value = false
  }
}

defineExpose({ focus: () => amountInput.value?.focus() })
</script>

<template>
  <form class="qa" :class="'qa-' + layout" novalidate @submit.prevent="submit">
    <div class="seg" role="group" aria-label="Entry type">
      <button type="button" :aria-pressed="kind === 'expense'" @click="kind = 'expense'">Spent</button>
      <button type="button" :aria-pressed="kind === 'income'" @click="kind = 'income'">Earned</button>
    </div>
    <div class="qa-date">
      <button type="button" class="chip-btn" @click="pickDate">
        {{ dateLabel }} <ChevronDown :size="14" aria-hidden="true" />
      </button>
      <input :id="`qa-${layout}-date`" ref="dateInput" v-model="date" class="qa-date-input" type="date"
        tabindex="-1" aria-label="Date" />
    </div>
    <label class="qa-amount">
      <span aria-hidden="true">{{ currencySymbol(currency()) }}</span>
      <input :id="`qa-${layout}-amount`" ref="amountInput" v-model="amount" type="number" inputmode="decimal"
        min="0" step="0.01" placeholder="0.00" aria-label="Amount" />
    </label>
    <div class="qa-chips" role="group" aria-label="Category">
      <button v-for="c in chips" :key="c.id" type="button" class="chip" :aria-pressed="c.id === categoryId"
        @click="categoryId = c.id">{{ c.name }}</button>
    </div>
    <button v-if="layout === 'bar'" type="button" class="qa-note-toggle" aria-label="Add a note"
      :aria-expanded="showNote" @click="showNote = !showNote"><MessageSquarePlus :size="20" /></button>
    <input v-if="showNote || layout === 'sheet'" :id="`qa-${layout}-note`" v-model="note" class="qa-note" type="text"
      maxlength="255" placeholder="Note (optional)" aria-label="Note" />
    <button class="btn btn-primary qa-submit" type="submit" :disabled="busy">Add</button>
    <p v-if="error" class="form-error" role="alert">{{ error }}</p>
  </form>
</template>
