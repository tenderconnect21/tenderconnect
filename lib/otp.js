import { sql } from './db'

// 2Factor.in OTP (OTP-Login-Kit se), Tender-Connect ke liye:
// - OTP_TEST_MODE=true: SMS nahi jata, OTP hamesha 123456 (testing ke liye; launch se pehle band karein)
// - TWOFACTOR_API_KEY na ho to bhi test mode chalega, taki app atke nahi
const MAX_SENDS = 5
const MAX_FAILS = 5
const WINDOW_MINUTES = 15
const OTP_MINUTES = 10
const TEST_OTP = '123456'

export function testMode() {
  return process.env.OTP_TEST_MODE === 'true' || !process.env.TWOFACTOR_API_KEY
}

export function normalizePhone(input) {
  const digits = String(input || '').replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '')
  return /^[6-9]\d{9}$/.test(digits) ? digits : null
}

async function loadWindow(phone) {
  await sql`
    INSERT INTO otp_codes (phone) VALUES (${phone})
    ON CONFLICT (phone) DO UPDATE SET
      send_count   = CASE WHEN otp_codes.window_start < NOW() - make_interval(mins => ${WINDOW_MINUTES}) THEN 0 ELSE otp_codes.send_count END,
      fail_count   = CASE WHEN otp_codes.window_start < NOW() - make_interval(mins => ${WINDOW_MINUTES}) THEN 0 ELSE otp_codes.fail_count END,
      window_start = CASE WHEN otp_codes.window_start < NOW() - make_interval(mins => ${WINDOW_MINUTES}) THEN NOW() ELSE otp_codes.window_start END`
  const [row] = await sql`SELECT * FROM otp_codes WHERE phone = ${phone}`
  return row
}

export async function sendOtp(phone) {
  const row = await loadWindow(phone)
  if (row.send_count >= MAX_SENDS || row.fail_count >= MAX_FAILS) {
    return { ok: false, status: 429, error: `Bahut baar try ho gaya. ${WINDOW_MINUTES} minute baad dobara try karein.` }
  }
  let sessionId = 'test'
  if (!testMode()) {
    try {
      const res = await fetch(`https://2factor.in/API/V1/${process.env.TWOFACTOR_API_KEY}/SMS/${phone}/AUTOGEN`)
      const data = await res.json()
      if (data.Status !== 'Success') {
        console.error('[OTP] Send failed:', data.Details)
        return { ok: false, status: 502, error: 'OTP nahi bhej paaye. Thodi der baad try karein.' }
      }
      sessionId = data.Details
    } catch (err) {
      console.error('[OTP] Network error:', err.message)
      return { ok: false, status: 502, error: 'OTP nahi bhej paaye. Thodi der baad try karein.' }
    }
  }
  await sql`
    UPDATE otp_codes SET session_id = ${sessionId},
      expires_at = NOW() + make_interval(mins => ${OTP_MINUTES}),
      send_count = send_count + 1
    WHERE phone = ${phone}`
  return { ok: true, test: testMode() }
}

export async function verifyOtp(phone, otp) {
  const code = String(otp || '')
  if (!/^\d{4,6}$/.test(code)) return { ok: false, status: 400, error: 'Sahi OTP daalein.' }
  const row = await loadWindow(phone)
  if (row.fail_count >= MAX_FAILS) {
    return { ok: false, status: 429, error: `Bahut baar galat OTP. ${WINDOW_MINUTES} minute baad try karein.` }
  }
  if (!row.session_id || !row.expires_at || new Date(row.expires_at) < new Date()) {
    return { ok: false, status: 400, error: 'OTP expire ho gaya. Naya OTP mangwayein.' }
  }
  let matched = false
  if (row.session_id === 'test') {
    matched = testMode() && code === TEST_OTP
  } else {
    try {
      const res = await fetch(`https://2factor.in/API/V1/${process.env.TWOFACTOR_API_KEY}/SMS/VERIFY/${row.session_id}/${code}`)
      const data = await res.json()
      matched = data.Status === 'Success' && data.Details === 'OTP Matched'
    } catch (err) {
      console.error('[OTP] Verify error:', err.message)
      return { ok: false, status: 502, error: 'OTP verify nahi ho paya. Dobara try karein.' }
    }
  }
  if (!matched) {
    await sql`UPDATE otp_codes SET fail_count = fail_count + 1 WHERE phone = ${phone}`
    return { ok: false, status: 400, error: 'Galat OTP. Check karke dobara daalein.' }
  }
  await sql`DELETE FROM otp_codes WHERE phone = ${phone}`
  return { ok: true }
}
