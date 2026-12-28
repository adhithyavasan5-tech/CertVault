import { db, ok, Page } from './lib'
export type Opts = { size: 'original' | 'a4' | 'letter'; landscape: boolean; numbers: boolean; cover: boolean; compress: boolean; title: string }
export const defaults: Opts = { size: 'a4', landscape: false, numbers: false, cover: false, compress: false, title: 'My certificates' }
const sizes = { a4: [595.28, 841.89], letter: [612, 792] }
export const safeName = (s: string) => s.replace(/[^\p{L}\p{N} _.-]/gu, '').trim().replace(/\s+/g, '_') || 'certificate'
export async function fetchFile(path: string, name: string) {
  const blob = ok(await db.storage.from('certificates').download(path))!
  return new File([blob], `${safeName(name)}.${blob.type === 'image/png' ? 'png' : 'jpg'}`, { type: blob.type })
}
export function save(file: File) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
export async function share(file: File) {
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return 'Sent to the share sheet.' } catch (e) { if ((e as Error).name === 'AbortError') return 'Sharing cancelled.' }
  }
  save(file); return 'Sharing is not available here, so the file was downloaded.'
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
