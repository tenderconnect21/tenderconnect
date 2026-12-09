import { currentAdminId, currentUserId, jsonError } from '@/lib/auth'
import { sql } from '@/lib/db'

export const dynamic = 'force-dynamic'

// Document file dekhna: sirf us contractor ko ya admin team ko
export async function GET(req, { params }) {
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/i.test(id)) return jsonError('Not found', 404)
  const [d] = await sql`select d.contractor_id, d.file_name, d.file_type, f.data from documents d join document_files f on f.document_id = d.id where d.id = ${id}`
  if (!d) return jsonError('File nahi mili', 404)
  const user = await currentUserId(), admin = user === d.contractor_id ? null : await currentAdminId()
  if (user !== d.contractor_id && !admin) return jsonError('Permission nahi hai', 403)
  const safeName = String(d.file_name || 'document').replace(/[^\w.\- ]+/g, '_')
  return new Response(d.data, { headers: {
    'Content-Type': d.file_type || 'application/octet-stream',
    'Content-Disposition': `inline; filename="${safeName}"`,
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; plugin-types application/pdf",
  } })
}
