import type { Feature, FeatureCollection, Point } from 'geojson'
import type { Options } from 'prettier'
import { COMPONENTS, COMPONENT_ORDER } from './registry'
import { formatSource, DEFAULT_FORMAT_OPTIONS } from './format'
import { featureIndex, getFeatureLabel } from './geometry'
import { revealWarnings } from './geo/features'
import { resolveGalleryList } from './gallery'
import { shortHash } from './hash'
import { bind, escapeText, jsLiteral } from './literal'
import {
  isKnownBlock,
  type Block,
  type GalleryBlock,
  type KnownBlock,
  type MapCutoutBlock,
  type MapFollowBlock,
  type MapOrbitBlock,
  type MediaId,
  type OutputFile,
  type SgPost,
  type TimelineBlock,
  type TimelineItem,
  type TripFiles
} from './types'

export interface TranspileOptions {
  /** Current contents of trips/allTrips.ts. When given, the output includes a patched copy. */
  allTripsSource?: string
  /** Supplies the bytes for each media file. Without it no files are written to images/ or videos/. */
  getMedia?: (id: MediaId) => Promise<Uint8Array | Blob>
  /** File names already used by other trips in the blog; the build finds images by bare name. */
  existingFileNames?: Iterable<string>
  prettier?: Options
}

export interface TranspileResult {
  files: TripFiles
  warnings: string[]
}

interface Ctx {
  post: SgPost
  geojson: FeatureCollection
  warnings: string[]
  components: Set<string>
  /** feature id -> const name, in first-use order */
  followVars: Map<string, string>
  usedMedia: Set<MediaId>
}

const DEFAULT_HEADER_IMAGE = '@/assets/images/other/20240922_172726-2.jpg?w=600&gallery'

export function tripFolder(id: string) {
  return `trips/${id}`
}

/** `demoTrip` -> `(TripDemotrip).vue`, the same rule createTrip.ts uses. */
export function postFileName(id: string) {
  return `(Trip${id.charAt(0).toUpperCase()}${id.substring(1).toLowerCase()}).vue`
}

function mediaFile(ctx: Ctx, id: MediaId): string {
  const item = ctx.post.media[id]
  if (!item) throw new Error(`Media ${id} is not in the post's media library`)
  ctx.usedMedia.add(id)
  return item.file
}

function galleryList(ctx: Ctx, block: GalleryBlock) {
  for (const item of block.items) mediaFile(ctx, typeof item === 'string' ? item : item.media)
  return resolveGalleryList(ctx.post, block)
}

function revealValue(reveal: NonNullable<MapCutoutBlock['reveal']>) {
  if (typeof reveal === 'number' || Array.isArray(reveal)) return reveal
  return reveal.onlyCurrent === undefined
    ? reveal.order
    : { index: reveal.order, onlyCurrent: reveal.onlyCurrent }
}

/** The attributes SGMapCutout and TLMapWindow share, in the order they are written. */
function cutoutAttrs(ctx: Ctx, b: Pick<MapCutoutBlock, 'fit' | 'reveal' | 'camera' | 'satellite'>) {
  let attrs = ''
  if (b.fit) attrs += ' :fit-bounds-geometry="geom"'
  if (b.fit && b.fit !== 'all')
    attrs += bind(
      'fitOnlyToIndexes',
      b.fit.features.map((id) => featureIndex(ctx.geojson, id))
    )
  if (b.reveal !== undefined) attrs += bind('reveal', revealValue(b.reveal))
  return (
    attrs +
    bind('center', b.camera?.center) +
    bind('zoom', b.camera?.zoom) +
    bind('pitch', b.camera?.pitch) +
    bind('bearing', b.camera?.bearing) +
    bind('satellite', b.satellite)
  )
}

/** A plain string attribute: `name="value"`. Skips undefined and empty values. */
function str(name: string, value: string | undefined) {
  if (!value) return ''
  return ` ${name}="${value.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`
}

function emitTimelineItem(ctx: Ctx, item: TimelineItem): string {
  const use = (name: string) => ctx.components.add(name)
  switch (item.kind) {
    case 'photo':
      use('TLPhoto')
      return `<TLPhoto${str('filename', mediaFile(ctx, item.media))}${bind('span', item.span)}${str('aspect', item.aspect)}${str('caption', item.caption)}${str('attachment', item.attachment)} />`
    case 'pin':
      use('TLPhotoPin')
      return `<TLPhotoPin${str('filename', mediaFile(ctx, item.media))}${bind('span', item.span)}${str('aspect', item.aspect)}${str('caption', item.caption)}${bind('coords', item.coords)} />`
    case 'note':
      use('TLNote')
      return `<TLNote${bind('span', item.span)}${str('date', item.date)}${str('attachment', item.attachment)}>${escapeText(item.text)}</TLNote>`
    case 'map':
      use('TLMapWindow')
      return `<TLMapWindow${bind('span', item.span)}${cutoutAttrs(ctx, item)} />`
  }
}

function toIdentifier(label: string | undefined, fallback: string, taken: Set<string>) {
  let base = (label ?? '')
    .replace(/[^A-Za-z0-9]+(.)?/g, (_, c: string | undefined) => (c ? c.toUpperCase() : ''))
    .replace(/^[0-9]+/, '')
  base = base ? base.charAt(0).toLowerCase() + base.slice(1) : fallback
  let name = base
  for (let n = 2; taken.has(name) || name === 'geom'; n++) name = `${base}${n}`
  return name
}

function followVar(ctx: Ctx, featureId: string): string {
  const existing = ctx.followVars.get(featureId)
  if (existing) return existing
  const index = featureIndex(ctx.geojson, featureId)
  const feature = ctx.geojson.features[index]!
  const geomType = feature.geometry?.type
  if (geomType !== 'LineString')
    ctx.warnings.push(
      `mapFollow feature ${featureId} is a ${geomType}, SGMapFollow needs a LineString`
    )
  const name = toIdentifier(
    getFeatureLabel(feature),
    `track${index}`,
    new Set(ctx.followVars.values())
  )
  ctx.followVars.set(featureId, name)
  return name
}

/** Returns the template text for one block and records the components and consts it needs. */
function emitBlock(ctx: Ctx, block: KnownBlock): string {
  const use = (name: string) => ctx.components.add(name)
  switch (block.type) {
    case 'header':
      use('SGHeader')
      return `<SGHeader>${escapeText(ctx.post.trip.name)}</SGHeader>`
    case 'text':
      use('SGText')
      return `<SGText>\n${block.html}\n</SGText>`
    case 'gallery':
    case 'photo': {
      const name = block.type === 'gallery' ? 'SGGallery' : 'SGPhoto'
      use(name)
      return `<${name}${bind('list', galleryList(ctx, block))}${bind('addPhotosToMap', block.addPhotosToMap)}${bind('smallThumbnails', block.smallThumbnails)} />`
    }
    case 'dayBreak':
      use('SGDayBreak')
      return '<SGDayBreak />'
    case 'mapCutout': {
      use('SGMapCutout')
      const b: MapCutoutBlock = block
      return `<SGMapCutout${cutoutAttrs(ctx, b)}${bind('weather', b.weather)} />`
    }
    case 'timeline': {
      use('SGTimeline')
      const b: TimelineBlock = block
      return `<SGTimeline>\n${b.items.map((i) => emitTimelineItem(ctx, i)).join('\n')}\n</SGTimeline>`
    }
    case 'mapOrbit': {
      use('SGMapOrbit')
      const b: MapOrbitBlock = block
      let center = b.center
      if (b.point) {
        const f = ctx.geojson.features[featureIndex(ctx.geojson, b.point)] as Feature<Point>
        if (f.geometry?.type !== 'Point')
          throw new Error(`mapOrbit point ${b.point} is not a Point feature`)
        center = [f.geometry.coordinates[0]!, f.geometry.coordinates[1]!]
      }
      if (!center) throw new Error(`mapOrbit ${b.id} has no center or point`)
      return (
        `<SGMapOrbit${bind('center', center)}${bind('zoom', b.zoom)}${bind('pitch', b.pitch)}` +
        `${bind('hideMarker', b.hideMarker)}${bind('satellite', b.satellite)}` +
        `${bind('vanishingOffset', b.vanishingOffset)}${bind('weather', b.weather)} />`
      )
    }
    case 'mapFollow': {
      use('SGMapFollow')
      const b: MapFollowBlock = block
      return (
        `<SGMapFollow :geometry="${followVar(ctx, b.feature)}"` +
        bind('follow', b.follow) +
        bind('overview', b.overview) +
        bind('overviewPitch', b.overviewPitch) +
        bind('useTime', b.useTime) +
        bind('showTime', b.showTime) +
        bind('showDistance', b.showDistance) +
        bind('satellite', b.satellite) +
        bind('followZoom', b.followZoom) +
        bind('followPitch', b.followPitch) +
        bind('lockBearing', b.lockBearing) +
        bind('noPreScroll', b.noPreScroll) +
        bind('weather', b.weather) +
        bind('dynamicLighting', b.dynamicLighting) +
        ' />'
      )
    }
    case 'embed': {
      const name = block.provider === 'spotify' ? 'SpotifyEmbed' : 'BandcampEmbed'
      use(name)
      if (block.provider === 'bandcamp')
        ctx.warnings.push(
          `Block ${block.id}: this engine's BandcampEmbed takes no props, so the url is ignored`
        )
      return `<${name} url=${JSON.stringify(block.url)}${bind('small', block.small)} />`
    }
    case 'raw':
      for (const c of block.imports ?? []) {
        if (COMPONENTS[c]) use(c)
        else ctx.warnings.push(`raw block ${block.id} imports unknown component ${c}`)
      }
      return block.vue
  }
}

function emitUnknown(ctx: Ctx, block: Block): string {
  ctx.warnings.push(`Block ${block.id} has unsupported type "${block.type}" and was not exported`)
  return `<!-- sg: unsupported block type ${block.type} (${block.id}) not exported -->`
}

/** Marker comment written before each generated block: block id plus a reflow-proof hash. */
export function markerFor(block: Block, template: string) {
  return `<!-- sg:${block.id} #${shortHash(template)} -->`
}

async function buildVue(ctx: Ctx, prettier: Options): Promise<string> {
  const body: string[] = []
  const rawScripts: string[] = []
  for (const block of ctx.post.blocks) {
    const template = isKnownBlock(block) ? emitBlock(ctx, block) : emitUnknown(ctx, block)
    if (block.type === 'raw' && Array.isArray(block.script)) rawScripts.push(...block.script)
    body.push(`${markerFor(block, template)}\n${template}`)
  }
  ctx.components.add('DetailView')

  const imports = [`import { useTripDetails } from '@/functions/loaders'`]
  for (const name of COMPONENT_ORDER)
    if (ctx.components.has(name)) imports.push(`import ${name} from '${COMPONENTS[name]!.path}'`)
  if (ctx.followVars.size) imports.push(`import type { Feature, LineString } from 'geojson'`)

  const consts = [...ctx.followVars].map(
    ([id, name]) =>
      `const ${name} = geom.value?.features[${featureIndex(ctx.geojson, id)}] as Feature<LineString>`
  )
  const script = [...imports, 'const { data: geom } = useTripDetails()', ...consts, ...rawScripts]

  const source = `<script setup lang="ts">\n${script.join('\n')}\n</script>\n\n<template>\n<DetailView>\n${body.join('\n')}\n</DetailView>\n</template>\n`
  return formatSource(source, 'vue', prettier)
}

function buildTripTs(post: SgPost, ctx: Ctx, hasGeometry: boolean): string {
  const { trip } = post
  if (!/^[A-Za-z_$][\w$]*$/.test(trip.id))
    throw new Error(
      `Trip id "${trip.id}" must be a valid identifier (it is the exported const name)`
    )
  const header = trip.headerImage
    ? `./images/${mediaFile(ctx, trip.headerImage)}?w=600&gallery`
    : DEFAULT_HEADER_IMAGE
  return `import type { Trip } from '@/functions/trips'
import imgUrl from '${header}'
${hasGeometry ? `import overviewGeo from './geometry.geojson?simplify'\nimport detailGeo from './geometry.geojson'\n` : ''}
export const ${trip.id}: Trip = {
  id: ${jsLiteral(trip.id)},
  name: ${jsLiteral(trip.name)},
  headerImage: imgUrl,
  date: ${jsLiteral(trip.date)},
  locationText: ${jsLiteral(trip.locationText)},
  geography: {
    overview: {
      center: ${jsLiteral(trip.overview.center)},
      ${hasGeometry ? 'tracks: overviewGeo,\n' : ''}      zoom: ${trip.overview.zoom}
    }${hasGeometry ? ',\n    detail: detailGeo' : ''}
  }
}
`
}

/** One feature per line keeps git diffs readable and avoids Prettier on multi-MB tracks. */
export function serializeGeojson(fc: FeatureCollection): string {
  const { features, ...rest } = fc
  const head = JSON.stringify(rest).slice(0, -1)
  const lines = features.map((f) => JSON.stringify(f))
  return `${head},"features":[\n${lines.join(',\n')}\n]}\n`
}

/** Add the trip's import and array entry to allTrips.ts if missing. Idempotent. */
export function patchAllTrips(source: string | undefined, tripId: string): string {
  let out =
    source?.trim() ||
    `import type { Trip } from '@/functions/trips'\n\nexport const allTrips: Trip[] = []\n`
  if (!new RegExp(`import\\s*\\{\\s*${tripId}\\s*\\}`).test(out)) {
    const importLine = `import { ${tripId} } from './${tripId}/${tripId}'`
    const lastImport = [...out.matchAll(/^import .*$/gm)].pop()
    out = lastImport
      ? out.slice(0, lastImport.index! + lastImport[0].length) +
        '\n' +
        importLine +
        out.slice(lastImport.index! + lastImport[0].length)
      : importLine + '\n' + out
  }
  const arrayRe = /(export const allTrips\s*:\s*Trip\[\]\s*=\s*\[)([\s\S]*?)(\])/
  const m = arrayRe.exec(out)
  if (!m) throw new Error('Could not find `export const allTrips: Trip[] = [...]` in allTrips.ts')
  const items = m[2]!
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  if (!items.includes(tripId)) items.push(tripId)
  return out.replace(arrayRe, `${m[1]}${items.join(', ')}${m[3]}`)
}

export async function toTripFiles(
  post: SgPost,
  geojson: FeatureCollection,
  options: TranspileOptions = {}
): Promise<TranspileResult> {
  if (post.format !== 'sgpost' || post.version !== 1)
    throw new Error(`Unsupported draft format ${post.format} v${post.version}`)
  const prettier = options.prettier ?? DEFAULT_FORMAT_OPTIONS
  const ctx: Ctx = {
    post,
    geojson,
    warnings: [],
    components: new Set(),
    followVars: new Map(),
    usedMedia: new Set()
  }
  const dir = tripFolder(post.trip.id)
  const files: TripFiles = new Map<string, OutputFile>()
  const hasGeometry = !!post.geometry

  const vue = await buildVue(ctx, prettier)
  if (post.blocks.some((b) => b.type === 'mapCutout' && (b as MapCutoutBlock).reveal !== undefined))
    ctx.warnings.push(...revealWarnings(geojson))
  const ts = await formatSource(buildTripTs(post, ctx, hasGeometry), 'typescript', prettier)

  files.set(`${dir}/${post.trip.id}.ts`, ts)
  files.set(`${dir}/${postFileName(post.trip.id)}`, vue)
  if (hasGeometry) files.set(`${dir}/geometry.geojson`, serializeGeojson(geojson))

  // The build finds images by bare file name across every trip, so collisions matter.
  const taken = new Set(options.existingFileNames ?? [])
  const names = new Map<string, MediaId>()
  for (const id of ctx.usedMedia) {
    const item = post.media[id]!
    const other = names.get(item.file)
    if (other && other !== id)
      ctx.warnings.push(`Media ${id} and ${other} share the file name ${item.file}`)
    names.set(item.file, id)
    if (taken.has(item.file))
      ctx.warnings.push(`File name ${item.file} is already used by another trip in this blog`)
    if (options.getMedia) {
      const folder = item.kind === 'video' ? 'videos' : 'images'
      files.set(`${dir}/${folder}/${item.file}`, await options.getMedia(id))
    }
  }

  if (options.allTripsSource !== undefined)
    files.set(
      'trips/allTrips.ts',
      await formatSource(
        patchAllTrips(options.allTripsSource, post.trip.id),
        'typescript',
        prettier
      )
    )

  return { files, warnings: ctx.warnings }
}
