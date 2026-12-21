<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import type { Feature, LineString } from 'geojson'
import { current, geoError, importGeoFiles, importGeoText } from './session'
import { addPoint, moveFeature, removeFeature, setFeatureProps } from '../core/geo/features'
import {
  isLine,
  lineStats,
  mergeLines,
  POINT_ICONS,
  previewSimplify,
  simplifyLine,
  trimLine,
  TRACK_TYPES,
  type LineFeature
} from '../core/geo/lines'
import { applySuggestions, suggestCoordsFromTracks } from '../core/geo/photoCoords'
import GeoMap from './GeoMap.vue'
import { isDefaultOverview, suggestOverview } from '../core/geo/features'

const selected = ref<string[]>([])
const open = ref<{ id: string; tool: 'trim' | 'simplify' } | null>(null)
const trim = reactive({ from: 0, to: 0 })
const tolerance = ref(10)
const paste = ref('')
const placing = ref(false)
const geoMap = ref<InstanceType<typeof GeoMap>>()

const overview = computed(() => current.post!.trip.overview)
function setOverview(center: [number, number], zoom: number) {
  overview.value.center = center
  overview.value.zoom = zoom
}
function overviewFromView() {
  const v = geoMap.value?.getView()
  if (v) setOverview(v.center, Math.round(v.zoom))
}
function overviewFromData() {
  const s = suggestOverview(current.geojson)
  if (s) setOverview(s.center, s.zoom)
  else message.value = 'Import some map data first'
}
function onOverviewField(i: 0 | 1, raw: string) {
  const n = Number(raw)
  if (raw.trim() === '' || !Number.isFinite(n)) return
  overview.value.center[i] = n
}
const pt = reactive({ lng: '', lat: '', name: '', icon: 'campsite' })
const offset = ref(0)
const message = ref('')

const features = computed(() => current.geojson.features)
const label = (f: Feature) =>
  (f.properties?.sg as { label?: string } | undefined)?.label ??
  (f.properties?.name as string) ??
  String(f.id)
const idOf = (f: Feature) => f.id as string

function toggle(id: string) {
  selected.value = selected.value.includes(id)
    ? selected.value.filter((s) => s !== id)
    : [...selected.value, id]
}

async function pick(e: Event) {
  const input = e.target as HTMLInputElement
  await importGeoFiles([...(input.files ?? [])])
  input.value = ''
}

function importPaste() {
  importGeoText('pasted.geojson', paste.value)
  if (!geoError.value) paste.value = ''
}

function merge() {
  try {
    const order = features.value.map(idOf).filter((id) => selected.value.includes(id))
    const merged = mergeLines(current.geojson, order)
    selected.value = [merged.id as string]
    message.value = ''
  } catch (e) {
    message.value = (e as Error).message
  }
}

function openTool(f: Feature, tool: 'trim' | 'simplify') {
  const id = idOf(f)
  if (open.value?.id === id && open.value.tool === tool) return (open.value = null)
  open.value = { id, tool }
  if (isLine(f)) {
    trim.from = 0
    trim.to = f.geometry.coordinates.length - 1
  }
}

const openLine = computed(() => {
  const f = features.value.find((x) => x.id === open.value?.id)
  return f && isLine(f) ? (f as LineFeature) : undefined
})
const simplifyPreview = computed(() =>
  openLine.value ? previewSimplify(openLine.value, tolerance.value) : undefined
)

function applyTool() {
  const f = openLine.value
  if (!f) return
  try {
    if (open.value!.tool === 'trim') trimLine(f, trim.from, trim.to)
    else simplifyLine(f, tolerance.value)
    open.value = null
    message.value = ''
  } catch (e) {
    message.value = (e as Error).message
  }
}

const pending = computed<[number, number] | undefined>(() => {
  const lng = Number(pt.lng)
  const lat = Number(pt.lat)
  return pt.lng !== '' && pt.lat !== '' && Number.isFinite(lng) && Number.isFinite(lat)
    ? [lng, lat]
    : undefined
})

function onPick(ll: [number, number]) {
  pt.lng = String(ll[0])
  pt.lat = String(ll[1])
  nameInput.value?.focus()
}
const nameInput = ref<HTMLInputElement>()

function addPointNow() {
  const lng = Number(pt.lng)
  const lat = Number(pt.lat)
  if (
    !pt.name ||
    !Number.isFinite(lng) ||
    !Number.isFinite(lat) ||
    pt.lng === '' ||
    pt.lat === ''
  ) {
    message.value = 'A point needs a name and numeric lng/lat'
    return
  }
  addPoint(current.geojson, [lng, lat], pt.name, pt.icon)
  pt.name = pt.lng = pt.lat = ''
  placing.value = false
  message.value = ''
}

const suggestions = computed(() =>
  current.post
    ? suggestCoordsFromTracks(current.post, current.geojson, { offsetMinutes: offset.value })
    : []
)
const unlocated = computed(
  () => Object.values(current.post?.media ?? {}).filter((m) => !m.coords).length
)

function numOrNull(v: string) {
  return v === '' ? null : Number(v)
}
// The first import into a fresh post sets a sensible overview; after that it's yours to change.
watch(
  () => features.value.length,
  (n, old) => {
    if (n && !old && current.post && isDefaultOverview(current.post.trip.overview))
      overviewFromData()
  }
)
</script>

<template>
  <div class="geo" data-test="geo-panel">
    <div class="row" style="flex-wrap: wrap">
      <label class="btn"
        >Import GPX / KML / GeoJSON
        <input
          type="file"
          multiple
          accept=".gpx,.kml,.geojson,.json"
          hidden
          data-test="pick-geo"
          @change="pick"
        />
      </label>
    </div>
    <details>
      <summary>Paste GeoJSON</summary>
      <textarea
        v-model="paste"
        rows="4"
        placeholder="Paste GeoJSON from signal.eu.org or another map site"
        data-test="paste-geo"
      />
      <button :disabled="!paste.trim()" data-test="paste-import" @click="importPaste">
        Import pasted
      </button>
    </details>
    <p v-if="geoError" class="warn" data-test="geo-error">{{ geoError }}</p>
    <p v-if="message" class="warn">{{ message }}</p>

    <GeoMap
      ref="geoMap"
      :overview="current.post?.trip.overview.center"
      :selected="selected"
      :picking="placing"
      :pending="pending"
      @toggle="toggle"
      @pick="onPick"
    />
    <p v-if="!features.length" class="muted">No map data yet. Import a track or add a point.</p>

    <p v-if="selected.length > 1">
      <button class="primary" data-test="merge-tracks" @click="merge">
        Merge {{ selected.length }} selected
      </button>
    </p>

    <div
      v-for="(f, i) in features"
      :key="idOf(f)"
      class="layer"
      :class="{ sel: selected.includes(idOf(f)) }"
      data-test="layer"
    >
      <div class="head">
        <input
          type="checkbox"
          :checked="selected.includes(idOf(f))"
          :aria-label="`Select ${label(f)}`"
          @change="toggle(idOf(f))"
        />
        <input
          :value="label(f)"
          class="name"
          :aria-label="`Name of ${label(f)}`"
          @change="
            setFeatureProps(
              current.geojson,
              idOf(f),
              isLine(f)
                ? { label: ($event.target as HTMLInputElement).value }
                : {
                    name: ($event.target as HTMLInputElement).value,
                    label: ($event.target as HTMLInputElement).value
                  }
            )
          "
        />
        <button
          :disabled="i === 0"
          title="Move up"
          @click="moveFeature(current.geojson, idOf(f), i - 1)"
        >
          ↑
        </button>
        <button
          :disabled="i === features.length - 1"
          title="Move down"
          @click="moveFeature(current.geojson, idOf(f), i + 1)"
        >
          ↓
        </button>
        <button title="Delete" @click="removeFeature(current.geojson, idOf(f))">✕</button>
      </div>

      <div v-if="isLine(f)" class="props">
        <select
          :value="f.properties?.type ?? ''"
          aria-label="Type"
          @change="
            setFeatureProps(current.geojson, idOf(f), {
              type: (($event.target as HTMLSelectElement).value || null) as never
            })
          "
        >
          <option value="">type…</option>
          <option v-for="t in TRACK_TYPES" :key="t" :value="t">{{ t }}</option>
        </select>
        <label class="inline"
          >order
          <input
            type="number"
            class="num"
            :value="f.properties?.order ?? ''"
            @change="
              setFeatureProps(current.geojson, idOf(f), {
                order: numOrNull(($event.target as HTMLInputElement).value)
              })
            "
          />
        </label>
        <label class="inline"
          ><input
            type="checkbox"
            :checked="f.properties?.overview !== false"
            @change="
              setFeatureProps(current.geojson, idOf(f), {
                overview: ($event.target as HTMLInputElement).checked ? null : false
              })
            "
          />
          in overview</label
        >
        <span class="muted"
          >{{ lineStats(f).points }} pts · {{ lineStats(f).km.toFixed(1) }} km<template
            v-if="lineStats(f).start"
          >
            · {{ lineStats(f).start!.replace('T', ' ').slice(0, 16) }}</template
          ></span
        >
        <button data-test="trim" @click="openTool(f, 'trim')">Trim</button>
        <button data-test="simplify" @click="openTool(f, 'simplify')">Simplify</button>
      </div>
      <div v-else-if="f.geometry?.type === 'Point'" class="props">
        <select
          :value="f.properties?.icon ?? ''"
          aria-label="Icon"
          @change="
            setFeatureProps(current.geojson, idOf(f), {
              icon: ($event.target as HTMLSelectElement).value || null
            })
          "
        >
          <option value="">no icon</option>
          <option v-for="ic in POINT_ICONS" :key="ic" :value="ic">{{ ic }}</option>
        </select>
        <span class="muted">{{
          (f.geometry as unknown as { coordinates: number[] }).coordinates
            .map((c) => c.toFixed(4))
            .join(', ')
        }}</span>
      </div>

      <div v-if="open?.id === idOf(f) && openLine" class="tool">
        <template v-if="open.tool === 'trim'">
          <label
            >Start point
            <input
              v-model.number="trim.from"
              type="range"
              :min="0"
              :max="(f as Feature<LineString>).geometry.coordinates.length - 1"
            />
            {{ trim.from }}</label
          >
          <label
            >End point
            <input
              v-model.number="trim.to"
              type="range"
              :min="0"
              :max="(f as Feature<LineString>).geometry.coordinates.length - 1"
            />
            {{ trim.to }}</label
          >
        </template>
        <template v-else>
          <label
            >Tolerance (metres) <input v-model.number="tolerance" type="number" min="1"
          /></label>
          <p class="muted" data-test="simplify-preview">
            {{ simplifyPreview?.before }} → {{ simplifyPreview?.after }} points
          </p>
        </template>
        <button class="primary" data-test="apply-tool" @click="applyTool">Apply</button>
      </div>
    </div>

    <h4>Trip overview</h4>
    <p class="muted">
      Where the globe flies to for this trip (blue marker). Exported as the trip's overview.
    </p>
    <div class="row" style="flex-wrap: wrap; align-items: end" data-test="overview">
      <label
        >Longitude
        <input
          type="number"
          step="any"
          :value="overview.center[0]"
          aria-label="Overview longitude"
          @change="onOverviewField(0, ($event.target as HTMLInputElement).value)"
      /></label>
      <label
        >Latitude
        <input
          type="number"
          step="any"
          :value="overview.center[1]"
          aria-label="Overview latitude"
          @change="onOverviewField(1, ($event.target as HTMLInputElement).value)"
      /></label>
      <label
        >Zoom
        <input
          v-model.number="overview.zoom"
          type="number"
          min="0"
          max="16"
          step="0.5"
          aria-label="Overview zoom"
      /></label>
    </div>
    <p class="row">
      <button data-test="overview-from-view" @click="overviewFromView">
        Use the map's current view
      </button>
      <button data-test="overview-from-data" @click="overviewFromData">Centre on my data</button>
    </p>

    <h4>Add a point</h4>
    <p class="row" style="align-items: center">
      <button :class="{ primary: placing }" data-test="place-point" @click="placing = !placing">
        {{ placing ? 'Click the map…' : 'Place on map' }}
      </button>
      <span v-if="placing" class="muted">Click where the point goes, then name it.</span>
    </p>
    <div class="row" style="flex-wrap: wrap">
      <input
        ref="nameInput"
        v-model="pt.name"
        placeholder="Name, e.g. Base camp"
        aria-label="Point name"
      />
      <input v-model="pt.lng" placeholder="lng" aria-label="Longitude" />
      <input v-model="pt.lat" placeholder="lat" aria-label="Latitude" />
      <select v-model="pt.icon" aria-label="Icon">
        <option v-for="ic in POINT_ICONS" :key="ic">{{ ic }}</option>
      </select>
      <button data-test="add-point" @click="addPointNow">Add</button>
    </div>

    <template v-if="unlocated">
      <h4>Photo locations from tracks</h4>
      <p class="muted">{{ unlocated }} photo{{ unlocated === 1 ? '' : 's' }} without a location.</p>
      <label>Camera clock offset (minutes) <input v-model.number="offset" type="number" /></label>
      <p v-if="suggestions.length" data-test="suggestions">
        {{ suggestions.length }} can be placed from your tracks.
        <button
          class="primary"
          data-test="accept-suggestions"
          @click="applySuggestions(current.post!, suggestions)"
        >
          Accept all
        </button>
      </p>
      <p v-else class="muted">No photo times match a timed track.</p>
    </template>
  </div>
</template>

<style scoped>
.btn {
  display: inline-block;
  padding: 0.3rem 0.7rem;
  border: 1px solid var(--line);
  background: #fff;
  border-radius: 6px;
  cursor: pointer;
  margin: 0;
  font-size: inherit;
}
.map {
  width: 100%;
  background: #fff;
  border: 1px solid var(--line);
  border-radius: 8px;
  margin: 0.5rem 0;
}
.map path,
.map circle {
  cursor: pointer;
}
.layer {
  border: 1px solid var(--line);
  border-radius: 8px;
  background: #fff;
  padding: 0.4rem;
  margin: 0.4rem 0;
}
.layer.sel {
  border-color: var(--accent);
}
.head {
  display: flex;
  gap: 0.3rem;
  align-items: center;
}
.head input[type='checkbox'] {
  width: auto;
}
.name {
  flex: 1;
  min-width: 0;
}
.props {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem;
  align-items: center;
  margin-top: 0.3rem;
  font-size: 0.85rem;
}
.props select {
  width: auto;
}
.num {
  width: 4rem;
}
label.inline {
  display: flex;
  gap: 0.3rem;
  align-items: center;
  margin: 0;
}
label.inline input[type='checkbox'] {
  width: auto;
}
.tool {
  margin-top: 0.4rem;
  border-top: 1px dashed var(--line);
  padding-top: 0.3rem;
}
.tool input[type='range'] {
  width: 100%;
  padding: 0;
}
</style>
