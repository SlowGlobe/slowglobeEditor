/* eslint-disable @typescript-eslint/no-explicit-any -- mutating arbitrary draft shapes on purpose */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import Ajv2020 from 'ajv/dist/2020'
import { describe, expect, it } from 'vitest'
import { loadFixture, root } from './helpers'

const schema = JSON.parse(readFileSync(resolve(root, 'schema/sgpost.v1.schema.json'), 'utf8'))
const validate = new Ajv2020({ strict: false }).compile(schema)

describe('sgpost v1 schema', () => {
  it('accepts the demo draft', () => {
    const { post } = loadFixture()
    expect(validate(post), JSON.stringify(validate.errors)).toBe(true)
  })

  it('accepts unknown block types and unknown properties', () => {
    const { post } = loadFixture()
    post.blocks.push({ id: 'b_futr01', type: 'hologram', anything: [1] })
    ;(post as unknown as Record<string, unknown>).extra = true
    expect(validate(post), JSON.stringify(validate.errors)).toBe(true)
  })

  it.each([
    ['wrong version', (p: any) => (p.version = 2)],
    ['text block without html', (p: any) => p.blocks.push({ id: 'b_bad001', type: 'text' })],
    ['bad block id', (p: any) => p.blocks.push({ id: 'x1', type: 'dayBreak' })],
    [
      'gallery with a file name',
      (p: any) => p.blocks.push({ id: 'b_bad002', type: 'gallery', items: ['a.jpg'] })
    ],
    ['follow without a feature', (p: any) => p.blocks.push({ id: 'b_bad003', type: 'mapFollow' })],
    ['orbit without a position', (p: any) => p.blocks.push({ id: 'b_bad004', type: 'mapOrbit' })],
    ['media path separators', (p: any) => (p.media.m_bad001 = { file: 'a/b.jpg', kind: 'image' })]
  ])('rejects %s', (_name, mutate) => {
    const { post } = loadFixture()
    mutate(post)
    expect(validate(post)).toBe(false)
  })
})
