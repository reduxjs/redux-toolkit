import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const mockServer = 'http://localhost:4310'

export default defineConfig({
  plugins: [react()],
  build: {
    rolldownOptions: { input: ['index.html', 'repro.html'] },
  },
  server: {
    proxy: {
      '/api': mockServer,
      '/__control': mockServer,
      '/__log': mockServer,
    },
  },
})
