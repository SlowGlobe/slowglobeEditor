// Runs inside an iframe so the engine's global CSS can't leak into the editor UI.
import '@/assets/main.css'
import 'iconify-icon'
import 'mapbox-gl/dist/mapbox-gl.css'
import { createApp } from 'vue'
import PreviewApp from './PreviewApp.vue'

createApp(PreviewApp).mount('#app')
