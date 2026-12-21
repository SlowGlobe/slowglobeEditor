<script setup lang="ts">
import { computed, ref } from 'vue'
import { newBlock } from './blocks'
import {
  blogInfo,
  checkOverwrite,
  connection,
  current,
  engineMismatch,
  exportZip,
  publishMode,
  publishTrip,
  saving,
  setPublishMode,
  writeToFolder
} from './session'
import type { PublishMode, PublishResult } from '../blog/githubPublish'
import {
  isKnownBlock,
  type Block,
  type GalleryBlock,
  type TextBlock,
  type TimelineBlock
} from '../core/types'
import { isGallery, isText, mergeTextWithNext, removeBlock } from '../core/gallery'
import { newBlockId } from '../core/ids'
import TextBlockEditor from './TextBlockEditor.vue'
import GalleryBlockEditor from './GalleryBlockEditor.vue'
import PhotoTray from './PhotoTray.vue'
import PreviewFrame from './PreviewFrame.vue'
import GeometryPanel from './GeometryPanel.vue'
import MapBlockEditor from './MapBlockEditor.vue'
import TimelineBlockEditor from './TimelineBlockEditor.vue'
import { isLine } from '../core/geo/lines'

const warnings = ref<string[]>([])
const error = ref('')
const panel = ref<'photos' | 'map' | 'preview'>('photos')
const focusId = ref<string | null>(null)

/** Display names for block types (the stored type stays camelCase). */
const BLOCK_LABELS: Record<string, string> = {
  header: 'Header',
  text: 'Text',
  gallery: 'Gallery',
  photo: 'Single photo',
  dayBreak: 'Day break',
  mapCutout: 'Map: cutout',
  mapOrbit: 'Map: orbit',
  mapFollow: 'Map: follow',
  embed: 'Music embed',
  timeline: 'Timeline',
  raw: 'Raw Vue'
}
const blockLabel = (type: string) =>
  BLOCK_LABELS[type] ?? type.charAt(0).toUpperCase() + type.slice(1)

const INSERTABLE = [
  ['text', 'Text'],
  ['gallery', 'Gallery'],
  ['photo', 'Single photo'],
  ['dayBreak', 'Day break'],
  ['mapCutout', 'Map: cutout'],
  ['mapOrbit', 'Map: orbit'],
  ['mapFollow', 'Map: follow'],
  ['embed', 'Music embed'],
  ['timeline', 'Timeline'],
  ['raw', 'Raw Vue']
] as const

const blocks = computed(() => current.post!.blocks)

function insertAt(index: number, type: string) {
  if (!type) return
  const block = newBlock(type)
  if (block.type === 'mapFollow') {
    // Point at a real track so the block is valid from the start.
    const first = current.geojson.features.find(isLine)
    ;(block as { feature: string }).feature = (first?.id as string) ?? ''
  }
  blocks.value.splice(index, 0, block)
  focusId.value = block.id
}

function move(i: number, d: number) {
  const j = i + d
  if (j < 0 || j >= blocks.value.length) return
  ;[blocks.value[i], blocks.value[j]] = [blocks.value[j]!, blocks.value[i]!]
}

function splitText(i: number, before: string, after: string) {
  const block = blocks.value[i] as TextBlock
  block.html = before || '<p></p>'
  const next: TextBlock = { id: newBlockId(), type: 'text', html: after || '<p></p>' }
  blocks.value.splice(i + 1, 0, next)
  focusId.value = next.id
}

function replaceFromJson(i: number, text: string) {
  try {
    const parsed = JSON.parse(text) as Block
    if (!parsed.id || !parsed.type) throw new Error('A block needs "id" and "type"')
    blocks.value[i] = parsed
    error.value = ''
  } catch (e) {
    error.value = (e as Error).message
  }
}

const hasMediaKind = (b: Block): b is GalleryBlock => isGallery(b)

/** Ask before writing over files that were changed in the blog since this draft last saw them. */
async function confirmOverwrite(): Promise<boolean> {
  let conflicts
  try {
    conflicts = await checkOverwrite()
  } catch (e) {
    // Can't reach the blog to compare: say so, and let the user decide rather than blocking the export.
    return confirm(
      `Could not check the blog for newer edits (${(e as Error).message}). Export anyway?`
    )
  }
  if (!conflicts.length) return true
  const list = conflicts
    .map(
      (c) =>
        `• ${c.path}${c.reason === 'untracked' ? ' (exists, never synced from this draft)' : ' (edited in the blog since you last synced)'}`
    )
    .join('\n')
  return confirm(
    `These files in the blog differ from this draft and will be overwritten:\n\n${list}\n\nOverwrite them?`
  )
}

const publishing = ref(false)
const published = ref<PublishResult>()

async function publish() {
  error.value = ''
  warnings.value = []
  published.value = undefined
  publishing.value = true
  try {
    if (!(await confirmOverwrite())) return
    const out = await publishTrip()
    if (!out) return
    published.value = out.result
    warnings.value = out.warnings
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    publishing.value = false
  }
}

async function toFolder() {
  error.value = ''
  warnings.value = []
  try {
    if (!(await confirmOverwrite())) return
    const out = await writeToFolder()
    if (!out) return
    warnings.value = [`Wrote ${out.written.length} files into the blog folder.`, ...out.warnings]
  } catch (e) {
    error.value = (e as Error).message
  }
}

async function download() {
  error.value = ''
  try {
    if (!(await confirmOverwrite())) return
    const out = await exportZip()
    if (!out) return
    warnings.value = out.warnings
    const url = URL.createObjectURL(
      new Blob([out.bytes.slice().buffer], { type: 'application/zip' })
    )
    const a = Object.assign(document.createElement('a'), {
      href: url,
      download: `${current.post!.trip.id}.zip`
    })
    a.click()
    URL.revokeObjectURL(url)
  } catch (e) {
    error.value = (e as Error).message
  }
}
</script>

<template>
  <section v-if="current.post" class="editor">
    <div class="col">
      <div class="row">
        <h2 style="flex: 3">{{ current.post.trip.name }}</h2>
        <span class="muted" style="text-align: right" data-test="save-state">{{
          saving ? 'Saving…' : `Saved (rev ${current.rev})`
        }}</span>
      </div>
      <p v-if="engineMismatch" class="warn">
        This blog's engine is at {{ engineMismatch }}; this draft targets {{ current.post.engine }}.
      </p>
      <p v-for="w in warnings" :key="w" class="warn">{{ w }}</p>
      <p v-if="error" class="warn">{{ error }}</p>
      <p v-if="published" data-test="published">
        Published {{ published.written.length }} files to <strong>{{ published.branch }}</strong>.
        <a v-if="published.prUrl" :href="published.prUrl" target="_blank" rel="noopener"
          >Open the pull request</a
        >
        <a v-else :href="published.commitUrl" target="_blank" rel="noopener">View the commit</a>
      </p>

      <div class="row">
        <label>Title <input v-model="current.post.trip.name" /></label>
        <label>Date <input v-model="current.post.trip.date" type="date" /></label>
      </div>
      <label>Location text <input v-model="current.post.trip.locationText" /></label>
      <p v-if="blogInfo?.existingTripIds.includes(current.post.trip.id)" class="warn">
        The blog already has a trip called {{ current.post.trip.id }}; exporting will overwrite it.
      </p>

      <h3>Post</h3>
      <template v-for="(block, i) in blocks" :key="block.id">
        <div class="insert">
          <select
            :value="''"
            :aria-label="`Insert before block ${i + 1}`"
            data-test="insert"
            @change="
              insertAt(i, ($event.target as HTMLSelectElement).value)
              ;($event.target as HTMLSelectElement).value = ''
            "
          >
            <option value="">＋ Insert here</option>
            <option v-for="[v, label] in INSERTABLE" :key="v" :value="v">{{ label }}</option>
          </select>
        </div>
        <div
          class="block"
          :class="{ focus: focusId === block.id }"
          :data-block="block.id"
          @click="focusId = block.id"
        >
          <header>
            <strong>{{ blockLabel(block.type) }}</strong>
            <span v-if="!isKnownBlock(block)" class="muted">unknown type, kept as is</span>
            <button :disabled="i === 0" @click="move(i, -1)">↑</button>
            <button :disabled="i === blocks.length - 1" @click="move(i, 1)">↓</button>
            <button title="Remove block" @click="removeBlock(current.post, block.id)">✕</button>
          </header>
          <p v-if="block.type === 'header'" class="muted" style="margin: 0">
            Title and stamp, from the trip details above.
          </p>
          <TextBlockEditor
            v-else-if="isText(block)"
            :html="block.html"
            :can-merge="!!blocks[i + 1] && isText(blocks[i + 1]!)"
            @update:html="block.html = $event"
            @split="(b, a) => splitText(i, b, a)"
            @merge="mergeTextWithNext(current.post, block.id)"
            @focus="focusId = block.id"
          />
          <GalleryBlockEditor v-else-if="hasMediaKind(block)" :block="block" />
          <MapBlockEditor
            v-else-if="['mapCutout', 'mapOrbit', 'mapFollow', 'embed'].includes(block.type)"
            :block="block as never"
          />
          <TimelineBlockEditor
            v-else-if="block.type === 'timeline'"
            :block="block as TimelineBlock"
          />
          <p v-else-if="block.type === 'dayBreak'" class="muted" style="margin: 0">
            ⁂ A pause between days.
          </p>
          <textarea
            v-else
            :value="JSON.stringify(block, null, 2)"
            aria-label="Block JSON"
            @change="replaceFromJson(i, ($event.target as HTMLTextAreaElement).value)"
          />
        </div>
      </template>
      <div class="insert">
        <select
          :value="''"
          aria-label="Insert at end"
          data-test="insert"
          @change="
            insertAt(blocks.length, ($event.target as HTMLSelectElement).value)
            ;($event.target as HTMLSelectElement).value = ''
          "
        >
          <option value="">＋ Insert here</option>
          <option v-for="[v, label] in INSERTABLE" :key="v" :value="v">{{ label }}</option>
        </select>
      </div>
      <p class="row">
        <button class="primary" data-test="export" @click="download">Export zip</button>
        <template v-if="connection.kind === 'github'">
          <button class="primary" data-test="publish" :disabled="publishing" @click="publish">
            {{ publishing ? 'Publishing…' : 'Publish' }}
          </button>
          <select
            :value="publishMode"
            data-test="publish-mode"
            aria-label="Publish target"
            @change="setPublishMode(($event.target as HTMLSelectElement).value as PublishMode)"
          >
            <option value="pr">New branch + pull request</option>
            <option value="branch">New branch only</option>
            <option value="direct">Straight onto {{ connection.branch }}</option>
          </select>
        </template>
        <button
          v-if="connection.kind === 'folder'"
          class="primary"
          data-test="write-folder"
          @click="toFolder"
        >
          Write to blog folder
        </button>
      </p>
    </div>

    <aside class="panel">
      <div class="tabs">
        <button :class="{ on: panel === 'photos' }" @click="panel = 'photos'">Photos</button>
        <button :class="{ on: panel === 'map' }" data-test="tab-map" @click="panel = 'map'">
          Map data
        </button>
        <button
          :class="{ on: panel === 'preview' }"
          data-test="tab-preview"
          @click="panel = 'preview'"
        >
          Preview
        </button>
      </div>
      <PhotoTray v-show="panel === 'photos'" :insert-after="focusId" />
      <GeometryPanel v-if="panel === 'map'" />
      <PreviewFrame v-if="panel === 'preview'" :focus="focusId ?? undefined" />
    </aside>
  </section>
</template>

<style scoped>
.editor {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 1.5rem;
  align-items: start;
}
.panel {
  position: sticky;
  top: 0.5rem;
  max-height: calc(100vh - 1rem);
  overflow: auto;
}
.tabs {
  display: flex;
  gap: 0.3rem;
  margin-bottom: 0.5rem;
}
.tabs button.on {
  background: var(--accent);
  color: #fff;
}
.insert {
  text-align: center;
  opacity: 0.35;
  transition: opacity 0.15s;
}
.insert:hover,
.insert:focus-within {
  opacity: 1;
}
.insert select {
  width: auto;
  font-size: 0.8rem;
  padding: 0.1rem 0.4rem;
}
.block.focus {
  border-color: var(--accent);
}
@media (max-width: 1000px) {
  .editor {
    grid-template-columns: 1fr;
  }
  .panel {
    position: static;
    max-height: none;
  }
}
</style>
