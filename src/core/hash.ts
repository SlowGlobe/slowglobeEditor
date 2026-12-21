/** 32-bit FNV-1a over the whitespace-collapsed text, as 6 hex digits. Stable across Prettier reflow. */
export function shortHash(text: string): string {
  const normalised = text
    .replace(/\s+/g, ' ')
    .replace(/\s*([<>])\s*/g, '$1')
    .trim()
  let h = 0x811c9dc5
  for (let i = 0; i < normalised.length; i++) {
    h ^= normalised.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16).padStart(8, '0').slice(0, 6)
}

/** 32-bit FNV-1a over the exact text (line endings normalised), for "has this file changed?" checks. */
export function contentHash(text: string): string {
  const s = text.replace(/\r\n/g, '\n')
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return `${(h >>> 0).toString(16).padStart(8, '0')}-${s.length.toString(16)}`
}
