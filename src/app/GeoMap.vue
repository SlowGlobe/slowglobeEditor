<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { Map as MapboxMap } from 'mapbox-gl'
import { boundsOf } from '../core/geo/features'
import { current, mapboxToken } from './session'
import {
  addDraftLayers,
  CLICK_LAYERS,
  ENGINE_MAPBOX_TOKEN,
  ENGINE_STYLE,
  SATELLITE_STYLE,
  withIdProps
} from './basemap'

const props = defineProps<{
  selected: string[]
  /** When true a click places a point instead of selecting a feature. */
  picking?: boolean
  /** A point being placed, shown as a marker. */
  pending?: [number, number]
  /** The trip's overview centre, shown as a blue marker. */
  overview?: [number, number]
}>()
const emit = defineEmits<{ toggle: [id: string]; pick: [lngLat: [number, number]] }>()

const el = ref<HTMLDivElement>()
const satellite = ref(false)
const error = ref('')
let alive = true
let map: MapboxMap | undefined
let marker: mapboxgl.Marker | undefined
let overviewMarker: mapboxgl.Marker | undefined
let ready = false
let fitted = false

function fit(animate = false) {
  const b = boundsOf(current.geojson)
  if (!map || !b) return
  map.fitBounds(
    [
      [b[0], b[1]],
      [b[2], b[3]]
    ],
    { padding: 40, duration: animate ? 600 : 0, maxZoom: 14 }
  )
  fitted = true
}

async function build() {
  if (!el.value) return
  const mapboxgl = (await import('mapbox-gl')).default
  await import('mapbox-gl/dist/mapbox-gl.css')
  // The tab may have closed while the library loaded.
  if (!el.value) return
  mapboxgl.accessToken = mapboxToken.value || ENGINE_MAPBOX_TOKEN
  const view = map && { center: map.getCenter(), zoom: map.getZoom() }
  map?.remove()
  ready = false
  error.value = ''
  map = new mapboxgl.Map({
    container: el.value,
    style: satellite.value ? SATELLITE_STYLE : ENGINE_STYLE,
    center: view?.center ?? [0, 20],
    zoom: view?.zoom ?? 1.5,
    attributionControl: false
  })
  map.addControl(new mapboxgl.NavigationControl({ showCompass: false }), 'top-right')
  map.on('error', (e) => (error.value = e.error?.message ?? 'Map error'))
  map.on('style.load', async () => {
    await addDraftLayers(map!, current.geojson)
    ready = true
    syncSelection()
    if (!fitted) fit()
    syncPending()
    syncOverview()
  })
  map.on('click', (e) => {
    if (props.picking) return emit('pick', [+e.lngLat.lng.toFixed(5), +e.lngLat.lat.toFixed(5)])
    const hit = map!.queryRenderedFeatures(e.point, {
      layers: CLICK_LAYERS.filter((l) => map!.getLayer(l))
    })[0]
    const id = hit?.properties?.sgid
    if (id) emit('toggle', id)
  })
  map.on('mousemove', (e) => {
    const over = map!.queryRenderedFeatures(e.point, {
      layers: CLICK_LAYERS.filter((l) => map!.getLayer(l))
    }).length
    map!.getCanvas().style.cursor = props.picking ? 'crosshair' : over ? 'pointer' : ''
  })
}

function syncData() {
  if (!ready) return
  ;(map!.getSource('draft') as mapboxgl.GeoJSONSource).setData(withIdProps(current.geojson))
}

async function syncPending() {
  marker?.remove()
  marker = undefined
  if (!map || !props.pending) return
  const target = map
  const mapboxgl = (await import('mapbox-gl')).default
  if (map !== target || !alive) return // the map was rebuilt or closed meanwhile
  marker = new mapboxgl.Marker({ color: '#893d3c' }).setLngLat(props.pending).addTo(map)
}

async function syncOverview() {
  overviewMarker?.remove()
  overviewMarker = undefined
  if (!map || !props.overview) return
  const target = map
  const mapboxgl = (await import('mapbox-gl')).default
  if (map !== target || !alive) return
  overviewMarker = new mapboxgl.Marker({ color: '#2b6cb0' }).setLngLat(props.overview).addTo(map)
}

/** Current camera, for "use this view" buttons. */
function getView() {
  if (!map) return undefined
  const c = map.getCenter()
  return {
    center: [+c.lng.toFixed(5), +c.lat.toFixed(5)] as [number, number],
    zoom: +map.getZoom().toFixed(1)
  }
}
defineExpose({ getView })

function syncSelection() {
  if (!ready) return
  map!.setFilter('draft-selected', ['in', ['get', 'sgid'], ['literal', props.selected]])
}

onMounted(build)
onBeforeUnmount(() => {
  alive = false
  map?.remove()
})
watch(() => [current.geojson], syncData, { deep: true })
watch(() => props.selected, syncSelection, { deep: true })
watch(() => props.pending, syncPending)
watch(() => props.overview, syncOverview, { deep: true })
watch(
  () => props.picking,
  (on) => map && (map.getCanvas().style.cursor = on ? 'crosshair' : '')
)
watch(mapboxToken, build)
watch(satellite, build)
// First features arriving after the map opened: show them.
watch(
  () => current.geojson.features.length,
  (n, old) => {
    if (n && !old) fit(true)
  }
)
</script>

<template>
  <div class="geomap">
    <div ref="el" class="canvas" data-test="geo-map" />
    <div class="tools">
      <button title="Zoom to everything" @click="fit(true)">Fit</button>
      <label class="inline"><input v-model="satellite" type="checkbox" /> Satellite</label>
    </div>
    <p v-if="error" class="warn">{{ error }}</p>
  </div>
</template>

<style scoped>
.geomap {
  position: relative;
  margin: 0.5rem 0;
}
.canvas {
  height: 22rem;
  border: 1px solid var(--line);
  border-radius: 8px;
  overflow: hidden;
}
.tools {
  position: absolute;
  left: 0.5rem;
  top: 0.5rem;
  display: flex;
  gap: 0.4rem;
  align-items: center;
  background: rgba(255, 255, 255, 0.9);
  padding: 0.2rem 0.4rem;
  border-radius: 6px;
  z-index: 1;
}
label.inline {
  display: flex;
  gap: 0.3rem;
  align-items: center;
  margin: 0;
}
label.inline input {
  width: auto;
}
</style>
