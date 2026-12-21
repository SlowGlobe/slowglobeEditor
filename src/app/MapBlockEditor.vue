<script setup lang="ts">
import { computed, ref } from 'vue'
import type {
  EmbedBlock,
  MapCutoutBlock,
  MapFollowBlock,
  MapOrbitBlock,
  Reveal,
  Satellite
} from '../core/types'
import { current } from './session'
import { normalizeSpotifyUrl } from '../core/embed'
import MapPicker, { type View } from './MapPicker.vue'

type MapBlock = MapCutoutBlock | MapOrbitBlock | MapFollowBlock | EmbedBlock
const props = defineProps<{ block: MapBlock }>()
const showMap = ref(false)
const embedNote = ref('')

const feats = computed(() => current.geojson.features)
const label = (f: (typeof feats.value)[number]) =>
  (f.properties?.sg as { label?: string } | undefined)?.label ??
  (f.properties?.name as string) ??
  String(f.id)
const lines = computed(() => feats.value.filter((f) => f.geometry?.type === 'LineString'))
const points = computed(() => feats.value.filter((f) => f.geometry?.type === 'Point'))

const cutout = computed(() => props.block as MapCutoutBlock)
const orbit = computed(() => props.block as MapOrbitBlock)
const follow = computed(() => props.block as MapFollowBlock)
const embed = computed(() => props.block as EmbedBlock)

// "satellite" is false / true / 'contours'; a select can only hold strings.
const sat = computed({
  get: () => String((props.block as { satellite?: Satellite }).satellite ?? 'off'),
  set: (v: string) => {
    const b = props.block as { satellite?: Satellite }
    if (v === 'off') delete b.satellite
    else b.satellite = v === 'contours' ? 'contours' : true
  }
})

// Fit: all features, a chosen few, or leave the camera alone.
const fitMode = computed({
  get: () => (!cutout.value.fit ? 'none' : cutout.value.fit === 'all' ? 'all' : 'some'),
  set: (v: string) => {
    if (v === 'none') delete cutout.value.fit
    else cutout.value.fit = v === 'all' ? 'all' : { features: [] }
  }
})
const fitIds = computed(() =>
  typeof cutout.value.fit === 'object' ? cutout.value.fit.features : []
)
function toggleFit(id: string) {
  const fit = cutout.value.fit
  if (typeof fit !== 'object') return
  fit.features = fit.features.includes(id)
    ? fit.features.filter((x) => x !== id)
    : [...fit.features, id]
}

type RevealMode = 'none' | 'upTo' | 'range' | 'only'
const revealMode = computed<RevealMode>({
  get: () => {
    const r = cutout.value.reveal
    if (r === undefined) return 'none'
    if (typeof r === 'number') return 'upTo'
    if (Array.isArray(r)) return 'range'
    return 'only'
  },
  set: (m) => {
    const cur = revealOrder.value
    const map: Record<RevealMode, Reveal | undefined> = {
      none: undefined,
      upTo: cur,
      range: [cur, cur],
      only: { order: cur, onlyCurrent: true }
    }
    if (map[m] === undefined) delete cutout.value.reveal
    else cutout.value.reveal = map[m]
  }
})
const revealOrder = computed({
  get: () => {
    const r = cutout.value.reveal
    return typeof r === 'number' ? r : Array.isArray(r) ? r[0] : (r?.order ?? 0)
  },
  set: (n: number) => {
    const r = cutout.value.reveal
    if (typeof r === 'number') cutout.value.reveal = n
    else if (Array.isArray(r)) cutout.value.reveal = [n, r[1]]
    else if (r) cutout.value.reveal = { ...r, order: n }
  }
})
const revealEnd = computed({
  get: () => (Array.isArray(cutout.value.reveal) ? cutout.value.reveal[1] : 0),
  set: (n: number) => {
    const r = cutout.value.reveal
    if (Array.isArray(r)) cutout.value.reveal = [r[0], n]
  }
})

function numField(obj: object, key: string, raw: string) {
  const o = obj as Record<string, unknown>
  if (raw === '') delete o[key]
  else o[key] = Number(raw)
}
const camera = computed(() => cutout.value.camera ?? {})
function setCamera(key: 'zoom' | 'pitch' | 'bearing', raw: string) {
  const cam = (cutout.value.camera ??= {})
  if (raw === '') delete cam[key]
  else cam[key] = Number(raw)
  if (!Object.keys(cam).length) delete cutout.value.camera
}

function useView(v: View) {
  if (props.block.type === 'mapCutout') cutout.value.camera = { ...v }
  else if (props.block.type === 'mapOrbit') {
    delete orbit.value.point
    orbit.value.center = v.center
    orbit.value.zoom = v.zoom
    orbit.value.pitch = v.pitch
  }
}

function setEmbedUrl(raw: string) {
  const norm = embed.value.provider === 'spotify' ? normalizeSpotifyUrl(raw) : raw
  embed.value.url = norm ?? raw
  embedNote.value =
    norm || embed.value.provider !== 'spotify'
      ? ''
      : "That doesn't look like a Spotify link, e.g. https://open.spotify.com/track/…"
}
const orbitSource = computed({
  get: () => (orbit.value.point ? orbit.value.point : ''),
  set: (id: string) => {
    if (id) {
      orbit.value.point = id
      delete orbit.value.center
    } else {
      delete orbit.value.point
      orbit.value.center ??= [0, 0]
    }
  }
})
</script>

<template>
  <div class="mapblock" :data-test="`block-${block.type}`">
    <!-- Map: cutout -->
    <template v-if="block.type === 'mapCutout'">
      <label
        >Fit the view to
        <select v-model="fitMode" data-test="fit-mode">
          <option value="all">all tracks</option>
          <option value="some">chosen tracks</option>
          <option value="none">nothing (use the camera below)</option>
        </select>
      </label>
      <div v-if="fitMode === 'some'" class="checks" data-test="fit-list">
        <label v-for="f in feats" :key="String(f.id)" class="inline"
          ><input
            type="checkbox"
            :checked="fitIds.includes(f.id as string)"
            @change="toggleFit(f.id as string)"
          />
          {{ label(f) }}</label
        >
        <span v-if="!feats.length" class="muted">Import map data first.</span>
      </div>
      <label
        >Reveal
        <select v-model="revealMode">
          <option value="none">everything</option>
          <option value="upTo">up to step</option>
          <option value="range">steps from–to</option>
          <option value="only">only this step</option>
        </select>
      </label>
      <div v-if="revealMode !== 'none'" class="row">
        <label
          >{{ revealMode === 'range' ? 'From' : 'Step (order)' }}
          <input v-model.number="revealOrder" type="number"
        /></label>
        <label v-if="revealMode === 'range'"
          >To <input v-model.number="revealEnd" type="number"
        /></label>
      </div>
      <div class="row">
        <label
          >Zoom
          <input
            type="number"
            step="0.1"
            :value="camera.zoom ?? ''"
            @change="setCamera('zoom', ($event.target as HTMLInputElement).value)"
        /></label>
        <label
          >Pitch
          <input
            type="number"
            :value="camera.pitch ?? ''"
            @change="setCamera('pitch', ($event.target as HTMLInputElement).value)"
        /></label>
        <label
          >Bearing
          <input
            type="number"
            :value="camera.bearing ?? ''"
            @change="setCamera('bearing', ($event.target as HTMLInputElement).value)"
        /></label>
      </div>
      <p v-if="camera.center" class="muted">Centre {{ camera.center.join(', ') }}</p>
    </template>

    <!-- Map: orbit -->
    <template v-else-if="block.type === 'mapOrbit'">
      <label
        >Centre on
        <select v-model="orbitSource" data-test="orbit-source">
          <option value="">a fixed position</option>
          <option v-for="f in points" :key="String(f.id)" :value="f.id as string">
            {{ label(f) }}
          </option>
        </select>
      </label>
      <div v-if="!orbit.point && orbit.center" class="row">
        <label
          >Longitude
          <input
            type="number"
            step="any"
            :value="orbit.center[0]"
            @change="
              orbit.center = [Number(($event.target as HTMLInputElement).value), orbit.center![1]]
            "
        /></label>
        <label
          >Latitude
          <input
            type="number"
            step="any"
            :value="orbit.center[1]"
            @change="
              orbit.center = [orbit.center![0], Number(($event.target as HTMLInputElement).value)]
            "
        /></label>
      </div>
      <div class="row">
        <label
          >Zoom
          <input
            type="number"
            step="0.1"
            :value="orbit.zoom ?? ''"
            @change="numField(orbit, 'zoom', ($event.target as HTMLInputElement).value)"
        /></label>
        <label
          >Pitch
          <input
            type="number"
            :value="orbit.pitch ?? ''"
            @change="numField(orbit, 'pitch', ($event.target as HTMLInputElement).value)"
        /></label>
        <label
          >Vanishing offset
          <input
            type="number"
            :value="orbit.vanishingOffset ?? ''"
            @change="numField(orbit, 'vanishingOffset', ($event.target as HTMLInputElement).value)"
        /></label>
      </div>
      <label class="inline"
        ><input v-model="orbit.hideMarker" type="checkbox" /> Hide the marker</label
      >
    </template>

    <!-- Map: follow -->
    <template v-else-if="block.type === 'mapFollow'">
      <label
        >Track
        <select v-model="follow.feature" data-test="follow-feature">
          <option v-for="f in lines" :key="String(f.id)" :value="f.id as string">
            {{ label(f) }}
          </option>
          <option v-if="!lines.some((f) => f.id === follow.feature)" :value="follow.feature">
            (pick a track)
          </option>
        </select>
      </label>
      <div class="checks">
        <label class="inline"
          ><input v-model="follow.follow" type="checkbox" /> Follow the camera along</label
        >
        <label class="inline"
          ><input v-model="follow.overview" type="checkbox" /> Overview first</label
        >
        <label class="inline"
          ><input v-model="follow.useTime" type="checkbox" /> Use real time</label
        >
        <label class="inline"><input v-model="follow.showTime" type="checkbox" /> Show time</label>
        <label class="inline"
          ><input v-model="follow.showDistance" type="checkbox" /> Show distance</label
        >
        <label class="inline"
          ><input v-model="follow.noPreScroll" type="checkbox" /> No pre-scroll</label
        >
        <label class="inline"
          ><input v-model="follow.dynamicLighting" type="checkbox" /> Dynamic lighting</label
        >
      </div>
      <div class="row">
        <label
          >Zoom
          <input
            type="number"
            step="0.1"
            :value="follow.followZoom ?? ''"
            @change="numField(follow, 'followZoom', ($event.target as HTMLInputElement).value)"
        /></label>
        <label
          >Pitch
          <input
            type="number"
            :value="follow.followPitch ?? ''"
            @change="numField(follow, 'followPitch', ($event.target as HTMLInputElement).value)"
        /></label>
        <label
          >Lock bearing
          <input
            type="number"
            :value="follow.lockBearing ?? ''"
            @change="numField(follow, 'lockBearing', ($event.target as HTMLInputElement).value)"
        /></label>
      </div>
    </template>

    <!-- Embed -->
    <template v-else-if="block.type === 'embed'">
      <div class="row">
        <label
          >Provider
          <select v-model="embed.provider">
            <option value="spotify">Spotify</option>
            <option value="bandcamp">Bandcamp</option>
          </select>
        </label>
        <label class="inline" style="align-self: end"
          ><input v-model="embed.small" type="checkbox" /> Small player</label
        >
      </div>
      <label
        >Link
        <input
          :value="embed.url"
          placeholder="https://open.spotify.com/track/…"
          data-test="embed-url"
          @change="setEmbedUrl(($event.target as HTMLInputElement).value)"
      /></label>
      <p v-if="embed.provider === 'spotify' && embed.url" class="muted">
        Using <code>{{ embed.url }}</code>
      </p>
      <p v-if="embed.provider === 'bandcamp'" class="warn">
        This engine's Bandcamp player ignores the link; it shows a fixed demo album.
      </p>
      <p v-if="embedNote" class="warn">{{ embedNote }}</p>
    </template>

    <template v-if="block.type !== 'embed'">
      <label
        >Satellite layers
        <select v-model="sat">
          <option value="off">off</option>
          <option value="true">satellite</option>
          <option value="contours">contours + hillshade</option>
        </select>
      </label>
    </template>

    <p v-if="block.type === 'mapCutout' || block.type === 'mapOrbit'">
      <button data-test="toggle-picker" @click="showMap = !showMap">
        {{ showMap ? 'Hide map' : 'Pick the view on the map' }}
      </button>
    </p>
    <MapPicker
      v-if="showMap"
      :fit="
        block.type === 'mapCutout'
          ? cutout.fit === 'all'
            ? 'all'
            : typeof cutout.fit === 'object'
              ? cutout.fit.features
              : undefined
          : undefined
      "
      :start="
        block.type === 'mapCutout'
          ? cutout.camera
          : block.type === 'mapOrbit'
            ? { center: orbit.center, zoom: orbit.zoom, pitch: orbit.pitch }
            : undefined
      "
      :satellite="sat !== 'off'"
      @use="useView"
      @pick="(ll) => block.type === 'mapOrbit' && ((orbit.center = ll), delete orbit.point)"
    />
  </div>
</template>

<style scoped>
.checks {
  display: flex;
  flex-wrap: wrap;
  gap: 0.2rem 1rem;
  margin: 0.3rem 0;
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
.mapblock label {
  font-size: 0.8rem;
}
</style>
