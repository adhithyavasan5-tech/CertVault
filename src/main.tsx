import { FormEvent, ReactNode, Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, Link, NavLink, Outlet, RouterProvider, useBlocker, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import type { Session } from '@supabase/supabase-js'
import { db, ok, upload, validateImageFile, categories, Cert, Page } from './lib'
import Crop from './Crop'
import SignedImage from './SignedImage'
import { fetchFile, save, share } from './pdf'
import './styles.css'

function useTask() {
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const run = useCallback(async (fn: () => Promise<unknown>) => {
    setBusy(true); setError('')
    try { await fn() } catch (e) { setError(e instanceof Error ? e.message : String(e)) } finally { setBusy(false) }
  }, [])
  return { busy, error, run }
}
const Status = ({ busy, error }: { busy: boolean; error: string }) => <p role="status" className={error ? 'error' : ''}>{error || (busy ? 'Working…' : '')}</p>
function Back() {
  const nav = useNavigate()
  return <button onClick={() => history.state?.idx > 0 ? nav(-1) : nav('/')}>Back</button>
}

function Auth({ recovery, done }: { recovery: boolean; done: () => void }) {
  const [params, setParams] = useSearchParams(), nav = useNavigate()
  const q = params.get('mode'), mode = q === 'up' || q === 'reset' ? q : 'in'
  const [note, setNote] = useState('')
  const t = useTask()
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = new FormData(e.currentTarget), email = String(f.get('email')), password = String(f.get('password'))
    t.run(async () => {
      setNote('')
      if (recovery) { ok(await db.auth.updateUser({ password })); done() }
      else if (mode === 'in') ok(await db.auth.signInWithPassword({ email, password }))
      else if (mode === 'up') { ok(await db.auth.signUp({ email, password })); setNote('Account created. Check your email if confirmation is required.') }
      else { ok(await db.auth.resetPasswordForEmail(email, { redirectTo: location.origin })); setNote('Reset link sent.') }
    })
  }
  const label = recovery ? 'Save new password' : { in: 'Sign in', up: 'Create account', reset: 'Send reset link' }[mode]
  return <main className="auth"><div className="auth-heading"><img className="auth-logo" src="/icons/certvault-192.png" alt="" /><h1>CertVault</h1><p>{recovery ? 'Update your password' : mode === 'up' ? 'Create your account' : mode === 'reset' ? 'Reset your password' : 'Sign in to your account'}</p></div><form onSubmit={submit}>
    {!recovery && <label>Email<input name="email" type="email" autoComplete="email" required /></label>}
    {(recovery || mode !== 'reset') && <label>Password<input name="password" type="password" autoComplete={recovery || mode === 'up' ? 'new-password' : 'current-password'} minLength={8} required /></label>}
    <button className="primary" disabled={t.busy}>{label}</button></form>
    {!recovery && <nav>{mode !== 'in' && <button onClick={() => history.state?.idx > 0 ? nav(-1) : setParams({}, { replace: true })}>Back to sign in</button>}
      {mode === 'in' && <><button onClick={() => setParams({ mode: 'up' })}>Create account</button><button onClick={() => setParams({ mode: 'reset' })}>Forgot password</button></>}</nav>}
    <p>{note}</p><Status {...t} /></main>
}

function Library({ trash = false, favourites = false }: { trash?: boolean; favourites?: boolean }) {
  const [list, setList] = useState<Cert[]>(), [q, setQ] = useState(''), [cat, setCat] = useState(''), [sort, setSort] = useState('date'), [thumbs, setThumbs] = useState<Record<string, string>>({})
  const t = useTask()
  const load = useCallback(() => t.run(async () => {
    const query = db.from('certificates').select('id,title,category,deleted_at,issuer,issued_on,favourite,created_at,pages(id,path,position,rotation)').order('created_at', { ascending: false }).order('position', { referencedTable: 'pages' }).limit(1, { referencedTable: 'pages' })
    const activeQuery = trash ? query.not('deleted_at', 'is', null) : query.is('deleted_at', null)
    const rows = ok(await (favourites ? activeQuery.eq('favourite', true) : activeQuery)) as Cert[]
    for (const cert of rows) cert.pages?.sort((a, b) => a.position - b.position)
    const paths = rows.flatMap(c => c.pages?.slice(0, 1).map(p => p.path) ?? [])
    if (paths.length) {
      const signed = ok(await db.storage.from('certificates').createSignedUrls(paths, 3600))!
      setThumbs(Object.fromEntries(signed.filter(s => s.signedUrl).map(s => [s.path, s.signedUrl])))
    }
    setList(rows)
  }), [trash, favourites, t.run])
  useEffect(() => { setList(undefined); load() }, [load])
  const destroy = (c: Cert) => confirm(`Permanently delete “${c.title}”?`) && t.run(async () => {
    const pages = ok(await db.from('pages').select('path, original_path').eq('certificate_id', c.id))!
    if (pages.length) ok(await db.storage.from('certificates').remove(pages.flatMap(p => [p.path, p.original_path].filter((x): x is string => !!x))))
    ok(await db.from('certificates').delete().eq('id', c.id)); await load()
  })
  const shown = list?.filter(c => `${c.title} ${c.issuer}`.toLowerCase().includes(q.toLowerCase()) && (!cat || (cat === 'fav' ? c.favourite : c.category === cat)))
    .sort((a, b) => sort === 'name' ? a.title.localeCompare(b.title) : 0)
  const toggleFavourite = (cert: Cert) => t.run(async () => {
    const favourite = !cert.favourite
    ok(await db.from('certificates').update({ favourite }).eq('id', cert.id))
    setList(old => old?.flatMap(item => item.id !== cert.id ? [item] : favourites && !favourite ? [] : [{ ...item, favourite }]))
  })
  return <>{trash && <Back />}<section className="page-heading"><div><p className="eyebrow">{trash ? 'CERTIFICATE MANAGEMENT' : favourites ? 'FAVOURITES' : 'DOCUMENT LIBRARY'}</p><h1>{trash ? 'Recently deleted' : favourites ? 'Favourite certificates' : 'Your certificates'}</h1>
    <p>{trash ? 'Restore items or permanently remove them.' : favourites ? 'Your saved certificates, together in one place.' : 'Your certificates, organised and ready when you need them.'}</p></div>
    {!trash && <div className="heading-actions"><Link className="button primary" to="/new">Add certificate</Link>{!favourites && <><Link className="button" to="/pdf">Download All</Link><Link className="button" to="/deleted">Recently deleted</Link></>}</div>}</section>
    <div className="library-tools"><div className="row"><input aria-label="Search titles" placeholder="Search certificates" value={q} onChange={e => setQ(e.target.value)} />
      <select aria-label="Category" value={cat} onChange={e => setCat(e.target.value)}><option value="">All categories</option><option value="fav">Favourites</option>{categories.map(c => <option key={c}>{c}</option>)}</select><select aria-label="Sort" value={sort} onChange={e => setSort(e.target.value)}><option value="date">Newest</option><option value="name">Name</option></select></div>
    {list && <span className="result-count">{shown?.length} {shown?.length === 1 ? 'item' : 'items'}</span>}</div>
    <Status {...t} />
    {t.error && <button type="button" onClick={load}>Try loading again</button>}
    {shown?.length === 0 && <div className="empty-state"><h2>{list!.length ? 'No matching certificates' : favourites ? 'No favourite certificates yet.' : trash ? 'No deleted certificates' : 'Your library is empty'}</h2><p>{list!.length ? 'Try another search or category.' : favourites ? 'Return to Home to browse your certificates.' : trash ? 'Deleted certificates will appear here.' : 'Add your first certificate to start building your library.'}</p>
      {favourites && !list!.length ? <Link className="button" to="/">Return to Home</Link> : !trash && !favourites && !list!.length && <Link className="button primary" to="/new">Add certificate</Link>}</div>}
    <ul className={trash ? 'trash' : 'grid'}>{shown?.map(c => <li key={c.id}>{trash ? <><span>{c.title}</span><span>
      <button onClick={() => t.run(async () => { ok(await db.from('certificates').update({ deleted_at: null }).eq('id', c.id)); await load() })}>Restore</button>
      <button onClick={() => destroy(c)}>Delete forever</button></span></>
      : <Link to={`/c/${c.id}`}><Thumb cert={c} urls={thumbs} /><b>{c.title}</b><small>{[c.category, c.issuer].filter(Boolean).join(', ')}</small><small>{c.issued_on ? `Issued ${c.issued_on}` : `Added ${c.created_at.slice(0, 10)}`}</small></Link>}
      {!trash && <button className="favourite-toggle" type="button" disabled={t.busy} aria-label={c.favourite ? 'Remove from favourites' : 'Add to favourites'} aria-pressed={c.favourite} onClick={() => toggleFavourite(c)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.5 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z" /></svg></button>}
      {!trash && <Link to={`/pdf?id=${c.id}`}>PDF and share</Link>}</li>)}</ul></>
}

function Thumb({ cert, urls }: { cert: Cert; urls: Record<string, string> }) {
  const p = cert.pages?.[0]
  if (!p) return <span className="thumb">No image yet</span>
  if (!urls[p.path]) return <span className="thumb">Preview unavailable</span>
  return <span className="thumb"><SignedImage bucket="certificates" path={p.path} src={urls[p.path]} alt={cert.title} style={{ rotate: `${p.rotation}deg` }} /></span>
}

function New() {
  const [edited, setEdited] = useState<Record<number, File>>({}), [params, setParams] = useSearchParams()
  const [issuer, setIssuer] = useState(''), [issued, setIssued] = useState('')
  const [title, setTitle] = useState(''), [category, setCategory] = useState(categories[0]), [files, setFiles] = useState<File[]>([]), [saved, setSaved] = useState(''), [progress, setProgress] = useState('')
  const t = useTask(), nav = useNavigate()
  const dirty = !saved && (!!title || files.length > 0)
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname)
  useEffect(() => { if (blocker.state === 'blocked') confirm('Discard this unsaved certificate?') ? blocker.proceed() : blocker.reset() }, [blocker])
  useEffect(() => { const f = (e: BeforeUnloadEvent) => dirty && e.preventDefault(); addEventListener('beforeunload', f); return () => removeEventListener('beforeunload', f) }, [dirty])
  useEffect(() => { if (saved) nav(`/c/${saved}`, { replace: true }) }, [saved, nav])
  const submit = (e: FormEvent) => { e.preventDefault(); t.run(async () => {
    setProgress('Saving certificate details…')
    const c = ok(await db.from('certificates').insert({ title, category, issuer, issued_on: issued || null }).select().single()) as Cert
    setProgress(`Uploading 0 of ${files.length} pages…`)
    try { await upload(c.id, files.map((f, i) => edited[i] ?? f), 0, files, (completed, total) => setProgress(`Uploaded ${completed} of ${total} pages…`)) } catch (err) {
      alert(`${(err as Error).message} The certificate was saved; add the missing pages here.`)
    }
    setSaved(c.id)
  }) }
  const n = Number(params.get('crop') ?? -1), closeCrop = () => history.back()
  if (files[n]) return <Crop file={files[n]} onCancel={closeCrop} onDone={f => { setEdited(o => ({ ...o, [n]: f })); closeCrop() }} />
  return <><Back /><h1>Add certificate</h1><form onSubmit={submit}>
    <label>Title<input value={title} maxLength={150} required pattern=".*\S.*" onChange={e => setTitle(e.target.value)} /></label>
    <label>Category<select value={category} onChange={e => setCategory(e.target.value)}>{categories.map(c => <option key={c}>{c}</option>)}</select></label>
    <label>Issuing organisation<input value={issuer} onChange={e => setIssuer(e.target.value)} /></label>
    <label>Issue date<input type="date" value={issued} onChange={e => setIssued(e.target.value)} /></label>
    <label>Images (JPG or PNG, up to 10 MB each)<input type="file" accept="image/jpeg,image/png" multiple required={!files.length} onChange={e => { setFiles([...e.target.files ?? []]); setEdited({}); setProgress('') }} /></label>
    {files.map((f, i) => <div className="row" key={i}><Preview file={edited[i] ?? f} /><button type="button" onClick={() => setParams({ crop: String(i) })}>{edited[i] ? 'Crop again' : 'Crop and enhance'}</button></div>)}
    <button className="primary" disabled={t.busy}>Save certificate</button></form><p role="status">{progress}</p><Status {...t} /></>
}

function Preview({ file }: { file: File }) {
  const [url, setUrl] = useState('')
  useEffect(() => { const u = URL.createObjectURL(file); setUrl(u); return () => URL.revokeObjectURL(u) }, [file])
  return <img className="mini" src={url} alt={file.name} />
}

function Detail() {
  const { id = '' } = useParams(), nav = useNavigate(), t = useTask()
  const [fileMessage, setFileMessage] = useState('')
  const fileTransferActive = useRef(false)
  const [cert, setCert] = useState<Cert>(), [pages, setPages] = useState<(Page & { url: string; originalUrl?: string })[]>([])
  const load = useCallback(async () => {
    setCert(ok(await db.from('certificates').select('id,title,category,deleted_at,issuer,issued_on,favourite,created_at').eq('id', id).is('deleted_at', null).single()) as Cert)
    const rows = ok(await db.from('pages').select('id,certificate_id,path,position,rotation,original_path').eq('certificate_id', id).order('position')) as Page[]
    const signed = rows.length ? ok(await db.storage.from('certificates').createSignedUrls(rows.map(r => r.path), 3600))! : []
    if (rows.some(row => !signed.find(item => item.path === row.path)?.signedUrl)) throw new Error('Could not create a private preview link for every certificate page.')
    const paths = rows.flatMap(r => r.original_path ? [r.original_path] : [])
    const originals = paths.length ? ok(await db.storage.from('certificates').createSignedUrls(paths, 3600))! : []
    setPages(rows.map(r => ({ ...r, url: signed.find(s => s.path === r.path)!.signedUrl, originalUrl: originals.find(o => o.path === r.original_path)?.signedUrl })))
  }, [id])
  useEffect(() => { setCert(undefined); setPages([]); t.run(load) }, [load, t.run])
  const act = (fn: () => Promise<unknown>) => t.run(async () => { await fn(); await load() })
  const transferFile = (work: () => Promise<string>) => {
    if (fileTransferActive.current) return
    fileTransferActive.current = true; setFileMessage('')
    t.run(async () => { try { setFileMessage(await work()) } finally { fileTransferActive.current = false } })
  }
  const move = (i: number, d: number) => act(async () => {
    const next = [...pages]; [next[i], next[i + d]] = [next[i + d], next[i]]
    for (const [position, p] of next.entries()) ok(await db.from('pages').update({ position }).eq('id', p.id))
  })
  if (!cert) return <><Back /><Status {...t} /></>
  return <><Back /><h1>{cert.title}</h1><p>{cert.category}</p>
    <fieldset disabled={t.busy}>
      <div className="row"><Link className="button primary" to={`/pdf?id=${id}`}>Download or share PDF</Link>
        <button onClick={() => { const title = prompt('New title', cert.title)?.trim(); if (title) act(async () => ok(await db.from('certificates').update({ title }).eq('id', id))) }}>Rename</button>
        <button onClick={() => confirm('Move to recently deleted?') && t.run(async () => { ok(await db.from('certificates').update({ deleted_at: new Date().toISOString() }).eq('id', id)); nav('/', { replace: true }) })}>Delete</button></div>
      <label>Add pages<input type="file" accept="image/jpeg,image/png" multiple onChange={e => { const files = [...e.target.files ?? []]; e.target.value = ''; act(() => upload(id, files, (pages.at(-1)?.position ?? -1) + 1)) }} /></label>
      {pages.map((p, i) => <figure key={p.id}><SignedImage bucket="certificates" path={p.path} src={p.url} alt={`Page ${i + 1}`} style={{ rotate: `${p.rotation}deg` }} />
        <figcaption>Page {i + 1}<button onClick={() => transferFile(async () => save(await fetchFile(p.path, `${cert.title}_${i + 1}`)))}>Download image</button><button onClick={() => transferFile(async () => share(await fetchFile(p.path, `${cert.title}_${i + 1}`)))}>Share image</button>
          {p.original_path && <button onClick={() => transferFile(async () => save(await fetchFile(p.original_path!, `${cert.title}_${i + 1}_original`)))}>Download original</button>}<a href={p.originalUrl ?? p.url} target="_blank" rel="noreferrer">Open original</a><button disabled={!i} onClick={() => move(i, -1)}>Move up</button><button disabled={i === pages.length - 1} onClick={() => move(i, 1)}>Move down</button>
          <button onClick={() => act(async () => ok(await db.from('pages').update({ rotation: (p.rotation + 90) % 360 }).eq('id', p.id)))}>Rotate</button>
          <button onClick={() => confirm('Permanently remove this page?') && act(async () => { ok(await db.storage.from('certificates').remove([p.path, p.original_path].filter((x): x is string => !!x))); ok(await db.from('pages').delete().eq('id', p.id)) })}>Remove</button></figcaption></figure>)}
    </fieldset><Status {...t} />{fileMessage && <p role="status">{fileMessage}</p>}</>
}

type Profile = {
  id: string
  full_name: string
  age: number | null
  phone_number: string | null
  avatar_url: string | null
}

function Account() {
  const [user, setUser] = useState<{ id: string; email?: string; user_metadata?: Record<string, unknown> }>()
  const [name, setName] = useState(''), [age, setAge] = useState(''), [phone, setPhone] = useState('')
  const [avatarPath, setAvatarPath] = useState<string | null>(null), [avatarUrl, setAvatarUrl] = useState('')
  const [photo, setPhoto] = useState<File>(), [removePhoto, setRemovePhoto] = useState(false), [avatarExpired, setAvatarExpired] = useState(false), [message, setMessage] = useState('')
  const t = useTask()
  useEffect(() => {
    t.run(async () => {
      const current = ok(await db.auth.getUser()).user
      if (!current) throw new Error('You must be signed in to view your account.')
      setUser(current)
      const profile = ok(
  await db.from('profiles')
    .select('id, full_name, age, phone_number, avatar_url')
    .eq('id', current.id)
    .maybeSingle()
) as Profile | null
      setName(profile?.full_name ?? String(current.user_metadata?.full_name ?? current.user_metadata?.name ?? ''))
      setAge(profile?.age == null ? '' : String(profile.age))
      setPhone(profile?.phone_number ?? '')
      setAvatarPath(profile?.avatar_url ?? null)
      if (profile?.avatar_url) {
  const signed = ok(
    await db.storage.from('profile-images').createSignedUrl(profile.avatar_url, 3600)
  )
        setAvatarUrl(signed!.signedUrl)
      }
    })
  }, [t.run])
  useEffect(() => {
    if (!photo) return
    const url = URL.createObjectURL(photo)
    setAvatarUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [photo])
  const saveProfile = (e: FormEvent) => {
    e.preventDefault()
    setMessage('')
    t.run(async () => {
      if (!user) throw new Error('Your account could not be loaded. Please try again.')
      let nextAvatar = removePhoto ? null : avatarPath
      let uploadedPath: string | null = null
      if (photo) {
        await validateImageFile(photo, 5242880, ['image/jpeg', 'image/png', 'image/webp'])
        uploadedPath = `${user.id}/${crypto.randomUUID()}`
        ok(await db.storage.from('profile-images').upload(uploadedPath, photo, { contentType: photo.type }))
        nextAvatar = uploadedPath
      }
      let nextAvatarUrl = nextAvatar ? avatarUrl : ''
      if (uploadedPath) {
        try {
          nextAvatarUrl = ok(await db.storage.from('profile-images').createSignedUrl(uploadedPath, 3600))!.signedUrl
        } catch (error) {
          const cleanup = await db.storage.from('profile-images').remove([uploadedPath])
          const message = (error as Error).message
          throw new Error(cleanup.error ? `${message} Cleanup failed: ${cleanup.error.message}` : message)
        }
      }
      const result = await db.from('profiles').upsert({
  id: user.id,
  full_name: name.trim(),
  age: age ? Number(age) : null,
  phone_number: phone.trim() || null,
  avatar_url: nextAvatar,
  updated_at: new Date().toISOString()
})
      if (result.error) {
        let error = result.error.message
        if (uploadedPath) {
          const cleanup = await db.storage.from('profile-images').remove([uploadedPath])
          if (cleanup.error) error += ` The uploaded profile image could not be removed: ${cleanup.error.message}`
        }
        throw new Error(error)
      }
      const oldAvatar = avatarPath
      setAvatarPath(nextAvatar)
      setPhoto(undefined)
      setRemovePhoto(false)
      setAvatarExpired(false)
      setAvatarUrl(nextAvatarUrl)
      if (oldAvatar && oldAvatar !== nextAvatar) {
        const removed = await db.storage.from('profile-images').remove([oldAvatar])
        if (removed.error) {
          setMessage(`Changes saved, but the previous profile image could not be removed: ${removed.error.message}`)
          return
        }
      }
      setMessage('Changes saved.')
    })
  }
  const initials = name.trim().split(/\s+/).map(part => part[0]).slice(0, 2).join('').toUpperCase() || 'CV'
  return <section className="account-page">
    <div className="page-heading"><div><p className="eyebrow">PERSONAL SETTINGS</p><h1>Account</h1><p>Manage your profile and account details.</p></div></div>
    <form className="account-form" onSubmit={saveProfile}>
      <section className="profile-section"><div className="avatar">{avatarUrl && !removePhoto ? <img src={avatarUrl} alt="Profile" onLoad={() => setAvatarExpired(false)} onError={() => {
        if (photo) { setAvatarUrl(''); setMessage('The selected profile image could not be previewed.'); return }
        if (avatarExpired || !avatarPath) { setAvatarUrl(''); setMessage('The saved profile image is unavailable.'); return }
        setAvatarExpired(true)
        t.run(async () => { const signed = ok(await db.storage.from('profile-images').createSignedUrl(avatarPath, 3600)); if (!signed) throw new Error('The saved profile image is unavailable.'); setAvatarUrl(signed.signedUrl) })
      }} /> : <span>{initials}</span>}</div>
        <div className="profile-copy"><h2>{name || 'Your profile'}</h2><p>Profile photo</p><div className="row">
          <label className="button upload-button">Upload photo<input className="visually-hidden" type="file" accept="image/jpeg,image/png,image/webp" onChange={e => { setPhoto(e.target.files?.[0]); setRemovePhoto(false); setAvatarExpired(false); e.target.value = '' }} /></label>
          {(avatarPath || photo) && <button type="button" onClick={() => { setPhoto(undefined); setAvatarUrl(''); setRemovePhoto(true); setAvatarExpired(false) }}>Remove photo</button>}
        </div></div>
      </section>
      <div className="form-section"><h2>Personal information</h2>
        <div className="form-grid"><label>Full name<input value={name} maxLength={150} required onChange={e => setName(e.target.value)} /></label>
          <label>Age<input type="number" min="1" max="120" value={age} onChange={e => setAge(e.target.value)} /></label>
          <label>Email ID<input type="email" value={user?.email ?? ''} readOnly /></label>
          <label>Phone number <span className="optional">(optional)</span><input type="tel" value={phone} maxLength={32} onChange={e => setPhone(e.target.value)} /></label></div>
      </div>
      <div className="account-actions"><button className="primary" disabled={t.busy}>Save changes</button><span role="status" className={t.error ? 'error' : 'success'}>{t.error || message}</span></div>
    </form>
    <section className="signout-section"><div><h2>Sign out</h2><p>End your current CertVault session on this device.</p></div>
      <button disabled={t.busy} onClick={() => t.run(async () => { const { error } = await db.auth.signOut(); if (error) throw new Error(error.message) })}>Sign out</button></section>
    <footer className="creator-footer">
      <p>Created by <strong>Adhithyavasan R</strong></p>
      <nav aria-label="Creator profiles">
        <a href="https://www.instagram.com/hht__adhithya__18?gwpx=emR0and4ZXB3cWY0" target="_blank" rel="noopener noreferrer" aria-label="Instagram profile">
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle className="icon-fill" cx="17.5" cy="6.7" r="1"/></svg>
        </a>
        <a href="https://www.linkedin.com/in/adhithyavasan-r/" target="_blank" rel="noopener noreferrer" aria-label="LinkedIn profile">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9v10M5 5v.01M10 19v-5.3a3.2 3.2 0 0 1 6.4 0V19M10 10v9M3 3h18v18H3z"/></svg>
        </a>
        <a href="https://profectional-portfolio-two.vercel.app/" target="_blank" rel="noopener noreferrer" aria-label="Portfolio website">
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M8 4V2.8h8V4M3 10h18M10 10v2h4v-2"/></svg>
        </a>
      </nav>
    </footer>
  </section>
}

function Shell() {
  const [session, setSession] = useState<Session | null>(), [recovery, setRecovery] = useState(false)
  useEffect(() => {
    const { data } = db.auth.onAuthStateChange((event, s) => { setSession(s); if (event === 'PASSWORD_RECOVERY') setRecovery(true) })
    return () => data.subscription.unsubscribe()
  }, [])
  if (session === undefined) return <main>Loading…</main>
  if (!session || recovery) return <Auth recovery={recovery && !!session} done={() => setRecovery(false)} />
  return <main key={session.user.id}><header className="app-header"><Link className="wordmark" to="/"><img className="brand-mark" src="/brand/certvault-logo.png" alt="" />CertVault</Link><nav aria-label="Main navigation">
    <NavLink to="/" end>HOME</NavLink><NavLink to="/new" className="add">ADD</NavLink><NavLink to="/favourites">FAVOURITE</NavLink><NavLink to="/account">ACCOUNT</NavLink>
  </nav></header><Outlet /></main>
}
const page = (path: string, element: ReactNode) => ({ path, element })
const LazyStudio = lazy(() => import('./Studio'))
// A screen opened directly gets the vault behind it, so Back goes there first.
if (location.pathname !== '/' && !history.state?.idx) {
  const url = location.pathname + location.search + location.hash
  history.replaceState({ idx: 0, key: 'default' }, '', '/')
  history.pushState({ idx: 1, key: 'direct' }, '', url)
}
const router = createBrowserRouter([{ element: <Shell />, children: [page('/', <Library key="all" />), page('/favourites', <Library key="favourites" favourites />), page('/deleted', <Library key="trash" trash />), page('/new', <New />), page('/account', <Account />), page('/pdf', <Suspense fallback={<section className="loading-state" role="status"><h1>PDF tools</h1><p>Loading PDF tools…</p></section>}><LazyStudio /></Suspense>), page('/c/:id', <Detail />), page('*', <><Back /><h1>Page not found</h1></>)] }])
createRoot(document.getElementById('root')!).render(<RouterProvider router={router} />)
