import { AwsClient } from 'aws4fetch'

// Cloudflare R2 (S3-compatible). Env: R2_ENDPOINT, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET
// Agar R2 set nahi hai to documents pehle ki tarah database me hi save hote hain.
export const r2Enabled = () => !!(process.env.R2_ENDPOINT && process.env.R2_ACCESS_KEY_ID && process.env.R2_SECRET_ACCESS_KEY && process.env.R2_BUCKET)

let client = null
const r2 = () => client || (client = new AwsClient({ accessKeyId: process.env.R2_ACCESS_KEY_ID, secretAccessKey: process.env.R2_SECRET_ACCESS_KEY, service: 's3', region: 'auto' }))
const url = key => `${process.env.R2_ENDPOINT.replace(/\/+$/, '')}/${process.env.R2_BUCKET}/${key.split('/').map(encodeURIComponent).join('/')}`

export const docKey = (contractorId, docId) => `docs/${contractorId}/${docId}-${Date.now()}`

// Database se aayi bytea alag-alag roop me mil sakti hai (Buffer, Uint8Array, '\\x..' hex string); sab ko bytes me badlo
export function toBytes(v) {
  if (v == null) return Buffer.alloc(0)
  if (Buffer.isBuffer(v)) return v
  if (v instanceof Uint8Array) return Buffer.from(v.buffer, v.byteOffset, v.byteLength)
  if (v instanceof ArrayBuffer) return Buffer.from(v)
  if (typeof v === 'string') return v.startsWith('\\x') ? Buffer.from(v.slice(2), 'hex') : Buffer.from(v, 'binary')
  if (Array.isArray(v?.data)) return Buffer.from(v.data)
  return Buffer.from(v)
}

export async function r2Put(key, buf, type) {
  const bytes = toBytes(buf)
  if (!bytes.length) throw new Error(`file is empty (received ${Object.prototype.toString.call(buf)})`)
  const body = Uint8Array.from(bytes)
  // Pehle sign, phir saade fetch se bhejte hain: body ek simple byte array rehti hai, isliye Content-Length hamesha jaata hai
  const signed = await r2().sign(url(key), { method: 'PUT', body, headers: { 'Content-Type': type || 'application/octet-stream', 'Content-Length': String(body.byteLength) } })
  const headers = Object.fromEntries(signed.headers.entries())
  const res = await fetch(signed.url, { method: 'PUT', headers, body })
  if (!res.ok) throw new Error(`R2 upload failed (${res.status}, ${body.byteLength} bytes): ${(await res.text()).slice(0, 200)}`)
}
export async function r2Get(key) {
  const res = await r2().fetch(url(key))
  if (!res.ok) throw new Error(`R2 download failed (${res.status})`)
  return res
}
export async function r2Delete(key) {
  const res = await r2().fetch(url(key), { method: 'DELETE' })
  if (!res.ok && res.status !== 404) throw new Error(`R2 delete failed (${res.status})`)
}

// File save karna: R2 chalu ho to wahan, warna database me
export async function saveDocFile(sql, contractorId, docId, f) {
  const [old] = await sql`select r2_key from document_files where document_id = ${docId}`
  if (r2Enabled()) {
    const key = docKey(contractorId, docId)
    let okR2 = true
    try { await r2Put(key, f.buf, f.type) } catch (e) { okR2 = false; console.error('[storage] R2 upload failed, saving in database instead:', e.message) }
    if (okR2) {
      await sql`insert into document_files (document_id, data, r2_key) values (${docId}, null, ${key}) on conflict (document_id) do update set data = null, r2_key = excluded.r2_key`
      if (old && old.r2_key && old.r2_key !== key) await r2Delete(old.r2_key).catch(() => {})
      return
    }
  }
  {
    await sql`insert into document_files (document_id, data, r2_key) values (${docId}, ${f.buf}, null) on conflict (document_id) do update set data = excluded.data, r2_key = null`
  }
}
