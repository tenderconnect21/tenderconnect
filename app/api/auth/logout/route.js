import { NextResponse } from 'next/server'
import { clearAuthCookie } from '@/lib/auth'

export async function POST(req) {
  const { admin } = await req.json().catch(() => ({}))
  const res = NextResponse.json({ success: true })
  clearAuthCookie(res, admin ? 'admin' : 'user')
  return res
}
