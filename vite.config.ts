import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { VitePWA } from 'vite-plugin-pwa'
import { resolve } from 'node:path'
import { realpathSync } from 'node:fs'

const dirname = realpathSync('.')

// The engine is a submodule. Its source files import `@/...` and `~/...`, so those aliases point at
// the engine and at an empty stub trips folder. The editor's own code uses relative imports.
export default defineConfig({
  // Engine components reference /images/... (stamps, icons, map sprites) from the engine's public folder.
  publicDir: resolve(dirname, 'engine/public'),
  resolve: {
    alias: {
      '~': resolve(dirname, 'src/engine-stub'),
      '@': resolve(dirname, 'engine/src')
    }
  },
  build: {
    rollupOptions: {
      input: { main: resolve(dirname, 'index.html'), preview: resolve(dirname, 'preview.html') }
    }
  },
  plugins: [
    vue({
      template: { compilerOptions: { isCustomElement: (tag) => tag.startsWith('iconify-') } }
    }),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'Slow Globe Editor',
        short_name: 'SG Editor',
        description: 'Write Slow Globe posts anywhere',
        theme_color: '#893d3c',
        background_color: '#dad2b4',
        icons: [
          { src: '/images/logoStamp.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }
        ]
      },
      workbox: {
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        navigateFallbackDenylist: [/^\/preview\.html/]
      }
    })
  ]
})
