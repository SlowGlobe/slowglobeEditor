/** A bare identifier found where a literal was expected, e.g. `imgUrl` in `headerImage: imgUrl`. */
export interface Ident {
  ident: string
}
export const isIdent = (v: unknown): v is Ident =>
  typeof v === 'object' &&
  v !== null &&
  !Array.isArray(v) &&
  'ident' in v &&
  Object.keys(v).length === 1

export class LiteralError extends Error {}

/**
 * Parse a JS literal (numbers, strings, booleans, null, arrays, objects) without evaluating anything.
 * Anything else throws, so a caller can fall back to keeping the source as it is.
 * With `identifiers`, bare names are returned as `{ ident }` instead of throwing.
 */
export function parseLiteral(source: string, options: { identifiers?: boolean } = {}): unknown {
  let i = 0
  const s = source

  const fail = (msg: string): never => {
    throw new LiteralError(`${msg} at ${i} in ${JSON.stringify(s.slice(0, 60))}`)
  }
  const ws = () => {
    for (;;) {
      while (i < s.length && /\s/.test(s[i]!)) i++
      if (s.startsWith('//', i)) while (i < s.length && s[i] !== '\n') i++
      else if (s.startsWith('/*', i)) {
        const end = s.indexOf('*/', i + 2)
        if (end < 0) fail('Unterminated comment')
        i = end + 2
      } else return
    }
  }

  function string(): string {
    const quote = s[i++]!
    let out = ''
    while (i < s.length && s[i] !== quote) {
      const c = s[i++]!
      if (quote === '`' && c === '$' && s[i] === '{') fail('Template interpolation')
      if (c !== '\\') {
        out += c
        continue
      }
      const e = s[i++]
      switch (e) {
        case 'n':
          out += '\n'
          break
        case 't':
          out += '\t'
          break
        case 'r':
          out += '\r'
          break
        case 'u': {
          const hex = s.slice(i, i + 4)
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) fail('Bad \\u escape')
          out += String.fromCharCode(parseInt(hex, 16))
          i += 4
          break
        }
        case '\n':
          break
        default:
          out += e ?? ''
      }
    }
    if (s[i] !== quote) fail('Unterminated string')
    i++
    return out
  }

  function value(): unknown {
    ws()
    const c = s[i]
    if (c === undefined) return fail('Unexpected end')
    if (c === "'" || c === '"' || c === '`') return string()
    if (c === '[') {
      i++
      const out: unknown[] = []
      for (;;) {
        ws()
        if (s[i] === ']') {
          i++
          return out
        }
        out.push(value())
        ws()
        if (s[i] === ',') i++
        else if (s[i] !== ']') fail('Expected , or ]')
      }
    }
    if (c === '{') {
      i++
      const out: Record<string, unknown> = {}
      for (;;) {
        ws()
        if (s[i] === '}') {
          i++
          return out
        }
        let key: string
        if (s[i] === "'" || s[i] === '"') key = string()
        else {
          const m = /^[A-Za-z_$][\w$]*|^\d+/.exec(s.slice(i))
          if (!m) return fail('Bad object key')
          key = m[0]
          i += key.length
        }
        ws()
        if (s[i] === ':') {
          i++
          out[key] = value()
        } else if (options.identifiers && (s[i] === ',' || s[i] === '}')) {
          out[key] = { ident: key } satisfies Ident // shorthand { imgUrl }
        } else fail('Expected :')
        ws()
        if (s[i] === ',') i++
        else if (s[i] !== '}') fail('Expected , or }')
      }
    }
    const num = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/.exec(s.slice(i))
    if (num) {
      i += num[0].length
      return Number(num[0])
    }
    const word = /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*/.exec(s.slice(i))
    if (word) {
      const w = word[0]
      i += w.length
      if (w === 'true') return true
      if (w === 'false') return false
      if (w === 'null') return null
      if (options.identifiers) return { ident: w } satisfies Ident
      return fail(`Unexpected identifier ${w}`)
    }
    return fail(`Unexpected character ${c}`)
  }

  const result = value()
  ws()
  if (i < s.length) fail('Trailing characters')
  return result
}

/** Try to parse; `undefined` means "not a plain literal". A literal can never be `undefined`. */
export function tryParseLiteral(source: string, options?: { identifiers?: boolean }): unknown {
  try {
    return parseLiteral(source, options)
  } catch (e) {
    if (e instanceof LiteralError) return undefined
    throw e
  }
}

/** The text of the first balanced `{ ... }` at or after `from`, string- and comment-aware. */
export function balancedObject(
  source: string,
  from: number
): { text: string; end: number } | undefined {
  const start = source.indexOf('{', from)
  if (start < 0) return undefined
  let depth = 0
  for (let i = start; i < source.length; i++) {
    const c = source[i]!
    if (c === "'" || c === '"' || c === '`') {
      for (i++; i < source.length && source[i] !== c; i++) if (source[i] === '\\') i++
    } else if (source.startsWith('//', i)) {
      while (i < source.length && source[i] !== '\n') i++
    } else if (source.startsWith('/*', i)) {
      i = source.indexOf('*/', i + 2)
      if (i < 0) return undefined
      i++
    } else if (c === '{') depth++
    else if (c === '}' && --depth === 0) return { text: source.slice(start, i + 1), end: i + 1 }
  }
  return undefined
}
