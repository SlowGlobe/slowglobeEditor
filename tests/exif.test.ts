import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readPhotoMeta } from '../src/core/media'
import { root } from './helpers'

const img = (name: string) => readFileSync(resolve(root, 'trips/demoTrip/images', name))

describe('readPhotoMeta', () => {
  it('reads capture time from a real photo', async () => {
    const meta = await readPhotoMeta(img('20240906_104119.jpg'))
    expect(meta.takenAt).toBe('2024-09-06T10:41:19')
  })
  it('does not throw on data without EXIF', async () => {
    expect(await readPhotoMeta(new Uint8Array([1, 2, 3]))).toEqual({})
  })
})
