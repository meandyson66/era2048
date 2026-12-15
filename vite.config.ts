import { defineConfig } from 'vite'

// GitHub Pages: /era2048/ ; Capacitor / local: ./
const isPages = process.env.GITHUB_PAGES === 'true'

export default defineConfig({
  base: isPages ? '/era2048/' : './',
})
