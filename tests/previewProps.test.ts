import { describe, expect, it } from 'vitest'
import { previewPropsFor } from '../src/core/previewProps'
import { loadFixture } from './helpers'

describe('previewPropsFor', () => {
  const { post, geojson } = loadFixture()
  const block = (id: string) => post.blocks.find((b) => b.id === id)!
  const byType = (t: string) => post.blocks.filter((b) => b.type === t)

  it('gives cutouts the geometry and feature indexes, like the exported .vue', () => {
    const cutouts = byType('mapCutout')
    expect(previewPropsFor(cutouts[0]!, geojson)).toMatchObject({
      component: 'SGMapCutout',
      props: { fitBoundsGeometry: geojson }
    })
    expect(previewPropsFor(cutouts[1]!, geojson)!.props.fitOnlyToIndexes).toEqual([1])
    expect(previewPropsFor(cutouts[2]!, geojson)!.props).toMatchObject({
      reveal: 2,
      satellite: 'contours',
      fitOnlyToIndexes: [2]
    })
  })

  it('resolves follow tracks and reports a missing one', () => {
    const follow = byType('mapFollow')[0]!
    const r = previewPropsFor(follow, geojson)!
    expect(r.component).toBe('SGMapFollow')
    expect((r.props.geometry as { id: string }).id).toBe('f_everest')
    expect(r.props.followZoom).toBe(13)
    expect(r.props).not.toHaveProperty('feature')
    expect(previewPropsFor({ ...follow, feature: 'f_gone' }, geojson)!.problem).toMatch(/track/)
  })

  it('handles orbit, embeds and non-map blocks', () => {
    expect(previewPropsFor(byType('mapOrbit')[0]!, geojson)!.props.center).toEqual([
      86.925, 27.9881
    ])
    expect(previewPropsFor(byType('embed')[0]!, geojson)).toMatchObject({
      component: 'SpotifyEmbed',
      props: { url: 'track/54h1RKrrFJDsNOfhwmqu9o', small: true }
    })
    expect(
      previewPropsFor({ id: 'b_x', type: 'embed', provider: 'spotify', url: '' } as never, geojson)!
        .problem
    ).toBeTruthy()
    expect(previewPropsFor(block(post.blocks[0]!.id), geojson)).toBeUndefined()
  })
})
