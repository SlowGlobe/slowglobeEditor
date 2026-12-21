# Slow Globe editor

A static Vue app for writing Slow Globe posts in the browser. It stores drafts as `sgpost` JSON and turns them into the files a SlowGlobe blog already uses (`<id>.ts`, `(Trip<Id>).vue`, `geometry.geojson`, `images/`, an `allTrips.ts` entry). See the architecture doc for the full plan.

## Layout

| Path | What |
| --- | --- |
| `src/core` | Pure TypeScript, no DOM: draft types, ids, the transpiler (`toTripFiles`), Prettier formatting, component registry |
| `src/storage` | `DraftStore` interface, `LocalStore` (IndexedDB + OPFS), debounced autosave |
| `src/blog` | Blog connections (GitHub repo, folder) and read-only blog sources |
| `src/export` | Zip export |
| `src/app` | The Vue UI shell |
| `src/engine-stub` | Empty `allTrips`; `~` points here so engine build-time imports resolve to nothing |
| `schema/sgpost.v1.schema.json` | JSON Schema for the draft format |
| `engine/` | The SlowGlobe engine submodule. `@` points at `engine/src` |
| `trips/` | The template's demo trip, used as the transpiler's reference output |

## Commands

```sh
npm install
npm run dev          # editor on localhost
npm test             # transpiler, schema, storage, blog tests
npm run type-check
npm run build
```

The engine has a content provider (`engine/src/functions/sgContent.ts`). By default it changes nothing; the editor registers its own with `setSgContent` to preview drafts with the real components.
