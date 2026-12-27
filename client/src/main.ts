import { createApp } from 'vue'
import App from './App.vue'
import { router } from './router'
import { setUnauthorizedHandler } from './api'
import { state } from './store'
import './styles.css'

setUnauthorizedHandler(() => {
  state.user = null
  router.push({ name: 'login' })
})

createApp(App).use(router).mount('#app')
