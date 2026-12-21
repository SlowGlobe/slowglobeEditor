import type { Feature, FeatureCollection } from 'geojson'
import { newFeatureId } from './ids'
import type { FeatureId } from './types'

/** Editor-only metadata kept in `properties.sg`; the engine ignores it. */
export interface SgFeatureMeta {
  source?: string
  imported?: string
  label?: string
}

export function getFeatureId(f: Feature): FeatureId | undefined {
  return typeof f.id === 'string' ? f.id : undefined
}

export function getFeatureLabel(f: Feature): string | undefined {
  const sg = f.properties?.sg as SgFeatureMeta | undefined
  return sg?.label ?? (typeof f.properties?.name === 'string' ? f.properties.name : undefined)
}

/** Give every feature a stable top-level id (valid GeoJSON, ignored by the engine). Mutates and returns. */
export function ensureFeatureIds<T extends FeatureCollection>(fc: T): T {
  const seen = new Set<string>()
  for (const f of fc.features) {
    let id = getFeatureId(f)
    if (!id || seen.has(id)) {
      do id = newFeatureId()
      while (seen.has(id))
      f.id = id
    }
    seen.add(id!)
  }
  return fc
}

/** Feature ids become array positions only at export time. Throws if the id is missing. */
export function featureIndex(fc: FeatureCollection, id: FeatureId): number {
  const i = fc.features.findIndex((f) => f.id === id)
  if (i < 0) throw new Error(`Feature ${id} is not in the trip's geometry`)
  return i
}
