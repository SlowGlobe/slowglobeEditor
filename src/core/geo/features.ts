import type { Feature, FeatureCollection, Geometry, Point, Position } from 'geojson'
import { bbox as turfBbox } from '@turf/turf'
import { newFeatureId } from '../ids'
import { ensureFeatureIds } from '../geometry'
import type { LngLat } from '../types'
import { sgMeta, type TrackType } from './lines'

export interface FeatureProps {
  type?: TrackType | null
  order?: number | null
  overview?: boolean | null
  label?: string | null
  name?: string | null
  icon?: string | null
}

const find = (fc: FeatureCollection, id: string) => {
  const f = fc.features.find((x) => x.id === id)
  if (!f) throw new Error(`Feature ${id} not found`)
  return f
}

/** Set engine properties where the engine reads them; `null` removes one. `label` is editor-only. */
export function setFeatureProps(fc: FeatureCollection, id: string, props: FeatureProps) {
  const f = find(fc, id)
  const p = (f.properties ??= {})
  for (const key of ['type', 'order', 'overview', 'name', 'icon'] as const) {
    if (!(key in props)) continue
    if (props[key] === null || props[key] === undefined) delete p[key]
    else p[key] = props[key]
  }
  if ('label' in props) {
    if (props.label) sgMeta(f).label = props.label
    else delete sgMeta(f).label
  }
}

export function removeFeature(fc: FeatureCollection, id: string) {
  find(fc, id)
  fc.features = fc.features.filter((f) => f.id !== id)
}

/** Order in this list is the order in geometry.geojson. */
export function moveFeature(fc: FeatureCollection, id: string, toIndex: number) {
  const f = find(fc, id)
  fc.features.splice(fc.features.indexOf(f), 1)
  fc.features.splice(Math.max(0, Math.min(toIndex, fc.features.length)), 0, f)
}

export function addPoint(
  fc: FeatureCollection,
  at: LngLat,
  name: string,
  icon?: string,
  source = 'added in editor'
): Feature<Point> {
  const f: Feature<Point> = {
    type: 'Feature',
    id: newFeatureId(),
    properties: { name, ...(icon && { icon }), sg: { source, label: name } },
    geometry: { type: 'Point', coordinates: at }
  }
  fc.features.push(f)
  return f
}

export function addFeatures(fc: FeatureCollection, features: Feature[]) {
  fc.features.push(...features)
  ensureFeatureIds(fc)
}

export function boundsOf(
  fc: FeatureCollection,
  ids?: string[]
): [number, number, number, number] | undefined {
  const picked = ids ? fc.features.filter((f) => ids.includes(f.id as string)) : fc.features
  if (!picked.length) return undefined
  return turfBbox({ type: 'FeatureCollection', features: picked }) as [
    number,
    number,
    number,
    number
  ]
}

/**
 * The engine's reveal option needs `order` on every feature if it's used anywhere. Returns a
 * warning for each feature that has none while others do.
 */
export function revealWarnings(fc: FeatureCollection): string[] {
  const hasOrder = fc.features.some((f) => typeof f.properties?.order === 'number')
  if (!hasOrder) return []
  return fc.features
    .filter((f) => typeof f.properties?.order !== 'number')
    .map(
      (f) =>
        `Feature ${f.id ?? '?'} has no "order" but others do; the reveal option needs it on all`
    )
}

export const geometryOf = (f: Feature): Geometry | null => f.geometry

export type { Position }

export const DEFAULT_OVERVIEW = { center: [0, 20] as LngLat, zoom: 3 }

/** Centre of everything and a zoom that roughly fits it, as a starting point for the trip's overview. */
export function suggestOverview(
  fc: FeatureCollection
): { center: LngLat; zoom: number } | undefined {
  const b = boundsOf(fc)
  if (!b) return undefined
  const center: LngLat = [+((b[0] + b[2]) / 2).toFixed(5), +((b[1] + b[3]) / 2).toFixed(5)]
  const span = Math.max(b[2] - b[0], (b[3] - b[1]) * 2, 0.0005)
  const zoom = Math.max(1, Math.min(12, Math.floor(Math.log2(360 / span) - 0.5)))
  return { center, zoom }
}

export const isDefaultOverview = (o: { center: LngLat; zoom: number }) =>
  o.center[0] === DEFAULT_OVERVIEW.center[0] &&
  o.center[1] === DEFAULT_OVERVIEW.center[1] &&
  o.zoom === DEFAULT_OVERVIEW.zoom
