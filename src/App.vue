<script setup lang="ts">
import { onMounted, ref } from 'vue'
import BlogConnect from './app/BlogConnect.vue'
import PostEditor from './app/PostEditor.vue'
import {
  connection,
  createPost,
  current,
  openPost,
  posts,
  refreshBlogInfo,
  refreshPosts,
  blogError
} from './app/session'

const newId = ref('')
const newName = ref('')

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
      <label>New post id <input v-model="newId" placeholder="thailand2026" /></label>
      <label>Title <input v-model="newName" placeholder="Thailand" /></label>
      <p><button class="primary" :disabled="!newId" @click="create">Create</button></p>
    </aside>
    <main class="main">
      <p v-if="blogError" class="warn">Could not read the blog: {{ blogError }}</p>
      <PostEditor v-if="current.post" />
      <p v-else class="muted">Pick or create a post.</p>
    </main>
  </div>
</template>
