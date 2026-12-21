import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { compileScript, parse } from '@vue/compiler-sfc'
import { describe, expect, it } from 'vitest'
import { COMPONENTS } from '../src/core/registry'
import { root } from './helpers'

const engineSrc = resolve(root, 'engine/src')

/** The prop names a component declares with defineProps, read the way Vue's own compiler does. */
function engineProps(file: string): string[] {
  const { descriptor } = parse(readFileSync(file, 'utf8'), { filename: file })
  if (!descriptor.scriptSetup) return []
  const script = compileScript(descriptor, {
    id: 'drift',
    fs: { fileExists: existsSync, readFile: (f) => readFileSync(f, 'utf8') }
  })
  return Object.entries(script.bindings ?? {})
    .filter(([, kind]) => kind === 'props')
    .map(([name]) => name)
    .sort()
}

/**
 * The block forms and the transpiler only know the props listed in registry.ts. If the engine adds,
 * renames or removes one, this fails, which is the cue to update the registry, the block editor and
 * the importer together (and bump the editor's ENGINE_COMMIT).
 */
describe.skipIf(!existsSync(engineSrc))('engine props match the editor registry', () => {
  for (const [name, info] of Object.entries(COMPONENTS)) {
    it(name, () => {
      const file = resolve(engineSrc, info.path.replace(/^@\//, ''))
      expect(existsSync(file), `${info.path} should exist in the engine`).toBe(true)
      expect(engineProps(file)).toEqual([...(info.props ?? [])].sort())
    })
  }
})
