import { useEffect, useState, type CSSProperties } from 'react'
import { db, ok } from './lib'

type Props = {
  bucket: 'certificates' | 'profile-images'
  path: string
  src?: string
  alt: string
  className?: string
  style?: CSSProperties
}

export default function SignedImage({ bucket, path, src, alt, className, style }: Props) {
  const [url, setUrl] = useState(src ?? ''), [retried, setRetried] = useState(false), [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    setUrl(src ?? ''); setRetried(false); setFailed(false)
    if (!src) db.storage.from(bucket).createSignedUrl(path, 3600).then(result => {
      if (!active) return
      if (result.error || !result.data?.signedUrl) setFailed(true)
      else setUrl(result.data.signedUrl)
    }).catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [bucket, path, src])
  const refresh = async () => {
    if (retried) { setFailed(true); return }
    setRetried(true)
    try {
      const signed = ok(await db.storage.from(bucket).createSignedUrl(path, 3600))
      if (!signed?.signedUrl) throw new Error('A signed image URL was not returned.')
      setUrl(signed.signedUrl)
    } catch {
      setFailed(true)
    }
  }
  if (failed) return <span className="image-error" role="status">Image unavailable: {alt}</span>
  if (!url) return <span className="image-placeholder" role="img" aria-label={`Loading preview: ${alt}`} />
  return <img className={className} src={url} alt={alt} loading="lazy" decoding="async" style={style} onError={() => { void refresh() }} />
}
