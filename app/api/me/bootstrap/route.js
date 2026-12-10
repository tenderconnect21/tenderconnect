import { NextResponse } from 'next/server'
import { currentUserId, jsonError } from '@/lib/auth'
import { sql } from '@/lib/db'
import { getSettings, planOf, tenderOut, iso, ms, chatOut } from '@/lib/data'

export const dynamic = 'force-dynamic'

export async function GET() {
  const uid = await currentUserId()
  if (!uid) return jsonError('Please log in.', 401)
  const [c] = await sql`select * from contractors where id = ${uid}`
  if (!c) return jsonError('Account nahi mila. Dobara login karein.', 401)

  const [settings, locs, tenders, saved, chat, tickets, apps, events, docs, bills, rcpts, team, posts, interests] = await Promise.all([
    getSettings(),
    sql`select name, is_on from contractor_locations where contractor_id = ${uid}`,
    sql`select * from tenders where (status = 'live' and bid_end_at > now() - interval '1 day') or id in (select tender_id from applications where contractor_id = ${uid}) order by bid_end_at`,
    sql`select tender_id, tracker, boq_inputs, saved from saved_tenders where contractor_id = ${uid}`,
    sql`select * from chat_messages where contractor_id = ${uid} order by id`,
    sql`select ticket_no, question, tender_id, reply, kind from tickets where contractor_id = ${uid} order by ticket_no`,
    sql`select * from applications where contractor_id = ${uid} order by app_no`,
    sql`select e.* from application_events e join applications a on a.id = e.application_id where a.contractor_id = ${uid} order by e.id`,
    sql`select id, doc_key, doc_name, expires_on, file_name, file_size, file_type, status, reject_note, uploaded_by, updated_at from documents where contractor_id = ${uid} order by created_at`,
    sql`select bill_no, bill_date, description, taxable, gst from bills where contractor_id = ${uid} and not cancelled order by bill_date, created_at`,
    sql`select receipt_no, receipt_date, amount, mode, reference from receipts where contractor_id = ${uid} order by receipt_date, created_at`,
    sql`select id, name, mobile, role from contractor_users where contractor_id = ${uid} order by created_at`,
    sql`select id, contractor_id, posted_by, tender_id, post_type, body from partner_posts where active order by created_at`,
    sql`select post_id from partner_interests where contractor_id = ${uid}`,
  ])
  const p = planOf(c)
  const on = { Central: false }
  for (const l of locs) on[l.name] = l.is_on
  const out = {
    user: { name: c.firm_name, owner: c.owner_name || '', mobile: c.mobile, cls: c.reg_class, turnover: Number(c.turnover), dist: c.district || '' },
    plan: p.plan, planDays: p.days, sub: p.plan === 'pro' ? new Date(p.until).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }) : null,
    on, alerts: c.alerts, remindAt: c.remind_at ? ms(c.remind_at) : 0,
    tenders: tenders.map(tenderOut),
    saved: saved.filter(s => s.saved).map(s => s.tender_id),
    track: Object.fromEntries(saved.map(s => [s.tender_id, s.tracker])),
    boq: Object.fromEntries(saved.filter(s => s.boq_inputs).map(s => [s.tender_id, s.boq_inputs])),
    chat: chat.map(chatOut), chatUnread: chat.filter(m => m.sender === 'team' && !m.client_seen).length,
    tickets: tickets.map(k => ({ no: k.ticket_no, q: k.question, t: k.tender_id, reply: k.reply, kind: k.kind })),
    apps: apps.map(a => {
      const ev = events.filter(e => e.application_id === a.id)
      return { no: a.app_no, t: a.tender_id, name: a.contact_name, mobile: a.contact_mobile, when: a.call_time, note: a.note || '', fee: a.filing_fee, miss: a.missing_docs,
        at: ms(a.created_at), st: a.stage, staff: a.assigned_to || '', paid: a.fee_paid, result: a.result,
        log: ev.filter(e => e.kind !== 'doc_request').map(e => ({ at: ms(e.created_at), x: e.body, by: e.by_team ? 'team' : 'me' }))
          .concat(ev.filter(e => e.kind === 'doc_request').map(e => ({ at: ms(e.created_at), x: 'Document maanga: ' + e.body, by: 'team' }))).sort((x, y) => x.at - y.at),
        req: ev.filter(e => e.kind === 'doc_request').map(e => ({ id: e.id, n: e.body, done: !!e.done })) }
    }),
    vault: docs.map(d => ({ uid: d.id, k: d.doc_key, n: d.doc_name, e: d.expires_on ? iso(d.expires_on) : '', st: d.status, by: d.uploaded_by || '', note: d.reject_note || '', at: ms(d.updated_at),
      file: d.file_name ? { name: d.file_name, size: d.file_size, type: d.file_type } : null })),
    bills: bills.map(b => ({ no: b.bill_no, d: iso(b.bill_date), desc: b.description, tx: Number(b.taxable), gst: Number(b.gst) })),
    rcpts: rcpts.map(r => ({ no: r.receipt_no, d: iso(r.receipt_date), amt: Number(r.amount), mode: r.mode, ref: r.reference || '' })),
    team: [{ n: c.firm_name + ' (Owner)', m: c.mobile, r: 'Owner' }, ...team.map(m => ({ uid: m.id, n: m.name, m: m.mobile, r: m.role }))],
    posts: posts.map(x => ({ uid: x.id, ty: x.post_type, by: x.posted_by, t: x.tender_id, x: x.body, mine: x.contractor_id === uid })),
    interest: interests.map(i => i.post_id),
    settings: { firm: settings.firm, price: settings.subscription_price, slabs: settings.filing_fee_slabs },
  }
  return NextResponse.json(out, { headers: { 'Cache-Control': 'no-store' } })
}
