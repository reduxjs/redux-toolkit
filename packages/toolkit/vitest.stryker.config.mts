import { defineConfig, mergeConfig } from 'vitest/config'
import base from './vitest.config.mts'

export default mergeConfig(
  base,
  defineConfig({
    test: {
      exclude: ['**/node_modules/**', '**/polling.test.tsx'],
      setupFiles: ['./vitest.stryker.setup.ts'],
    },
  }),
)
