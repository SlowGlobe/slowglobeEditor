/**
 * Engine components the transpiler can import. Key order is the import order in generated files.
 * `props` lists what the editor maps; a later CI check compares it with the engine's defineProps.
 */
export interface ComponentInfo {
  /** Import path as written in a trip's .vue file. */
  path: string
  props?: string[]
}

export const COMPONENTS: Record<string, ComponentInfo> = {
  DetailView: { path: '@/components/DetailView.vue', props: ['reveal', 'weather'] },
  SGHeader: { path: '@/components/SGHeader.vue' },
  SGGallery: {
    path: '@/components/SGGallery.vue',
    props: ['list', 'addPhotosToMap', 'smallThumbnails']
  },
  SGPhoto: {
    path: '@/components/SGPhoto.vue',
    props: ['list', 'addPhotosToMap', 'smallThumbnails']
  },
  SGMapCutout: {
    path: '@/components/SGMapCutout.vue',
    props: [
      'fitBoundsGeometry',
      'center',
      'zoom',
      'pitch',
      'bearing',
      'fitOnlyToIndexes',
      'reveal',
      'satellite',
      'weather'
    ]
  },
  SGText: { path: '@/components/SGText.vue' },
  SGDayBreak: { path: '@/components/SGDayBreak.vue' },
  SGMapOrbit: {
    path: '@/components/SGMapOrbit.vue',
    props: ['center', 'zoom', 'pitch', 'hideMarker', 'satellite', 'vanishingOffset', 'weather']
  },
  SGMapFollow: {
    path: '@/components/SGMapFollow.vue',
    props: [
      'geometry',
      'follow',
      'overview',
      'overviewPitch',
      'useTime',
      'showTime',
      'showDistance',
      'followPitch',
      'followZoom',
      'lockBearing',
      'satellite',
      'noPreScroll',
      'weather',
      'dynamicLighting'
    ]
  },
  SpotifyEmbed: { path: '@/components/SpotifyEmbed.vue', props: ['url', 'small', 'darkMode'] },
  BandcampEmbed: { path: '@/components/BandcampEmbed.vue' },
  SGTimeline: { path: '@/components/timeline/SGTimeline.vue' },
  TLPhoto: {
    path: '@/components/timeline/TLPhoto.vue',
    props: ['filename', 'span', 'aspect', 'caption', 'attachment']
  },
  TLNote: { path: '@/components/timeline/TLNote.vue', props: ['date', 'span', 'attachment'] },
  TLMapWindow: {
    path: '@/components/timeline/TLMapWindow.vue',
    props: [
      'fitBoundsGeometry',
      'center',
      'zoom',
      'pitch',
      'bearing',
      'fitOnlyToIndexes',
      'reveal',
      'satellite',
      'span'
    ]
  },
  TLPhotoPin: {
    path: '@/components/timeline/TLPhotoPin.vue',
    props: ['filename', 'span', 'aspect', 'caption', 'coords']
  },
  // Used inside TLPhotoPin; posts don't normally place it themselves.
  TLPhotoLine: { path: '@/components/timeline/TLPhotoLine.vue', props: ['coords'] }
}

export const COMPONENT_ORDER = Object.keys(COMPONENTS)
