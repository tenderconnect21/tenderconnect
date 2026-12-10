import { NextResponse } from 'next/server'
import { currentUserId, jsonError } from '@/lib/auth'
import { sql } from '@/lib/db'
import { chatOut } from '@/lib/data'

export const dynamic = 'force-dynamic'

// GET /api/me/chat          → full thread + tickets; marks team replies as read
// GET /api/me/chat?peek=1   → only the unread count (for the Ask badge)
export async function GET(req) {
  const uid = await currentUserId()
  if (!uid) return jsonError('Please log in.', 401)
  const peek = new URL(req.url).searchParams.get('peek')
  if (peek) {
    const [{ n }] = await sql`select count(*)::int as n from chat_messages where contractor_id = ${uid} and sender = 'team' and not client_seen`
    return NextResponse.json({ unread: n }, { headers: { 'Cache-Control': 'no-store' } })
  }
  await sql`update chat_messages set client_seen = true where contractor_id = ${uid} and not client_seen`
  const [chat, tickets] = await Promise.all([
    sql`select * from chat_messages where contractor_id = ${uid} order by id`,
    sql`select ticket_no, question, tender_id, reply, kind from tickets where contractor_id = ${uid} order by ticket_no`,
  ])
  return NextResponse.json({
    chat: chat.map(chatOut),
    tickets: tickets.map(k => ({ no: k.ticket_no, q: k.question, t: k.tender_id, reply: k.reply, kind: k.kind })),
  }, { headers: { 'Cache-Control': 'no-store' } })
}
