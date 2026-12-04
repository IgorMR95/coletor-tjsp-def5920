import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'

// O site reaproveita as telas e o motor do app desktop (../src) sem copiá-los.
// `dedupe` faz os imports desses arquivos (react, recharts...) resolverem para web/node_modules.
const r = (p: string): string => fileURLToPath(new URL(p, import.meta.url))

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@shared': r('../src/shared'),
      '@app': r('../src/renderer/src'),
      '@main': r('../src/main')
    },
    dedupe: ['react', 'react-dom', 'lucide-react', 'recharts', 'xlsx']
  },
  server: { fs: { allow: [r('..')] } },
  build: { outDir: 'dist', chunkSizeWarningLimit: 2500 }
})
