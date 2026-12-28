import { db, ok, Page } from './lib'
import { Capacitor } from '@capacitor/core'
import { Directory, Filesystem } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'
export type Opts = { size: 'original' | 'a4' | 'letter'; landscape: boolean; numbers: boolean; cover: boolean; compress: boolean; title: string }
export const defaults: Opts = { size: 'a4', landscape: false, numbers: false, cover: false, compress: false, title: 'My certificates' }
const sizes = { a4: [595.28, 841.89], letter: [612, 792] }
export const safeName = (s: string) => s.replace(/[^\p{L}\p{N} _.-]/gu, '').trim().replace(/\s+/g, '_') || 'certificate'
const extensionFor = (type: string, path: string) => ({ 'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' } as Record<string, string>)[type] ?? path.split('?')[0].match(/\.([a-z0-9]{1,8})$/i)?.[1]?.toLowerCase()
const safeFileName = (name: string) => {
  const match = name.match(/^(.*?)(\.[a-z0-9]{1,8})$/i)
  return `${safeName(match ? match[1] : name)}${match ? match[2].toLowerCase() : ''}`
}
export async function fetchFile(path: string, name: string) {
  const blob = ok(await db.storage.from('certificates').download(path))!
  const extension = extensionFor(blob.type, path)
  if (!extension) throw new Error(`The stored file type for ${name} is not supported for download.`)
  const mime = blob.type || ({ pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' } as Record<string, string>)[extension] || 'application/octet-stream'
  return new File([blob], `${safeName(name)}.${extension}`, { type: mime })
}
function fileAsBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the file for Android.'))
    reader.onload = () => {
      const result = String(reader.result ?? '')
      const comma = result.indexOf(',')
      if (comma < 0) reject(new Error('Could not encode the file for Android.'))
      else resolve(result.slice(comma + 1))
    }
    reader.readAsDataURL(file)
  })
}
async function writeNativeFile(file: File, directory: Directory, name = safeFileName(file.name)) {
  const result = await Filesystem.writeFile({ path: name, data: await fileAsBase64(file), directory, recursive: true })
  return result.uri
}
export async function save(file: File) {
  const name = safeFileName(file.name)
  if (Capacitor.isNativePlatform()) {
    try {
      const permission = await Filesystem.checkPermissions()
      if (permission.publicStorage !== 'granted') {
        const requested = await Filesystem.requestPermissions()
        if (requested.publicStorage !== 'granted') throw new Error('Storage permission was not granted.')
      }
      await writeNativeFile(file, Directory.Documents, name)
      return `Saved ${name} to the Documents folder.`
    } catch (error) {
      throw new Error(`Could not save ${name} to Documents: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  const url = URL.createObjectURL(file), a = document.createElement('a')
  a.href = url; a.download = name; a.rel = 'noopener'; a.style.display = 'none'
  document.body.append(a)
  try { a.click() } catch (error) { URL.revokeObjectURL(url); a.remove(); throw error }
  setTimeout(() => { URL.revokeObjectURL(url); a.remove() }, 60_000)
  return `Download started: ${name}. Check your browser downloads if it does not appear.`
}
export async function share(file: File) {
  const name = safeFileName(file.name)
  if (Capacitor.isNativePlatform()) {
    const cacheName = `${crypto.randomUUID()}-${name}`
    let message = '', operationError: unknown, cleanupError: unknown
    try {
      const uri = await writeNativeFile(file, Directory.Cache, cacheName)
      const supported = await Share.canShare()
      if (!supported.value) {
        const saved = await save(file)
        message = `Native file sharing is unavailable. ${saved} Attach it manually from there.`
      } else {
        await Share.share({ files: [uri], title: name, dialogTitle: `Share ${name}` })
        message = `Android share sheet closed for ${name}. Delivery is handled by the app you selected.`
      }
    } catch (error) {
      if (/share canceled|share cancelled|user canceled|user cancelled/i.test(error instanceof Error ? error.message : String(error))) message = 'Sharing cancelled.'
      else operationError = error
    } finally {
      try { await Filesystem.deleteFile({ path: cacheName, directory: Directory.Cache }) } catch (error) { cleanupError = error }
    }
    if (operationError) throw new Error(`Could not share ${name}: ${operationError instanceof Error ? operationError.message : String(operationError)}${cleanupError ? ' The temporary file could not be removed from cache.' : ''}`)
    if (cleanupError) return `${message} The temporary cache file could not be removed and may be cleared by Android later.`
    return message
  }
  if (typeof navigator.share === 'function' && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name })
      return `Sharing completed for ${name}.`
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return 'Sharing cancelled.'
      throw new Error(`Could not share ${name}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  const downloaded = await save(file)
  return `File sharing is unavailable in this browser. ${downloaded} Attach it manually.`
}
async function shrink(blob: Blob) {
  const url = URL.createObjectURL(blob), img = new Image(); img.src = url
  try { await img.decode() } finally { URL.revokeObjectURL(url) }
  const k = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement('canvas')
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k)
  const x = c.getContext('2d')!; x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height)
  return new Promise<Blob>((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('Compression failed.')), 'image/jpeg', .72))
}
export async function makePdf(pages: Page[], o: Opts) {
  const { PDFDocument, StandardFonts, degrees, rgb } = await import('pdf-lib')
  const pdf = await PDFDocument.create(), font = await pdf.embedFont(StandardFonts.Helvetica)
  const fixed = o.size === 'original' ? null : o.landscape ? [...sizes[o.size]].reverse() : sizes[o.size]
  const foot = o.numbers ? 28 : 0
  if (o.cover) {
    const [W, H] = fixed ?? sizes.a4, c = pdf.addPage([W, H])
    c.drawText(o.title.replace(/[^\x20-\x7e\xa0-\xff]/g, '?'), { x: 50, y: H * .6, size: 26, font, maxWidth: W - 100, lineHeight: 32 })
    c.drawText(`${pages.length} pages, ${new Date().toISOString().slice(0, 10)}`, { x: 50, y: H * .6 - 80, size: 12, font })
  }
  for (const [i, p] of pages.entries()) {
    let blob: Blob = ok(await db.storage.from('certificates').download(p.path))!
    if (o.compress) blob = await shrink(blob)
    const bytes = new Uint8Array(await blob.arrayBuffer())
    const img = bytes[0] === 0x89 ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes)
    const side = p.rotation % 180 !== 0, iw = side ? img.height : img.width, ih = side ? img.width : img.height
    const [W, H] = fixed ?? [iw, ih + foot], m = fixed ? 24 : 0
    const k = Math.min((W - 2 * m) / iw, (H - 2 * m - foot) / ih), bw = iw * k, bh = ih * k
    const x = (W - bw) / 2, y = foot + (H - foot - bh) / 2
    const at = { 0: [x, y], 90: [x, y + bh], 180: [x + bw, y + bh], 270: [x + bw, y] }[p.rotation as 0 | 90 | 180 | 270]
    const page = pdf.addPage([W, H])
    page.drawImage(img, { x: at[0], y: at[1], width: img.width * k, height: img.height * k, rotate: degrees(-p.rotation) })
    if (o.numbers) page.drawText(`${i + 1} / ${pages.length}`, { x: W / 2 - 12, y: 10, size: 11, font, color: rgb(.3, .3, .3) })
  }
  return new File([await pdf.save()], `${safeName(o.title)}.pdf`, { type: 'application/pdf' })
}
