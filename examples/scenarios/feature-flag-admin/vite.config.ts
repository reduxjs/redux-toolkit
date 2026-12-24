import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { mockApi } from './mock/server.ts'

const suspenseScreens: Record<string, string[]> = {
  query: [],
  mixed: ['detail'],
  suspense: ['audit', 'list', 'detail'],
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), mockApi()],
  define: {
    __SUSPENSE_SCREENS__: JSON.stringify(suspenseScreens[mode] ?? []),
  },
  build: mode === 'repro' ? { rolldownOptions: { input: 'repro.html' } } : {},
  server: { strictPort: true },
  preview: { strictPort: true },
}))
