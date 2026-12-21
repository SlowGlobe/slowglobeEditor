import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parse } from '@vue/compiler-sfc'
import { NodeTypes, type TemplateChildNode, type ElementNode } from '@vue/compiler-core'
import type { FeatureCollection } from 'geojson'
import type { SgPost } from '../src/core/types'

export const root = resolve(__dirname, '..')
export const fixtureDir = resolve(__dirname, 'fixtures/demoTrip')

export function loadFixture() {
  const post = JSON.parse(readFileSync(resolve(fixtureDir, 'post.sgpost.json'), 'utf8')) as SgPost
  const geojson = JSON.parse(
    readFileSync(resolve(fixtureDir, 'geometry.geojson'), 'utf8')
  ) as FeatureCollection
  return { post, geojson }
}

const squash = (s: string) => s.replace(/\s+/g, ' ')

function serialise(node: TemplateChildNode): string {
  switch (node.type) {
    case NodeTypes.TEXT:
      return squash(node.content)
    case NodeTypes.INTERPOLATION:
      return `{{${squash((node.content as { content: string }).content).trim()}}}`
    case NodeTypes.ELEMENT: {
      const el = node as ElementNode
      const props = el.props
        .map((p) => {
          if (p.type === NodeTypes.ATTRIBUTE)
            return `${p.name}=${JSON.stringify(p.value?.content ?? true)}`
          const arg = p.arg && 'content' in p.arg ? p.arg.content : ''
          const exp = p.exp && 'content' in p.exp ? p.exp.content : ''
          // Quote style and whitespace inside expressions are formatting, not meaning.
          const norm = exp
            .replace(/\s+/g, '')
            .replace(/"/g, "'")
            .replace(/,(?=[\]}])/g, '')
          return `${p.name === 'bind' ? ':' : p.name}${arg}=${norm}`
        })
        .sort()
        .join(' ')
      return `<${el.tag} ${props}>${el.children.map(serialise).join('')}</${el.tag}>`
    }
    default:
      return ''
  }
}

/** Reduce a trip .vue to its meaning: script lines plus a canonical rendering of each DetailView child. */
export function semanticVue(source: string) {
  const { descriptor } = parse(source)
  const root = descriptor.template!.ast!
  const detail = root.children.find(
    (c): c is ElementNode => c.type === NodeTypes.ELEMENT && c.tag === 'DetailView'
  )!
  const blocks = detail.children
    .filter((c) => c.type === NodeTypes.ELEMENT)
    .map((c) =>
      serialise(c)
        .replace(/ ?(<\/?(?:p|SGText)\b[^>]*>) ?/g, '$1')
        .trim()
    )
  const script = descriptor
    .scriptSetup!.content.split('\n')
    .map((l) => l.trim().replace(/;$/, '').replace(/"/g, "'"))
    .filter(Boolean)
  return { script: script.sort(), blocks }
}
