# Slow Globe editor

A static Vue app for writing Slow Globe posts in the browser. It stores drafts as `sgpost` JSON and turns them into the files a SlowGlobe blog already uses (`<id>.ts`, `(Trip<Id>).vue`, `geometry.geojson`, `images/`, an `allTrips.ts` entry). See the architecture doc for the full plan. You can use this to edit on the go, rather than needing a whole coding workspace.

## Layout

| Path                           | What                                                                                                               |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| `src/core`                     | Pure TypeScript, no DOM: draft types, ids, the transpiler (`toTripFiles`), Prettier formatting, component registry |
| `src/storage`                  | `DraftStore` interface, `LocalStore` (IndexedDB + OPFS), debounced autosave                                        |
| `src/blog`                     | Blog connections (GitHub repo, folder) and read-only blog sources                                                  |
| `src/export`                   | Zip export                                                                                                         |
| `src/app`                      | The Vue UI shell                                                                                                   |
| `src/engine-stub`              | Empty `allTrips`; `~` points here so engine build-time imports resolve to nothing                                  |
| `schema/sgpost.v1.schema.json` | JSON Schema for the draft format                                                                                   |
| `engine/`                      | The SlowGlobe engine submodule. `@` points at `engine/src`                                                         |
| `trips/`                       | The template's demo trip, used as the transpiler's reference output                                                |

## Commands

```sh
npm install
npm run dev          # editor on localhost
npm test             # transpiler, schema, storage, blog tests
npm run type-check
npm run build
```

The engine has a content provider (`engine/src/functions/sgContent.ts`). By default it changes nothing; the editor registers its own with `setSgContent` to preview drafts with the real components.

## Round trip (opening existing posts)

Connect a blog (GitHub repo, or a local folder in Chrome/Edge) and pick a trip under "Open from blog". `src/core/import/fromTrip.ts` reads the trip's `.ts` and `.vue` back into a draft:

- Blocks it understands become editable blocks. Their `<!-- sg:<id> -->` markers keep block ids stable.
- Anything else (custom markup, props the editor doesn't model, extra `<script setup>` code) is kept as a **raw block** and written back unchanged. Nothing is dropped silently; the import report lists what stayed raw.
- Photos are fetched into the draft. Only their capture time is read from EXIF, so photos don't appear on the map unless the post placed them there.

Each draft remembers a short history of file hashes (`post.sync`). Before an export, the editor reads the blog's current copy and warns if a file differs from the draft's imported or last-exported copy, so hand edits made in the blog aren't overwritten without asking. With a local folder connected, "Write to blog folder" writes the files in place (new photos only).

`tests/enginePropDrift.test.ts` compares each engine component's `defineProps` with `src/core/registry.ts`. If it fails after an engine update, update the registry, the block editor and the importer together.

`npm run e2e` drives the app in Chromium (start `npx vite --port 5199 --strictPort` first).
