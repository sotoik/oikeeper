<script setup lang="ts">
import { Check, EyeOff, Landmark, RefreshCw, Unplug } from 'lucide-vue-next'
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { api, message } from '../api'
import { dayLabel, money, monthKey, shiftMonth, todayStr } from '../format'
import { currency, loadCategories, state } from '../store'
import type { BankGroup, BankOption, BankStatus, Recurring, SyncResult } from '../types'

const countries = [
  ['CY', 'Cyprus'], ['FI', 'Finland'], ['FR', 'France'], ['DE', 'Germany'], ['GR', 'Greece'], ['IE', 'Ireland'],
  ['IT', 'Italy'], ['NL', 'Netherlands'], ['ES', 'Spain'], ['SE', 'Sweden'], ['GB', 'United Kingdom'],
]
// Start on the country used last time, else the browser's region, else the first in the list.
function startCountry() {
  const known = (code?: string | null) => (code && countries.some(([c]) => c === code) ? code : null)
  let saved: string | null = null
  try { saved = localStorage.getItem('oikeeper-bank-country') } catch { /* storage unavailable */ }
  let region: string | undefined
  try { region = new Intl.Locale(navigator.language).region } catch { /* unknown locale */ }
  return known(saved) ?? known(region) ?? countries[0][0]
}

const status = ref<BankStatus | null>(null)
const groups = ref<BankGroup[]>([])
const recurring = ref<Recurring[]>([])
const banks = ref<BankOption[]>([])
const country = ref(startCountry())
const bank = ref('')
const error = ref('')
const busy = ref('')
const result = ref<SyncResult | null>(null)
/** How far back to fetch: this month unless something older is picked. */
const range = ref<'month' | 'last' | 'three' | 'date'>('month')
const customFrom = ref(`${monthKey()}-01`)
const fromDate = computed(() => ({
  month: `${monthKey()}-01`,
  last: `${shiftMonth(monthKey(), -1)}-01`,
  three: `${shiftMonth(monthKey(), -2)}-01`,
  date: customFrom.value,
}[range.value]))
/** Category picked and "Always" ticked, per payee waiting for review. */
// The pick is a category id, or 'r' + a recurring item's id to merge the payments into that item.
const choice = reactive<Record<string, { categoryId: number | string; remember: boolean }>>({})
const keyOf = (g: BankGroup) => `${g.kind}|${g.payee}`
// Payees that start with one of the account's "one-off" prefixes (transfers between people, payment services
// that front many shops) rarely fit one category, so "Always" starts unticked for them.
const isOneOff = (payee: string) => (status.value?.settings.oneOffPrefixes ?? [])
  .some((p) => payee === p || payee.startsWith(p + ' ') || payee.startsWith(p + '*'))
const settingsDraft = reactive({ letterSwaps: '', oneOffPrefixes: '' })
const settingsSaved = ref(false)

const fmt = (n: number, code?: string) => money(n, code || currency())
const accounts = computed(() => status.value?.connections.flatMap((c) => c.accounts) ?? [])
const waiting = computed(() => groups.value.reduce((n, g) => n + g.count, 0))
const accountName = (a: BankStatus['connections'][number]['accounts'][number]) =>
  (a.name || (a.accountType === 'CARD' ? 'Card' : 'Account')) + (a.tail ? ` ···· ${a.tail}` : '')
const otherCurrency = computed(() => accounts.value.find((a) => a.currency && a.currency !== currency())?.currency)
const options = (kind: BankGroup['kind']) => state.categories.filter((c) => c.kind === kind)
const recurringFor = (kind: BankGroup['kind']) => recurring.value.filter((r) => r.kind === kind && r.active)
const when = (s: string | null) => (s
  ? new Date(s.replace(' ', 'T') + 'Z').toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  : 'never')
const until = (s: string) => new Date(s.replace(' ', 'T') + 'Z').toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })

async function run(name: string, fn: () => Promise<void>) {
  busy.value = name
  error.value = ''
  try { await fn() } catch (e) { error.value = message(e) } finally { busy.value = '' }
}

async function load() {
  const [s, rows, rec] = await Promise.all([
    api<BankStatus>('GET', '/bank'), api<BankGroup[]>('GET', '/bank/review'), api<Recurring[]>('GET', '/recurring'),
  ])
  status.value = s
  recurring.value = rec
  settingsDraft.letterSwaps = s.settings.letterSwaps
  settingsDraft.oneOffPrefixes = s.settings.oneOffPrefixes.join(', ')
  groups.value = rows
  for (const g of rows) choice[keyOf(g)] ??= { categoryId: '', remember: !isOneOff(g.payee) }
}

const loadBanks = () => run('banks', async () => {
  banks.value = []
  bank.value = ''
  banks.value = await api<BankOption[]>('GET', `/bank/banks?country=${country.value}`)
  bank.value = banks.value[0]?.name ?? ''
})

const connect = () => run('connect', async () => {
  const { url } = await api<{ url: string }>('POST', '/bank/connect', { name: bank.value, country: country.value })
  window.location.assign(url) // on to the bank's own sign-in page
})

const sync = () => run('sync', async () => {
  if (!fromDate.value) { error.value = 'Pick the date to fetch from.'; return }
  result.value = await api<SyncResult>('POST', '/bank/sync', { from: fromDate.value })
  await load()
})

const disconnect = (c: BankStatus['connections'][number]) => run('disconnect', async () => {
  if (!confirm(`Disconnect ${c.bankName}? Entries already added stay in your books.`)) return
  await api('DELETE', `/bank/connections/${c.id}`)
  await load()
  if (!status.value?.connections.length) await loadBanks()
})

const toggleAccount = (a: { id: number; enabled: boolean }) => run('account', async () => {
  await api('PATCH', `/bank/accounts/${a.id}`, { enabled: !a.enabled })
  await load()
})

const accept = (g: BankGroup) => run(`group-${keyOf(g)}`, async () => {
  const c = choice[keyOf(g)]
  if (!c.categoryId) { error.value = `Pick a category for ${g.label} first.`; return }
  const target = typeof c.categoryId === 'string' ? { recurringId: Number(c.categoryId.slice(1)) } : { categoryId: c.categoryId }
  await api('POST', '/bank/review', { payee: g.payee, kind: g.kind, ...target, remember: c.remember })
  await Promise.all([load(), loadCategories()])
})

const ignore = (g: BankGroup) => run(`group-${keyOf(g)}`, async () => {
  await api('POST', '/bank/review/ignore', { payee: g.payee, kind: g.kind })
  await load()
})

const saveSettings = () => run('settings', async () => {
  settingsSaved.value = false
  await api('PUT', '/bank/settings', {
    letterSwaps: settingsDraft.letterSwaps,
    oneOffPrefixes: settingsDraft.oneOffPrefixes.split(',').map((p) => p.trim()).filter(Boolean),
  })
  await load()
  settingsSaved.value = true
})

watch(country, (code) => {
  try { localStorage.setItem('oikeeper-bank-country', code) } catch { /* not remembered */ }
  loadBanks()
})
onMounted(() => run('load', async () => {
  await load()
  if (status.value?.configured && !status.value.connections.length) await loadBanks()
}))
</script>

<template>
  <div class="page-head">
    <h1>Bank</h1>
    <p class="muted">Fetch transactions from your bank and file them into categories. Access is read-only.</p>
  </div>

  <p v-if="error" class="form-error" role="alert">{{ error }}</p>

  <p v-if="status && !status.configured" class="empty">
    The bank connection is not set up on this server yet. Add the Enable Banking application ID and key file to the
    <code>.env</code> file and restart.
  </p>

  <template v-else-if="status">
    <section v-for="c in status.connections" :key="c.id" class="panel bank-card">
      <div class="bank-head">
        <span class="entry-icon in"><Landmark :size="18" aria-hidden="true" /></span>
        <span class="item-text">
          <span class="entry-title">{{ c.bankName }} <span v-if="c.expired" class="tag">Access expired</span></span>
          <span class="entry-note">{{ c.expired ? 'Connect again to renew access' : `Access until ${until(c.validUntil)}` }}</span>
        </span>
        <button class="btn btn-ghost" :disabled="!!busy" @click="disconnect(c)"><Unplug :size="16" aria-hidden="true" /> Disconnect</button>
      </div>
      <ul class="bank-accounts">
        <li v-for="a in c.accounts" :key="a.id" :class="{ off: !a.enabled }">
          <label class="check">
            <input type="checkbox" :checked="a.enabled" :disabled="!!busy" @change="toggleAccount(a)" />
            <span class="account-name">{{ accountName(a) }}</span> <span class="muted">{{ a.currency }}</span>
          </label>
          <span class="muted">{{ a.enabled ? `Last fetched ${when(a.lastSyncedAt)}` : 'Not included' }}</span>
        </li>
      </ul>
      <p v-if="c.accounts.length > 1" class="hint">
        Untick an account whose payments also appear in another one, such as a debit card and its current account, so
        nothing is counted twice.
      </p>
      <p v-if="otherCurrency" class="hint">
        This account is in {{ otherCurrency }} but your books are in {{ currency() }}. Amounts are added as they are, without conversion.
        Change the currency in the sidebar if these should match.
      </p>
      <div class="bank-actions">
        <label class="bank-range">
          <span class="sr-only">Fetch from</span>
          <select v-model="range">
            <option value="month">This month</option>
            <option value="last">Since last month</option>
            <option value="three">Last three months</option>
            <option value="date">From a date…</option>
          </select>
        </label>
        <input v-if="range === 'date'" v-model="customFrom" class="bank-from" type="date" :max="todayStr()" aria-label="Fetch from date" />
        <button class="btn btn-primary" :disabled="!!busy || c.expired" @click="sync">
          <RefreshCw :size="16" aria-hidden="true" /> {{ busy === 'sync' ? 'Fetching…' : 'Fetch transactions' }}
        </button>
        <p v-if="result" class="muted" role="status">
          <template v-if="!result.added && !result.matched && !result.toReview">Nothing new since {{ dayLabel(result.from) }}.</template>
          <template v-else>
            {{ result.added }} added by your rules · {{ result.matched }} matched to recurring entries · {{ result.toReview }} to review
          </template>
          <template v-if="result.pending"> · {{ result.pending }} still pending at the bank</template>
        </p>
      </div>
    </section>

    <section v-if="!status.connections.some((c) => !c.expired)" class="panel bank-card">
      <h2>{{ status.connections.length ? 'Connect again' : 'Connect a bank' }}</h2>
      <p class="muted">
        You approve access on your bank's own page. Your bank password is never typed into or seen by this app.
      </p>
      <form class="bank-connect" @submit.prevent="connect">
        <div class="field">
          <label for="bank-country">Country</label>
          <select id="bank-country" v-model="country">
            <option v-for="[code, label] in countries" :key="code" :value="code">{{ label }}</option>
          </select>
        </div>
        <div class="field">
          <label for="bank-name">Bank</label>
          <select id="bank-name" v-model="bank" :disabled="!banks.length">
            <option v-if="!banks.length" value="">{{ busy === 'banks' ? 'Loading…' : 'No banks available' }}</option>
            <option v-for="b in banks" :key="b.name">{{ b.name }}</option>
          </select>
        </div>
        <button class="btn btn-primary" type="submit" :disabled="!bank || !!busy">
          {{ busy === 'connect' ? 'Opening your bank…' : 'Continue to your bank' }}
        </button>
      </form>
    </section>

    <section v-if="groups.length" class="block" aria-labelledby="review-title">
      <div class="section-head">
        <h2 id="review-title">To review</h2>
        <span class="muted">{{ waiting }} transactions from {{ groups.length }} payees</span>
      </div>
      <div class="list">
        <div v-for="g in groups" :key="keyOf(g)" class="item review-item">
          <details class="item-text">
            <summary>
              <span class="entry-title">{{ g.label }}</span>
              <span class="entry-note">
                {{ g.count === 1 ? dayLabel(g.items[0].date) : `${g.count} transactions · ${dayLabel(g.items[g.count - 1].date)} to ${dayLabel(g.items[0].date)}` }}
              </span>
            </summary>
            <ul class="review-lines">
              <li v-for="t in g.items" :key="t.id">
                <span>{{ dayLabel(t.date) }}<template v-if="t.label !== g.label"> · {{ t.label }}</template></span>
                <span class="num">{{ fmt(t.amount, g.currency) }}</span>
              </li>
            </ul>
          </details>
          <span class="entry-amount" :class="g.kind === 'income' ? 'ink-in' : 'ink-out'">
            {{ g.kind === 'income' ? '+' : '−' }}{{ fmt(g.total, g.currency) }}
          </span>
          <span class="review-controls">
            <select v-model="choice[keyOf(g)].categoryId" :aria-label="`Category for ${g.label}`">
              <option value="" disabled>Category…</option>
              <optgroup v-if="recurringFor(g.kind).length" label="Merge with a recurring item">
                <option v-for="r in recurringFor(g.kind)" :key="r.id" :value="`r${r.id}`">
                  {{ r.note || r.categoryName }} ({{ fmt(r.amount) }})
                </option>
              </optgroup>
              <optgroup label="Categories">
                <option v-for="c in options(g.kind)" :key="c.id" :value="c.id">{{ c.name }}</option>
              </optgroup>
            </select>
            <label class="check" :title="`File future ${g.label} transactions in this category without asking`">
              <input v-model="choice[keyOf(g)].remember" type="checkbox" /> Always
            </label>
            <button class="btn btn-icon" :aria-label="`Add ${g.label}`" :disabled="!!busy" @click="accept(g)"><Check :size="18" /></button>
            <button class="btn btn-icon" :aria-label="`Ignore ${g.label}`" :disabled="!!busy" @click="ignore(g)"><EyeOff :size="18" /></button>
          </span>
        </div>
      </div>
      <p class="hint">
        The tick files every transaction in the row under the chosen category. “Always” also remembers it, so later fetches
        file that payee without asking. Picking a recurring item merges the payment into that item's entry for the month, with the bank's real amount and
        date, so it is not counted twice. Ignore is for things that are not earning or spending, such as moving money
        between your own accounts. Click a name to see the individual transactions.
      </p>
    </section>
    <p v-else-if="status.connections.length" class="empty">Nothing is waiting for review.</p>

    <details class="panel bank-settings">
      <summary>Matching settings</summary>
      <p class="muted">How your bank writes its descriptions. These are saved with your account.</p>
      <form class="stack" @submit.prevent="saveSettings">
        <div class="field">
          <label for="bank-prefixes">Payees not to remember by default</label>
          <input id="bank-prefixes" v-model="settingsDraft.oneOffPrefixes" maxlength="500" placeholder="PAYPAL, TRANSFER" />
          <p class="hint">
            Comma-separated beginnings of payee names. “Always” starts unticked for these, which suits transfers between
            people and payment services that cover many shops.
          </p>
        </div>
        <div class="field">
          <label for="bank-swaps">Letter swaps to undo</label>
          <input id="bank-swaps" v-model="settingsDraft.letterSwaps" maxlength="500" placeholder="Ж=x Я=r" />
          <p class="hint">
            For banks that replace some letters with look-alikes from another alphabet. Write each as the character, an
            equals sign and the letter it stands for, separated by spaces. Changing this regroups the review list.
          </p>
        </div>
        <div class="bank-actions">
          <button class="btn btn-primary" type="submit" :disabled="!!busy">Save settings</button>
          <span v-if="settingsSaved" class="muted" role="status">Saved.</span>
        </div>
      </form>
    </details>
  </template>
</template>
