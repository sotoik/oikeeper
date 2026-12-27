import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  root: 'client',
  envDir: '..', // one .env for server and client; only VITE_ values reach the browser
  plugins: [vue()],
  server: { port: 5173, strictPort: true, proxy: { '/api': 'http://localhost:3001' } },
  build: { outDir: '../dist', emptyOutDir: true },
})
