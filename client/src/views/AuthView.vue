<script setup lang="ts">
import { Eye, EyeOff, PiggyBank, Repeat, Target } from 'lucide-vue-next'
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { message } from '../api'
import { signIn } from '../store'

const router = useRouter()
const mode = ref<'login' | 'register'>('login')
const email = ref('')
const password = ref('')
const showPassword = ref(false)
const error = ref('')
const busy = ref(false)

const isLogin = computed(() => mode.value === 'login')
const points = [
  { icon: Target, text: 'Set a monthly budget per category and see what is left.' },
  { icon: Repeat, text: 'Salary, rent and subscriptions add themselves each month.' },
  { icon: PiggyBank, text: 'Watch your savings rate across the year.' },
]

function switchTo(next: 'login' | 'register') {
  mode.value = next
  error.value = ''
}

async function submit() {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim())) { error.value = 'Enter a valid email address.'; return }
  if (!isLogin.value && password.value.length < 8) { error.value = 'Use at least 8 characters for the password.'; return }
  if (!password.value) { error.value = 'Enter your password.'; return }
  busy.value = true
  error.value = ''
  try {
    await signIn(mode.value, email.value, password.value)
    router.push({ name: 'month' })
  } catch (e) {
    error.value = message(e)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="auth">
    <aside class="auth-side">
      <p class="brand"><span class="brand-oi">Oi</span>keeper</p>
      <div class="auth-pitch">
        <p class="auth-headline">Know where the month went.</p>
        <ul>
          <li v-for="p in points" :key="p.text">
            <span><component :is="p.icon" :size="18" aria-hidden="true" /></span>{{ p.text }}
          </li>
        </ul>
      </div>
    </aside>

    <main class="auth-main">
      <div class="auth-form">
        <p class="brand auth-brand-mobile"><span class="brand-oi">Oi</span>keeper</p>
        <div class="seg" role="group" aria-label="Sign in or create an account">
          <button type="button" :aria-pressed="isLogin" @click="switchTo('login')">Sign in</button>
          <button type="button" :aria-pressed="!isLogin" @click="switchTo('register')">Create account</button>
        </div>
        <div class="page-head">
          <h1>{{ isLogin ? 'Welcome back' : 'Start your books' }}</h1>
          <p class="muted">
            {{ isLogin ? 'Sign in to pick up where you left off.' : 'An email and a password are all you need.' }}
          </p>
        </div>
        <form class="stack" novalidate @submit.prevent="submit">
          <div class="field">
            <label for="auth-email">Email</label>
            <input id="auth-email" v-model="email" type="email" autocomplete="email" inputmode="email" required />
          </div>
          <div class="field">
            <label for="auth-password">Password</label>
            <div class="password-field">
              <input id="auth-password" v-model="password" :type="showPassword ? 'text' : 'password'" required
                :autocomplete="isLogin ? 'current-password' : 'new-password'" />
              <button type="button" class="btn btn-icon" :aria-label="showPassword ? 'Hide password' : 'Show password'"
                :aria-pressed="showPassword" @click="showPassword = !showPassword">
                <component :is="showPassword ? EyeOff : Eye" :size="18" />
              </button>
            </div>
            <p v-if="!isLogin" class="hint">At least 8 characters.</p>
          </div>
          <p v-if="error" class="form-error" role="alert">{{ error }}</p>
          <button class="btn btn-primary btn-block auth-submit" type="submit" :disabled="busy">
            {{ isLogin ? 'Sign in' : 'Create account' }}
          </button>
        </form>
        <p class="auth-switch">
          <template v-if="isLogin">New here? <button class="link" @click="switchTo('register')">Create an account</button></template>
          <template v-else>Already have an account? <button class="link" @click="switchTo('login')">Sign in</button></template>
        </p>
      </div>
    </main>
  </div>
</template>
