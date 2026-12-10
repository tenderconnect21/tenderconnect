import { NextResponse } from 'next/server'
import { jsonError } from '@/lib/auth'
import { normalizePhone, sendOtp } from '@/lib/otp'
import { sql } from '@/lib/db'

export async function POST(req) {
  const { phone, admin } = await req.json().catch(() => ({}))
  const digits = normalizePhone(phone)
  if (!digits) return jsonError('Sahi 10 digit mobile number daalein.')
  if (admin) {
    const [m] = await sql`select id from team_members where mobile = ${digits} and active`
    if (!m) return jsonError('This number is not registered as an admin team member.', 403)
  }
  const result = await sendOtp(digits)
  if (!result.ok) return jsonError(result.error, result.status)
  return NextResponse.json({ success: true, test: result.test })
}
