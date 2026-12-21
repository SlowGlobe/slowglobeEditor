<script setup lang="ts">
import {
  computed,
  nextTick,
  onMounted,
  onUnmounted,
  provide,
  ref,
  shallowRef,
  watch,
  type Component
} from 'vue'
import SGHeader from '@/components/SGHeader.vue'
import SGText from '@/components/SGText.vue'
import SGGallery from '@/components/SGGallery.vue'
import SGPhoto from '@/components/SGPhoto.vue'
import SGDayBreak from '@/components/SGDayBreak.vue'
import SGTimeline from '@/components/timeline/SGTimeline.vue'
import TLPhoto from '@/components/timeline/TLPhoto.vue'
import TLPhotoPin from '@/components/timeline/TLPhotoPin.vue'
import TLNote from '@/components/timeline/TLNote.vue'
import TLMapWindow from '@/components/timeline/TLMapWindow.vue'
import SGMapCutout from '@/components/SGMapCutout.vue'
import SGMapOrbit from '@/components/SGMapOrbit.vue'
import SGMapFollow from '@/components/SGMapFollow.vue'
import SpotifyEmbed from '@/components/SpotifyEmbed.vue'
import BandcampEmbed from '@/components/BandcampEmbed.vue'
import {
  getMap,
  resetLights,
  setWeather,
  showArticleStart,
  showTracks,
  useHikingLayers,
  useMap
} from '@/functions/map'
import { vIntersectionObserver } from '@vueuse/components'
import type { Trip } from '@/functions/trips'
import { previewPropsFor, timelineItemProps } from '../core/previewProps'
import type { TimelineBlock } from '../core/types'

const TIMELINE_COMPONENTS: Record<string, Component> = { TLPhoto, TLPhotoPin, TLNote, TLMapWindow }
const timelineItems = (b: TimelineBlock) =>
  b.items.map((item) => timelineItemProps(item, state.value!.post, state.value!.geojson))
import { tripIdSymbol } from '@/functions/classes'
import { setSgContent } from '@/functions/sgContent'
import { resolveGalleryList } from '../core/gallery'
import type { GalleryBlock, TextBlock } from '../core/types'
import { PREVIEW_READY, type PreviewState } from './protocol'

const state = shallowRef<PreviewState>()

// The same background map App.vue mounts on the blog; map blocks steer it as you scroll.
const { interactive } = useMap()

// Map components add sources and layers when they mount, which throws unless the style and the
// engine's own layers and images are in. On the blog the map is long loaded by then; here the
// blocks can mount straight away, so hold them back. 'pulsing-dot' is the last thing the engine adds.
const mapReady = ref(false)
const readyTimer = setInterval(() => {
  const map = getMap()
  if (map?.isStyleLoaded() && map.hasImage('pulsing-dot')) {
    clearInterval(readyTimer)
    mapReady.value = true
    // Dev-only handle so the end-to-end tests can read the camera.
    if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__sgPreviewMap = map
    void nextTick(() => {
      showTracks('draft')
      if (window.scrollY < 200) showArticleStart('draft')
    })
  }
}, 100)
onUnmounted(() => clearInterval(readyTimer))
const MAP_COMPONENTS = { SGMapCutout, SGMapOrbit, SGMapFollow, SpotifyEmbed, BandcampEmbed }
const isMapish = (type: string) => /^map|^embed$|^timeline$/.test(type)
// What DetailView does on the blog: whenever the top of the post is in view, go back to the trip's
// overview and show its tracks, undoing whatever a map block further down did.
const { showHikingLayers } = useHikingLayers()
function onTopTrigger([entry]: IntersectionObserverEntry[]) {
  if (!entry?.isIntersecting || !mapReady.value) return
  showArticleStart('draft')
  showTracks('draft')
  showHikingLayers(false)
  setWeather(null)
  resetLights()
}

const mapBlocks = computed(() => {
  const out: Record<string, ReturnType<typeof previewPropsFor>> = {}
  for (const b of state.value?.post.blocks ?? [])
    if (isMapish(b.type) && b.type !== 'timeline')
      out[b.id] = previewPropsFor(b, state.value!.geojson)
  return out
})
provide(tripIdSymbol, ref('draft'))

// The engine asks this provider for images and trip data instead of the build-time globs.
const mediaByFile = () => state.value?.media ?? {}
const loaderFor = (file: string) => {
  const m = mediaByFile()[file]
  if (!m) return undefined
  const thumbH = 400
  return async () => [
    { src: m.thumb, width: Math.round((m.width / m.height) * thumbH), height: thumbH },
    { src: m.full, width: m.width, height: m.height }
  ]
}
setSgContent({
  getImage: loaderFor,
  getTrip: () => {
    const post = state.value?.post
    if (!post) return undefined
    return {
      id: 'draft',
      name: post.trip.name,
      headerImage: '',
      date: post.trip.date,
      locationText: post.trip.locationText,
      geography: { overview: post.trip.overview }
    } satisfies Trip
  },
  getTripGeometry: async () => state.value?.geojson,
  getTripHeader: () => {
    const post = state.value?.post
    // No header chosen yet: show the first photo so the stamp isn't empty.
    const header = post?.trip.headerImage
      ? post.media[post.trip.headerImage]
      : Object.values(post?.media ?? {})[0]
    return {
      locationText: post?.trip.locationText ?? '',
      date: post?.trip.date ?? '',
      headerImage: header ? (mediaByFile()[header.file]?.thumb ?? '') : ''
    }
  }
})

function onMessage(e: MessageEvent) {
  if (e.origin !== location.origin) return
  if (e.data?.type !== 'sg-preview') return
  const prev = state.value
  state.value = e.data as PreviewState
  void nextTick(() => {
    showTracks('draft')
    // At the top of the post the blog's DetailView flies to the trip's overview; do the same
    // when it changes, so the overview you set in the editor is visible here.
    const ov = (s?: PreviewState) => JSON.stringify(s?.post.trip.overview)
    if (mapReady.value && ov(prev) !== ov(state.value) && window.scrollY < 200)
      showArticleStart('draft')
  })
}
onMounted(() => {
  window.addEventListener('message', onMessage)
  window.parent.postMessage(PREVIEW_READY, location.origin)
})
onUnmounted(() => window.removeEventListener('message', onMessage))

const blocks = computed(() => state.value?.post.blocks ?? [])
const listFor = (b: unknown) => {
  try {
    return resolveGalleryList(state.value!.post, b as GalleryBlock)
  } catch {
    return []
  }
}

watch(
  () => state.value?.focus,
  async (id) => {
    if (!id) return
    await nextTick()
    document
      .querySelector(`[data-block="${id}"]`)
      ?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }
)
</script>

<template>
  <div id="backmap" class="map" :class="{ interactive }"></div>
  <main class="preview">
    <div v-intersection-observer="onTopTrigger" class="topTrigger"></div>
    <p v-if="!state" class="note">Waiting for the editor…</p>
    <template v-for="b in blocks" :key="b.id">
      <div :data-block="b.id" :class="{ mapblock: isMapish(b.type) }">
        <SGHeader v-if="b.type === 'header'">{{ state!.post.trip.name }}</SGHeader>
        <SGText v-else-if="b.type === 'text'"><div v-html="(b as TextBlock).html" /></SGText>
        <SGGallery
          v-else-if="b.type === 'gallery'"
          :key="JSON.stringify(listFor(b)) + Object.keys(state!.media).join()"
          :list="listFor(b)"
          :add-photos-to-map="(b as GalleryBlock).addPhotosToMap"
          :small-thumbnails="(b as GalleryBlock).smallThumbnails"
        />
        <SGPhoto
          v-else-if="b.type === 'photo'"
          :key="JSON.stringify(listFor(b)) + Object.keys(state!.media).join()"
          :list="listFor(b)"
        />
        <SGDayBreak v-else-if="b.type === 'dayBreak'" />
        <template v-else-if="b.type === 'timeline'">
          <div v-if="!mapReady" class="placeholder">Loading the map…</div>
          <SGTimeline v-else :key="state!.geoKey + Object.keys(state!.media).join()">
            <component
              :is="TIMELINE_COMPONENTS[it.component]"
              v-for="(it, n) in timelineItems(b as TimelineBlock)"
              :key="n + JSON.stringify(it.props)"
              v-bind="it.props"
              >{{ it.text }}</component
            >
          </SGTimeline>
        </template>
        <template v-else-if="mapBlocks[b.id]">
          <div v-if="!mapReady" class="placeholder">Loading the map…</div>
          <div v-else-if="mapBlocks[b.id]!.problem" class="placeholder">
            {{ b.type }}: {{ mapBlocks[b.id]!.problem }}
          </div>
          <component
            :is="MAP_COMPONENTS[mapBlocks[b.id]!.component]"
            v-else
            :key="JSON.stringify(mapBlocks[b.id]!.props) + state!.geoKey"
            v-bind="mapBlocks[b.id]!.props"
          />
        </template>
        <div v-else class="placeholder">{{ b.type }} block</div>
      </div>
    </template>
  </main>
</template>

<style scoped>
.preview {
  position: relative;
  margin-top: 45vh;
  padding-bottom: 20vh;
  /* Same width and block styling as the engine's DetailView (.cont2). */
  max-width: calc(60ch + 6em);
  margin-left: auto;
  margin-right: auto;
  color: var(--md-sys-color-on-surface);
}
.preview > div:not(.mapblock) > * {
  background-color: var(--md-sys-color-surface);
  padding: 1em 2em;
}
@media (width >= 500px) {
  .preview > div:not(.mapblock) > * {
    padding: 1em 3em;
  }
}
/* Map blocks are mostly transparent windows onto the background map; only their edges are paper. */
.mapblock > :deep(.startSeg),
.mapblock > :deep(.endSeg) {
  background-color: var(--md-sys-color-surface);
}
.map {
  position: fixed;
  inset: 0;
  z-index: 0;
  pointer-events: none;
}
.map.interactive {
  pointer-events: auto;
}
.topTrigger {
  height: 1px;
}
.note,
.placeholder {
  font:
    0.85rem system-ui,
    sans-serif;
  color: #7a7058;
  border: 1px dashed #bbb08c;
  border-radius: 8px;
  padding: 1rem;
  margin: 1rem 0;
  text-align: center;
}
</style>
