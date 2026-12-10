import { NextResponse } from 'next/server'
import { currentAdminId, jsonError } from '@/lib/auth'
import { sql } from '@/lib/db'
import { r2Delete, r2Enabled, r2Get, r2Put } from '@/lib/storage'

export const dynamic = 'force-dynamic'

// GET: kahan kitni files hain. POST: R2 test (upload, padhna, delete) + purani DB files R2 me shift karna
async function guard() {
  const aid = await currentAdminId()
  if (!aid) return [null, jsonError('Please sign in.', 401)]
  const [me] = await sql`select role from team_members where id = ${aid} and active`
  if (!me) return [null, jsonError('Your admin access has been disabled.', 403)]
  return [me, null]
}
async function stats() {
  const [r] = await sql`select count(*) filter (where r2_key is not null)::int as in_r2, count(*) filter (where r2_key is null and data is not null)::int as in_db,
    coalesce(sum(octet_length(data)), 0)::bigint as db_bytes from document_files`
  return { enabled: r2Enabled(), bucket: process.env.R2_BUCKET || '', inR2: r.in_r2, inDb: r.in_db, dbBytes: Number(r.db_bytes) }
}
export async function GET() {
  const [, err] = await guard(); if (err) return err
  return NextResponse.json(await stats(), { headers: { 'Cache-Control': 'no-store' } })
}
export async function POST(req) {
  const [me, err] = await guard(); if (err) return err
  if (me.role !== 'owner') return jsonError('Only the owner can manage storage.', 403)
  if (!r2Enabled()) return jsonError('Cloudflare R2 is not configured yet.')
  const b = await req.json().catch(() => ({}))
  try {
    const key = `healthcheck/${Date.now()}.txt`
    await r2Put(key, Buffer.from('ok'), 'text/plain')
    const txt = await (await r2Get(key)).text()
    await r2Delete(key)
    if (txt !== 'ok') throw new Error('Read-back mismatch')
  } catch (e) { return jsonError('R2 test failed: ' + e.message, 502) }
  let moved = 0
  if (b.migrate) {
    const rows = await sql`select f.document_id, f.data, d.contractor_id, d.file_type from document_files f join documents d on d.id = f.document_id where f.r2_key is null and f.data is not null limit 25`
    for (const r of rows) {
      const key = `docs/${r.contractor_id}/${r.document_id}-${Date.now()}`
      try { await r2Put(key, r.data, r.file_type); await sql`update document_files set r2_key = ${key}, data = null where document_id = ${r.document_id}`; moved++ }
      catch (e) { return jsonError(`Moved ${moved} files, then failed: ${e.message}`, 502) }
    }
  }
  return NextResponse.json({ success: true, moved, ...(await stats()) })
}
