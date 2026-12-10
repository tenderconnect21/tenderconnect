import { sql } from './db'

export const DAY = 864e5
export const APPST = ['Request aayi', 'Team ne contact kiya', 'Documents mil gaye', 'Filing fee paid', 'Bid submit ho gayi', 'Result aaya']
export const BASE_DOCS = [['gst', 'GST registration'], ['pan', 'PAN'], ['reg', 'PWD registration'], ['dsc', 'Class-3 DSC'], ['itr', 'ITR (last 3 years)'], ['to', 'CA turnover certificate'], ['exp', 'Work completion certificates']]
export const TENDER_DOCS = { Civil: ['reg', 'gst', 'pan', 'itr', 'to', 'exp', 'dsc'], Electrical: ['elic', 'gst', 'pan', 'itr', 'to', 'exp', 'dsc'], Supply: ['gst', 'pan', 'oem', 'to', 'dsc'] }
export const DOC_NAMES = { reg: 'PWD / RWD registration certificate', gst: 'GST registration', pan: 'PAN', itr: 'Last 3 saal ka ITR', to: 'CA turnover certificate', exp: 'Similar work completion certificate', dsc: 'Valid Class-3 DSC', elic: 'Electrical contractor licence', oem: 'OEM / dealer authorisation letter' }

export const daysLeft = ts => Math.ceil((new Date(ts) - Date.now()) / DAY)
export const iso = d => (d instanceof Date ? d : new Date(d)).toISOString().slice(0, 10)
export const ms = d => new Date(d).getTime()
export const clean = (v, max = 500) => String(v ?? '').trim().slice(0, max)
export const isMobile = m => /^[6-9]\d{9}$/.test(String(m || ''))

export async function getSettings() {
  const rows = await sql`select key, value from settings`
  return Object.fromEntries(rows.map(r => [r.key, r.value]))
}

export function filingFee(value, slabs) {
  const s = slabs || [1499, 2899, 4999, 8499]
  return value < 1e6 ? s[0] : value < 5e6 ? s[1] : value < 1e7 ? s[2] : s[3]
}

export function planOf(c) {
  const now = Date.now()
  if (c.pro_until && ms(c.pro_until) > now) return { plan: 'pro', days: daysLeft(c.pro_until), until: c.pro_until }
  if (ms(c.trial_ends_at) > now) return { plan: 'trial', days: daysLeft(c.trial_ends_at) }
  return { plan: 'free', days: 0 }
}

export function docReady(d) {
  return d && d.status === 'locked' && (!d.expires_on || new Date(d.expires_on) >= new Date(iso(new Date())))
}

export async function missingDocs(contractorId, category) {
  const docs = await sql`select doc_key, status, expires_on from documents where contractor_id = ${contractorId}`
  return (TENDER_DOCS[category] || TENDER_DOCS.Civil).filter(k => !docs.some(d => d.doc_key === k && docReady(d))).map(k => DOC_NAMES[k] || k)
}

function fyCode(d = new Date()) {
  const y = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1
  return `${String(y).slice(2)}-${String(y + 1).slice(2)}`
}

export async function addBill(contractorId, description, taxable, gstOn) {
  const [{ n }] = await sql`select nextval('bill_seq')::int as n`
  const no = `TC/${fyCode()}/${String(n).padStart(3, '0')}`
  const gst = gstOn ? Math.round(taxable * 0.18) : 0
  await sql`insert into bills (bill_no, contractor_id, description, taxable, gst) values (${no}, ${contractorId}, ${description}, ${taxable}, ${gst})`
  return { no, total: taxable + gst }
}

export async function addReceipt(contractorId, amount, mode, ref) {
  const [{ n }] = await sql`select nextval('receipt_seq')::int as n`
  const no = `RC-${String(n).padStart(4, '0')}`
  await sql`insert into receipts (receipt_no, contractor_id, amount, mode, reference) values (${no}, ${contractorId}, ${amount}, ${mode}, ${ref || null})`
  return { no }
}

export async function adminAlert(title, body) {
  await sql`insert into admin_alerts (title, body) values (${title}, ${body || null})`
}

export function tenderOut(t) {
  return { uid: t.id, title: t.title, dept: t.department, level: t.level, state: t.state, dist: t.district, cat: t.category, val: Number(t.value), emd: Number(t.emd),
    fee: Number(t.tender_fee), days: daysLeft(t.bid_end_at), maxCls: t.min_class, minTO: Number(t.min_turnover), sum: t.ai_summary || '', isNew: t.is_new,
    tid: t.source_ref, src: t.source, sample: t.source === 'Sample', corr: t.corrigendum ? [t.corr_ext_days || 0, t.corrigendum] : null, st: t.status, url: t.url || '', endAt: ms(t.bid_end_at) }
}

// Base64 file ko check karke Buffer banana (max 3 MB)
export function decodeFile(f) {
  if (!f || typeof f.data !== 'string') return { error: 'File nahi mili' }
  const type = clean(f.type, 100) || 'application/octet-stream'
  if (!/^(image\/(jpeg|png|webp|gif)|application\/pdf)$/.test(type)) return { error: 'Sirf photo (JPG/PNG) ya PDF upload karein' }
  const buf = Buffer.from(f.data.replace(/^data:[^,]*,/, ''), 'base64')
  if (!buf.length) return { error: 'File khaali hai' }
  if (buf.length > 3 * 1024 * 1024) return { error: 'File 3 MB se chhoti honi chahiye' }
  return { buf, type, name: clean(f.name, 120) || 'document', size: buf.length }
}

// One chat message as both apps see it
export const chatOut = m => ({ id: Number(m.id), f: m.sender, x: m.body, esc: m.escalate, ref: m.ticket_no || null, to: !!m.to_team, n: m.staff || '', at: ms(m.created_at) })
