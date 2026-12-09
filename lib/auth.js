import jwt from 'jsonwebtoken'
import { cookies, headers } from 'next/headers'
import { NextResponse } from 'next/server'

// Contractor aur team (admin) ke alag cookie aur alag token "kind"
const COOKIE = { user: 'tc_user', admin: 'tc_admin' }
const DAYS = { user: 30, admin: 7 }

function secret() {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) throw new Error('JWT_SECRET is not set (min 32 chars)')
  return process.env.JWT_SECRET
}

export function jsonError(message, status = 400) {
  return NextResponse.json({ error: message }, { status })
}

export function makeToken(kind, id) {
  return jwt.sign({ kind, id }, secret(), { expiresIn: `${DAYS[kind]}d`, algorithm: 'HS256' })
}

export function setAuthCookie(res, kind, token) {
  res.cookies.set(COOKIE[kind], token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: DAYS[kind] * 86400,
  })
}

export function clearAuthCookie(res, kind) {
  res.cookies.delete(COOKIE[kind])
}

// Website cookie se; Android app "Authorization: Bearer <token>" bhej sakta hai
async function currentId(kind) {
  const bearer = ((await headers()).get('authorization') || '').replace(/^Bearer /, '')
  const candidates = [(await cookies()).get(COOKIE[kind])?.value, bearer].filter(Boolean)
  for (const token of candidates) {
    try {
      const p = jwt.verify(token, secret(), { algorithms: ['HS256'] })
      if (p.kind === kind) return p.id
    } catch {}
  }
  return null
}

export const currentUserId = () => currentId('user')
export const currentAdminId = () => currentId('admin')
