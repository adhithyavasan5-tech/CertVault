import { createClient } from '@supabase/supabase-js'
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL, supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY
if (!supabaseUrl || !supabaseAnonKey) throw new Error('Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY before starting CertVault.')
export const db = createClient(supabaseUrl, supabaseAnonKey)
export type Cert = { id: string; title: string; category: string; deleted_at: string | null; issuer: string; issued_on: string | null; favourite: boolean; created_at: string; pages?: Page[] }
export type Page = { id: string; certificate_id: string; path: string; position: number; rotation: number; original_path: string | null }
export const categories = ['Education', 'Professional', 'Achievement', 'Identity', 'Other']
export function ok<R extends { data: unknown; error: { message: string } | null }>(r: R): R['data'] {
  if (r.error) throw new Error(r.error.message)
  return r.data
}
export async function validateImageFile(file: File, maxBytes: number, types: readonly string[]) {
  if (!types.includes(file.type) || file.size === 0 || file.size > maxBytes) {
    throw new Error(`${file.name}: use an allowed image type up to ${Math.round(maxBytes / 1048576)} MB.`)
  }
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer())
  const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
  const png = bytes.slice(0, 8).join(',') === '137,80,78,71,13,10,26,10'
  const webp = String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP'
  if ((file.type === 'image/jpeg' && !jpeg) || (file.type === 'image/png' && !png) || (file.type === 'image/webp' && !webp)) {
    throw new Error(`${file.name}: the file contents do not match its image type.`)
  }
}
export async function upload(certId: string, files: File[], start = 0, originals: File[] = files, onProgress?: (completed: number, total: number) => void) {
  const all = [...new Set([...files, ...originals])]
  for (const file of all) await validateImageFile(file, 10485760, ['image/jpeg', 'image/png'])
  const user = ok(await db.auth.getUser()).user
  if (!user) throw new Error('Sign in before uploading certificate pages.')
  for (const [i, f] of files.entries()) {
    const path = `${user.id}/${certId}/${crypto.randomUUID()}`
    const original = originals[i] !== f ? `${path}-original` : null, sent: string[] = []
    for (const [key, body] of [[path, f], [original, originals[i]]] as const) if (key) {
      const u = await db.storage.from('certificates').upload(key, body, { contentType: body.type })
      if (u.error) {
        let error = u.error.message
        const cleanup = await db.storage.from('certificates').remove([...sent, key])
        if (cleanup.error) {
          error += ` Cleanup failed: ${cleanup.error.message}`
        }
        throw new Error(error)
      }
      sent.push(key)
    }
    const r = await db.from('pages').insert({ certificate_id: certId, path, original_path: original, position: start + i })
    if (r.error) {
      const rowCleanup = await db.from('pages').delete().eq('certificate_id', certId).eq('path', path)
      const cleanup = await db.storage.from('certificates').remove(sent)
      const cleanupErrors = [rowCleanup.error?.message, cleanup.error?.message].filter(Boolean)
      throw new Error(cleanupErrors.length ? `${r.error.message} Cleanup failed: ${cleanupErrors.join('; ')}` : r.error.message)
    }
    onProgress?.(i + 1, files.length)
  }
}
