<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import type { Map as MapboxMap } from 'mapbox-gl'
import { boundsOf } from '../core/geo/features'
import { current, mapboxToken } from './session'
import { ENGINE_MAPBOX_TOKEN, ENGINE_STYLE, SATELLITE_STYLE } from './basemap'

export interface View {
  center: [number, number]
  zoom: number
  pitch: number
  bearing: number
}

const props = defineProps<{ fit?: string[] | 'all'; start?: Partial<View>; satellite?: boolean }>()
const emit = defineEmits<{ use: [view: View]; pick: [lngLat: [number, number]] }>()

const el = ref<HTMLDivElement>()
const failed = ref('')
let map: MapboxMap | undefined

async function init() {
  if (!el.value) return
  failed.value = ''
  try {
    const mapboxgl = (await import('mapbox-gl')).default
    await import('mapbox-gl/dist/mapbox-gl.css')
    mapboxgl.accessToken = mapboxToken.value || ENGINE_MAPBOX_TOKEN
    map?.remove()
    map = new mapboxgl.Map({
      container: el.value,
      style: props.satellite ? SATELLITE_STYLE : ENGINE_STYLE,
      center: props.start?.center ?? [0, 20],
      zoom: props.start?.zoom ?? 2,
      pitch: props.start?.pitch ?? 0,
      bearing: props.start?.bearing ?? 0
    })
    map.on('error', (e) => (failed.value = e.error?.message ?? 'Map error'))
    map.on('click', (e) => emit('pick', [e.lngLat.lng, e.lngLat.lat]))
    map.on('load', () => {
      map!.addSource('draft', { type: 'geojson', data: current.geojson })
      map!.addLayer({
        id: 'draft-lines',
        type: 'line',
        source: 'draft',
        filter: ['==', '$type', 'LineString'],
        paint: { 'line-color': '#893d3c', 'line-width': 3 }
      })
      map!.addLayer({
        id: 'draft-points',
        type: 'circle',
        source: 'draft',
        filter: ['==', '$type', 'Point'],
        paint: { 'circle-color': '#893d3c', 'circle-radius': 6 }
      })
      const ids = props.fit === 'all' ? undefined : props.fit
      const b = props.fit ? boundsOf(current.geojson, ids) : undefined
      if (b && !props.start?.center)
        map!.fitBounds(
          [
            [b[0], b[1]],
            [b[2], b[3]]
          ],
          { padding: 40, duration: 0 }
        )
    })
  } catch (e) {
    failed.value = (e as Error).message
  }
}

function useView() {
  if (!map) return
  const c = map.getCenter()
  emit('use', {
    center: [+c.lng.toFixed(5), +c.lat.toFixed(5)],
    zoom: +map.getZoom().toFixed(2),
    pitch: Math.round(map.getPitch()),
    bearing: Math.round(map.getBearing())
  })
}

onMounted(init)
onBeforeUnmount(() => map?.remove())
</script>

<template>
  <div class="picker">
    <div ref="el" class="map" />
    <p v-if="failed" class="warn">{{ failed }}</p>
    <p class="row">
      <button class="primary" data-test="use-view" @click="useView">Use this view</button>
    </p>
  </div>
</template>

<style scoped>
.map {
  height: 16rem;
  border-radius: 8px;
  border: 1px solid var(--line);
}
.tokenbox {
  border: 1px dashed var(--line);
  border-radius: 8px;
  padding: 0.5rem;
}
</style>
