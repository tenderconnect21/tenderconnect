import { NextResponse } from 'next/server'
import { currentAdminId, jsonError } from '@/lib/auth'
import { sql } from '@/lib/db'
import { APPST, addBill, addReceipt, clean, decodeFile, isMobile } from '@/lib/data'

export const dynamic = 'force-dynamic'
const ok = (extra = {}) => NextResponse.json({ success: true, ...extra })
const isUuid = v => /^[0-9a-f-]{36}$/i.test(String(v || ''))

async function appByNo(no) {
  const [a] = await sql`select * from applications where app_no = ${parseInt(no) || 0}`
  return a
}
// Team ki taraf se client ki Ask chat me message (client ko notification badge milta hai)
const teamMsg = (c, body, staff) => sql`insert into chat_messages (contractor_id, sender, body, staff, client_seen) values (${c}, 'team', ${body}, ${staff === 'Owner' ? null : staff}, false)`
const ev = (appId, kind, body, done = null) => sql`insert into application_events (application_id, by_team, kind, body, done) values (${appId}, true, ${kind}, ${body}, ${done})`

export async function POST(req) {
  const aid = await currentAdminId()
  if (!aid) return jsonError('Please sign in.', 401)
  const [me] = await sql`select id, name, role from team_members where id = ${aid} and active`
  if (!me) return jsonError('Your admin access has been disabled.', 403)
  const b = await req.json().catch(() => ({}))

  switch (b.type) {
    case 'app_stage': {
      const a = await appByNo(b.no); if (!a) return jsonError('Application not found.')
      const st = Math.min(5, Math.max(0, parseInt(b.st) || 0))
      await sql`update applications set stage = ${st} where id = ${a.id}`
      await ev(a.id, 'status', 'Status update: ' + APPST[st])
      return ok()
    }
    case 'app_assign': {
      const a = await appByNo(b.no); if (!a) return jsonError('Application not found.')
      const s = clean(b.staff, 60)
      await sql`update applications set assigned_to = ${s || null} where id = ${a.id}`
      if (s) await ev(a.id, 'note', s + ' aapka case dekh rahe hain')
      return ok()
    }
    case 'app_msg': {
      const a = await appByNo(b.no); if (!a) return jsonError('Application not found.')
      const x = clean(b.x, 1000); if (!x) return jsonError('Please enter a message.')
      await ev(a.id, 'note', x)
      await teamMsg(a.contractor_id, `[APP-${a.app_no}] ${x}`, me.name)
      if (a.stage === 0) await sql`update applications set stage = 1 where id = ${a.id}`
      return ok()
    }
    case 'app_docreq': {
      const a = await appByNo(b.no); if (!a) return jsonError('Application not found.')
      const docs = [...new Set((Array.isArray(b.docs) ? b.docs : [b.x]).map(d => clean(d, 200)).filter(Boolean))].slice(0, 15)
      if (!docs.length) return jsonError('Please select at least one document.')
      for (const d of docs) await ev(a.id, 'doc_request', d, false)
      await teamMsg(a.contractor_id, `[APP-${a.app_no}] Document maanga gaya: ${docs.join(', ')}. Ise "Meri applications" me upload karein.`, me.name)
      const note = clean(b.note, 1000); if (note) await teamMsg(a.contractor_id, `[APP-${a.app_no}] ${note}`, me.name)
      if (a.stage === 0) await sql`update applications set stage = 1 where id = ${a.id}`
      return ok()
    }
    case 'app_bill': {
      const a = await appByNo(b.no); if (!a) return jsonError('Application not found.')
      const [t] = await sql`select title from tenders where id = ${a.tender_id}`
      const [dup] = await sql`select bill_no from bills where contractor_id = ${a.contractor_id} and not cancelled and description like ${'%(APP-' + a.app_no + ')'}`
      if (dup) return jsonError(`Filing fee invoice ${dup.bill_no} has already been raised for this application.`)
      const tx = Math.round(a.filing_fee / 1.18)
      const bill = await addBill(a.contractor_id, `Tender filing fee: ${t.title.slice(0, 60)} (APP-${a.app_no})`, tx, true)
      await ev(a.id, 'note', `Filing fee ka bill bana: ${bill.no}, ₹${bill.total}. Hisab me dekhein aur UPI se pay karein.`)
      await teamMsg(a.contractor_id, `[APP-${a.app_no}] Filing fee ka bill bana: ${bill.no}, ₹${Number(bill.total).toLocaleString('en-IN')}. Hisab me dekhein aur UPI se pay karein.`, me.name)
      if (a.stage === 0) await sql`update applications set stage = 1 where id = ${a.id}`
      return ok()
    }
    case 'app_paid': {
      const a = await appByNo(b.no); if (!a) return jsonError('Application not found.')
      await sql`update applications set fee_paid = true, stage = greatest(stage, 3) where id = ${a.id}`
      await ev(a.id, 'payment', 'Filing fee mil gayi. Dhanyavaad!')
      return ok()
    }
    case 'app_result': {
      const a = await appByNo(b.no); if (!a) return jsonError('Application not found.')
      const r = b.r === 'won' ? 'won' : 'lost'
      await sql`update applications set result = ${r}, stage = 5 where id = ${a.id}`
      await ev(a.id, 'result', r === 'won' ? 'Result: Aap L1 aaye! Tender aapko mila.' : 'Result: Is baar tender nahi mila.')
      return ok()
    }
    case 'doc_lock':
      if (!isUuid(b.uid)) return jsonError('Invalid request.')
      await sql`update documents set status = 'locked', reject_note = null, reviewed_by = ${me.id}, reviewed_at = now(), updated_at = now() where id = ${b.uid} and file_name is not null`
      return ok()
    case 'doc_reject':
      if (!isUuid(b.uid)) return jsonError('Invalid request.')
      await sql`update documents set status = 'rejected', reject_note = ${clean(b.note, 200) || 'Document saaf nahi hai'}, reviewed_by = ${me.id}, reviewed_at = now(), updated_at = now() where id = ${b.uid}`
      return ok()
    case 'doc_unlock':
      if (!isUuid(b.uid)) return jsonError('Invalid request.')
      await sql`update documents set status = 'pending', updated_at = now() where id = ${b.uid}`
      return ok()
    case 'doc_upload': {
      if (!isUuid(b.c)) return jsonError('Please select a client.')
      const f = decodeFile(b.file); if (f.error) return jsonError(f.error)
      const k = clean(b.k, 20) || 'oth', n = clean(b.n, 120) || 'Document', e = /^\d{4}-\d{2}-\d{2}$/.test(b.e || '') ? b.e : null
      let [d] = k === 'oth' ? [] : await sql`select id from documents where contractor_id = ${b.c} and doc_key = ${k} order by created_at limit 1`
      if (d) await sql`update documents set doc_name = ${n}, expires_on = ${e}, file_name = ${f.name}, file_size = ${f.size}, file_type = ${f.type}, status = 'locked', uploaded_by = 'team', reject_note = null, reviewed_by = ${me.id}, reviewed_at = now(), updated_at = now() where id = ${d.id}`
      else [d] = await sql`insert into documents (contractor_id, doc_key, doc_name, expires_on, file_name, file_size, file_type, status, uploaded_by, reviewed_by, reviewed_at) values (${b.c}, ${k}, ${n}, ${e}, ${f.name}, ${f.size}, ${f.type}, 'locked', 'team', ${me.id}, now()) returning id`
      await sql`insert into document_files (document_id, data) values (${d.id}, ${f.buf}) on conflict (document_id) do update set data = excluded.data`
      return ok()
    }
    case 'bill_add': {
      if (!isUuid(b.c)) return jsonError('Please select a client.')
      const tx = Math.max(0, parseInt(b.tx) || 0); if (!tx) return jsonError('Please enter an amount.')
      const bill = await addBill(b.c, clean(b.desc, 300) || 'Service', tx, !!b.gst)
      return ok(bill)
    }
    case 'rcpt_add': {
      if (!isUuid(b.c)) return jsonError('Please select a client.')
      const amt = Math.max(0, parseInt(b.amt) || 0); if (!amt) return jsonError('Please enter an amount.')
      const r = await addReceipt(b.c, amt, clean(b.mode, 30) || 'UPI', clean(b.ref, 80))
      return ok(r)
    }
    case 'bill_cancel': {
      const no = clean(b.no, 40); if (!no) return jsonError('Invalid request.')
      const [x] = await sql`update bills set cancelled = true where bill_no = ${no} and not cancelled returning bill_no`
      if (!x) return jsonError('Invoice not found or already cancelled.')
      return ok()
    }
    case 'remind':
      if (!isUuid(b.c)) return jsonError('Invalid request.')
      await sql`update contractors set remind_at = now() where id = ${b.c}`
      return ok()
    case 'ticket_reply': {
      const x = clean(b.x, 2000); if (!x) return jsonError('Please enter a reply.')
      const [k] = await sql`update tickets set reply = ${x}, replied_at = now() where ticket_no = ${parseInt(b.no) || 0} returning contractor_id`
      if (k) {
        await sql`insert into chat_messages (contractor_id, sender, body, ticket_no, staff, client_seen) values (${k.contractor_id}, 'team', ${x}, ${parseInt(b.no) || null}, ${me.name === 'Owner' ? null : me.name}, false)`
        await sql`update chat_messages set team_seen = true where contractor_id = ${k.contractor_id} and not team_seen`
      }
      return ok()
    }
    case 'chat_send': {
      if (!isUuid(b.c)) return jsonError('Please select a client.')
      const x = clean(b.x, 2000); if (!x) return jsonError('Please enter a message.')
      const ref = parseInt(b.ref) || null
      if (ref) {
        const [k] = await sql`select ticket_no from tickets where ticket_no = ${ref} and contractor_id = ${b.c}`
        if (!k) return jsonError('Request not found for this client.')
        await sql`update tickets set reply = coalesce(reply, ${x}), replied_at = coalesce(replied_at, now()) where ticket_no = ${ref}`
      }
      await sql`insert into chat_messages (contractor_id, sender, body, ticket_no, staff, client_seen) values (${b.c}, 'team', ${x}, ${ref}, ${me.name === 'Owner' ? null : me.name}, false)`
      await sql`update chat_messages set team_seen = true where contractor_id = ${b.c} and not team_seen`
      return ok()
    }
    case 'tender_publish':
      if (!isUuid(b.uid)) return jsonError('Invalid request.')
      await sql`update tenders set status = 'live' where id = ${b.uid}`
      return ok()
    case 'tender_add': {
      const title = clean(b.title, 300), dept = clean(b.dept, 200), val = Math.max(0, parseInt(b.val) || 0), days = Math.min(120, Math.max(1, parseInt(b.days) || 10))
      if (!title || !dept || !val) return jsonError('Please enter the title, department and value.')
      const level = ['Central', 'State', 'Local'].includes(b.level) ? b.level : 'State', cat = ['Civil', 'Electrical', 'Supply'].includes(b.cat) ? b.cat : 'Civil'
      await sql`insert into tenders (source, source_ref, title, department, level, state, district, category, value, emd, tender_fee, bid_end_at, min_class, min_turnover, ai_summary, status)
        values ('Manual', ${'M' + Date.now()}, ${title}, ${dept}, ${level}, ${clean(b.state, 60) || 'Bihar'}, ${clean(b.dist, 60) || 'Patna'}, ${cat}, ${val}, ${Math.round(val * 0.02)}, ${parseInt(b.fee) || 0},
          now() + make_interval(days => ${days}::int), ${Math.min(5, Math.max(1, parseInt(b.cls) || 5))}, ${Math.max(0, parseInt(b.minTO) || 0)}, ${clean(b.sum, 1000) || null}, 'live')`
      return ok()
    }
    case 'lead':
      if (!isUuid(b.c)) return jsonError('Invalid request.')
      await sql`update contractors set lead_status = ${clean(b.v, 30)} where id = ${b.c}`
      return ok()
    case 'plan_pro': {
      if (!isUuid(b.c)) return jsonError('Invalid request.')
      const months = Math.min(12, Math.max(1, parseInt(b.months) || 1))
      await sql`update contractors set plan = 'pro', pro_until = greatest(coalesce(pro_until, now()), now()) + make_interval(months => ${months}::int), lead_status = 'Converted' where id = ${b.c}`
      return ok()
    }
    case 'client_note':
      if (!isUuid(b.c)) return jsonError('Invalid request.')
      await sql`update contractors set internal_note = ${clean(b.x, 2000)} where id = ${b.c}`
      return ok()
    case 'staff_add': {
      if (me.role !== 'owner') return jsonError('Only the owner can add staff.', 403)
      const m = String(b.m || '').replace(/\D/g, ''); if (!isMobile(m)) return jsonError('Please enter a valid 10-digit mobile number.')
      await sql`insert into team_members (name, mobile, role, work) values (${clean(b.n, 80) || 'Staff'}, ${m}, 'staff', ${clean(b.r, 80)}) on conflict (mobile) do update set active = true, name = excluded.name, work = excluded.work`
      return ok()
    }
    case 'settings': {
      if (me.role !== 'owner') return jsonError('Only the owner can change settings.', 403)
      const put = (k, v) => sql`insert into settings (key, value) values (${k}, ${JSON.stringify(v)}::jsonb) on conflict (key) do update set value = excluded.value`
      await put('alert_email', clean(b.email, 120)); await put('alert_whatsapp', String(b.wa || '').replace(/\D/g, '').slice(0, 10))
      await put('sla_minutes', Math.max(5, parseInt(b.sla) || 30)); await put('subscription_price', Math.max(1, parseInt(b.price) || 199))
      if (Array.isArray(b.slabs) && b.slabs.length === 4) await put('filing_fee_slabs', b.slabs.map(n => Math.max(0, parseInt(n) || 0)))
      return ok()
    }
    default:
      return jsonError('Unknown action')
  }
}
