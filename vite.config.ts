import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [tailwindcss()],
  server: {
    host: true,
    port: 5173,
    allowedHosts: true,
    proxy: {
      '^/[?](?:[^&]*&)*join(?:=|&|$)': {
        target: 'http://127.0.0.1:4173',
        changeOrigin: true,
        rewrite: (path) => path.replace('/', '/api/join'),
      },
      '/api': {
        target: 'http://127.0.0.1:4173',
        changeOrigin: true,
      },
    },
  },
  preview: {
    host: true,
    port: 4173,
    allowedHosts: true,
  },
})
