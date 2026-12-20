import { defineConfig } from 'vite'

export default defineConfig({
  build: {
    ssr: 'apps/server/src/main.ts',
    outDir: 'dist-server',
    target: 'node24',
    emptyOutDir: true,
    rollupOptions: {
      external: [/^node:/],
    },
  },
  ssr: {
    noExternal: true,
  },
})
