<script setup lang="ts">
import { onBeforeUnmount, watch } from 'vue'
import { Editor, EditorContent } from '@tiptap/vue-3'
import { getHTMLFromFragment } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { sanitizeHtml } from '../core/html'

const props = defineProps<{ html: string; canMerge: boolean }>()
const emit = defineEmits<{
  'update:html': [html: string]
  split: [before: string, after: string]
  merge: []
  focus: []
}>()

// Only the tags SGText understands. Pasted HTML (Google Docs and friends) is cleaned before it lands.
const editor = new Editor({
  content: props.html,
  extensions: [
    StarterKit.configure({
      heading: false,
      code: false,
      codeBlock: false,
      horizontalRule: false,
      strike: false,
      underline: false,
      link: { openOnClick: false, autolink: true }
    })
  ],
  editorProps: { transformPastedHTML: sanitizeHtml },
  onUpdate: ({ editor }) => emit('update:html', sanitizeHtml(editor.getHTML())),
  onFocus: () => emit('focus')
})

watch(
  () => props.html,
  (html) => {
    if (sanitizeHtml(editor.getHTML()) !== html)
      editor.commands.setContent(html, { emitUpdate: false })
  }
)
onBeforeUnmount(() => editor.destroy())

function split() {
  const { doc, schema, selection } = editor.state
  const at = selection.from
  emit(
    'split',
    sanitizeHtml(getHTMLFromFragment(doc.cut(0, at).content, schema)),
    sanitizeHtml(getHTMLFromFragment(doc.cut(at).content, schema))
  )
}

function setLink() {
  const prev = editor.getAttributes('link').href as string | undefined
  const url = window.prompt('Link address (empty to remove)', prev ?? 'https://')
  if (url === null) return
  if (url === '') editor.chain().focus().extendMarkRange('link').unsetLink().run()
  else editor.chain().focus().extendMarkRange('link').setLink({ href: url }).run()
}
</script>

<template>
  <div class="text-editor">
    <div class="toolbar">
      <button
        :class="{ on: editor.isActive('bold') }"
        title="Bold"
        @click="editor.chain().focus().toggleBold().run()"
      >
        <b>B</b>
      </button>
      <button
        :class="{ on: editor.isActive('italic') }"
        title="Italic"
        @click="editor.chain().focus().toggleItalic().run()"
      >
        <i>I</i>
      </button>
      <button :class="{ on: editor.isActive('link') }" title="Link" @click="setLink">Link</button>
      <button
        :class="{ on: editor.isActive('bulletList') }"
        title="Bullet list"
        @click="editor.chain().focus().toggleBulletList().run()"
      >
        • List
      </button>
      <button
        :class="{ on: editor.isActive('blockquote') }"
        title="Quote"
        @click="editor.chain().focus().toggleBlockquote().run()"
      >
        “ Quote
      </button>
      <span style="flex: 1" />
      <button
        title="Cut the text at the cursor and add something in between"
        data-test="split"
        @click="split"
      >
        Split here
      </button>
      <button
        v-if="canMerge"
        title="Join with the text below"
        data-test="merge"
        @click="emit('merge')"
      >
        Merge with next
      </button>
    </div>
    <EditorContent :editor="editor" class="prose" />
  </div>
</template>

<style>
.toolbar {
  display: flex;
  gap: 0.3rem;
  margin-bottom: 0.4rem;
  flex-wrap: wrap;
}
.toolbar button.on {
  background: var(--accent);
  color: #fff;
}
.prose .ProseMirror {
  min-height: 4rem;
  padding: 0.4rem 0.6rem;
  border: 1px solid var(--line);
  border-radius: 6px;
  line-height: 1.5;
}
.prose .ProseMirror:focus {
  outline: 2px solid var(--accent);
}
.prose .ProseMirror p {
  margin: 0 0 0.7em;
}
.prose .ProseMirror blockquote {
  border-left: 3px solid var(--line);
  margin-left: 0;
  padding-left: 0.8rem;
}
</style>
