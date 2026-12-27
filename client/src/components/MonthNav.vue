<script setup lang="ts">
import { ChevronLeft, ChevronRight } from 'lucide-vue-next'
import { monthKey, monthLabel, shiftMonth } from '../format'
import { state } from '../store'
</script>

<template>
  <div class="month-nav">
    <button class="btn btn-icon" aria-label="Previous month" @click="state.month = shiftMonth(state.month, -1)">
      <ChevronLeft :size="22" />
    </button>
    <h1>{{ monthLabel(state.month) }}</h1>
    <button class="btn btn-icon" aria-label="Next month" @click="state.month = shiftMonth(state.month, 1)">
      <ChevronRight :size="22" />
    </button>
    <button v-if="state.month !== monthKey()" class="btn btn-ghost" @click="state.month = monthKey()">This month</button>
  </div>
</template>
