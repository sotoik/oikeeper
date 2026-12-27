<script setup lang="ts">
// Privacy notice and terms for this installation. Public pages: no sign-in needed.
import { computed } from 'vue'
import { useRoute } from 'vue-router'

const route = useRoute()
const contact = import.meta.env.VITE_CONTACT_EMAIL as string | undefined
const isPrivacy = computed(() => route.name === 'privacy')
</script>

<template>
  <article class="legal">
    <RouterLink to="/" class="brand"><span class="brand-oi">Oi</span>keeper</RouterLink>

    <template v-if="isPrivacy">
      <h1>Privacy notice</h1>
      <p>
        Oikeeper is a private, single-user expense tracker. It runs on its owner's own computer and is not offered to the public.
      </p>
      <h2>What data it handles</h2>
      <p>
        With the owner's approval at the bank, Oikeeper retrieves account details and transactions from the owner's own bank
        accounts through Enable Banking, a licensed account information service provider. Access is read-only: Oikeeper cannot
        make payments or move money.
      </p>
      <h2>Where the data is kept</h2>
      <p>
        The data is stored only in a database on the owner's computer. It is not shared with, sold to or sent to anyone else.
        Bank sign-in details are entered on the bank's own pages and are never seen or stored by Oikeeper.
      </p>
      <h2>Withdrawing access</h2>
      <p>
        Access to a bank account can be ended at any time from the Bank screen in Oikeeper, from the bank's own settings, or at
        <a href="https://enablebanking.com/data-sharing-consents/" rel="noopener">enablebanking.com/data-sharing-consents</a>.
        Entries already recorded stay in the owner's books until the owner deletes them.
      </p>
      <h2>Contact</h2>
      <p v-if="contact">For any data protection question, write to <a :href="`mailto:${contact}`">{{ contact }}</a>.</p>
      <p v-else>For any data protection question, contact the owner of this installation.</p>
      <p class="muted">See also the <RouterLink to="/terms">terms of use</RouterLink>.</p>
    </template>

    <template v-else>
      <h1>Terms of use</h1>
      <p>
        Oikeeper is for the personal use of its owner only. It is not a service offered to the public and has no other users.
      </p>
      <h2>Use</h2>
      <p>
        The owner uses Oikeeper to record income and spending and to read transactions from their own bank accounts. Only
        accounts the owner holds and has approved at the bank are connected.
      </p>
      <h2>No advice, no warranty</h2>
      <p>
        Figures, budgets and projections in Oikeeper are a personal record and an estimate. They are not financial advice, and
        the software is provided as it is, without any warranty.
      </p>
      <h2>Contact</h2>
      <p v-if="contact">Questions about these terms: <a :href="`mailto:${contact}`">{{ contact }}</a>.</p>
      <p v-else>Questions about these terms go to the owner of this installation.</p>
      <p class="muted">See also the <RouterLink to="/privacy">privacy notice</RouterLink>.</p>
    </template>
  </article>
</template>
