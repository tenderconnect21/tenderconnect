# Tender-Connect

Contractors ke liye sarkari tender app: Central, State aur Local tenders, location-wise feed, AI summary, eligibility, L1 analysis, document vault, apply tender (filing service), hisab/ledger.

> **Abhi ye demo version hai.** Saara data user ke browser me (localStorage) rehta hai aur tenders sample hain. Asli launch ke liye backend (Neon database + API) jodna baaki hai. Neeche "Aage ka kaam" dekhein.

## Folder kya hai

| Folder | Kya hai |
|---|---|
| `web/` | Contractor app. Yahi website bhi hai (PWA) aur yahi Android app ke andar chalta hai |
| `admin/` | Aapki team ki admin site (sirf browser me, Play Store par nahi) |
| `android/` | Capacitor se bana Android Studio project (`web/` ko app me wrap karta hai) |
| `db/schema.sql` | Neon (Postgres) database ki saari tables |
| `vercel.json` | Website deploy settings |

## 1. Website live karna (Vercel)

1. [vercel.com](https://vercel.com) par GitHub se login karein → **Add New Project** → `tenderconnect` repo chunein → **Deploy**.
2. Settings apne aap `vercel.json` se le lega. Deploy ke baad:
   - Contractor app: `https://<project>.vercel.app/`
   - Admin site: `https://<project>.vercel.app/admin/`
3. Apna domain (jaise `tenderconnect.in`) Vercel → Project → Settings → Domains me jodein.

**iPhone (Safari):** website kholein → Share button → **Add to Home Screen**. App jaisa icon ban jayega.
**Android Chrome:** website kholte hi "Install app" ka option aata hai.

## 2. Android app banana

Computer par chahiye: [Node.js](https://nodejs.org) (LTS) aur [Android Studio](https://developer.android.com/studio).

```bash
git clone https://github.com/tenderconnect21/tenderconnect.git
cd tenderconnect
npm install
npx cap sync android
npx cap open android
```

Android Studio khulega. Pehli baar Gradle download hone me 5-10 minute lagte hain.

- **Phone par test:** phone USB se jodein (Developer options → USB debugging ON) → upar ▶ Run dabayein.
- **Play Store ke liye file:** Build → Generate Signed App Bundle / APK → **Android App Bundle (.aab)** → nayi keystore banayein.
  - Keystore file aur password bahut sambhal ke rakhein. Ye kho gaye to app update nahi kar payenge. Isse GitHub par kabhi upload na karein.
- Play Console account: [play.google.com/console](https://play.google.com/console) (ek baar ka $25 fee).

`web/` me koi bhi badlav ke baad: `npx cap sync android` chalayein, phir Android Studio se dobara build karein.

App ID: `in.tenderconnect.app` (`capacitor.config.json` me). Play Store par ek baar publish hone ke baad ye badal nahi sakta, isliye pehle hi final kar lein.

## 3. Database (Neon)

1. [neon.tech](https://neon.tech) par project banayein (region: Asia Pacific, Singapore).
2. SQL Editor me `db/schema.sql` ka poora content paste karke **Run** karein.
3. Connection string (password wala) **kabhi** code, GitHub, chat ya WhatsApp me na daalein. Sirf Vercel → Settings → Environment Variables me `DATABASE_URL` naam se rakhein.

## Payment ke niyam (zaroori)

- **Play Store app ke andar ₹199 subscription** digital content hai, isliye Google Play Billing (ya India me Google ka alternative billing option) lagana padega. Launch se pehle Play Console me current fee aur policy check kar lein.
- **Website par** subscription Razorpay se le sakte hain.
- **Tender filing, DSC, registration** jaisi asli services ka payment Razorpay/UPI se app me bhi le sakte hain.

## Aage ka kaam

1. **API + login:** Vercel serverless functions (`/api/...`), mobile OTP (MSG91 jaisi service), session token.
2. **App ko API se jodna:** `web/index.html` aur `admin/index.html` me localStorage ki jagah API calls.
3. **Admin login:** abhi `/admin/` sabke liye khula hai (demo). Asli data aane se pehle team login zaroori hai.
4. **Files:** documents Cloudflare R2 / S3 me, database me sirf file ka record.
5. **Tender data:** eProc Bihar, CPPP, GeM se roz data laane wala scraper. Pehle tender "review" me aayega, team publish karegi.
6. **Alerts:** email (Resend), WhatsApp Business API, Android push (Firebase Cloud Messaging).
7. **AI:** NIT reader aur Ask ke asli jawab ke liye Claude API.
8. **Payments:** Razorpay (website + services) aur Play Billing (app subscription).
