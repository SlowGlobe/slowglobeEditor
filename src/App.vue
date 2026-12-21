<script setup lang="ts">
import { onMounted, ref } from 'vue'
import BlogConnect from './app/BlogConnect.vue'
import PostEditor from './app/PostEditor.vue'
import {
  allowFolderAccess,
  blogError,
  blogInfo,
  connection,
  createPost,
  current,
  importProgress,
  importReport,
  importTrip,
  needsFolderPermission,
  openPost,
  posts,
  refreshBlogInfo,
  refreshPosts
} from './app/session'

const newId = ref('')
const newName = ref('')
const importId = ref('')
const importError = ref('')
const importing = ref(false)

async function doImport() {
  const id = importId.value
  if (!id) return
  if (
    posts.value.some((p) => p.id === id) &&
    !confirm(
      `You already have a draft called ${id}. Importing replaces it with the blog's version.`
    )
  )
    return
  importError.value = ''
  importReport.value = undefined
  importing.value = true
  try {
    await importTrip(id)
    importId.value = ''
  } catch (e) {
    importError.value = (e as Error).message
    importProgress.value = undefined
  } finally {
    importing.value = false
  }
}

onMounted(() => Promise.all([refreshPosts(), refreshBlogInfo()]))

async function create() {
  if (!/^[A-Za-z_$][\w$]*$/.test(newId.value))
    return alert('Id must be a valid identifier, e.g. thailand2026')
  await createPost(newId.value, newName.value || newId.value)
  newId.value = newName.value = ''
}
</script>

<template>
  <div class="layout">
    <aside class="side">
      <BlogConnect />
      <h3>Posts</h3>
      <ul>
        <li v-for="p in posts" :key="p.id">
          <button :class="{ active: current.post?.trip.id === p.id }" @click="openPost(p.id)">
            {{ p.name }}<br /><span class="muted">{{ p.date }}</span>
          </button>
        </li>
      </ul>
      <p v-if="!posts.length" class="muted">No drafts yet for {{ connection.label }}.</p>
      <template v-if="blogInfo?.importableTripIds.length">
        <h3>Open from blog</h3>
        <select v-model="importId" data-test="import-select" :disabled="importing">
          <option value="">Choose a trip…</option>
          <option v-for="id in blogInfo.importableTripIds" :key="id" :value="id">{{ id }}</option>
        </select>
        <p>
          <button :disabled="!importId || importing" data-test="import-trip" @click="doImport">
            {{ importing ? 'Importing…' : 'Import' }}
          </button>
        </p>
        <p v-if="importProgress" class="muted">
          Fetching photos {{ importProgress.done }} / {{ importProgress.total }}
        </p>
        <p v-if="importError" class="warn">{{ importError }}</p>
      </template>
      <h3>New post</h3>
      <label>New post id <input v-model="newId" placeholder="thailand2026" /></label>
      <label>Title <input v-model="newName" placeholder="Thailand" /></label>
      <p><button class="primary" :disabled="!newId" @click="create">Create</button></p>
    </aside>
    <main class="main">
      <p v-if="blogError" class="warn">
        Could not read the blog: {{ blogError }}
        <button v-if="needsFolderPermission" data-test="allow-folder" @click="allowFolderAccess">
          Allow access
        </button>
      </p>
      <div v-if="importReport" class="warn" data-test="import-report">
        <p>
          <strong>Imported {{ importReport.tripId }}.</strong>
          <button @click="importReport = undefined">Dismiss</button>
        </p>
        <p v-for="w in importReport.warnings" :key="w">{{ w }}</p>
      </div>
      <PostEditor v-if="current.post" />
      <p v-else class="muted">Pick or create a post.</p>
    </main>
  </div>
</template>
