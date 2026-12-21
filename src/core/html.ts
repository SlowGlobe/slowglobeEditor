/**
 * Text blocks are a restricted HTML string. Everything pasted or typed is reduced to these tags
 * so it drops straight into SGText and survives hand edits.
 */
export const ALLOWED_TAGS = [
  'p',
  'em',
  'strong',
  'a',
  'br',
  'ul',
  'ol',
  'li',
  'blockquote'
] as const

const DROP_TAGS = new Set([
  'script',
  'style',
  'meta',
  'link',
  'title',
  'head',
  'template',
  'noscript'
])
const HEADINGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6'])

const escapeText = (s: string) =>
  s
    .replace(/\u00a0/g, ' ')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
const escapeAttr = (s: string) => escapeText(s).replace(/"/g, '&quot;')

function styleOf(el: Element, prop: string): string {
  const style = el.getAttribute('style') ?? ''
  const m = new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`, 'i').exec(style)
  return m ? m[1]!.trim().toLowerCase() : ''
}

function isBold(el: Element) {
  const w = styleOf(el, 'font-weight')
  return w === 'bold' || w === 'bolder' || (/^\d+$/.test(w) && Number(w) >= 600)
}
const isItalic = (el: Element) => styleOf(el, 'font-style') === 'italic'

/** Google Docs wraps links as google.com/url?q=<real>&sa=...; unwrap them. */
export function cleanHref(href: string): string | undefined {
  let h = href.trim()
  try {
    const u = new URL(h)
    if (
      /(^|\.)google\.[a-z.]+$/.test(u.hostname) &&
      u.pathname === '/url' &&
      u.searchParams.get('q')
    )
      h = u.searchParams.get('q')!
  } catch {
    // relative or odd links fall through to the scheme check
  }
  return /^(https?:|mailto:|\/|#)/i.test(h) ? h : undefined
}

function children(node: Node): string {
  return [...node.childNodes].map(walk).join('')
}

function walk(node: Node): string {
  if (node.nodeType === 3) return escapeText(node.textContent ?? '')
  if (node.nodeType !== 1) return ''
  const el = node as Element
  const tag = el.tagName.toLowerCase()
  if (DROP_TAGS.has(tag)) return ''
  const inner = () => children(el)

  switch (tag) {
    case 'strong':
      return wrap('strong', inner())
    case 'b':
      // Docs puts font-weight:normal on a <b> that wraps the whole paste.
      return styleOf(el, 'font-weight') === 'normal' ? inner() : wrap('strong', inner())
    case 'em':
    case 'i':
      return wrap('em', inner())
    case 'span': {
      let out = inner()
      if (isItalic(el)) out = wrap('em', out)
      if (isBold(el)) out = wrap('strong', out)
      return out
    }
    case 'a': {
      const href = cleanHref(el.getAttribute('href') ?? '')
      return href ? `<a href="${escapeAttr(href)}">${inner()}</a>` : inner()
    }
    case 'br':
      return '<br>'
    case 'p':
      return `<p>${inner()}</p>`
    case 'ul':
    case 'ol':
    case 'li':
    case 'blockquote':
      return `<${tag}>${inner()}</${tag}>`
    case 'div': {
      const hasBlock = [...el.children].some((c) =>
        /^(p|div|ul|ol|blockquote|h[1-6]|table)$/i.test(c.tagName)
      )
      return hasBlock ? inner() : `<p>${inner()}</p>`
    }
    default:
      if (HEADINGS.has(tag)) return `<p>${wrap('strong', inner())}</p>`
      return inner()
  }
}

function wrap(tag: 'strong' | 'em', inner: string) {
  return inner.trim() ? `<${tag}>${inner}</${tag}>` : inner
}

function tidy(html: string): string {
  let out = html
  // <strong><strong>x</strong></strong> and adjacent identical wrappers
  for (let prev = ''; prev !== out;) {
    prev = out
    out = out
      .replace(/<(strong|em)>(\s*)<\1>/g, '<$1>$2')
      .replace(/<\/(strong|em)>(\s*)<\/\1>/g, '</$1>$2')
      .replace(/<\/(strong|em)><\1>/g, '')
  }
  // empty paragraphs and list items, including ones holding only <br>
  out = out.replace(/<(p|li|blockquote)>(?:\s|<br>)*<\/\1>/g, '')
  // <li><p>x</p></li> -> <li>x</li>
  out = out.replace(/<li><p>([\s\S]*?)<\/p><\/li>/g, '<li>$1</li>')
  // stray <br> between blocks, and whitespace between block tags (but never between inline tags)
  out = out
    .replace(/(<\/(?:p|ul|ol|blockquote)>)(?:\s|<br>)+(?=<)/g, '$1')
    .replace(/(<(?:p|ul|ol|blockquote)>)(?:<br>)+/g, '$1')
  out = out.replace(/(<\/?(?:p|ul|ol|li|blockquote)>)\s+(?=<\/?(?:p|ul|ol|li|blockquote)>)/g, '$1')
  return out.trim()
}

/** Wrap loose inline runs at the top level in <p>. Needs a DOM, so it works on the parsed body. */
function wrapInline(body: HTMLElement): string {
  let out = ''
  let run = ''
  const flush = () => {
    if (run.trim()) out += `<p>${run.trim()}</p>`
    run = ''
  }
  for (const n of [...body.childNodes]) {
    const html = walk(n)
    // Decide by what came out, so a <b> wrapper around paragraphs (Google Docs) counts as block content.
    const isBlock = /^\s*<(p|ul|ol|blockquote)\b/.test(html)
    if (isBlock) {
      flush()
      out += html
    } else run += html
  }
  flush()
  return out
}

/** One top-level block per line keeps git diffs and hand edits readable. */
function pretty(html: string): string {
  return topLevel(html).join('\n')
}

/** Reduce arbitrary HTML (Google Docs, web pages, other editors) to the allowed tags. */
export function sanitizeHtml(html: string): string {
  const body = new DOMParser().parseFromString(html, 'text/html').body
  return pretty(tidy(wrapInline(body)))
}

export const cleanPastedHtml = sanitizeHtml

function topLevel(html: string): string[] {
  const body = new DOMParser().parseFromString(html, 'text/html').body
  return [...body.childNodes]
    .map((n) =>
      n.nodeType === 1
        ? (n as Element).outerHTML
        : escapeText(n.textContent ?? '').trim() &&
          `<p>${escapeText(n.textContent ?? '').trim()}</p>`
    )
    .filter(Boolean) as string[]
}

/** Split between top-level blocks: items [0, index) go before, the rest after. */
export function splitHtmlAtBlock(html: string, index: number): [string, string] {
  const parts = topLevel(html)
  return [parts.slice(0, index).join('\n'), parts.slice(index).join('\n')]
}

export function mergeHtml(a: string, b: string): string {
  return topLevel(a).concat(topLevel(b)).join('\n')
}

export function isEmptyHtml(html: string): boolean {
  return topLevel(html).length === 0
}

export function plainText(html: string): string {
  return new DOMParser().parseFromString(html, 'text/html').body.textContent ?? ''
}
