<script setup lang="ts">
import { computed } from 'vue'
import {
  TIMELINE_ASPECTS,
  TIMELINE_ATTACHMENTS,
  type MediaId,
  type TimelineBlock,
  type TimelineItem
} from '../core/types'
import { aspectFor } from '../core/media'
import { current } from './session'
import { mediaUrls } from './media'

const props = defineProps<{ block: TimelineBlock }>()

const photos = computed(() =>
  Object.entries(current.post!.media).filter(([, m]) => m.kind === 'image')
)
const hasLines = computed(() => current.geojson.features.length > 0)

function add(kind: string) {
  const first = photos.value[0]
  const media: MediaId | undefined = first?.[0]
  const items = props.block.items
  if (kind === 'photo' || kind === 'pin') {
    if (!media) return alert('Add some photos first')
    items.push({
      kind,
      media,
      span: 2,
      aspect: aspectFor(first![1])
    } as TimelineItem)
  } else if (kind === 'note') items.push({ kind: 'note', text: '', span: 2 })
  else if (kind === 'map')
    items.push({ kind: 'map', span: 4, ...(hasLines.value && { fit: 'all' }) })
}

function move(i: number, by: number) {
  const items = props.block.items
  const j = i + by
  if (j < 0 || j >= items.length) return
  ;[items[i], items[j]] = [items[j]!, items[i]!]
}

function pick(item: Extract<TimelineItem, { kind: 'photo' | 'pin' }>, id: string) {
  item.media = id
  item.aspect = aspectFor(current.post!.media[id])
}

function setOptional(item: object, key: string, value: string) {
  const o = item as Record<string, unknown>
  if (value) o[key] = value
  else delete o[key]
}

function coordsText(item: TimelineItem) {
  return item.kind === 'pin' && item.coords ? item.coords.join(', ') : ''
}
function setCoords(item: TimelineItem, text: string) {
  if (item.kind !== 'pin') return
  const [lng, lat] = text.split(/[,\s]+/).map(Number)
  if (Number.isFinite(lng) && Number.isFinite(lat)) item.coords = [lng!, lat!]
  else delete item.coords
}

const LABELS: Record<TimelineItem['kind'], string> = {
  photo: 'Photo',
  pin: 'Pinned photo (links to the map)',
  note: 'Note',
  map: 'Map window'
}
</script>

<template>
  <div class="timeline-editor">
    <p class="muted" style="margin: 0 0 0.4rem">
      Items sit on a grid; <em>span</em> is how many columns each takes.
    </p>
    <div v-for="(item, i) in block.items" :key="i" class="tl-item" data-test="tl-item">
      <div class="row">
        <strong style="flex: 1">{{ LABELS[item.kind] }}</strong>
        <button title="Move up" :disabled="i === 0" @click="move(i, -1)">↑</button>
        <button title="Move down" :disabled="i === block.items.length - 1" @click="move(i, 1)">
          ↓
        </button>
        <button title="Remove" @click="block.items.splice(i, 1)">✕</button>
      </div>

      <div class="row">
        <template v-if="item.kind === 'photo' || item.kind === 'pin'">
          <img
            v-if="mediaUrls(item.media)"
            :src="mediaUrls(item.media)!.thumb"
            alt=""
            class="tl-thumb"
          />
          <label style="flex: 3">
            Photo
            <select
              :value="item.media"
              @change="pick(item, ($event.target as HTMLSelectElement).value)"
            >
              <option v-for="[id, m] in photos" :key="id" :value="id">{{ m.file }}</option>
            </select>
          </label>
          <label>
            Shape
            <select v-model="item.aspect">
              <option v-for="a in TIMELINE_ASPECTS" :key="a" :value="a">{{ a }}</option>
            </select>
          </label>
        </template>
        <label v-if="item.kind === 'note'" style="flex: 3">
          Date
          <input
            :value="item.date ?? ''"
            placeholder="optional, e.g. 3 May"
            @input="setOptional(item, 'date', ($event.target as HTMLInputElement).value)"
          />
        </label>
        <label>
          Span
          <input v-model.number="item.span" type="number" min="1" max="12" />
        </label>
      </div>

      <label v-if="item.kind === 'note'">
        Text
        <textarea v-model="item.text" rows="3" />
      </label>
      <label v-if="item.kind === 'photo' || item.kind === 'pin'">
        Caption
        <input
          :value="item.caption ?? ''"
          @input="setOptional(item, 'caption', ($event.target as HTMLInputElement).value)"
        />
      </label>
      <label v-if="item.kind === 'photo'">
        Attachment
        <select
          :value="item.attachment ?? ''"
          @change="item.attachment = ($event.target as HTMLSelectElement).value as never"
        >
          <option v-for="a in TIMELINE_ATTACHMENTS" :key="a" :value="a">
            {{ a || 'none' }}
          </option>
        </select>
      </label>
      <label v-if="item.kind === 'pin'">
        Map location (lng, lat)
        <input
          :value="coordsText(item)"
          placeholder="e.g. 42.39, 41.41"
          @change="setCoords(item, ($event.target as HTMLInputElement).value)"
        />
      </label>
      <template v-if="item.kind === 'map'">
        <label>
          Fit to
          <select
            :value="item.fit === 'all' ? 'all' : item.fit ? 'some' : 'none'"
            @change="
              ($event.target as HTMLSelectElement).value === 'all'
                ? (item.fit = 'all')
                : delete item.fit
            "
          >
            <option value="none">Keep the map where it is</option>
            <option value="all" :disabled="!hasLines">All map data</option>
            <option v-if="item.fit && item.fit !== 'all'" value="some" disabled>
              Some features (set in a Map: cutout)
            </option>
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            :checked="!!item.satellite"
            @change="item.satellite = ($event.target as HTMLInputElement).checked || undefined"
          />
          Satellite
        </label>
        <p v-if="item.camera || item.reveal !== undefined" class="muted" style="margin: 0">
          This window has extra camera or reveal settings, kept as they are.
        </p>
      </template>
    </div>

    <select
      :value="''"
      data-test="tl-add"
      aria-label="Add to timeline"
      @change="
        add(($event.target as HTMLSelectElement).value)
        ;($event.target as HTMLSelectElement).value = ''
      "
    >
      <option value="">＋ Add to timeline</option>
      <option value="photo">Photo</option>
      <option value="pin">Pinned photo</option>
      <option value="note">Note</option>
      <option value="map">Map window</option>
    </select>
  </div>
</template>

<style scoped>
.tl-item {
  border: 1px solid #cdbf9f;
  border-radius: 0.4rem;
  padding: 0.5rem;
  margin-bottom: 0.5rem;
  background: #fffdf5;
}
.tl-thumb {
  width: 3.2rem;
  height: 3.2rem;
  object-fit: cover;
  border-radius: 0.2rem;
}
</style>
