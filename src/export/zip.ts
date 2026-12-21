import { zipSync } from 'fflate'
import type { OutputFile, TripFiles } from '../core/types'

const encoder = new TextEncoder()

async function toBytes(file: OutputFile): Promise<Uint8Array> {
  if (typeof file === 'string') return encoder.encode(file)
  if (file instanceof Uint8Array) return file
  return new Uint8Array(await file.arrayBuffer())
}

/**
 * Zip the generated files, keeping their `trips/...` paths so the archive unpacks straight onto
 * a blog checkout. Photos are stored, not deflated: JPEGs don't shrink and it keeps big exports fast.
 */
export async function zipTripFiles(files: TripFiles): Promise<Uint8Array> {
  const entries: Record<string, [Uint8Array, { level: 0 | 6 }]> = {}
  for (const [path, file] of files) {
    const incompressible = /\.(jpe?g|png|gif|webp|avif|heic|m4v|mp4)$/i.test(path)
    entries[path] = [await toBytes(file), { level: incompressible ? 0 : 6 }]
  }
  return zipSync(entries)
}
