# DealNota — Roadmap

Checklist fase untuk founder. Angka biaya dan scope mengikuti [README.md](../README.md), [PRD](./PRD.md), [arsitektur](./ARCHITECTURE.md), dan [unit economics](./UNIT_ECONOMICS_AND_COSTS.md).

## Current Status

**Phase 0 Runnable Core is merged on `main` (PRs #1–#8).**

Lokal, Rp 0: simulator chat, generator PDF in-house, domain + SQL 3 sumbu yang sudah di-hardening, **31 tes lulus**, CI hijau (`npm run typecheck` + `npm test`).

Jalankan: `npm start` → `/simulator`. Tanpa `DATABASE_URL` memakai `InMemoryStore`; dengan `DATABASE_URL` memakai `PostgresStore`.

## Phase 0 — Internal Pilot (Kembang Seladang, Rp 0–50k)

Pilot internal / dogfooding, 0 klien berbayar eksternal. Stack gratis: Meta WA Cloud API Test Number (maks. 5 penerima), backup `pg_dump` manual, parser heuristic jika `LLM_API_KEY` kosong.

- [x] Core domain, 3-axis status (`order` / `delivery` / `payment` + `invoiced_at`), unit-aware price memory, buyer-name normalization, buyer-price hold, 10s debounce + revision window, signed `/o/:token` links, credit ledger (15+15)
- [x] In-house `pdfkit` invoice PDF generator (Rp 0/PDF, hard quota-leak guard)
- [x] Local `/simulator` + HTTP webhooks (`/webhook/whatsapp`, `/webhook/qris`) + `InMemoryStore` & `PostgresStore` + `scripts/backup-db.sh`
- [ ] Visual polish of PDF invoice layout & 20–30s product demo video
- [ ] Connect free Meta WhatsApp Cloud API Test Number (or dedicated bot SIM) + run 1–2 weeks real order pilot at Kembang Seladang
- [ ] Collect real chat edge cases to tune parser & finalize build-in-public waitlist landing page

Kode terkait: `src/domain/status-model.ts`, `src/domain/price-memory.ts`, `src/domain/buyer-name.ts`, `src/domain/conversation-guard.ts`, `src/domain/signed-links.ts`, `src/domain/credit-ledger.ts`, `src/pdf/invoice-pdf.ts`, `src/server/app.ts`, `supabase/migrations/003_phase0_hardening.sql`.

Syarat keluar fase: alur pesanan nyata 1–2 minggu di Kembang Seladang, PDF terbaca di HP, parser dituning dari chat asli. Lihat juga checklist UX di [USER_FLOW_AND_UX.md](./USER_FLOW_AND_UX.md).

## Phase 1 — First External Paying Clients (Day 1 Infra, ~Rp 300k–450k)

Produksi komersial. Modal hari pertama ~Rp 300.000–450.000. Railway Hobby dinyalakan setelah top-up prabayar klien masuk Rp 250rb–300rb (aturan Zero-Burn). Harga jual Rp 2.500/invoice.

- [ ] Deploy Node.js + Postgres to Railway Hobby (~Rp 85k/mo) with automated daily `pg_dump` backup to Cloudflare R2
- [ ] Register custom domain (`dealnota.com` / `dealnota.id`) for B2B link trust & webhook endpoint
- [ ] Connect paid LLM API key ($5 initial credit) & dedicated WhatsApp Business number
- [ ] Complete Midtrans (or Duitku fallback) KYC and enable automated QRIS credit top-up (`/topup`)
- [ ] Onboard first 3–10 paying B2B/PO merchants (Rp 2.500/invoice)

`.env.example` sudah menyiapkan slot Phase 1 (`RAILWAY_PUBLIC_DOMAIN`, kunci Midtrans/Duitku). Webhook QRIS lokal (`/webhook/qris`) sudah idempoten; KYC gateway dan top-up produksi belum.

## Phase 2 — Scale & Retention (20+ Active Merchants)

Setelah retensi top-up ulang terlihat. Item di bawah selaras dengan scope v2 di PRD: multi-staf, ekspor akuntansi, pengingat piutang.

- [ ] Merchant self-serve onboarding & store profile/QRIS upload page
- [ ] Monthly Excel/CSV accounting export & automated overdue-payment reminders
- [ ] Multi-staff admin support per tenant & formal verification of credit ledger invariants

Di luar fase ini sampai 3 klien berbayar: kuota batch harian, retur, kirim sebagian.
