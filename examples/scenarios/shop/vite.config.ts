import { defineConfig } from 'vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'
import { nitro } from 'nitro/vite'

export default defineConfig(({ mode }) => ({
  server: { port: 4340, strictPort: true },
  plugins: [
    tanstackStart(),
    nitro({
      output: { dir: mode === 'docs' ? '.output-docs' : '.output' },
    }),
    viteReact(),
  ],
}))
