// Database tables banana + shuruaati data (Vercel build ke time apne aap chalta hai).
// Local: DATABASE_URL=... DB_DRIVER=pg node scripts/migrate.mjs
import { readFileSync } from 'node:fs'
import { neon } from '@neondatabase/serverless'
import pg from 'pg'

const url = process.env.DATABASE_URL
if (!url) {
  console.warn('[migrate] DATABASE_URL set nahi hai, migration skip. Vercel > Settings > Environment Variables me daalein.')
  process.exit(0)
}

let run, end = async () => {}
if (process.env.DB_DRIVER === 'pg') {
  const pool = new pg.Pool({ connectionString: url })
  run = async (t, p = []) => (await pool.query(t, p)).rows
  end = () => pool.end()
} else {
  const q = neon(url)
  run = (t, p = []) => q.query(t, p)
}

const schema = readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8')
const statements = schema.split(/;\s*\n/).map(s => s.replace(/^\s*--.*$/gm, '').trim()).filter(Boolean)
for (const st of statements) await run(st)
console.log(`[migrate] ${statements.length} schema statements ok`)

// ---- Owner (admin login) ----
const OWNER = process.env.ADMIN_OWNER_MOBILE || '9189343521'
await run(`insert into team_members (name, mobile, role, work) values ('Owner', $1, 'owner', 'All access') on conflict (mobile) do nothing`, [OWNER])
await run(`update team_members set work = 'All access' where work = 'Sab kuch'`)

// ---- Settings ----
const SETTINGS = {
  firm: { name: 'LEXCURE', gstin: '', address: '', upi: 'bkgupta501.bg@ybl', sac: '998231' },
  alert_email: '', alert_whatsapp: '', sla_minutes: 30, subscription_price: 199,
  filing_fee_slabs: [1499, 2899, 4999, 8499],
}
for (const [k, v] of Object.entries(SETTINGS)) await run(`insert into settings (key, value) values ($1, $2::jsonb) on conflict (key) do nothing`, [k, JSON.stringify(v)])

// ---- Ek baar: saare purane (sample/test) tender aur unki test applications hatao, asli tender aane wale hain ----
const [done] = await run(`select 1 from settings where key = 'tenders_reset_v1'`)
let removed = 0
if (!done) {
  const apps = await run(`select app_no, contractor_id from applications`)
  for (const a of apps) await run(`update bills set cancelled = true where contractor_id = $1 and description like $2 and not cancelled`, [a.contractor_id, '%(APP-' + a.app_no + ')'])
  await run(`delete from applications`)
  await run(`update tickets set tender_id = null where tender_id is not null`)
  await run(`delete from partner_posts where contractor_id is null`)
  removed = (await run(`delete from tenders returning id`)).length
  await run(`insert into settings (key, value) values ('tenders_reset_v1', $1::jsonb)`, [JSON.stringify(new Date().toISOString())])
  console.log(`[migrate] reset: ${removed} old tenders and ${apps.length} test applications removed`)
}

// ---- Sample tenders: sirf local testing ke liye (SEED_SAMPLES=true), production me nahi ----
let added = 0
if (process.env.SEED_SAMPLES === 'true') {
  // ---- Sample tenders (testing ke liye; asli tender scraper aane par hata denge) ----
  const SAMPLE = [
    ['PCC Road & Drain construction, Ward No. 14','Patna Municipal Corporation','Local','Bihar','Patna','Civil',4873219,97465,12,4,2400000,'Ward 14 me 1.2 km PCC road aur dono side drain banana hai. 6 mahine me kaam poora karna hai.',true],
    ['Annual maintenance of electrical installations, KV Danapur','CPWD Patna Division','Central','Bihar','Patna','Electrical',2341806,46836,3,4,1100000,'Kendriya Vidyalaya Danapur campus ki wiring, panel aur street light ka 1 saal ka maintenance.',true],
    ['Widening & strengthening of NH-31, Bakhtiyarpur section','NHAI PIU Patna','Central','Bihar','Patna','Civil',21463908,429278,2,1,15000000,'NH-31 ke 6.4 km stretch ko 2-lane se 4-lane karna. Bade contractors ke liye.',false],
    ['Construction of Anganwadi Kendra buildings (8 units)','ICDS Directorate, Gaya','State','Bihar','Gaya','Civil',3782415,75648,9,4,1800000,'Gaya ke 3 block me 8 Anganwadi bhawan banane hain, standard design ke hisaab se.',true],
    ['Supply & installation of LED street lights','Nagar Parishad Bodhgaya','Local','Bihar','Gaya','Electrical',892374,17847,6,5,400000,'420 LED street light fixtures supply aur pole par lagana, 3 saal warranty ke saath.',true],
    ['Har Ghar Nal Jal pipeline extension','PHED Division Nalanda','State','Bihar','Nalanda','Civil',6129847,122597,15,3,3000000,'4 panchayat me HDPE pipeline aur house connection ka kaam.',false],
    ['Hostel furniture supply','Jawahar Navodaya Vidyalaya, Muzaffarpur','Central','Bihar','Muzaffarpur','Supply',1468392,29368,8,5,700000,'Hostel ke liye 160 bunk bed, almirah aur study table supply karna.',true],
    ['Panchayat Sarkar Bhawan construction','Rural Works Dept, Bihar Sharif','State','Bihar','Nalanda','Civil',9812637,196253,21,3,5000000,'G+1 Panchayat Sarkar Bhawan, boundary aur approach road ke saath.',false],
    ['Repair & renovation of Govt school buildings','Building Construction Dept, Ranchi','State','Jharkhand','Ranchi','Civil',2756193,55124,11,4,1300000,'Ranchi ke 12 sarkari school me roof repair, toilet aur painting ka kaam.',false],
    ['Supply of solid waste collection vehicles','Dhanbad Municipal Corporation','Local','Jharkhand','Dhanbad','Supply',3418562,68371,5,5,1600000,'14 e-rickshaw garbage loaders supply, 2 saal AMC ke saath.',true],
    ['Platform shelter extension, Danapur Division','East Central Railway','Central','Bihar','Patna','Civil',5637281,112746,17,3,2800000,'3 station par platform shelter aur drainage ka extension.',false],
    ['CCTV surveillance installation, 46 junctions','Patna Smart City Ltd','Local','Bihar','Patna','Electrical',7294318,145886,4,2,3600000,'46 traffic junction par CCTV camera, cabling aur control room integration.',true],
    ['Road resurfacing, Gomti Nagar sector roads','Lucknow Development Authority','State','Uttar Pradesh','Lucknow','Civil',11873402,237468,13,2,6000000,'Gomti Nagar ke 9 km internal roads par bituminous resurfacing.',false],
    ['33/11 KV substation maintenance','NBPDCL Muzaffarpur','State','Bihar','Muzaffarpur','Electrical',1983746,39675,7,4,900000,'5 substation ka 1 saal ka operation aur maintenance.',false],
    ['Drain desilting before monsoon','Gaya Municipal Corporation','Local','Bihar','Gaya','Civil',1238547,24771,2,5,600000,'Shahar ke 18 major drain ki safai aur silt disposal.',true],
    ['Supply of desktop computers & UPS','AIIMS Patna','Central','Bihar','Patna','Supply',2187364,43747,10,5,1100000,'85 desktop computer aur online UPS supply, GeM ke through.',false]
  ]
  const CORR = { 2: [6, 'Last date 6 din badhayi gayi. Pre-bid meeting ke baad scope me 2 naye building add hue.'], 6: [9, 'Last date 9 din badhi. BOQ me pipeline ki length 3.8 km se 4.6 km hui.'], 11: [5, 'Last date 5 din badhi. EMD ab FDR ke alawa online bhi jama ho sakta hai.'] }
  for (const [i, r] of SAMPLE.entries()) {
    const id = i + 1, c = CORR[id] || [null, null]
    const fee = Math.round(r[6] * 0.0012 / 10) * 10 + 9
    const rows = await run(`insert into tenders (source, source_ref, title, department, level, state, district, category, value, emd, tender_fee, bid_end_at, min_class, min_turnover, ai_summary, corrigendum, corr_ext_days, status, is_new)
      values ('Sample', $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, now() + make_interval(days => $11::int), $12, $13, $14, $15, $16, 'live', $17)
      on conflict (source, source_ref) do nothing returning id`,
      ['S' + id, r[0], r[1], r[2], r[3], r[4], r[5], r[6], r[7], fee, r[8], r[9], r[10], r[11], c[1], c[0], r[12]])
    added += rows.length
  }
  if (added) {
    const posts = [['Vaishali Infratech, Patna', 'S3', 'JV partner chahiye', 'NH-31 tender ke liye Class-I partner chahiye. Hamare paas machinery aur 2 road ka experience hai.'],
      ['Shree Ganesh Infra, Gaya', 'S4', 'Subcontract dena hai', 'Anganwadi buildings ka brick work aur plaster subcontract dena hai, 3 block me.'],
      ['Magadh Buildcon, Nalanda', null, 'Subcontract kaam chahiye', 'Hamari 25 logon ki labour team hai, drain aur PCC kaam ke liye available.']]
    for (const [by, ref, ty, body] of posts) await run(`insert into partner_posts (posted_by, tender_id, post_type, body) values ($1, (select id from tenders where source='Sample' and source_ref=$2), $3, $4)`, [by, ref, ty, body])
  }
  // Sample tenders ka summary English me (app English/Hindi dono me dikhata hai)
  const EN_SUM = {"S1": "Build 1.2 km of PCC road with drains on both sides in Ward 14. Work to be completed in 6 months.", "S2": "One-year maintenance of wiring, panels and street lights at the Kendriya Vidyalaya Danapur campus.", "S3": "Widen a 6.4 km stretch of NH-31 from 2 lanes to 4 lanes. Suited to large contractors.", "S4": "Build 8 Anganwadi centres across 3 blocks of Gaya to the standard design.", "S5": "Supply and pole-mounting of 420 LED street light fixtures, with a 3-year warranty.", "S6": "HDPE pipeline and house connections across 4 panchayats.", "S7": "Supply 160 bunk beds, almirahs and study tables for the hostel.", "S8": "G+1 Panchayat Sarkar Bhawan with boundary wall and approach road.", "S9": "Roof repair, toilets and painting at 12 government schools in Ranchi.", "S10": "Supply 14 e-rickshaw garbage loaders with a 2-year AMC.", "S11": "Extend platform shelters and drainage at 3 stations.", "S12": "CCTV cameras, cabling and control room integration at 46 traffic junctions.", "S13": "Bituminous resurfacing of 9 km of internal roads in Gomti Nagar.", "S14": "One-year operation and maintenance of 5 substations.", "S15": "Clean 18 major city drains and dispose of the silt.", "S16": "Supply 85 desktop computers and online UPS units through GeM."}
  const EN_CORR = {"S2": "Last date extended by 6 days. 2 new buildings added to the scope after the pre-bid meeting.", "S6": "Last date extended by 9 days. Pipeline length in the BOQ changed from 3.8 km to 4.6 km.", "S11": "Last date extended by 5 days. EMD can now also be paid online besides FDR."}
  for (const [ref, v] of Object.entries(EN_SUM)) await run(`update tenders set ai_summary = $1 where source = 'Sample' and source_ref = $2`, [v, ref])
  for (const [ref, v] of Object.entries(EN_CORR)) await run(`update tenders set corrigendum = $1 where source = 'Sample' and source_ref = $2`, [v, ref])

}
// ---- Asli tenders: data/tenders.json se (har deploy pe upsert; source + ref se pehchaan) ----
{
  const { readFileSync } = await import('fs')
  let list = []
  try { list = JSON.parse(readFileSync(new URL('../data/tenders.json', import.meta.url), 'utf8')) } catch (e) { console.warn('[migrate] data/tenders.json not read:', e.message) }
  let up = 0
  for (const t of list) {
    if (!t.ref || !t.title || !t.closes) { console.warn('[migrate] skipping tender without ref/title/closes', t.ref); continue }
    await run(`insert into tenders (source, source_ref, title, department, level, state, district, category, value, emd, tender_fee, bid_end_at, min_class, min_turnover, ai_summary, corrigendum, corr_ext_days, url, status, is_new)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::timestamptz,$13,$14,$15,$16,$17,$18,$19,true)
      on conflict (source, source_ref) do update set title = excluded.title, department = excluded.department, level = excluded.level, state = excluded.state, district = excluded.district,
        category = excluded.category, value = excluded.value, emd = excluded.emd, tender_fee = excluded.tender_fee, bid_end_at = excluded.bid_end_at, min_class = excluded.min_class,
        min_turnover = excluded.min_turnover, ai_summary = excluded.ai_summary, corrigendum = excluded.corrigendum, corr_ext_days = excluded.corr_ext_days, url = excluded.url, status = excluded.status`,
      [t.source || 'Manual', String(t.ref), t.title, t.department || '', t.level || 'State', t.state || 'Bihar', t.district || '', t.category || 'Civil',
       Math.round(+t.value || 0), Math.round(+t.emd || 0), Math.round(+t.fee || 0), t.closes, Math.min(5, Math.max(1, +t.min_class || 5)), Math.round(+t.min_turnover || 0),
       t.summary || null, t.corrigendum || null, t.corr_ext_days || null, t.url || null, t.status === 'closed' ? 'closed' : 'live'])
    up++
  }
  console.log(`[migrate] tenders.json: ${up} tenders upserted`)
}
console.log(`[migrate] seed ok (${added} sample tenders added)`)
await end()
