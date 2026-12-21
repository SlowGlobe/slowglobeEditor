import type { FeatureCollection } from 'geojson'

/** [longitude, latitude], the same order the engine and GeoJSON use. */
export type LngLat = [number, number]

/** Stable random ids: `b_` blocks, `m_` media, `f_` features. */
export type BlockId = string
export type MediaId = string
export type FeatureId = string

export interface SgPost {
  format: 'sgpost'
  version: 1
  /** Engine commit the draft was written against. */
  engine: string
  trip: TripMeta
  geometry?: { file: string }
  /**
   * Hashes of each blog file as the editor last knew it (read at import, or written at export), newest
   * last. A blog file matching none of them was edited elsewhere.
   */
  sync?: { files: Record<string, string[]> }
  media: Record<MediaId, MediaItem>
  blocks: Block[]
}

export interface TripMeta {
  /** Folder name and url segment, also the exported `Trip` const name. */
  id: string
  name: string
  /** ISO date, YYYY-MM-DD. */
  date: string
  locationText: string
  headerImage?: MediaId
  overview: { center: LngLat; zoom: number }
}

export interface MediaItem {
  /** Bare file name as it will appear in `images/` or `videos/`. */
  file: string
  kind: 'image' | 'video'
  takenAt?: string
  coords?: LngLat
  coordsSource?: 'exif' | 'track' | 'manual'
  caption?: string
  /** Pixel size of the original, read at import; the preview needs it for layout. */
  width?: number
  height?: number
}

export type Satellite = boolean | 'contours'
export type Weather = string | Record<string, unknown>
export type Reveal = number | [number, number] | { order: number; onlyCurrent?: boolean }

export interface BlockBase {
  id: BlockId
  type: string
}

export interface HeaderBlock extends BlockBase {
  type: 'header'
}
export interface TextBlock extends BlockBase {
  type: 'text'
  html: string
}
export type GalleryItem = MediaId | { media: MediaId; caption?: string; coords?: LngLat }
export interface GalleryBlock extends BlockBase {
  type: 'gallery' | 'photo'
  items: GalleryItem[]
  addPhotosToMap?: boolean
  smallThumbnails?: boolean
}
export interface DayBreakBlock extends BlockBase {
  type: 'dayBreak'
}
export interface MapCutoutBlock extends BlockBase {
  type: 'mapCutout'
  fit?: 'all' | { features: FeatureId[] }
  reveal?: Reveal
  camera?: { center?: LngLat; zoom?: number; pitch?: number; bearing?: number }
  satellite?: Satellite
  weather?: Weather
}
export interface MapOrbitBlock extends BlockBase {
  type: 'mapOrbit'
  /** Either a fixed centre or the id of a point feature. */
  center?: LngLat
  point?: FeatureId
  zoom?: number
  pitch?: number
  satellite?: Satellite
  hideMarker?: boolean
  vanishingOffset?: number
  weather?: Weather
}
export interface MapFollowBlock extends BlockBase {
  type: 'mapFollow'
  feature: FeatureId
  follow?: boolean
  overview?: boolean
  overviewPitch?: number
  followZoom?: number
  followPitch?: number
  lockBearing?: number
  useTime?: boolean
  showTime?: boolean
  showDistance?: boolean
  satellite?: Satellite
  noPreScroll?: boolean
  weather?: Weather
  dynamicLighting?: boolean
}
export interface EmbedBlock extends BlockBase {
  type: 'embed'
  provider: 'spotify' | 'bandcamp'
  url: string
  small?: boolean
}
export type TimelineAspect = 'landscape' | 'portrait' | 'square' | 'pano'
export type TimelineAttachment = 'pinned' | 'taped' | ''
export const TIMELINE_ASPECTS: TimelineAspect[] = ['landscape', 'portrait', 'square', 'pano']
export const TIMELINE_ATTACHMENTS: TimelineAttachment[] = ['', 'taped', 'pinned']
/** One thing on the timeline's desk. `span` is how many grid columns it takes. */
export type TimelineItem =
  | {
      kind: 'photo'
      media: MediaId
      span: number
      aspect: TimelineAspect
      caption?: string
      attachment?: TimelineAttachment
    }
  | {
      kind: 'pin'
      media: MediaId
      span: number
      aspect: TimelineAspect
      caption?: string
      coords?: LngLat
    }
  | { kind: 'note'; text: string; span: number; date?: string; attachment?: string }
  | ({ kind: 'map'; span: number } & Pick<
      MapCutoutBlock,
      'fit' | 'reveal' | 'camera' | 'satellite'
    >)
export interface TimelineBlock extends BlockBase {
  type: 'timeline'
  items: TimelineItem[]
}
export interface RawBlock extends BlockBase {
  type: 'raw'
  /** Template text, written out verbatim. */
  vue: string
  /** Component names that need importing (looked up in the component registry). */
  imports?: string[]
  /** Extra lines for the script block. */
  script?: string[]
}
/** A block type this editor version doesn't know. Kept in the draft and written back unchanged. */
export interface UnknownBlock extends BlockBase {
  [key: string]: unknown
}

export type KnownBlock =
  | HeaderBlock
  | TextBlock
  | GalleryBlock
  | DayBreakBlock
  | MapCutoutBlock
  | MapOrbitBlock
  | MapFollowBlock
  | EmbedBlock
  | TimelineBlock
  | RawBlock
export type Block = KnownBlock | UnknownBlock

export const KNOWN_BLOCK_TYPES = [
  'header',
  'text',
  'gallery',
  'photo',
  'dayBreak',
  'mapCutout',
  'mapOrbit',
  'mapFollow',
  'embed',
  'timeline',
  'raw'
] as const

export function isKnownBlock(block: Block): block is KnownBlock {
  return (KNOWN_BLOCK_TYPES as readonly string[]).includes(block.type)
}

export type Geometry = FeatureCollection

export type OutputFile = string | Uint8Array | Blob
export type TripFiles = Map<string, OutputFile>
