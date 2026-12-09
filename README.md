# Tender-Connect

Contractors ke liye sarkari tender app: location-wise tenders, AI summary, eligibility, document vault (client upload → team verify & lock), apply tender (filing service), hisab/ledger, support. Saath me team ke liye admin site.

| Kya | Kahan |
|---|---|
| Contractor app / website | `https://brichat.in/` |
| Admin site (sirf team) | `https://brichat.in/admin` |
| API | `https://brichat.in/api/...` |
| Android app | `android/` (Capacitor, brichat.in kholta hai) |

## Folder

| Folder | Kaam |
|---|---|
| `public/index.html` | Contractor app (PWA, iPhone Safari me "Add to Home Screen") |
| `public/admin/index.html` | Admin site |
| `app/api/` | Next.js API: OTP login, contractor actions, admin actions, document files |
| `lib/` | Database, OTP (2Factor), JWT login, common helpers |
| `db/schema.sql` | Saari tables |
| `scripts/migrate.mjs` | Tables banana + shuruaati data. **Vercel build me apne aap chalta hai** |
| `android/`, `web/`, `capacitor.config.json` | Android app (web/ me sirf "internet nahi" wala page) |

## Vercel Environment Variables (zaroori)

Vercel → Project → Settings → Environment Variables (Production + Preview dono tick):

| Naam | Value |
|---|---|
| `DATABASE_URL` | Neon ka connection string |
| `JWT_SECRET` | Kam se kam 32 akshar ka random string |
| `OTP_TEST_MODE` | `true` (testing: OTP hamesha 123456). Asli SMS ke liye `false` + `TWOFACTOR_API_KEY` |
| `TWOFACTOR_API_KEY` | 2factor.in ka API key (jab mile) |

Variables badalne ke baad: Deployments → sabse upar wala → ⋯ → **Redeploy**.

## Login

- **Contractor:** koi bhi mobile number → OTP. Naya number = naya account + 7 din trial.
- **Admin:** sirf `team_members` table ke number (owner: 9189343521). Staff Admin → Team se add hote hain.
- Test mode me OTP **123456** hai. Launch se pehle `OTP_TEST_MODE=false` aur 2Factor key zaroor lagayein.

## Payment (abhi)

Payment gateway nahi laga hai. App me UPI ID dikhta hai, contractor pay karke UTR daalta hai, admin ko alert aata hai. Team bank me check karke Admin → Client → Hisab me receipt banati hai, aur Pro plan "Pro chalu karein" se lagta hai.

## Android app

```bash
npm install
npx cap sync android
npx cap open android
```
Android Studio me Run (phone par test) ya Build → Generate Signed App Bundle (.aab) for Play Store. Keystore kabhi GitHub par na daalein.
App `https://brichat.in` kholta hai, isliye website update hote hi app bhi update ho jata hai. Domain badle to `capacitor.config.json` me `server.url` badal kar naya build banayein.

## Local par chalana (developer)

```bash
cp .env.example .env.local   # values bharein; local Postgres ke liye DB_DRIVER=pg
npm install
npm run migrate
npm run dev
```

## Abhi baaki

1. 2Factor key → asli SMS OTP
2. Asli tender data (eProc Bihar, CPPP, GeM scraper). Abhi "Sample" tender testing ke liye hain, aur L1/competitor analysis bhi sample hai
3. Razorpay (website) + Play Billing (Android app subscription)
4. Email (Resend) aur WhatsApp alerts, Android push (Firebase)
5. AI (Claude API): NIT reader aur Ask ke asli jawab
6. Documents abhi database me rakhe jaate hain (max 3 MB). Users badhne par Cloudflare R2/S3 me shift
