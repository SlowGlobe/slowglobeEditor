<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { current } from './session'
import { mediaUrls } from './media'
import { PREVIEW_READY, type PreviewMedia, type PreviewState } from '../preview/protocol'

const props = defineProps<{ focus?: string }>()
const frame = ref<HTMLIFrameElement>()
let ready = false
let timer: ReturnType<typeof setTimeout> | undefined

function snapshot(): PreviewState | undefined {
  const post = current.post
  if (!post) return
  const geoJson = JSON.stringify(current.geojson)
  const media: Record<string, PreviewMedia> = {}
  for (const [id, m] of Object.entries(post.media)) {
    const u = mediaUrls(id)
    if (u) media[m.file] = { ...u, width: m.width ?? 1600, height: m.height ?? 1200 }
  }
  return {
    type: 'sg-preview',
    post: JSON.parse(JSON.stringify(post)),
    geojson: JSON.parse(geoJson),
    geoKey: String(geoJson.length) + ':' + geoJson.charCodeAt(Math.floor(geoJson.length / 2)),
    media,
    focus: props.focus
  }
}

function send() {
  const state = snapshot()
  if (ready && state) frame.value?.contentWindow?.postMessage(state, location.origin)
}

function schedule() {
  clearTimeout(timer)
  timer = setTimeout(send, 250)
}

function onMessage(e: MessageEvent) {
  if (
    e.origin === location.origin &&
    e.data === PREVIEW_READY &&
    e.source === frame.value?.contentWindow
  ) {
    ready = true
    send()
  }
}

onMounted(() => window.addEventListener('message', onMessage))
onBeforeUnmount(() => {
  window.removeEventListener('message', onMessage)
  clearTimeout(timer)
})
watch(
  () => [
    JSON.stringify(current.post),
    JSON.stringify(current.geojson),
    props.focus,
    Object.keys(current.post?.media ?? {})
      .map(mediaUrls)
      .filter(Boolean).length
  ],
  schedule
)
</script>

<template>
  <iframe ref="frame" src="/preview.html" title="Preview" data-test="preview" />
</template>

<style scoped>
iframe {
  width: 100%;
  height: calc(100vh - 5rem);
  border: 1px solid var(--line);
  border-radius: 8px;
  background: #fff;
}
</style>
