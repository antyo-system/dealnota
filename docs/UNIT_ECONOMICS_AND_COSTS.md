# DealNota — Unit Economics & Biaya

Angka di dokumen ini adalah HPP dan biaya operasional untuk founder. Semua rupiah adalah estimasi setelah tarif Meta Indonesia efektif Oktober 2026.

## 1. Harga Jual & Paket Kuota

Harga jual: **Rp 2.500 / nota**. Tanpa biaya bulanan. Kuota tidak hangus.

| Paket | Harga | Isi |
|---|---|---|
| Onboarding | Gratis | 15 nota saat daftar + 15 nota bonus setelah top-up berbayar pertama |
| Starter | Rp 50.000 | 20 nota |
| Standar | Rp 100.000 | 40 nota |
| Grosir | Rp 250.000 | 100 nota |

Pecahan 15+15 menjaga 1.000 pesan gratis Meta dari tester yang tidak bayar.

### Aturan Nego, Paket Volume & Referral

- Harga standar: **Rp 2.500/nota**.
- Batas bawah (*hard floor*) borong/multi-toko prabayar: **Rp 2.000/nota** (contoh 500 nota = Rp 1.000.000).
- Larangan paket *flat unlimited* bulanan (karena biaya Meta per pesan bersifat variabel per transaksi).
- Referral: bonus **+20 nota** hanya cair setelah klien yang direferensikan menyelesaikan top-up berbayar pertama.

## 2. Rincian HPP Variabel per 1 Nota

Hitungan worst-case berlaku **setelah** 1.000 percakapan Service gratis Meta per bulan habis. Chat WA dikunci **2 balasan per order**.

### Meta WhatsApp Cloud API

Tarif Service Message Indonesia (efektif Okt 2026): **Rp 356,65 + PPN 11% ≈ Rp 396/pesan keluar**.

- Maks. 2 pesan Meta per nota: **~Rp 600–800**.
- Aksi sekunder (`dp`, `lunas`, `piutang`, `rekap besok`, `topup`, edit) memakai link web bertanda tangan: **Rp 0**.

Read receipt gratis. Jangan kirim balasan basa-basi.

### Komponen lain

| Komponen | Estimasi per nota |
|---|---|
| LLM Parser berbayar (teks chat → JSON) | ~Rp 30 – Rp 50 |
| Payment Gateway QRIS (~0,7% pada top-up) | ~Rp 18–20/nota |
| PDF generation in-house open-source | **Rp 0/PDF** |

PDF tidak memakai platform invoice pihak ketiga. QRIS Midtrans (utama) atau Duitku (cadangan): registrasi Rp 0, biaya bulanan Rp 0.

### Total terverifikasi di Rp 2.500/nota

- **HPP variabel worst-case:** **~Rp 650–850/nota**.
- **Margin kotor:** **~Rp 1.650–1.850/nota (~66%–74%)**.

## 3. Modal, Hosting, dan Aturan Upgrade

### Fase 0 — Pilot internal / dogfooding (0 klien berbayar eksternal)

**Rp 0 di muka dan Rp 0/bulan.** Meta WA Cloud API Test Number (maks. 5 penerima), Supabase Free + skrip `pg_dump` manual mingguan, LLM simulator/dev hanya untuk uji internal non-komersial.

### Fase 1 — Klien berbayar eksternal pertama

**Modal hari pertama ~Rp 300.000–450.000:**

| Item | Biaya |
|---|---|
| Domain `.com`/`.id` | ~Rp 180rb–250rb/tahun |
| SIM bot khusus | ~Rp 30rb–50rb |
| Kredit awal LLM API berbayar | $5 ≈ Rp 85rb |
| Registrasi Meta WA Cloud API | Rp 0 |
| Registrasi Midtrans/Duitku | Rp 0 |

**Hosting komersial:** 1 VPS/PaaS — Railway Hobby ($5 ≈ Rp 85rb/bulan, termasuk kredit pemakaian $5) menjalankan Node.js + Postgres + backup harian otomatis ke Cloudflare R2 (free tier). Cadangan lokal: Biznet Gio NEO Lite (~Rp 100rb–120rb/bulan).

**Vercel Hobby (non-komersial) + Supabase Free (auto-pause 7 hari, tanpa backup otomatis) tidak dipakai untuk klien berbayar.**

**Zero-Burn Upgrade Rule:** tetap Rp 0 selama pilot internal. Railway Hobby dinyalakan setelah top-up prabayar klien masuk **Rp 250rb–300rb** (buffer hosting 3 bulan dari omzet klien).

### Biaya tetap Fase 1

| Item | Biaya |
|---|---|
| Railway Hobby | ~Rp 85rb/bln |
| SIM aktif | ~Rp 20rb/bln |
| **Total** | **~Rp 105.000/bulan** |

## 4. Titik Impas (BEP)

Margin kotor konservatif dihitung dari HPP worst-case.

- Titik impas Fase 1: **~64 nota berbayar/bulan**.
- Selama masih di dalam kuota 1.000 pesan gratis Meta: **~42 nota/bulan**.
- Biaya tetap ~Rp 105.000/bulan tertutup oleh Railway + SIM, tanpa Vercel/Supabase berbayar di Fase 1.
