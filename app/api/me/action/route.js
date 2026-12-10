import { NextResponse } from 'next/server'
import { currentUserId, jsonError } from '@/lib/auth'
import { sql } from '@/lib/db'
import { APPST, adminAlert, clean, decodeFile, filingFee, getSettings, isMobile, missingDocs, planOf } from '@/lib/data'

export const dynamic = 'force-dynamic'
const WHEN_EN = { 'Abhi turant': 'Immediately', 'Aaj shaam 5-7 baje': 'Today, 5–7 pm', 'Kal subah 10-12 baje': 'Tomorrow, 10 am–12 pm' }
const ok = (extra = {}) => NextResponse.json({ success: true, ...extra })
const isUuid = v => /^[0-9a-f-]{36}$/i.test(String(v || ''))

async function ensureSaved(uid, t) {
  await sql`insert into saved_tenders (contractor_id, tender_id, saved) values (${uid}, ${t}, false) on conflict do nothing`
}

export async function POST(req) {
  const uid = await currentUserId()
  if (!uid) return jsonError('Please log in.', 401)
  const b = await req.json().catch(() => ({}))
  const [c] = await sql`select * from contractors where id = ${uid}`
  if (!c) return jsonError('Account nahi mila.', 401)

  switch (b.type) {
    case 'signup': {
      const owner = clean(b.owner, 150), firm = clean(b.firm, 150)
      if (!owner || !firm) return jsonError('Apna naam aur firm ka naam dono daalein.')
      await sql`update contractors set owner_name = ${owner}, firm_name = ${firm} where id = ${uid}`
      await adminAlert(`New contractor: ${firm}`, `${owner} · Mobile: +91 ${c.mobile} · 7-day trial started`)
      return ok()
    }
    case 'profile': {
      const name = clean(b.name, 150) || c.firm_name, cls = Math.min(5, Math.max(1, parseInt(b.cls) || c.reg_class)), to = Math.max(0, parseInt(b.turnover) || 0)
      await sql`update contractors set firm_name = ${name}, reg_class = ${cls}, turnover = ${to}, owner_name = ${clean(b.owner, 150) || c.owner_name}, district = ${clean(b.dist, 60) || c.district} where id = ${uid}`
      return ok()
    }
    case 'loc':
      await sql`insert into contractor_locations (contractor_id, name, is_on) values (${uid}, ${clean(b.name, 60)}, ${!!b.on}) on conflict (contractor_id, name) do update set is_on = excluded.is_on`
      return ok()
    case 'alerts': {
      const a = Object.assign({}, c.alerts, { [clean(b.k, 20)]: !!b.v })
      await sql`update contractors set alerts = ${JSON.stringify(a)}::jsonb where id = ${uid}`
      return ok()
    }
    case 'save': {
      if (!isUuid(b.t)) return jsonError('Tender galat hai')
      await sql`insert into saved_tenders (contractor_id, tender_id, saved) values (${uid}, ${b.t}, ${!!b.on}) on conflict (contractor_id, tender_id) do update set saved = excluded.saved`
      return ok()
    }
    case 'step': {
      if (!isUuid(b.t) || !Array.isArray(b.tr)) return jsonError('Galat data')
      await ensureSaved(uid, b.t)
      await sql`update saved_tenders set tracker = ${JSON.stringify(b.tr.slice(0, 6).map(Boolean))}::jsonb where contractor_id = ${uid} and tender_id = ${b.t}`
      return ok()
    }
    case 'boq': {
      if (!isUuid(b.t)) return jsonError('Galat data')
      await ensureSaved(uid, b.t)
      const v = { pct: Number(b.pct) || 0, cost: (Array.isArray(b.cost) ? b.cost : []).slice(0, 20).map(n => Number(n) || 0) }
      await sql`update saved_tenders set boq_inputs = ${JSON.stringify(v)}::jsonb where contractor_id = ${uid} and tender_id = ${b.t}`
      return ok()
    }
    case 'chat': {
      const msgs = (Array.isArray(b.msgs) ? b.msgs : []).slice(0, 4)
      for (const m of msgs) {
        if (!['me', 'ai', 'sys'].includes(m.f)) continue
        const team = m.f === 'me' && !!m.team
        await sql`insert into chat_messages (contractor_id, sender, body, escalate, to_team, team_seen) values (${uid}, ${m.f}, ${clean(m.x, 2000)}, ${!!m.esc}, ${team}, ${!team})`
      }
      return ok()
    }
    case 'chat_clear':
      // Sirf AI wali baat-cheet hatti hai; team ke saath ki chat aur requests bani rehti hain
      await sql`delete from chat_messages where contractor_id = ${uid} and not to_team and ticket_no is null and sender <> 'team'`
      return ok()
    case 'ticket': {
      const q = clean(b.q, 1000); if (!q) return jsonError('Sawaal likhein')
      const t = isUuid(b.t) ? b.t : null, kind = b.kind === 'svc' ? 'svc' : 'q'
      const [k] = await sql`insert into tickets (contractor_id, tender_id, kind, question) values (${uid}, ${t}, ${kind}, ${q}) returning ticket_no`
      // Request chat me card ki tarah jaati hai, taaki team ka jawab usi request se juda dikhe
      if (kind === 'svc' || b.card) await sql`insert into chat_messages (contractor_id, sender, body, ticket_no, to_team, team_seen) values (${uid}, 'me', ${q}, ${k.ticket_no}, true, false)`
      else await sql`insert into chat_messages (contractor_id, sender, body, ticket_no, to_team, team_seen) values (${uid}, 'sys', ${`Sawaal #${k.ticket_no} team ko bhej diya. Jawab isi chat me aayega.`}, ${k.ticket_no}, true, false)`
      await adminAlert(`${kind === 'svc' ? 'Service request' : 'Support query'} #${k.ticket_no}: ${c.firm_name}`, `+91 ${c.mobile} · ${q}`)
      return ok({ no: k.ticket_no })
    }
    case 'apply': {
      if (!isUuid(b.t)) return jsonError('Tender galat hai')
      const [t] = await sql`select * from tenders where id = ${b.t} and status = 'live'`
      if (!t) return jsonError('Ye tender ab available nahi hai')
      const [dup] = await sql`select app_no from applications where contractor_id = ${uid} and tender_id = ${b.t} and stage < 5`
      if (dup) return ok({ no: dup.app_no })
      const mobile = String(b.mobile || '').replace(/\D/g, '')
      if (!isMobile(mobile)) return jsonError('Sahi 10 digit mobile daalein')
      const s = await getSettings(), fee = filingFee(Number(t.value), s.filing_fee_slabs), miss = await missingDocs(uid, t.category)
      const name = clean(b.name, 150) || c.firm_name, when = clean(b.when, 60), note = clean(b.note, 1000)
      const [a] = await sql`insert into applications (contractor_id, tender_id, contact_name, contact_mobile, call_time, note, filing_fee, missing_docs)
        values (${uid}, ${t.id}, ${name}, ${mobile}, ${when}, ${note}, ${fee}, ${JSON.stringify(miss)}::jsonb) returning id, app_no`
      await sql`insert into application_events (application_id, by_team, kind, body) values (${a.id}, false, 'note', ${'Apply request bheji. Call time: ' + when})`
      await adminAlert(`New tender application: ${name} · APP-${a.app_no}`,
        `Contractor: ${name}\nMobile: +91 ${mobile}\nPreferred call time: ${WHEN_EN[when] || when}\nTender: ${t.title}\nDepartment: ${t.department}, ${t.district}\nValue: ₹${Number(t.value).toLocaleString('en-IN')} | EMD: ₹${Number(t.emd).toLocaleString('en-IN')}\nMissing documents: ${miss.map(m => m === 'Last 3 saal ka ITR' ? 'ITR for the last 3 years' : m).join(', ') || 'None'}\nFiling fee: ₹${fee}\nNote: ${note || '-'}`)
      return ok({ no: a.app_no })
    }
    case 'pay_claim': {
      // Asli payment gateway abhi nahi: contractor UPI se pay karke batata hai, team receipt banati hai
      const amt = Math.max(0, parseInt(b.amt) || 0), what = clean(b.what, 200)
      if (b.app) {
        const [a] = await sql`select id, app_no from applications where contractor_id = ${uid} and app_no = ${parseInt(b.app)}`
        if (a) await sql`insert into application_events (application_id, by_team, kind, body) values (${a.id}, false, 'payment', ${`₹${amt} UPI se pay kiya, team check kare (ref: ${clean(b.ref, 60) || '-'})`})`
      }
      await adminAlert(`Payment claim: ${c.firm_name} · ₹${amt}`, `${what.replace('1 mahina', '1 month').replace('Due payment (Hisab)', 'Due payment')} · UPI ref: ${clean(b.ref, 60) || '-'} · +91 ${c.mobile}. Please verify in the bank account and record the receipt under Accounts.`)
      return ok()
    }
    case 'doc_upload': {
      const f = decodeFile(b.file); if (f.error) return jsonError(f.error)
      const e = /^\d{4}-\d{2}-\d{2}$/.test(b.e || '') ? b.e : null
      let docId
      if (isUuid(b.uid)) {
        const [d] = await sql`select id, status, expires_on from documents where id = ${b.uid} and contractor_id = ${uid}`
        if (!d) return jsonError('Document nahi mila')
        const soon = d.expires_on && (new Date(d.expires_on) - Date.now()) / 864e5 <= 30
        if (d.status === 'locked' && !soon) return jsonError('Ye document team ne lock kiya hai. Badalne ke liye team se baat karein.', 403)
        await sql`update documents set file_name = ${f.name}, file_size = ${f.size}, file_type = ${f.type}, status = 'pending', uploaded_by = 'client', reject_note = null, expires_on = coalesce(${e}::date, expires_on), updated_at = now() where id = ${d.id}`
        docId = d.id
      } else {
        const k = clean(b.k, 20) || 'oth', n = clean(b.n, 120) || 'Document'
        ;[{ id: docId }] = await sql`insert into documents (contractor_id, doc_key, doc_name, expires_on, file_name, file_size, file_type, status, uploaded_by) values (${uid}, ${k}, ${n}, ${e}, ${f.name}, ${f.size}, ${f.type}, 'pending', 'client') returning id`
      }
      await sql`insert into document_files (document_id, data) values (${docId}, ${f.buf}) on conflict (document_id) do update set data = excluded.data`
      if (b.req) {
        const [ev] = await sql`select e.id, e.application_id, e.body from application_events e join applications a on a.id = e.application_id where e.id = ${parseInt(b.req)} and a.contractor_id = ${uid} and e.kind = 'doc_request'`
        if (ev) {
          await sql`update application_events set done = true where id = ${ev.id}`
          await sql`insert into application_events (application_id, by_team, kind, body) values (${ev.application_id}, false, 'doc_sent', ${'Document bheja: ' + ev.body + ' (' + f.name + ')'})`
          const [{ left }] = await sql`select count(*)::int as left from application_events where application_id = ${ev.application_id} and kind = 'doc_request' and not coalesce(done, false)`
          if (!left) await sql`update applications set stage = greatest(stage, 2) where id = ${ev.application_id}`
        }
      }
      await adminAlert(`Document review: ${c.firm_name}`, `${f.name} uploaded – please verify and lock`)
      return ok({ uid: docId })
    }
    case 'doc_delete': {
      if (!isUuid(b.uid)) return jsonError('Galat data')
      await sql`delete from documents where id = ${b.uid} and contractor_id = ${uid} and status <> 'locked' and doc_key in ('oth','elic','oem','lab','epf')`
      return ok()
    }
    case 'post': {
      const x = clean(b.x, 1000); if (!x) return jsonError('Detail likhein')
      const ty = ['JV partner chahiye', 'Subcontract dena hai', 'Subcontract kaam chahiye'].includes(b.ty) ? b.ty : 'JV partner chahiye'
      await sql`insert into partner_posts (contractor_id, posted_by, tender_id, post_type, body) values (${uid}, ${c.firm_name + (c.district ? ', ' + c.district : '')}, ${isUuid(b.t) ? b.t : null}, ${ty}, ${x})`
      return ok()
    }
    case 'interest': {
      if (!isUuid(b.post)) return jsonError('Galat data')
      await sql`insert into partner_interests (post_id, contractor_id) values (${b.post}, ${uid}) on conflict do nothing`
      const [p] = await sql`select posted_by, body from partner_posts where id = ${b.post}`
      if (p) await adminAlert(`JV/Subcontract interest: ${c.firm_name}`, `+91 ${c.mobile} showed interest in the post by "${p.posted_by}": ${p.body.slice(0, 120)}`)
      return ok()
    }
    case 'team_add': {
      const m = String(b.m || '').replace(/\D/g, ''); if (!isMobile(m)) return jsonError('Sahi 10 digit mobile daalein')
      await sql`insert into contractor_users (contractor_id, name, mobile, role) values (${uid}, ${clean(b.n, 100) || 'Member'}, ${m}, ${clean(b.r, 40) || 'Munshi'})`
      return ok()
    }
    case 'team_del':
      if (isUuid(b.uid)) await sql`delete from contractor_users where id = ${b.uid} and contractor_id = ${uid}`
      return ok()
    default:
      return jsonError('Unknown action')
  }
}
