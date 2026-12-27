<script setup lang="ts">
// The bank sends the browser back here after the approval step, with a one-time code in the address.
import { onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api, message } from '../api'

const route = useRoute()
const router = useRouter()
const error = ref('')

onMounted(async () => {
  const { code, state, error: refused } = route.query
  if (refused || typeof code !== 'string' || typeof state !== 'string') {
    error.value = refused === 'access_denied'
      ? 'Access was not approved at the bank, so nothing was connected.'
      : 'The bank did not complete the approval. Start the connection again.'
    return
  }
  try {
    await api('POST', '/bank/callback', { code, state })
    router.replace({ name: 'bank' })
  } catch (e) {
    error.value = message(e)
  }
})
</script>

<template>
  <div class="page-head">
    <h1>{{ error ? 'The bank was not connected' : 'Connecting your bank…' }}</h1>
    <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    <p v-else class="muted">Finishing the approval. This takes a few seconds.</p>
  </div>
  <RouterLink v-if="error" class="btn btn-primary" :to="{ name: 'bank' }">Back to Bank</RouterLink>
</template>
