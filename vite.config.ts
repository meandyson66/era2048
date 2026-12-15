import { defineConfig } from 'vite'

/** Relative base works for GitHub Pages and Capacitor WebView */
export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
  },
})
