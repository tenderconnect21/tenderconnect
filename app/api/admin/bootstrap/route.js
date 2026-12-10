import { NextResponse } from 'next/server'
import { currentAdminId, jsonError } from '@/lib/auth'
import { sql } from '@/lib/db'
import { getSettings, planOf, tenderOut, iso, ms } from '@/lib/data'

export const dynamic = 'force-dynamic'

export async function GET() {
  const aid = await currentAdminId()
  if (!aid) return jsonError('Please sign in.', 401)
  const [me] = await sql`select name, role, mobile from team_members where id = ${aid} and active`
  if (!me) return jsonError('Your admin access has been disabled.', 403)
  const [settings, clients, tenders, apps, events, docs, bills, rcpts, tix, staff, alerts] = await Promise.all([
    getSettings(),
    sql`select * from contractors order by created_at desc`,
    sql`select * from tenders where bid_end_at > now() - interval '30 days' or id in (select tender_id from applications) order by created_at desc limit 1000`,
    sql`select * from applications order by app_no`,
    sql`select * from application_events order by id`,
    sql`select id, contractor_id, doc_key, doc_name, expires_on, file_name, file_size, file_type, status, reject_note, uploaded_by, updated_at from documents order by updated_at`,
    sql`select bill_no, contractor_id, bill_date, description, taxable, gst from bills where not cancelled order by bill_date, created_at`,
    sql`select receipt_no, contractor_id, receipt_date, amount, mode, reference from receipts order by receipt_date, created_at`,
    sql`select ticket_no, contractor_id, question, reply, created_at from tickets order by ticket_no`,
    sql`select id, name, mobile, role, work from team_members where active order by created_at`,
    sql`select title, body, created_at from admin_alerts order by id desc limit 100`,
  ])
  return NextResponse.json({
    me: { name: me.name, role: me.role },
    clients: clients.map(c => { const p = planOf(c); return { uid: c.id, name: c.firm_name, owner: c.owner_name || '', mobile: c.mobile, dist: c.district || '—', cls: c.reg_class, to: Number(c.turnover), plan: p.plan, days: p.days, joined: ms(c.created_at), note: c.internal_note || '', lead: c.lead_status } }),
    tenders: tenders.map(tenderOut),
    apps: apps.map(a => { const ev = events.filter(e => e.application_id === a.id); return { no: a.app_no, c: a.contractor_id, t: a.tender_id, st: a.stage, staff: a.assigned_to || '', at: ms(a.created_at), fee: a.filing_fee, paid: a.fee_paid, result: a.result, when: a.call_time || '', note: a.note || '', name: a.contact_name, mobile: a.contact_mobile, miss: a.missing_docs,
      req: ev.filter(e => e.kind === 'doc_request').map(e => ({ n: e.body, done: !!e.done })), log: ev.map(e => ({ at: ms(e.created_at), x: e.kind === 'doc_request' ? 'Document requested: ' + e.body : e.body, by: e.by_team ? 't' : 'c' })) } }),
    docs: docs.map(d => ({ uid: d.id, c: d.contractor_id, k: d.doc_key, n: d.doc_name, st: d.status, by: d.uploaded_by || '', note: d.reject_note || '', at: ms(d.updated_at), e: d.expires_on ? iso(d.expires_on) : '', file: d.file_name ? { name: d.file_name, size: d.file_size, type: d.file_type } : null })),
    bills: bills.map(b => ({ no: b.bill_no, c: b.contractor_id, d: iso(b.bill_date), desc: b.description, tx: Number(b.taxable), gst: Number(b.gst) })),
    rcpts: rcpts.map(r => ({ no: r.receipt_no, c: r.contractor_id, d: iso(r.receipt_date), amt: Number(r.amount), mode: r.mode, ref: r.reference || '' })),
    tix: tix.map(k => ({ no: k.ticket_no, c: k.contractor_id, q: k.question, at: ms(k.created_at), reply: k.reply })),
    staff: staff.map(s => ({ uid: s.id, n: s.name, m: s.mobile, r: s.work || s.role, role: s.role })),
    mails: alerts.map(a => ({ at: ms(a.created_at), sub: a.title, body: a.body || '' })),
    set: { email: settings.alert_email || '', wa: settings.alert_whatsapp || '', sla: settings.sla_minutes || 30, slabs: settings.filing_fee_slabs, price: settings.subscription_price, firm: settings.firm },
  }, { headers: { 'Cache-Control': 'no-store' } })
}
