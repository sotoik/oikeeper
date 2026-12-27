<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{
  /** Share of income spent, as a whole percentage. */
  pct: number
  label: string
  amount: string
  negative?: boolean
  note?: string
  earned: string
  spent: string
}>()

// Green while healthy, amber from 80%, coral at 100% or more.
const ringState = computed(() => (props.pct >= 100 ? 'over' : props.pct >= 80 ? 'near' : 'ok'))
const CIRC = 2 * Math.PI * 45
const offset = computed(() => CIRC * (1 - Math.min(Math.max(props.pct, 0), 100) / 100))
</script>

<template>
  <section class="hero" aria-label="Summary">
    <div class="hero-main">
      <div class="ring" :class="ringState">
        <div class="ring-chart" role="img" :aria-label="`${pct}% of income spent`">
          <svg viewBox="0 0 100 100" aria-hidden="true">
            <circle class="ring-track" cx="50" cy="50" r="45" fill="none" stroke-width="6" />
            <circle class="ring-value" cx="50" cy="50" r="45" fill="none" stroke-width="6"
              :stroke-dasharray="CIRC" :stroke-dashoffset="offset" />
          </svg>
          <span class="ring-pct">{{ pct }}%</span>
        </div>
        <span class="ring-label">{{ pct }}% of income spent</span>
      </div>
      <div class="hero-left">
        <span class="eyebrow">{{ label }}</span>
        <span class="hero-figure" :class="{ neg: negative }">{{ amount }}</span>
        <span v-if="note" class="hero-note">{{ note }}</span>
      </div>
    </div>
    <div class="hero-divider" aria-hidden="true"></div>
    <div class="hero-side">
      <div><span class="eyebrow">Earned</span><strong class="ink-in">+{{ earned }}</strong></div>
      <div><span class="eyebrow">Spent</span><strong class="ink-out">−{{ spent }}</strong></div>
    </div>
  </section>
</template>
