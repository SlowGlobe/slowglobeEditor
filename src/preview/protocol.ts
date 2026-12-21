import type { FeatureCollection } from 'geojson'
import type { SgPost } from '../core/types'

/** What the editor tells the preview frame. Media are same-origin blob URLs, keyed by file name. */
export interface PreviewMedia {
  thumb: string
  full: string
  width: number
  height: number
}
export interface PreviewState {
  type: 'sg-preview'
  post: SgPost
  geojson: FeatureCollection
  /** Changes whenever the geometry does, so map blocks reload their view. */
  geoKey: string
  media: Record<string, PreviewMedia>
  /** Block to scroll into view, if any. */
  focus?: string
}
export const PREVIEW_READY = 'sg-preview-ready'
