const THUMB_HEIGHT = 400

/** Natural size of an image blob, or undefined if the browser can't decode it (e.g. HEIC outside Safari). */
export async function imageSize(
  blob: Blob
): Promise<{ width: number; height: number } | undefined> {
  try {
    const bmp = await createImageBitmap(blob)
    const size = { width: bmp.width, height: bmp.height }
    bmp.close()
    return size
  } catch {
    return undefined
  }
}

/** 400px-high JPEG for the editor's own UI. Falls back to the original when it can't be decoded. */
export async function makeThumbnail(blob: Blob): Promise<Blob> {
  if (!blob.type.startsWith('image/')) return blob
  try {
    const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' })
    const scale = Math.min(1, THUMB_HEIGHT / bmp.height)
    const canvas = new OffscreenCanvas(
      Math.round(bmp.width * scale),
      Math.round(bmp.height * scale)
    )
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height)
    bmp.close()
    return await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.8 })
  } catch {
    return blob
  }
}
