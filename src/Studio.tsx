import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { db, ok, categories, Cert, Page } from './lib'
import { defaults, makePdf, save, share, Opts } from './pdf'
import SignedImage from './SignedImage'
type Item = Page & { url?: string; name: string }
// Keeps the arrangement while the app stays open, so Back does not lose it.
const kept = new Map<string, { pages: Item[]; o: Opts }>()
db.auth.onAuthStateChange(e => { if (e === 'SIGNED_OUT') kept.clear() })
export default function Studio() {
  const only = useSearchParams()[0].get('id') ?? '', nav = useNavigate()
  const [all, setAll] = useState<{ c: Cert; pages: Item[] }[]>([]), [pages, setPages] = useState<Item[]>(kept.get(only)?.pages ?? []), [o, setO] = useState<Opts>(kept.get(only)?.o ?? defaults)
  const [q, setQ] = useState(''), [filter, setFilter] = useState(''), [zoom, setZoom] = useState(100), [busy, setBusy] = useState(true), [note, setNote] = useState(''), [pdfUrl, setPdfUrl] = useState(''), [from, setFrom] = useState(-1)
  const transferActive = useRef(false)
  useEffect(() => {
    let active = true
    ;(async () => {
    const certs = ok(await db.from('certificates').select('id,title,category,deleted_at,issuer,issued_on,favourite,created_at,pages(id,certificate_id,path,position,rotation,original_path)').is('deleted_at', null).order('created_at', { ascending: false })) as Cert[]
    const list = certs.map(c => ({ c, pages: [...c.pages ?? []].sort((a, b) => a.position - b.position).map(p => ({ ...p, name: c.title })) }))
    if (!active) return
    setAll(list)
    const fresh = list.flatMap(x => x.pages)
    setPages(old => old.flatMap(p => { const f = fresh.find(x => x.id === p.id); return f ? [{ ...f, rotation: p.rotation }] : [] }))
    const one = list.find(x => x.c.id === only)
    if (one && !kept.has(only)) { setPages(one.pages); setO({ ...defaults, title: one.c.title }) }
    setBusy(false)
    })().catch(e => { if (active) { setNote(e instanceof Error ? e.message : String(e)); setBusy(false) } })
    return () => { active = false }
  }, [only])
  useEffect(() => { if (!busy) kept.set(only, { pages, o }); setPdfUrl('') }, [pages, o, busy, only])
  useEffect(() => () => { if (pdfUrl) URL.revokeObjectURL(pdfUrl) }, [pdfUrl])
  const shown = all.filter(x => x.c.title.toLowerCase().includes(q.toLowerCase()) && (!filter || (filter === 'fav' ? x.c.favourite : x.c.category === filter)))
  const has = (id: string) => pages.some(p => p.certificate_id === id)
  const add = (items: Item[]) => setPages(old => [...old, ...items.filter(i => !old.some(p => p.id === i.id))])
  const move = (a: number, b: number) => setPages(old => { const next = [...old]; next.splice(b, 0, ...next.splice(a, 1)); return next })
  const run = async (action: 'save' | 'share') => {
    if (transferActive.current) return
    transferActive.current = true
    setBusy(true); setNote(action === 'save' ? 'Preparing PDF download…' : 'Preparing PDF for sharing…')
    try {
      const file = await makePdf(pages, o); setPdfUrl(URL.createObjectURL(file))
      setNote(action === 'save' ? await save(file) : await share(file))
    } catch (e) { setNote((e as Error).message) }
    finally { transferActive.current = false; setBusy(false) }
  }
  const check = (key: 'numbers' | 'cover' | 'compress' | 'landscape', label: string) => <label className="check"><input type="checkbox" checked={o[key]} onChange={e => setO({ ...o, [key]: e.target.checked })} />{label}</label>
  return <><button onClick={() => history.state?.idx > 0 ? nav(-1) : nav('/')}>Back</button><h1>All Certificates</h1>
    <details open={!only}><summary>Choose certificates ({all.filter(x => has(x.c.id)).length} selected)</summary>
      <div className="row"><input aria-label="Search" placeholder="Search" value={q} onChange={e => setQ(e.target.value)} />
        <select aria-label="Filter" value={filter} onChange={e => setFilter(e.target.value)}><option value="">All</option><option value="fav">Favourites</option>{categories.map(c => <option key={c}>{c}</option>)}</select>
        <button onClick={() => add(shown.flatMap(x => x.pages))}>Select all shown</button><button onClick={() => setPages([])}>Deselect all</button></div>
      {shown.map(x => <label className="check" key={x.c.id}><input type="checkbox" checked={has(x.c.id)} onChange={e => e.target.checked ? add(x.pages) : setPages(old => old.filter(p => p.certificate_id !== x.c.id))} />{x.c.title}</label>)}</details>
    <label>File name<input value={o.title} maxLength={100} onChange={e => setO({ ...o, title: e.target.value })} /></label>
    <label>Page size<select value={o.size} onChange={e => setO({ ...o, size: e.target.value as Opts['size'] })}><option value="a4">A4</option><option value="letter">Letter</option><option value="original">Match each image</option></select></label>
    <div className="row">{o.size !== 'original' && check('landscape', 'Landscape')}{check('numbers', 'Page numbers')}{check('cover', 'Cover page')}{check('compress', 'Compress')}</div>
    <div className="row bar"><button className="primary" disabled={busy || !pages.length} onClick={() => run('save')}>Download PDF</button><button disabled={busy || !pages.length} onClick={() => run('share')}>Share PDF</button>{pdfUrl && <a href={pdfUrl} target="_blank" rel="noreferrer">Preview PDF</a>}</div>
    <p role="status">{note}</p><label>Zoom<input type="range" min="50" max="200" value={zoom} onChange={e => setZoom(+e.target.value)} /></label>
    <div style={{ overflowX: 'auto' }}><div style={{ width: `${zoom}%` }}>{pages.map((p, i) => <figure key={p.id} draggable onDragStart={() => setFrom(i)} onDragOver={e => e.preventDefault()} onDrop={() => { if (from >= 0) move(from, i); setFrom(-1) }}>
      <SignedImage bucket="certificates" path={p.path} src={p.url} alt={p.name} style={{ rotate: `${p.rotation}deg` }} /><figcaption>{i + 1}. {p.name}<button disabled={!i} onClick={() => move(i, i - 1)}>Move up</button><button disabled={i === pages.length - 1} onClick={() => move(i, i + 1)}>Move down</button>
        <button onClick={() => setPages(old => old.map(x => x.id === p.id ? { ...x, rotation: (x.rotation + 90) % 360 } : x))}>Rotate</button><button onClick={() => setPages(old => old.filter(x => x.id !== p.id))}>Remove from PDF</button></figcaption></figure>)}</div></div></>
}
