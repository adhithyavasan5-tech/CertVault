import { PointerEvent, useEffect, useRef, useState } from 'react'
type P = [number, number]
const full: P[] = [[.05, .05], [.95, .05], [.95, .95], [.05, .95]]
export default function Crop({ file, onDone, onCancel }: { file: File; onDone: (f: File) => void; onCancel: () => void }) {
  const [url, setUrl] = useState(''), [pts, setPts] = useState(full), [turn, setTurn] = useState(0), [bright, setBright] = useState(1), [contrast, setContrast] = useState(1), [gray, setGray] = useState(false), [error, setError] = useState('')
  const img = useRef<HTMLImageElement>(null), box = useRef<HTMLDivElement>(null)
  useEffect(() => { const u = URL.createObjectURL(file); setUrl(u); return () => URL.revokeObjectURL(u) }, [file])
  const drag = (ids: number[]) => ({
    onPointerDown: (e: PointerEvent) => e.currentTarget.setPointerCapture(e.pointerId),
    onPointerMove: (e: PointerEvent) => {
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
      const r = box.current!.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height
      setPts(old => {
        const cx = ids.reduce((s, i) => s + old[i][0], 0) / ids.length, cy = ids.reduce((s, i) => s + old[i][1], 0) / ids.length
        const clamp = (n: number) => Math.min(1, Math.max(0, n))
        return old.map((p, i) => ids.includes(i) ? [clamp(p[0] + x - cx), clamp(p[1] + y - cy)] : p)
      })
    },
  })
  const apply = () => {
    const convex = pts.every((a, i) => { const b = pts[(i + 1) % 4], c = pts[(i + 2) % 4]; return (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) > 0 })
    if (!convex) return setError('Corners are crossed. Move them or reset.')
    const im = img.current!, k = Math.min(1, 3000 / Math.max(im.naturalWidth, im.naturalHeight))
    const sw = Math.round(im.naturalWidth * k), sh = Math.round(im.naturalHeight * k)
    const src = document.createElement('canvas'); src.width = sw; src.height = sh
    const sc = src.getContext('2d')!; sc.drawImage(im, 0, 0, sw, sh)
    const s = sc.getImageData(0, 0, sw, sh).data
    const q = pts.map(([x, y]) => [x * (sw - 1), y * (sh - 1)])
    const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q
    const len = (i: number, j: number) => Math.hypot(q[i][0] - q[j][0], q[i][1] - q[j][1])
    let w = Math.max(len(0, 1), len(3, 2)), h = Math.max(len(0, 3), len(1, 2))
    const fit = Math.min(1, 2400 / Math.max(w, h)); w = Math.max(1, Math.round(w * fit)); h = Math.max(1, Math.round(h * fit))
    // Homography from the output rectangle (u, v in 0..1) to the chosen quadrilateral
    const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3
    const den = dx1 * dy2 - dx2 * dy1, g = (dx3 * dy2 - dx2 * dy3) / den, hh = (dx1 * dy3 - dx3 * dy1) / den
    const a = x1 - x0 + g * x1, b = x3 - x0 + hh * x3, d = y1 - y0 + g * y1, e = y3 - y0 + hh * y3
    const out = document.createElement('canvas'); out.width = turn % 2 ? h : w; out.height = turn % 2 ? w : h
    const oc = out.getContext('2d')!, data = oc.createImageData(out.width, out.height)
    for (let y = 0; y < out.height; y++) for (let x = 0; x < out.width; x++) {
      const px = (x + .5) / out.width, py = (y + .5) / out.height
      const [u, v] = [[px, py], [py, 1 - px], [1 - px, 1 - py], [1 - py, px]][turn]
      const z = g * u + hh * v + 1
      const fx = Math.min(sw - 1, Math.max(0, (a * u + b * v + x0) / z)), fy = Math.min(sh - 1, Math.max(0, (d * u + e * v + y0) / z))
      const ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy, jx = Math.min(sw - 1, ix + 1), jy = Math.min(sh - 1, iy + 1)
      const at = (X: number, Y: number, c: number) => s[(Y * sw + X) * 4 + c]
      let rgb = [0, 1, 2].map(c => (at(ix, iy, c) * (1 - tx) + at(jx, iy, c) * tx) * (1 - ty) + (at(ix, jy, c) * (1 - tx) + at(jx, jy, c) * tx) * ty)
      if (gray) rgb = Array(3).fill(.2126 * rgb[0] + .7152 * rgb[1] + .0722 * rgb[2])
      const o = (y * out.width + x) * 4
      rgb.forEach((n, c) => data.data[o + c] = (n * bright - 128) * contrast + 128)
      data.data[o + 3] = 255
    }
    oc.putImageData(data, 0, 0)
    out.toBlob(blob => blob ? onDone(new File([blob], file.name.replace(/\.\w+$/, '') + '-edited.jpg', { type: 'image/jpeg' })) : setError('Could not process this image.'), 'image/jpeg', .92)
  }
  return <section><h1>Crop and enhance</h1><p>Drag corners or edges onto the certificate.</p>
    <div className="crop" ref={box}><img ref={img} src={url} alt="Original" style={{ filter: `brightness(${bright}) contrast(${contrast}) grayscale(${gray ? 1 : 0})` }} />
      <svg viewBox="0 0 1 1" preserveAspectRatio="none"><polygon points={pts.join(' ')} /></svg>
      {[0, 1, 2, 3].flatMap(i => { const j = (i + 1) % 4; return [
        <button type="button" key={i} aria-label={`Corner ${i + 1}`} className="dot" style={{ left: `${pts[i][0] * 100}%`, top: `${pts[i][1] * 100}%` }} {...drag([i])} />,
        <button type="button" key={'e' + i} aria-label={`Edge ${i + 1}`} className="dot edge" style={{ left: `${(pts[i][0] + pts[j][0]) * 50}%`, top: `${(pts[i][1] + pts[j][1]) * 50}%` }} {...drag([i, j])} />] })}</div>
    <label>Brightness<input type="range" min=".5" max="1.5" step=".05" value={bright} onChange={e => setBright(+e.target.value)} /></label>
    <label>Contrast<input type="range" min=".5" max="2" step=".05" value={contrast} onChange={e => setContrast(+e.target.value)} /></label>
    <div className="row"><button type="button" onClick={() => setGray(!gray)}>{gray ? 'Use colour' : 'Grayscale'}</button><button type="button" onClick={() => setTurn((turn + 1) % 4)}>Rotate output ({turn * 90}°)</button>
      <button type="button" onClick={() => { setPts(full); setTurn(0); setBright(1); setContrast(1); setGray(false); setError('') }}>Reset</button>
      <button type="button" onClick={onCancel}>Cancel</button><button type="button" className="primary" onClick={apply}>Apply crop</button></div>
    <p className="error">{error}</p></section>
}
