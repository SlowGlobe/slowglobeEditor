import { NodeTypes } from '@vue/compiler-core'
import type { ElementNode, TemplateChildNode } from '@vue/compiler-core'
import { parse as parseSfc } from '@vue/compiler-sfc'
import type { FeatureCollection } from 'geojson'
import { ALLOWED_TAGS } from '../html'
import { COMPONENTS } from '../registry'
import { ensureFeatureIds } from '../geometry'
import { ID_PATTERN, newBlockId } from '../ids'
import { isVideoName } from '../media'
import { DEFAULT_OVERVIEW } from '../geo/features'
import type {
  Block,
  EmbedBlock,
  GalleryBlock,
  GalleryItem,
  LngLat,
  MapCutoutBlock,
  MapFollowBlock,
  MapOrbitBlock,
  MediaId,
  MediaItem,
  RawBlock,
  SgPost,
  TimelineBlock,
  TimelineItem
} from '../types'
import { TIMELINE_ASPECTS, TIMELINE_ATTACHMENTS } from '../types'
import { balancedObject, isIdent, tryParseLiteral, type Ident } from './parseLiteral'

export interface TripSource {
  /** Folder name, `trips/<id>`; also the expected const name in the .ts file. */
  tripId: string
  /** Contents of `<id>.ts`. */
  ts: string
  /** Contents of `(Trip<Id>).vue`. */
  vue: string
  /** Contents of geometry.geojson, if the trip has one. */
  geojson?: string
  /** Engine commit of the blog being read. */
  engine?: string
  /**
   * Bare image and video file names that exist in the blog. When given, references to anything
   * else are dropped with a warning (the preview and export need the bytes).
   */
  availableFiles?: Iterable<string>
}

export interface ImportResult {
  post: SgPost
  geojson: FeatureCollection
  warnings: string[]
}

export class ImportError extends Error {}

type Props = Record<string, unknown>

const camel = (s: string) => s.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isBool = (v: unknown): v is boolean => typeof v === 'boolean'
const isStr = (v: unknown): v is string => typeof v === 'string'
const isLngLat = (v: unknown): v is LngLat => Array.isArray(v) && v.length === 2 && v.every(isNum)
const isSatellite = (v: unknown) => isBool(v) || v === 'contours'
const isWeather = (v: unknown) => isStr(v) || (typeof v === 'object' && v !== null && !isIdent(v))
const isNumList = (v: unknown): v is number[] => Array.isArray(v) && v.every(isNum)

type Checks = Record<string, (v: unknown) => boolean>

/** Read the attributes of an element as plain values. `undefined` means one can't be represented. */
function readProps(node: ElementNode): Props | undefined {
  const out: Props = {}
  for (const p of node.props) {
    if (p.type === NodeTypes.ATTRIBUTE) {
      out[camel(p.name)] = p.value ? p.value.content : true
      continue
    }
    if (
      p.name !== 'bind' ||
      !p.arg ||
      p.modifiers.length ||
      p.arg.type !== NodeTypes.SIMPLE_EXPRESSION
    )
      return undefined
    if (!p.arg.isStatic || !p.exp || p.exp.type !== NodeTypes.SIMPLE_EXPRESSION) return undefined
    const value = tryParseLiteral(p.exp.content, { identifiers: true })
    if (value === undefined) return undefined
    out[camel(p.arg.content)] = value
  }
  return out
}

/** Props must all be known and well-typed, or the block stays raw rather than silently losing data. */
function checked(props: Props | undefined, checks: Checks, required: string[] = []) {
  if (!props) return undefined
  for (const [k, v] of Object.entries(props)) if (!checks[k] || !checks[k]!(v)) return undefined
  for (const k of required) if (props[k] === undefined) return undefined
  return props
}

const GEOM = (v: unknown) => isIdent(v) && v.ident === 'geom'
const ident = (v: unknown) => (isIdent(v) ? v.ident : undefined)

interface Ctx {
  tripId: string
  warnings: string[]
  geojson: FeatureCollection
  media: Record<MediaId, MediaItem>
  byFile: Map<string, MediaId>
  available?: Set<string>
  followConsts: Map<string, number>
  usedFollowConsts: Set<string>
  missing: Set<string>
  source: string
}

function mediaIdFor(ctx: Ctx, file: string): MediaId | undefined {
  const existing = ctx.byFile.get(file)
  if (existing) return existing
  if (ctx.available && !ctx.available.has(file)) {
    ctx.missing.add(file)
    return undefined
  }
  const stem = file.replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9_]/g, '_')
  const base = `m_${stem}`.slice(0, 40)
  let id = base.length >= 5 ? base : `${base}_img`
  for (let n = 2; ctx.media[id]; n++) id = `${base.slice(0, 36)}_${n}`
  ctx.media[id] = { file, kind: isVideoName(file) ? 'video' : 'image' }
  ctx.byFile.set(file, id)
  return id
}

function galleryBlock(ctx: Ctx, id: string, type: 'gallery' | 'photo', props: Props | undefined) {
  const p = checked(
    props,
    {
      list: (v) => Array.isArray(v),
      addPhotosToMap: isBool,
      smallThumbnails: isBool
    },
    ['list']
  )
  if (!p) return undefined
  const items: GalleryItem[] = []
  for (const entry of p.list as unknown[]) {
    if (isStr(entry)) {
      const m = mediaIdFor(ctx, entry)
      if (m) items.push(m)
      continue
    }
    const e = entry as Record<string, unknown>
    if (
      !e ||
      typeof e !== 'object' ||
      !isStr(e.img) ||
      Object.keys(e).some((k) => !['img', 'caption', 'coords'].includes(k)) ||
      (e.caption !== undefined && !isStr(e.caption)) ||
      (e.coords !== undefined && !isLngLat(e.coords))
    )
      return undefined
    const m = mediaIdFor(ctx, e.img)
    if (!m) continue
    items.push(
      e.caption === undefined && e.coords === undefined
        ? m
        : {
            media: m,
            ...(e.caption !== undefined && { caption: e.caption as string }),
            ...(e.coords !== undefined && { coords: e.coords as LngLat })
          }
    )
  }
  const block: GalleryBlock = { id, type, items }
  if (p.addPhotosToMap !== undefined) block.addPhotosToMap = p.addPhotosToMap as boolean
  if (p.smallThumbnails !== undefined) block.smallThumbnails = p.smallThumbnails as boolean
  return block
}

function featureId(ctx: Ctx, index: number): string | undefined {
  const f = ctx.geojson.features[index]
  return f && typeof f.id === 'string' ? f.id : undefined
}

function cutoutBlock(ctx: Ctx, id: string, props: Props | undefined, weather = true) {
  const p = checked(props, {
    fitBoundsGeometry: GEOM,
    fitOnlyToIndexes: isNumList,
    reveal: (v) =>
      isNum(v) ||
      (Array.isArray(v) && v.length === 2 && v.every(isNum)) ||
      (typeof v === 'object' &&
        v !== null &&
        isNum((v as Props).index) &&
        Object.keys(v).every((k) => k === 'index' || k === 'onlyCurrent') &&
        ((v as Props).onlyCurrent === undefined || isBool((v as Props).onlyCurrent))),
    center: isLngLat,
    zoom: isNum,
    pitch: isNum,
    bearing: isNum,
    satellite: isSatellite,
    ...(weather && { weather: isWeather })
  })
  if (!p) return undefined
  const block: MapCutoutBlock = { id, type: 'mapCutout' }
  if (p.fitOnlyToIndexes !== undefined) {
    if (!p.fitBoundsGeometry) return undefined
    const ids = (p.fitOnlyToIndexes as number[]).map((i) => featureId(ctx, i))
    if (ids.some((x) => !x)) return undefined
    block.fit = { features: ids as string[] }
  } else if (p.fitBoundsGeometry) block.fit = 'all'
  if (p.reveal !== undefined) {
    const r = p.reveal
    block.reveal =
      isNum(r) || Array.isArray(r)
        ? (r as number | [number, number])
        : {
            order: (r as Props).index as number,
            ...((r as Props).onlyCurrent !== undefined && {
              onlyCurrent: (r as Props).onlyCurrent as boolean
            })
          }
  }
  const camera: NonNullable<MapCutoutBlock['camera']> = {}
  for (const k of ['center', 'zoom', 'pitch', 'bearing'] as const)
    if (p[k] !== undefined) (camera as Props)[k] = p[k]
  if (Object.keys(camera).length) block.camera = camera
  if (p.satellite !== undefined) block.satellite = p.satellite as MapCutoutBlock['satellite']
  if (p.weather !== undefined) block.weather = p.weather as MapCutoutBlock['weather']
  return block
}

function orbitBlock(id: string, props: Props | undefined) {
  const p = checked(
    props,
    {
      center: isLngLat,
      zoom: isNum,
      pitch: isNum,
      hideMarker: isBool,
      satellite: isSatellite,
      vanishingOffset: isNum,
      weather: isWeather
    },
    ['center']
  )
  if (!p) return undefined
  const { center, ...rest } = p
  return { id, type: 'mapOrbit', center, ...rest } as MapOrbitBlock
}

function followBlock(ctx: Ctx, id: string, props: Props | undefined) {
  const p = checked(
    props,
    {
      geometry: isIdent,
      follow: isBool,
      overview: isBool,
      overviewPitch: isNum,
      followZoom: isNum,
      followPitch: isNum,
      lockBearing: isNum,
      useTime: isBool,
      showTime: isBool,
      showDistance: isBool,
      satellite: isSatellite,
      noPreScroll: isBool,
      weather: isWeather,
      dynamicLighting: isBool
    },
    ['geometry']
  )
  if (!p) return undefined
  const name = ident(p.geometry)!
  const index = ctx.followConsts.get(name)
  const feature = index === undefined ? undefined : featureId(ctx, index)
  if (!feature) return undefined
  ctx.usedFollowConsts.add(name)
  // Keep the author's variable name: the exporter derives it from the feature's label.
  const feature_ = ctx.geojson.features[index!]!
  const props_ = (feature_.properties ??= {})
  const sg = (props_.sg ??= {}) as { label?: string }
  if (!sg.label && typeof props_.name !== 'string') sg.label = name
  const rest = { ...p }
  delete rest.geometry
  return { id, type: 'mapFollow', feature, ...rest } as MapFollowBlock
}

function embedBlock(id: string, tag: string, props: Props | undefined) {
  if (tag === 'SpotifyEmbed') {
    const p = checked(props, { url: isStr, small: isBool }, ['url'])
    if (!p) return undefined
    return {
      id,
      type: 'embed',
      provider: 'spotify',
      url: p.url,
      ...(p.small !== undefined && { small: p.small })
    } as EmbedBlock
  }
  // BandcampEmbed takes no props in this engine; only keep it as an embed if the author wrote a url.
  const p = checked(props, { url: isStr, small: isBool }, ['url'])
  if (!p) return undefined
  return {
    id,
    type: 'embed',
    provider: 'bandcamp',
    url: p.url,
    ...(p.small !== undefined && { small: p.small })
  } as EmbedBlock
}

const oneOf = (list: readonly string[]) => (v: unknown) => isStr(v) && list.includes(v)

function timelineItem(ctx: Ctx, node: TemplateChildNode): TimelineItem | undefined {
  if (node.type !== NodeTypes.ELEMENT) return undefined
  const props = readProps(node)
  switch (node.tag) {
    case 'TLPhoto':
    case 'TLPhotoPin': {
      if (node.children.length) return undefined
      const pin = node.tag === 'TLPhotoPin'
      const p = checked(
        props,
        {
          filename: isStr,
          span: isNum,
          aspect: oneOf(TIMELINE_ASPECTS),
          caption: isStr,
          ...(pin ? { coords: isLngLat } : { attachment: oneOf(TIMELINE_ATTACHMENTS) })
        },
        ['filename', 'span', 'aspect']
      )
      if (!p) return undefined
      const media = mediaIdFor(ctx, p.filename as string)
      if (!media) return undefined
      const common = {
        media,
        span: p.span as number,
        aspect: p.aspect as 'landscape',
        ...(p.caption !== undefined && { caption: p.caption as string })
      }
      return pin
        ? { kind: 'pin', ...common, ...(p.coords !== undefined && { coords: p.coords as LngLat }) }
        : {
            kind: 'photo',
            ...common,
            ...(p.attachment !== undefined && {
              attachment: p.attachment as '' | 'taped' | 'pinned'
            })
          }
    }
    case 'TLNote': {
      const p = checked(props, { span: isNum, date: isStr, attachment: isStr }, ['span'])
      if (!p || node.children.some((c) => c.type !== NodeTypes.TEXT)) return undefined
      const text = node.children
        .map((c) => (c.type === NodeTypes.TEXT ? c.content : ''))
        .join('')
        .replace(/\s+/g, ' ')
        .trim()
      return {
        kind: 'note',
        text,
        span: p.span as number,
        ...(p.date !== undefined && { date: p.date as string }),
        ...(p.attachment !== undefined && { attachment: p.attachment as string })
      }
    }
    case 'TLMapWindow': {
      if (node.children.length || !props || !isNum(props.span)) return undefined
      const { span, ...rest } = props
      const b = cutoutBlock(ctx, 'b_tmp', rest, false)
      if (!b) return undefined
      const { id: _id, type: _type, ...opts } = b
      void _id
      void _type
      return { kind: 'map', span: span as number, ...opts }
    }
    default:
      return undefined
  }
}

function timelineBlock(ctx: Ctx, id: string, node: ElementNode): TimelineBlock | undefined {
  if (node.props.length) return undefined
  const items: TimelineItem[] = []
  for (const child of node.children) {
    if (child.type === NodeTypes.TEXT && !child.content.trim()) continue
    const item = timelineItem(ctx, child)
    if (!item) return undefined
    items.push(item)
  }
  return { id, type: 'timeline', items }
}

/** True when an SGText body is only what the text editor can represent, so importing loses nothing. */
export function isEditableTextHtml(html: string): boolean {
  const body = html.trim()
  if (!body) return true
  if (/\{\{|<!--|&#123;/.test(body)) return false
  if (!/^<(p|ul|ol|blockquote)\b/.test(body)) return false
  const allowed = new Set<string>(ALLOWED_TAGS)
  for (const m of body.matchAll(/<\/?([A-Za-z][\w-]*)([^>]*)>/g)) {
    const tag = m[1]!.toLowerCase()
    if (!allowed.has(tag)) return false
    const attrs = m[2]!.trim()
    if (!attrs || attrs === '/') continue
    if (tag !== 'a' || !/^href=("[^"]*"|'[^']*')$/.test(attrs)) return false
  }
  // Text sitting directly between blocks would be wrapped in a paragraph by the editor.
  const topLevel = body.replace(/<(p|ul|ol|blockquote)\b[^>]*>[\s\S]*?<\/\1>/g, '').trim()
  return topLevel === ''
}

/** Tidy whitespace Prettier added when it wrapped the source, without touching text inside blocks. */
function normaliseHtml(html: string): string {
  return html
    .trim()
    .replace(/\s*\n\s*/g, ' ')
    .replace(/(<\/(?:p|li|ul|ol|blockquote)>)\s+(?=<)/g, '$1')
    .replace(/(<(?:ul|ol|blockquote|p|li)>)\s+/g, '$1')
    .replace(/\s+(<\/(?:p|li|blockquote)>)/g, '$1')
}

function tagsIn(node: TemplateChildNode, into: Set<string>) {
  if (node.type !== NodeTypes.ELEMENT) return
  into.add(node.tag)
  for (const c of node.children) tagsIn(c, into)
}

function rawBlock(ctx: Ctx, id: string, node: TemplateChildNode): RawBlock {
  const tags = new Set<string>()
  tagsIn(node, tags)
  const imports = [...tags].filter((t) => t !== 'DetailView' && COMPONENTS[t])
  const vue = ctx.source.slice(node.loc.start.offset, node.loc.end.offset)
  return { id, type: 'raw', vue, ...(imports.length && { imports }) }
}

const MARKER = /^\s*sg:(\S+)\s+#[0-9a-f]+\s*$/

function convertElement(ctx: Ctx, node: ElementNode, id: string): Block | undefined {
  switch (node.tag) {
    case 'SGHeader':
      return node.props.length ? undefined : { id, type: 'header' }
    case 'SGDayBreak':
      return node.props.length || node.children.length ? undefined : { id, type: 'dayBreak' }
    case 'SGText': {
      if (node.props.length) return undefined
      const first = node.children[0]
      const last = node.children[node.children.length - 1]
      const inner = first ? ctx.source.slice(first.loc.start.offset, last!.loc.end.offset) : ''
      if (!isEditableTextHtml(inner)) return undefined
      return { id, type: 'text', html: inner.trim() ? normaliseHtml(inner) : '<p></p>' }
    }
    case 'SGGallery':
    case 'SGPhoto':
      return node.children.length
        ? undefined
        : galleryBlock(ctx, id, node.tag === 'SGGallery' ? 'gallery' : 'photo', readProps(node))
    case 'SGMapCutout':
      return node.children.length ? undefined : cutoutBlock(ctx, id, readProps(node))
    case 'SGMapOrbit':
      return node.children.length ? undefined : orbitBlock(id, readProps(node))
    case 'SGMapFollow':
      return node.children.length ? undefined : followBlock(ctx, id, readProps(node))
    case 'SGTimeline':
      return timelineBlock(ctx, id, node)
    case 'SpotifyEmbed':
    case 'BandcampEmbed':
      return node.children.length ? undefined : embedBlock(id, node.tag, readProps(node))
    default:
      return undefined
  }
}

// --- Script --------------------------------------------------------------------------------

/** Split a script into top-level statements: a new one starts on each unindented line. */
function statements(script: string): string[] {
  const out: string[] = []
  for (const line of script.split('\n')) {
    if (!line.trim()) continue
    const continuation = /^\s/.test(line) || /^[}\])]/.test(line)
    if (out.length && continuation) out[out.length - 1] += '\n' + line
    else out.push(line)
  }
  return out
}

const FOLLOW_CONST =
  /^const\s+([A-Za-z_$][\w$]*)\s*=\s*geom\.value\??\.features\[(\d+)\]\s*(?:as\s+Feature<LineString>)?\s*;?$/

interface ScriptInfo {
  /** Statements the editor regenerates itself, with the follow consts keyed by name. */
  followConsts: Map<string, number>
  followStatements: Map<string, string>
  /** Everything else, kept verbatim. */
  extra: string[]
}

function readScript(script: string): ScriptInfo {
  const info: ScriptInfo = { followConsts: new Map(), followStatements: new Map(), extra: [] }
  for (const st of statements(script)) {
    const flat = st.replace(/\s+/g, ' ').trim()
    const comp = /^import\s+(\w+)\s+from\s+['"]([^'"]+)['"];?$/.exec(flat)
    if (comp && COMPONENTS[comp[1]!]?.path === comp[2]) continue
    if (/^import\s*\{\s*useTripDetails\s*\}\s*from\s*['"]@\/functions\/loaders['"];?$/.test(flat))
      continue
    if (/^import type\s*\{\s*Feature,\s*LineString\s*\}\s*from\s*['"]geojson['"];?$/.test(flat))
      continue
    if (/^const\s*\{\s*data:\s*geom\s*\}\s*=\s*useTripDetails\(\);?$/.test(flat)) continue
    const f = FOLLOW_CONST.exec(flat)
    if (f) {
      info.followConsts.set(f[1]!, Number(f[2]))
      info.followStatements.set(f[1]!, st)
      continue
    }
    info.extra.push(st)
  }
  return info
}

// --- Trip metadata ---------------------------------------------------------------------------

function normaliseDate(raw: string, warnings: string[]): string {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(raw.trim())
  if (!m) {
    warnings.push(`Trip date "${raw}" is not YYYY-MM-DD; kept as written`)
    return raw
  }
  const fixed = `${m[1]}-${m[2]!.padStart(2, '0')}-${m[3]!.padStart(2, '0')}`
  if (fixed !== raw) warnings.push(`Trip date "${raw}" was written as ${fixed}`)
  return fixed
}

interface TripTs {
  meta: SgPost['trip']
  headerFile?: string
  hasGeometry: boolean
}

function readTripTs(src: TripSource, warnings: string[]): TripTs {
  const decl = new RegExp(`export\\s+const\\s+${src.tripId}\\s*:\\s*Trip\\s*=`).exec(src.ts)
  if (!decl) throw new ImportError(`${src.tripId}.ts does not export \`const ${src.tripId}: Trip\``)
  const obj = balancedObject(src.ts, decl.index + decl[0].length)
  const parsed = obj && tryParseLiteral(obj.text, { identifiers: true })
  if (!parsed || typeof parsed !== 'object')
    throw new ImportError(`Could not read the Trip object in ${src.tripId}.ts`)
  const t = parsed as Record<string, unknown>
  const str = (k: string) => {
    if (!isStr(t[k])) throw new ImportError(`Trip ${k} in ${src.tripId}.ts is not a plain string`)
    return t[k] as string
  }
  const geography = (t.geography ?? {}) as Record<string, unknown>
  const overview = (geography.overview ?? {}) as Record<string, unknown>
  let center: LngLat = [...DEFAULT_OVERVIEW.center]
  if (isLngLat(overview.center)) center = overview.center
  else warnings.push('The trip overview centre is not a plain [lng, lat]; reset to the default')
  const zoom = isNum(overview.zoom) ? overview.zoom : DEFAULT_OVERVIEW.zoom

  const known = new Set(['id', 'name', 'headerImage', 'date', 'locationText', 'geography'])
  const extra = Object.keys(t).filter((k) => !known.has(k))
  if (extra.length)
    warnings.push(
      `${src.tripId}.ts has fields the editor does not manage and will not write back: ${extra.join(', ')}`
    )
  const geoKnown = new Set(['overview', 'detail'])
  const geoExtra = Object.keys(geography).filter((k) => !geoKnown.has(k))
  const ovKnown = new Set(['center', 'zoom', 'tracks'])
  const ovExtra = Object.keys(overview).filter((k) => !ovKnown.has(k))
  if (geoExtra.length || ovExtra.length)
    warnings.push(
      `Trip geography has fields the editor does not write back: ${[...geoExtra, ...ovExtra].join(', ')}`
    )

  // headerImage is an identifier bound by `import imgUrl from './images/x.jpg?w=600&gallery'`.
  let headerFile: string | undefined
  const h = t.headerImage as Ident | unknown
  if (isIdent(h)) {
    const re = new RegExp(`import\\s+${h.ident}\\s+from\\s+['"]([^'"]+)['"]`)
    const target = re.exec(src.ts)?.[1]
    const m = target && /\/(?:images|videos)\/([^/?]+)(?:\?|$)/.exec(target)
    if (m) headerFile = decodeURIComponent(m[1]!)
    else if (target && !/@\/assets\/images\/other\//.test(target))
      warnings.push(`Header image ${target} is not in the trip's images folder; not imported`)
  }
  return {
    meta: {
      id: src.tripId,
      name: str('name'),
      date: normaliseDate(str('date'), warnings),
      locationText: isStr(t.locationText) ? t.locationText : '',
      overview: { center, zoom }
    },
    headerFile,
    hasGeometry: geography.detail !== undefined || overview.tracks !== undefined
  }
}

// --- Entry point -------------------------------------------------------------------------------

/**
 * Turn a trip's `.ts` and `.vue` (plus geometry) back into an editor draft. Anything the editor
 * can't represent is kept as a raw block, so exporting again writes the same thing.
 */
export function fromTripFiles(src: TripSource): ImportResult {
  const warnings: string[] = []
  const trip = readTripTs(src, warnings)

  let geojson: FeatureCollection = { type: 'FeatureCollection', features: [] }
  if (src.geojson) {
    try {
      geojson = JSON.parse(src.geojson) as FeatureCollection
      if (geojson.type !== 'FeatureCollection' || !Array.isArray(geojson.features))
        throw new Error('not a FeatureCollection')
    } catch (e) {
      throw new ImportError(`geometry.geojson could not be read: ${(e as Error).message}`)
    }
    ensureFeatureIds(geojson)
  } else if (trip.hasGeometry)
    warnings.push('The trip refers to geometry.geojson but the file was not found')

  const { descriptor, errors } = parseSfc(src.vue)
  if (errors.length && !descriptor.template)
    throw new ImportError(`Could not parse the post: ${errors[0]!.message}`)
  const templateRoot = descriptor.template?.ast
  const detail = templateRoot?.children.find(
    (c): c is ElementNode => c.type === NodeTypes.ELEMENT && c.tag === 'DetailView'
  )
  if (!detail)
    throw new ImportError(
      'This post does not use <DetailView> as its root, so it is not editable here'
    )
  if (detail.props.length)
    warnings.push('DetailView has attributes, which the editor does not write back')
  const rootSiblings = templateRoot!.children.filter(
    (c) =>
      c !== detail &&
      !(c.type === NodeTypes.TEXT && !c.content.trim()) &&
      c.type !== NodeTypes.COMMENT
  )
  if (rootSiblings.length)
    warnings.push('The post has content outside <DetailView>, which is not imported')
  if (descriptor.script) warnings.push('The post has a plain <script> block, which is not imported')
  if (descriptor.styles.length)
    warnings.push('The post has <style> blocks, which the editor does not write back')

  const script = readScript(descriptor.scriptSetup?.content ?? '')
  const ctx: Ctx = {
    tripId: src.tripId,
    warnings,
    geojson,
    media: {},
    byFile: new Map(),
    available: src.availableFiles ? new Set(src.availableFiles) : undefined,
    followConsts: script.followConsts,
    usedFollowConsts: new Set(),
    missing: new Set(),
    source: src.vue
  }

  const blocks: Block[] = []
  const seenIds = new Set<string>()
  const freshId = (wanted?: string) => {
    let id = wanted && ID_PATTERN.test(wanted) && wanted.startsWith('b_') ? wanted : newBlockId()
    while (seenIds.has(id)) id = newBlockId()
    seenIds.add(id)
    return id
  }

  let pending: string | undefined
  let rawCount = 0
  for (const node of detail.children) {
    if (node.type === NodeTypes.TEXT && !node.content.trim()) continue
    if (node.type === NodeTypes.COMMENT) {
      const m = MARKER.exec(node.content)
      if (m) {
        pending = m[1]
        continue
      }
    }
    const id = freshId(pending)
    pending = undefined
    const converted = node.type === NodeTypes.ELEMENT ? convertElement(ctx, node, id) : undefined
    if (converted) {
      blocks.push(converted)
    } else {
      blocks.push(rawBlock(ctx, id, node))
      rawCount++
    }
  }

  // Follow consts that a raw block (or any leftover code) still needs stay in the script.
  const rawText = blocks.map((b) => (b.type === 'raw' ? (b as RawBlock).vue : '')).join('\n')
  const extra = [...script.extra]
  for (const [name, st] of script.followStatements)
    if (!ctx.usedFollowConsts.has(name) || new RegExp(`\\b${name}\\b`).test(rawText)) extra.push(st)
  if (extra.length) {
    const target = blocks.find((b): b is RawBlock => b.type === 'raw')
    if (target) target.script = [...(target.script ?? []), ...extra]
    else
      blocks.push({
        id: freshId(),
        type: 'raw',
        vue: '<!-- script lines imported from the blog -->',
        script: extra
      })
    warnings.push(
      'The post has extra <script setup> code; it is kept on a raw block and written back unchanged'
    )
  }
  if (rawCount)
    warnings.push(
      `${rawCount} block${rawCount === 1 ? '' : 's'} could not be edited visually and ${rawCount === 1 ? 'was' : 'were'} kept as raw Vue`
    )

  const headerId = trip.headerFile ? mediaIdFor(ctx, trip.headerFile) : undefined
  if (ctx.missing.size)
    warnings.push(
      `${ctx.missing.size} image${ctx.missing.size === 1 ? '' : 's'} named in the post ${ctx.missing.size === 1 ? 'was' : 'were'} not found in the blog and left out: ${[...ctx.missing].join(', ')}`
    )

  const post: SgPost = {
    format: 'sgpost',
    version: 1,
    engine: src.engine ?? '',
    trip: { ...trip.meta, ...(headerId && { headerImage: headerId }) },
    ...(geojson.features.length && { geometry: { file: 'geometry.geojson' } }),
    media: ctx.media,
    blocks
  }
  return { post, geojson, warnings }
}
