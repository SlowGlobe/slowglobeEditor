/** Serialise a JS value as a single-line expression with single-quoted strings and bare keys. */
export function jsLiteral(value: unknown): string {
  if (value === null) return 'null'
  switch (typeof value) {
    case 'string':
      return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\r?\n/g, '\\n')}'`
    case 'number':
    case 'boolean':
      return String(value)
    case 'object': {
      if (Array.isArray(value)) return `[${value.map(jsLiteral).join(', ')}]`
      const entries = Object.entries(value as Record<string, unknown>)
        .filter(([, v]) => v !== undefined)
        .map(([k, v]) => `${/^[A-Za-z_$][\w$]*$/.test(k) ? k : jsLiteral(k)}: ${jsLiteral(v)}`)
      return entries.length ? `{ ${entries.join(', ')} }` : '{}'
    }
    default:
      throw new Error(`Cannot serialise ${typeof value}`)
  }
}

export function kebab(name: string): string {
  return name.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())
}

/** Escape a JS expression for use inside a double-quoted Vue attribute. */
export function attrValue(expr: string): string {
  return expr.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
}

/** A bound prop: `:kebab-name="expr"`. Skips undefined values. */
export function bind(name: string, value: unknown): string {
  if (value === undefined) return ''
  return ` :${kebab(name)}="${attrValue(jsLiteral(value))}"`
}

export function escapeText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\{\{/g, '&#123;&#123;')
}
