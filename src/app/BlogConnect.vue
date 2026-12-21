<script setup lang="ts">
import { reactive, ref } from 'vue'
import {
  addConnection,
  connection,
  connections,
  deleteConnection,
  switchConnection
} from './session'

const adding = ref(false)
const form = reactive({ owner: '', repo: '', branch: 'main', token: '' })

async function add() {
  await addConnection({
    id: `gh-${form.owner}-${form.repo}`,
    label: `${form.owner}/${form.repo}`,
    kind: 'github',
    ...form
  })
  adding.value = false
  form.token = ''
}
</script>

<template>
  <h3>Blog</h3>
  <select
    :value="connection.id"
    @change="switchConnection(($event.target as HTMLSelectElement).value)"
  >
    <option v-for="c in connections" :key="c.id" :value="c.id">{{ c.label }}</option>
  </select>
  <p class="row">
    <button @click="adding = !adding">{{ adding ? 'Cancel' : 'Connect GitHub repo' }}</button>
    <button v-if="connection.kind !== 'standalone'" @click="deleteConnection(connection.id)">
      Remove
    </button>
  </p>
  <form v-if="adding" @submit.prevent="add">
    <label>
      Owner
      <input v-model="form.owner" required placeholder="your-github-username" />
      <small class="hint">The GitHub user or organisation that owns the blog repo.</small>
    </label>
    <label>
      Repo
      <input v-model="form.repo" required placeholder="slowglobe" />
      <small class="hint">The blog repository name, e.g. the "slowglobe" in github.com/owner/slowglobe.</small>
    </label>
    <label>
      Branch
      <input v-model="form.branch" required placeholder="main" />
      <small class="hint">The branch to read the blog from. Usually main.</small>
    </label>
    <label>
      Fine-grained token (contents: read)
      <input
        v-model="form.token"
        type="password"
        required
        autocomplete="off"
        placeholder="github_pat_…"
      />
      <small class="hint">
        Create one at GitHub → Settings → Developer settings → Fine-grained tokens. Limit it to
        this repo with the Contents: Read-only permission.
      </small>
    </label>
    <p class="muted">The token is stored only in this browser.</p>
    <button class="primary">Connect</button>
  </form>
</template>
