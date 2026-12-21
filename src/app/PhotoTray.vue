<script setup lang="ts">
import { computed, ref } from 'vue'
import { trayMediaIds, insertGallery } from '../core/gallery'
import type { SortMode } from '../core/media'
import { current, deletePhoto, importFiles, importProgress } from './session'
import { forgetMediaUrls, mediaUrls } from './media'
import { startMediaDrag } from './drag'

const props = defineProps<{ insertAfter: string | null }>()
const sort = ref<SortMode>('time')
const selected = ref<string[]>([])
const lastClicked = ref<string>()
const showUsed = ref(false)
const dropping = ref(false)

const ids = computed(() => {
  const post = current.post!
  const unused = trayMediaIds(post, sort.value)
  if (!showUsed.value) return unused
  const all = new Set(unused)
  return [...unused, ...Object.keys(post.media).filter((id) => !all.has(id))]
})

const headerId = computed(() => {
  const id = current.post!.trip.headerImage
  return id && current.post!.media[id] ? id : undefined
})

function setHeader(id: string) {
  current.post!.trip.headerImage = id
  selected.value = []
}

function click(id: string, e: MouseEvent) {
  if (e.shiftKey && lastClicked.value) {
    const a = ids.value.indexOf(lastClicked.value)
    const b = ids.value.indexOf(id)
    selected.value = ids.value.slice(Math.min(a, b), Math.max(a, b) + 1)
  } else if (e.ctrlKey || e.metaKey) {
    selected.value = selected.value.includes(id)
      ? selected.value.filter((s) => s !== id)
      : [...selected.value, id]
  } else selected.value = selected.value.length === 1 && selected.value[0] === id ? [] : [id]
  lastClicked.value = id
}

function dragStart(e: DragEvent, id: string) {
  startMediaDrag(e, selected.value.includes(id) ? selected.value : [id])
}

function newGallery() {
  const post = current.post!
  const ordered = ids.value.filter((id) => selected.value.includes(id))
  insertGallery(post, props.insertAfter ?? post.blocks.at(-1)?.id ?? null, ordered)
  selected.value = []
}

async function pick(e: Event) {
  const input = e.target as HTMLInputElement
  await importFiles([...(input.files ?? [])])
  input.value = ''
}

async function drop(e: DragEvent) {
  dropping.value = false
  if (!e.dataTransfer?.files.length) return
  e.preventDefault()
  await importFiles([...e.dataTransfer.files])
}

async function remove(id: string) {
  if (!confirm('Delete this photo from the post?')) return
  forgetMediaUrls(id)
  await deletePhoto(id)
  selected.value = selected.value.filter((s) => s !== id)
}
</script>

<template>
  <div
    class="tray"
    :class="{ dropping }"
    data-test="tray"
    @dragover.prevent="dropping = true"
    @dragleave="dropping = false"
    @drop="drop"
  >
    <div class="row" style="flex-wrap: wrap">
      <label class="btn"
        >Add photos<input
          type="file"
          multiple
          accept="image/*,video/*"
          hidden
          data-test="pick-files"
          @change="pick"
      /></label>
      <label class="btn"
        >Add folder<input
          type="file"
          webkitdirectory
          multiple
          hidden
          data-test="pick-folder"
          @change="pick"
      /></label>
    </div>
    <div v-if="importProgress" class="muted" data-test="import-progress">
      Importing {{ importProgress.done }} / {{ importProgress.total }}
      <span v-for="f in importProgress.failed" :key="f" class="warn" style="display: block">{{
        f
      }}</span>
    </div>
    <div class="header-pick" data-test="header-photo">
      <strong>Header photo</strong>
      <span class="muted"> The polaroid at the top of the post and the stamp.</span>
      <div v-if="headerId" class="row" style="align-items: center; margin-top: 0.3rem">
        <img
          v-if="mediaUrls(headerId)"
          :src="mediaUrls(headerId)!.thumb"
          class="header-thumb"
          :alt="current.post!.media[headerId]?.file"
        />
        <span class="muted" style="flex: 1">{{ current.post!.media[headerId]?.file }}</span>
        <button data-test="clear-header" @click="delete current.post!.trip.headerImage">
          Clear
        </button>
      </div>
      <p v-else class="muted" style="margin: 0.3rem 0 0">
        None chosen. Select a photo below and press "Use as header photo".
      </p>
    </div>
    <div class="row" style="align-items: center; margin-top: 0.4rem">
      <select v-model="sort" aria-label="Sort">
        <option value="time">By capture time</option>
        <option value="name">By file name</option>
      </select>
      <label class="inline"><input v-model="showUsed" type="checkbox" /> Show used</label>
    </div>
    <p class="muted">
      {{ ids.length }} photo{{ ids.length === 1 ? '' : 's' }} {{ showUsed ? '' : 'not used yet' }}.
      Drop files here to import.
    </p>
    <p v-if="selected.length === 1">
      <button data-test="set-header" @click="setHeader(selected[0]!)">Use as header photo</button>
    </p>
    <p v-if="selected.length">
      <button class="primary" data-test="new-gallery" @click="newGallery">
        New gallery from {{ selected.length }}
      </button>
    </p>
    <div class="grid">
      <div
        v-for="id in ids"
        :key="id"
        class="cell"
        :class="{ sel: selected.includes(id) }"
        draggable="true"
        data-test="tray-item"
        @dragstart="dragStart($event, id)"
        @click="click(id, $event)"
      >
        <img
          v-if="mediaUrls(id)"
          :src="mediaUrls(id)!.thumb"
          :alt="current.post!.media[id]?.file"
          loading="lazy"
        />
        <span v-else class="ph">{{ current.post!.media[id]?.kind === 'video' ? '▶' : '…' }}</span>
        <button class="x" title="Delete photo" @click.stop="remove(id)">✕</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.header-pick {
  border: 1px solid var(--line);
  border-radius: 8px;
  background: #fff;
  padding: 0.5rem;
  margin-top: 0.5rem;
}
.header-thumb {
  width: 4rem;
  height: 4rem;
  object-fit: cover;
  border-radius: 4px;
}
.tray.dropping {
  outline: 2px dashed var(--accent);
}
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
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(5rem, 1fr));
  gap: 0.35rem;
}
.cell {
  position: relative;
  aspect-ratio: 1;
  border: 2px solid transparent;
  border-radius: 6px;
  overflow: hidden;
  background: #eee;
  display: grid;
  place-items: center;
}
.cell img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.cell.sel {
  border-color: var(--accent);
}
.x {
  position: absolute;
  top: 2px;
  right: 2px;
  padding: 0 0.3rem;
  opacity: 0;
  font-size: 0.7rem;
}
.cell:hover .x {
  opacity: 1;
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
