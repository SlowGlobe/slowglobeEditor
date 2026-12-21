<script setup lang="ts">
import { computed, ref } from 'vue'
import type { GalleryBlock, LngLat } from '../core/types'
import {
  addItems,
  itemMedia,
  moveItem,
  removeItem,
  setItemCaption,
  splitGallery
} from '../core/gallery'
import { current } from './session'
import { mediaUrls } from './media'
import { readDragIds, startMediaDrag } from './drag'

const props = defineProps<{ block: GalleryBlock }>()
const selected = ref<number>()
const overIndex = ref<number>()

const items = computed(() =>
  props.block.items.map((item, index) => {
    const id = itemMedia(item)
    return {
      index,
      id,
      media: current.post!.media[id],
      override: typeof item === 'string' ? undefined : item
    }
  })
)
const sel = computed(() => (selected.value === undefined ? undefined : items.value[selected.value]))

function onDrop(e: DragEvent, at: number) {
  overIndex.value = undefined
  const drag = readDragIds(e)
  if (!drag) return
  e.preventDefault()
  if (drag.from?.block === props.block.id) {
    moveItem(props.block, drag.from.index, at > drag.from.index ? at - 1 : at)
  } else {
    addItems(props.block, drag.ids, at)
    // Moving from another gallery: take it out of there.
    if (drag.from) {
      const other = current.post!.blocks.find((b) => b.id === drag.from!.block) as
        GalleryBlock | undefined
      if (other) removeItem(other, drag.from.index)
    }
  }
}

const caption = computed({
  get: () => (sel.value ? (sel.value.override?.caption ?? '') : ''),
  set: (v: string) => sel.value && setItemCaption(props.block, sel.value.index, v)
})

const coordsText = computed({
  get: () => {
    const c = sel.value?.override?.coords ?? sel.value?.media?.coords
    return c ? `${c[1]}, ${c[0]}` : ''
  },
  set: (v: string) => {
    if (!sel.value) return
    const m = /^\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(v)
    const item = props.block.items[sel.value.index]!
    const ref = typeof item === 'string' ? { media: item } : item
    if (m)
      ref.coords = [Number(m[2]), Number(m[1])] as LngLat // typed as "lat, lng", stored lng, lat
    else if (!v.trim()) delete ref.coords
    else return
    props.block.items[sel.value.index] = ref
  }
})

function removeSelected() {
  if (!sel.value) return
  removeItem(props.block, sel.value.index)
  selected.value = undefined
}

function split(index: number) {
  try {
    splitGallery(current.post!, props.block.id, index)
  } catch (e) {
    alert((e as Error).message)
  }
}
</script>

<template>
  <div class="gallery" data-test="gallery" @dragover.prevent>
    <div
      class="strip"
      @dragover.prevent="overIndex = items.length"
      @drop="onDrop($event, items.length)"
    >
      <p v-if="!items.length" class="muted" style="margin: 0.5rem">
        Drag photos here from the tray.
      </p>
      <div
        v-for="it in items"
        :key="it.id + it.index"
        class="thumb"
        :class="{ sel: selected === it.index, over: overIndex === it.index }"
        draggable="true"
        data-test="gallery-item"
        @dragstart="startMediaDrag($event, [it.id], { block: block.id, index: it.index })"
        @dragover.prevent.stop="overIndex = it.index"
        @dragleave="overIndex = undefined"
        @drop.stop="onDrop($event, it.index)"
        @click="selected = selected === it.index ? undefined : it.index"
      >
        <img v-if="mediaUrls(it.id)" :src="mediaUrls(it.id)!.thumb" :alt="it.media?.file" />
        <span v-else class="ph">{{ it.media?.kind === 'video' ? '▶' : '…' }}</span>
        <button
          v-if="it.index > 0"
          class="cut"
          title="Split the gallery before this photo"
          data-test="split-gallery"
          @click.stop="split(it.index)"
        >
          ✂
        </button>
      </div>
    </div>

    <div v-if="sel" class="detail">
      <p class="muted" style="margin: 0 0 0.3rem">
        {{ sel.media?.file }}
        <span v-if="sel.media?.takenAt">· {{ sel.media.takenAt.replace('T', ' ') }}</span>
      </p>
      <label>Caption <input v-model="caption" data-test="caption" placeholder="Optional" /></label>
      <label
        >Location (lat, lng) <input v-model.lazy="coordsText" placeholder="e.g. 41.41228, 42.3978"
      /></label>
      <p class="row">
        <button data-test="use-header" @click="current.post!.trip.headerImage = sel.id">
          Use as header stamp
        </button>
        <button @click="removeSelected">Remove from gallery</button>
      </p>
    </div>

    <div class="opts">
      <label class="inline"
        ><input v-model="block.addPhotosToMap" type="checkbox" /> Show photos on the map</label
      >
      <label class="inline"
        ><input v-model="block.smallThumbnails" type="checkbox" /> Small thumbnails</label
      >
    </div>
  </div>
</template>

<style scoped>
.strip {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem;
  min-height: 4.5rem;
  border: 1px dashed var(--line);
  border-radius: 6px;
  padding: 0.35rem;
}
.thumb {
  position: relative;
  width: 4.5rem;
  height: 4.5rem;
  border: 2px solid transparent;
  border-radius: 6px;
  overflow: hidden;
  background: #eee;
  display: grid;
  place-items: center;
}
.thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.thumb.sel {
  border-color: var(--accent);
}
.thumb.over {
  box-shadow: -4px 0 0 var(--accent);
}
.cut {
  position: absolute;
  left: 2px;
  bottom: 2px;
  padding: 0 0.25rem;
  font-size: 0.75rem;
  opacity: 0;
}
.thumb:hover .cut {
  opacity: 1;
}
.detail {
  margin-top: 0.4rem;
}
.opts {
  display: flex;
  gap: 1rem;
  margin-top: 0.4rem;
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
