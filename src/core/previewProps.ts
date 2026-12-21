import type { FeatureCollection, Feature, LineString } from 'geojson'
import type {
  Block,
  EmbedBlock,
  MapCutoutBlock,
  MapFollowBlock,
  MapOrbitBlock,
  SgPost,
  TimelineItem
} from './types'
import { featureIndex } from './geometry'

export type PreviewComponent =
  'SGMapCutout' | 'SGMapOrbit' | 'SGMapFollow' | 'SpotifyEmbed' | 'BandcampEmbed'

export interface PreviewTimelineItem {
  component: 'TLPhoto' | 'TLPhotoPin' | 'TLNote' | 'TLMapWindow'
  props: Record<string, unknown>
  text?: string
}

/** Props for one timeline item, as the transpiler writes them into the .vue. */
export function timelineItemProps(
  item: TimelineItem,
  post: SgPost,
  geojson: FeatureCollection
): PreviewTimelineItem {
  switch (item.kind) {
    case 'photo':
      return {
        component: 'TLPhoto',
        props: drop({
          filename: post.media[item.media]?.file ?? '',
          span: item.span,
          aspect: item.aspect,
          caption: item.caption,
          attachment: item.attachment
        })
      }
    case 'pin':
      return {
        component: 'TLPhotoPin',
        props: drop({
          filename: post.media[item.media]?.file ?? '',
          span: item.span,
          aspect: item.aspect,
          caption: item.caption,
          coords: item.coords
        })
      }
    case 'note':
      return {
        component: 'TLNote',
        props: drop({ span: item.span, date: item.date, attachment: item.attachment }),
        text: item.text
      }
    case 'map': {
      const cut = previewPropsFor({ id: 'b_tl', type: 'mapCutout', ...item } as Block, geojson)
      const { weather: _w, ...rest } = cut?.props ?? {}
      void _w
      return { component: 'TLMapWindow', props: { ...rest, span: item.span } }
    }
  }
}

export interface PreviewMapProps {
  component: PreviewComponent
  props: Record<string, unknown>
  /** Why this block can't render yet (missing track, etc.). */
  problem?: string
}

const drop = (o: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined))

/**
 * The props the engine's map and embed components get for a block, built the same way the
 * transpiler writes them into the .vue (geometry stands in for `geom`, ids become indexes).
 */
export function previewPropsFor(
  block: Block,
  geojson: FeatureCollection
): PreviewMapProps | undefined {
  try {
    switch (block.type) {
      case 'mapCutout': {
        const b = block as MapCutoutBlock
        const reveal = b.reveal
        return {
          component: 'SGMapCutout',
          props: drop({
            fitBoundsGeometry: b.fit ? geojson : undefined,
            fitOnlyToIndexes:
              b.fit && b.fit !== 'all'
                ? b.fit.features.map((id) => featureIndex(geojson, id))
                : undefined,
            reveal:
              reveal === undefined || typeof reveal === 'number' || Array.isArray(reveal)
                ? reveal
                : reveal.onlyCurrent === undefined
                  ? reveal.order
                  : { index: reveal.order, onlyCurrent: reveal.onlyCurrent },
            center: b.camera?.center,
            zoom: b.camera?.zoom,
            pitch: b.camera?.pitch,
            bearing: b.camera?.bearing,
            satellite: b.satellite,
            weather: b.weather
          })
        }
      }
      case 'mapOrbit': {
        const b = block as MapOrbitBlock
        let center = b.center
        if (b.point) {
          const f = geojson.features[featureIndex(geojson, b.point)]
          if (f?.geometry?.type !== 'Point')
            return {
              component: 'SGMapOrbit',
              props: {},
              problem: 'The chosen point is no longer a point'
            }
          center = [f.geometry.coordinates[0]!, f.geometry.coordinates[1]!]
        }
        if (!center) return { component: 'SGMapOrbit', props: {}, problem: 'Choose a centre' }
        return {
          component: 'SGMapOrbit',
          props: drop({
            center,
            zoom: b.zoom,
            pitch: b.pitch,
            hideMarker: b.hideMarker,
            satellite: b.satellite,
            vanishingOffset: b.vanishingOffset,
            weather: b.weather
          })
        }
      }
      case 'mapFollow': {
        const b = block as MapFollowBlock
        const f = geojson.features.find((x) => x.id === b.feature) as
          Feature<LineString> | undefined
        if (!f || f.geometry?.type !== 'LineString')
          return { component: 'SGMapFollow', props: {}, problem: 'Choose a track to follow' }
        const { id: _id, type: _type, feature: _feature, ...rest } = b
        void _id
        void _type
        void _feature
        return { component: 'SGMapFollow', props: drop({ geometry: f, ...rest }) }
      }
      case 'embed': {
        const b = block as EmbedBlock
        if (b.provider === 'bandcamp') return { component: 'BandcampEmbed', props: {} }
        return b.url
          ? { component: 'SpotifyEmbed', props: drop({ url: b.url, small: b.small }) }
          : { component: 'SpotifyEmbed', props: {}, problem: 'Paste a Spotify link' }
      }
    }
  } catch (e) {
    return { component: 'SGMapCutout', props: {}, problem: (e as Error).message }
  }
  return undefined
}
