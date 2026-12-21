import type { Feature, FeatureCollection, Position } from 'geojson'

export interface SvgLayer {
  id: string
  kind: 'line' | 'point' | 'other'
  /** SVG path data for lines, or [x, y] for points. */
  d?: string
  at?: [number, number]
}

function coordsOf(f: Feature): Position[] {
  const g = f.geometry
  if (!g) return []
  switch (g.type) {
    case 'Point':
      return [g.coordinates]
    case 'LineString':
    case 'MultiPoint':
      return g.coordinates
    case 'Polygon':
    case 'MultiLineString':
      return g.coordinates.flat()
    case 'MultiPolygon':
      return g.coordinates.flat(2)
    default:
      return []
  }
}

/** Flat equirectangular projection fitted to a width x height box. Enough to see the shape of a trip. */
export function projectToSvg(fc: FeatureCollection, width: number, height: number, pad = 12) {
  const all = fc.features.flatMap(coordsOf)
  if (!all.length) return { layers: [] as SvgLayer[], scale: 1 }
  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity
  for (const [x, y] of all) {
    minX = Math.min(minX, x!)
    maxX = Math.max(maxX, x!)
    minY = Math.min(minY, y!)
    maxY = Math.max(maxY, y!)
  }
  const k = Math.cos((((minY + maxY) / 2) * Math.PI) / 180)
  const w = Math.max((maxX - minX) * k, 1e-6)
  const h = Math.max(maxY - minY, 1e-6)
  const scale = Math.min((width - 2 * pad) / w, (height - 2 * pad) / h)
  const ox = (width - w * scale) / 2
  const oy = (height - h * scale) / 2
  const px = (c: Position): [number, number] => [
    +(ox + (c[0]! - minX) * k * scale).toFixed(1),
    +(height - oy - (c[1]! - minY) * scale).toFixed(1)
  ]

  const layers: SvgLayer[] = fc.features.map((f) => {
    const id = String(f.id ?? '')
    if (f.geometry?.type === 'Point') return { id, kind: 'point', at: px(f.geometry.coordinates) }
    if (f.geometry?.type === 'LineString') {
      return {
        id,
        kind: 'line',
        d: f.geometry.coordinates.map((c, i) => `${i ? 'L' : 'M'}${px(c).join(' ')}`).join('')
      }
    }
    const c = coordsOf(f)
    return c.length
      ? { id, kind: 'other', d: c.map((p, i) => `${i ? 'L' : 'M'}${px(p).join(' ')}`).join('') }
      : { id, kind: 'other' }
  })
  return { layers, scale }
}
