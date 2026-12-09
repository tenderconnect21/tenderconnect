import { NextResponse } from 'next/server'
import { jsonError, makeToken, setAuthCookie } from '@/lib/auth'
import { sql } from '@/lib/db'
import { normalizePhone, verifyOtp } from '@/lib/otp'
import { BASE_DOCS, adminAlert } from '@/lib/data'

export async function POST(req) {
  const { phone, otp, app, admin, name } = await req.json().catch(() => ({}))
  const digits = normalizePhone(phone)
  if (!digits) return jsonError('Sahi 10 digit mobile number daalein.')

  if (admin) {
    const [m] = await sql`select id from team_members where mobile = ${digits} and active`
    if (!m) return jsonError('Ye number admin team me nahi hai.', 403)
    const result = await verifyOtp(digits, otp)
    if (!result.ok) return jsonError(result.error, result.status)
    const token = makeToken('admin', m.id)
    const res = NextResponse.json({ success: true })
    setAuthCookie(res, 'admin', token)
    return res
  }

  const result = await verifyOtp(digits, otp)
  if (!result.ok) return jsonError(result.error, result.status)

  // Login aur signup ek hi step: naya number = naya account + 7 din trial
  let [user] = await sql`select id, firm_name from contractors where mobile = ${digits}`
  let isNew = false
  if (!user) {
    const firm = String(name || '').trim().slice(0, 150) || 'Naya contractor'
    ;[user] = await sql`insert into contractors (mobile, firm_name) values (${digits}, ${firm}) on conflict (mobile) do update set mobile = excluded.mobile returning id, firm_name`
    isNew = true
    for (const [k, n] of BASE_DOCS) await sql`insert into documents (contractor_id, doc_key, doc_name, status) values (${user.id}, ${k}, ${n}, 'none')`
    for (const n of ['Central', 'Bihar', 'Patna']) await sql`insert into contractor_locations (contractor_id, name, is_on) values (${user.id}, ${n}, true) on conflict do nothing`
    await adminAlert(`Naya contractor joined: ${firm}`, `Mobile: +91 ${digits} · 7 din trial shuru`)
  }
  const token = makeToken('user', user.id)
  const res = NextResponse.json({ success: true, isNew, ...(app === true ? { token } : {}) })
  setAuthCookie(res, 'user', token)
  return res
}
