import { NextResponse } from 'next/server'
import { currentAdminId, jsonError } from '@/lib/auth'
import { sql } from '@/lib/db'
import { chatOut } from '@/lib/data'

export const dynamic = 'force-dynamic'
const isUuid = v => /^[0-9a-f-]{36}$/i.test(String(v || ''))

// GET /api/admin/chats        → one row per client who has chatted (last message, unread count)
// GET /api/admin/chats?c=uid  → that client's full thread + requests; marks it read for the team
export async function GET(req) {
  const aid = await currentAdminId()
  if (!aid) return jsonError('Please sign in.', 401)
  const [me] = await sql`select id from team_members where id = ${aid} and active`
  if (!me) return jsonError('Your admin access has been disabled.', 403)
  const c = new URL(req.url).searchParams.get('c')
  const list = await sql`
    select distinct on (m.contractor_id) m.contractor_id, m.sender, m.body, m.ticket_no, m.created_at,
      (select count(*)::int from chat_messages u where u.contractor_id = m.contractor_id and u.to_team and not u.team_seen) as unread
    from chat_messages m order by m.contractor_id, m.id desc`
  const out = { list: list.map(r => ({ c: r.contractor_id, f: r.sender, x: r.body, ref: r.ticket_no || null, at: new Date(r.created_at).getTime(), unread: r.unread })) }
  if (isUuid(c)) {
    await sql`update chat_messages set team_seen = true where contractor_id = ${c} and not team_seen`
    const [msgs, tix] = await Promise.all([
      sql`select * from chat_messages where contractor_id = ${c} order by id`,
      sql`select ticket_no, question, kind, reply from tickets where contractor_id = ${c} order by ticket_no`,
    ])
    out.thread = { c, msgs: msgs.map(chatOut), tix: tix.map(k => ({ no: k.ticket_no, q: k.question, kind: k.kind, reply: k.reply })) }
    const row = out.list.find(r => r.c === c); if (row) row.unread = 0
  }
  return NextResponse.json(out, { headers: { 'Cache-Control': 'no-store' } })
}
