import { neon } from '@neondatabase/serverless'
import pg from 'pg'

// Production (Vercel): Neon HTTP driver. Local testing: DB_DRIVER=pg (normal Postgres).
let runner
function getRunner() {
  if (runner) return runner
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set')
  if (process.env.DB_DRIVER === 'pg') {
    const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 5 })
    runner = async (text, params) => (await pool.query(text, params)).rows
  } else {
    const q = neon(process.env.DATABASE_URL)
    runner = (text, params) => q.query(text, params)
  }
  return runner
}

// Tagged template: sql`select * from t where id = ${id}` (values hamesha parameter bante hain, SQL injection safe)
export function sql(strings, ...values) {
  let text = strings[0]
  for (let i = 0; i < values.length; i++) text += '$' + (i + 1) + strings[i + 1]
  return getRunner()(text, values)
}

// Plain text + params, jab query dynamic ho
export function query(text, params = []) {
  return getRunner()(text, params)
}
