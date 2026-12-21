import { gpx as gpxToGeo, kml as kmlToGeo } from '@tmcw/togeojson'
import type { Feature, FeatureCollection, Geometry, LineString, Position } from 'geojson'
import { localizeFeatureCollectionTimes } from '@/functions/timezoneHelpers'
import { ensureFeatureIds } from '../geometry'
import { lineTimes, setLineTimes, sgMeta, type TrackType } from './lines'

const KEEP = new Set([
  'name',
  'type',
  'order',
  'overview',
  'icon',
  'time',
  'coordinateProperties',
  'sg'
])

export class GeoImportError extends Error {}

function toCollection(json: unknown): FeatureCollection {
  const j = json as { type?: string; features?: Feature[]; geometry?: unknown }
  if (j?.type === 'FeatureCollection' && Array.isArray(j.features)) return j as FeatureCollection
  if (j?.type === 'Feature') return { type: 'FeatureCollection', features: [j as Feature] }
  if (typeof j?.type === 'string' && 'coordinates' in (j as object))
    return {
      type: 'FeatureCollection',
      features: [{ type: 'Feature', properties: {}, geometry: j as unknown as Geometry }]
    }
  throw new GeoImportError('Not a GeoJSON FeatureCollection, Feature or geometry')
}

function parseXml(text: string): Document {
  const doc = new DOMParser().parseFromString(text, 'text/xml')
  if (doc.querySelector('parsererror')) throw new GeoImportError('Could not read the XML file')
  return doc
}

/** Merge a MultiLineString (GPX tracks with several segments) into one LineString, keeping times. */
function flattenMulti(f: Feature): Feature {
  if (f.geometry?.type !== 'MultiLineString') return f
  const lines = f.geometry.coordinates as Position[][]
  const times = (f.properties?.coordinateProperties as { times?: unknown } | undefined)?.times
  const flatTimes =
    Array.isArray(times) && Array.isArray(times[0]) ? (times as string[][]).flat() : undefined
  const out: Feature<LineString> = {
    ...f,
    geometry: { type: 'LineString', coordinates: lines.flat() }
  } as Feature<LineString>
  if (flatTimes && flatTimes.length === out.geometry.coordinates.length)
    setLineTimes(out, flatTimes)
  else setLineTimes(out, undefined)
  return out
}

function tidyProperties(f: Feature) {
  const props = f.properties ?? {}
  f.properties = Object.fromEntries(Object.entries(props).filter(([k]) => KEEP.has(k)))
}

/** Rough mode of travel from average speed, when the track has times. Only a starting suggestion. */
export function guessTrackType(f: Feature): TrackType | undefined {
  const times = lineTimes(f)
  if (!times || f.geometry?.type !== 'LineString' || times.length < 2) return undefined
  const coords = f.geometry.coordinates
  const hours = (Date.parse(times.at(-1)!) - Date.parse(times[0]!)) / 3_600_000
  if (!(hours > 0)) return undefined
  let km = 0
  for (let i = 1; i < coords.length; i++) {
    const [x1, y1] = coords[i - 1]!
    const [x2, y2] = coords[i]!
    const dx = (x2! - x1!) * Math.cos(((y1! + y2!) / 2) * (Math.PI / 180))
    km += Math.hypot(dx, y2! - y1!) * 111.32
  }
  const kmh = km / hours
  return kmh > 300 ? 'flight' : kmh < 8 ? 'walk' : 'drive'
}

/**
 * Read a GPX, KML or GeoJSON file into editor features: ids and `properties.sg` added, UTC times
 * converted to the engine's floating local time, multi-segment tracks joined. Needs a DOM for XML.
 */
export function parseGeoFile(fileName: string, text: string, now = new Date()): Feature[] {
  const ext = fileName.toLowerCase().split('.').pop()
  let fc: FeatureCollection
  if (ext === 'gpx') fc = gpxToGeo(parseXml(text)) as FeatureCollection
  else if (ext === 'kml') fc = kmlToGeo(parseXml(text)) as FeatureCollection
  else {
    try {
      fc = toCollection(JSON.parse(text))
    } catch (e) {
      throw e instanceof GeoImportError
        ? e
        : new GeoImportError('Could not read this file as GeoJSON')
    }
  }

  const features = fc.features
    .filter((f) => f.geometry && f.geometry.type !== 'GeometryCollection')
    .map(flattenMulti)
  const out: FeatureCollection = { type: 'FeatureCollection', features }
  localizeFeatureCollectionTimes(out)

  const base = fileName.replace(/\.[^.]+$/, '')
  for (const f of out.features) {
    const name = typeof f.properties?.name === 'string' ? f.properties.name : undefined
    tidyProperties(f)
    // Features from our own export already carry ids and sg metadata; keep what's there.
    const meta = sgMeta(f)
    meta.source ??= fileName
    meta.imported ??= now.toISOString().slice(0, 10)
    meta.label ??= name ?? base
    if (f.properties && f.properties.type === undefined) {
      const guess = guessTrackType(f)
      if (guess) f.properties.type = guess
    }
  }
  return ensureFeatureIds(out).features
}
