const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789'

function randomSuffix(length: number): string {
  const bytes = new Uint8Array(length)
  crypto.getRandomValues(bytes)
  let out = ''
  for (const b of bytes) out += ALPHABET[b % ALPHABET.length]
  return out
}

export const newBlockId = () => `b_${randomSuffix(6)}`
export const newMediaId = () => `m_${randomSuffix(6)}`
export const newFeatureId = () => `f_${randomSuffix(6)}`

export const ID_PATTERN = /^[bmf]_[A-Za-z0-9_]{3,40}$/
