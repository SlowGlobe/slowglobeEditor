import { defineConfig } from 'vitest/config'
import { resolve } from 'node:path'

export default defineConfig({
  // Engine helpers (timezone handling) are reused through the same alias the app build uses.
  resolve: { alias: { '@': resolve(__dirname, 'engine/src') } },
  test: { include: ['tests/**/*.test.ts', 'src/**/*.test.ts'], environment: 'node' }
})
