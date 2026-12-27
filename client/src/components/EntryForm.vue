<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { state } from '../store'
import type { EntryInput, Kind, Transaction } from '../types'

const props = defineProps<{
  idPrefix: string
  initial?: Transaction | null
  defaultDate: string
  submitLabel: string
  save: (entry: EntryInput) => Promise<void>
}>()

const form = reactive({ kind: 'expense' as Kind, amount: '', categoryId: 0, date: props.defaultDate, note: '' })
const error = ref('')
const busy = ref(false)
const amountInput = ref<HTMLInputElement>()

const options = computed(() => state.categories.filter((c) => c.kind === form.kind))

function reset() {
  const t = props.initial
  form.kind = t?.kind ?? form.kind
  form.amount = t ? String(t.amount) : ''
  form.categoryId = t?.categoryId ?? 0
  form.date = t?.date ?? props.defaultDate
  form.note = t?.note ?? ''
  error.value = ''
}

watch(() => props.initial, reset, { immediate: true })
watch(() => props.defaultDate, (d) => { if (!props.initial) form.date = d })
watch(options, (list) => {
  if (!list.some((c) => c.id === form.categoryId)) form.categoryId = list[0]?.id ?? 0
}, { immediate: true })

async function submit() {
  const amount = Number(form.amount)
  if (!(amount > 0)) { error.value = 'Enter an amount above zero.'; return }
  if (!form.categoryId) { error.value = 'Pick a category.'; return }
  busy.value = true
  error.value = ''
  try {
    await props.save({ categoryId: form.categoryId, amount, date: form.date, note: form.note })
    if (!props.initial) {
      form.amount = ''
      form.note = ''
      amountInput.value?.focus()
    }
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Could not save. Try again.'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <form class="entry-form" @submit.prevent="submit" novalidate>
    <div class="seg" role="group" aria-label="Entry type">
      <button type="button" :aria-pressed="form.kind === 'expense'" @click="form.kind = 'expense'">Spent</button>
      <button type="button" :aria-pressed="form.kind === 'income'" @click="form.kind = 'income'">Earned</button>
    </div>
    <div class="field">
      <label :for="idPrefix + '-amount'">Amount</label>
      <input :id="idPrefix + '-amount'" ref="amountInput" v-model="form.amount" class="num" type="number"
        inputmode="decimal" min="0" step="0.01" placeholder="0.00" required />
    </div>
    <div class="field">
      <label :for="idPrefix + '-category'">Category</label>
      <select :id="idPrefix + '-category'" v-model.number="form.categoryId">
        <option v-for="c in options" :key="c.id" :value="c.id">{{ c.name }}</option>
      </select>
    </div>
    <div class="field">
      <label :for="idPrefix + '-date'">Date</label>
      <input :id="idPrefix + '-date'" v-model="form.date" type="date" required />
    </div>
    <div class="field field-wide">
      <label :for="idPrefix + '-note'">Note <span class="optional">optional</span></label>
      <input :id="idPrefix + '-note'" v-model="form.note" type="text" maxlength="255" placeholder="What was it for?" />
    </div>
    <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    <div class="form-actions">
      <slot name="extra" />
      <button class="btn btn-primary" type="submit" :disabled="busy">{{ submitLabel }}</button>
    </div>
  </form>
</template>
