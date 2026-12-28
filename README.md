# DealNota

DealNota adalah bot admin WhatsApp resmi 1-on-1 untuk grosir dan supplier B2B di Indonesia. Penjual meneruskan pesanan ke nomor Cloud API resmi. Bot merapikan data yang kurang, membuat invoice PDF, dan mencatat piutang. Pembeli tetap memakai WhatsApp seperti biasa.

Roadmap dan checklist fase: [docs/ROADMAP.md](./docs/ROADMAP.md).

## Vision

Setiap grosir dan supplier B2B Indonesia bisa menagih, merekap, dan menagih ulang piutang dari WhatsApp yang sudah mereka pakai setiap hari. Administrasi pesanan selesai di satu percakapan resmi, dengan angka yang selalu dihitung oleh sistem.

## The Problem

Pesanan grosir datang sebagai chat bebas: teks, foto, atau voice note. Jumlah, satuan, harga, dan alamat sering tidak lengkap. Rekap harian dikerjakan manual. Invoice dibuat belakangan. Piutang tercatat di buku atau spreadsheet yang mudah tercecer.

Alat yang memaksa pembeli pindah aplikasi jarang dipakai. Bot tidak resmi (WhatsApp Web, Baileys, atau bot grup) berisiko diblokir dan tidak cocok untuk operasional usaha.

## The Solution

DealNota memakai **WhatsApp Business Cloud API resmi** dalam percakapan **1-on-1** dengan penjual.

- **Zero-input di sisi pembeli.** Pembeli tetap chat ke penjual seperti biasa. Penjual yang meneruskan pesanan ke DealNota.
- **Berlaku untuk WA Biasa dan WA Business.** Pembeli tidak perlu mengganti jenis akun.
- **Human-in-the-loop.** Bot menanyakan field yang kurang. Penjual yang mengonfirmasi sebelum invoice terbit.
- **Hitungan deterministik.** Model bahasa hanya mengekstrak JSON. Total rupiah dihitung TypeScript sebagai bilangan bulat.
- **Rekening langsung ke penjual.** Pembayaran masuk ke rekening penjual. DealNota tidak menahan dana.
- **Kuota invoice prabayar yang tidak hangus.** Kredit invoice dibeli di muka dan tetap berlaku sampai terpakai.

## Competitive Positioning

Pemain Indonesia yang sudah ada antara lain [PosAgen](https://posagen.com/), [Invobis](https://invobis.id/), dan [Caleo](https://caleo.id/). DealNota mengambil irisan yang lebih sempit: **forward-only 1-on-1 WhatsApp, tanpa dashboard, fokus pada piutang B2B (piutang, DP/cicilan) dan rekap supplier harian**.

## Core Order Flow (3-Axis Status)

Status pesanan dipisah menjadi tiga sumbu, plus `invoiced_at` agar DP sebelum invoice tetap bersih:

- **`order_status`:** `draft` | `awaiting_confirmation` | `confirmed` | `cancelled`
- **`delivery_status`:** `pending` | `delivered`
- **`payment_status`:** `unpaid` | `partial` | `paid`
- **`invoiced_at`:** terisi saat PDF nota terbit. Kredit invoice dipotong secara atomik pada saat itu.

Catatan operasional:

- Input universal: forward chat WA, tempel pesan WA/IG (timestamp WA dibuang otomatis), atau ketik manual. Router perintah deterministik memisahkan input pesanan dari perintah pendek.
- Foto pengiriman opsional. Ongkir dan join-route diisi manual. Self-pickup tidak membutuhkan alamat kirim.
- DP di muka boleh dicatat sebelum invoice terbit (`payment_status = partial`, `invoiced_at` masih kosong).
- Chat WA dikunci **2 balasan per order** (draf + PDF). Perintah `rekap besok`, `piutang`, `dp` / `bayar`, `lunas`, `batal`, `topup`, dan edit lanjutan memakai link web bertanda tangan (biaya Meta Rp 0).

## Tech Stack

- **Node.js** (TypeScript strict) + **Postgres**
- **Meta WhatsApp Business Cloud API** (webhook bertanda tangan, idempoten)
- Parser LLM hanya untuk ekstraksi JSON (`generateObject` + Zod)
- PDF invoice in-house (`@react-pdf/renderer` atau `pdf-lib`), tanpa biaya platform pihak ketiga
- **QRIS top-up otomatis aktif sejak klien berbayar eksternal pertama:** Midtrans (utama, daftar KTP perorangan) atau Duitku (cadangan). Registrasi Rp 0, biaya bulanan Rp 0, biaya transaksi QRIS ~0,7%.

Batas yang tidak boleh dilanggar ada di [AGENTS.md](./AGENTS.md). Skema awal ada di [`supabase/migrations/001_initial_schema.sql`](./supabase/migrations/001_initial_schema.sql). Kontrak domain ada di [`src/domain/order-schema.ts`](./src/domain/order-schema.ts).

## Modal, Hosting, dan Aturan Upgrade

**Fase 0 — Pilot internal / dogfooding (0 klien berbayar eksternal): Rp 0 di muka dan Rp 0/bulan.** Stack lokal/gratis: Meta WA Cloud API Test Number (maks. 5 penerima), Supabase Free + skrip `pg_dump` manual mingguan, LLM tier simulator/dev hanya untuk uji internal non-komersial.

**Fase 1 — Klien berbayar eksternal pertama: produksi komersial.**

- Modal hari pertama ~**Rp 300.000–450.000**: domain `.com`/`.id` ~Rp 180rb–250rb/tahun, SIM bot khusus ~Rp 30rb–50rb, kredit awal LLM API berbayar $5 ≈ Rp 85rb. Registrasi Meta WA Cloud API dan Midtrans/Duitku Rp 0.
- Hosting komersial: **1 VPS/PaaS** — Railway Hobby ($5 ≈ Rp 85rb/bulan, termasuk kredit pemakaian $5) menjalankan Node.js + Postgres + backup harian otomatis ke Cloudflare R2 (free tier). Cadangan lokal: Biznet Gio NEO Lite (~Rp 100rb–120rb/bulan) jika perlu QRIS/transfer bank lokal.
- **Vercel Hobby (non-komersial) + Supabase Free (auto-pause 7 hari, tanpa backup otomatis) tidak dipakai untuk klien berbayar.**

**Aturan upgrade Zero-Burn:** tetap Rp 0 selama pilot internal. Railway Hobby dinyalakan setelah top-up prabayar klien masuk **Rp 250rb–300rb** (buffer hosting 3 bulan dari omzet klien, tanpa bakar kas pribadi).

## Unit Economics (Meta Indonesia Pricing per Oct 1, 2026)

Per 1 Oktober 2026, setiap nomor mendapat **1.000 pesan layanan gratis per bulan**. Setelah kuota itu, tarif Meta adalah **Rp 356,65 + PPN 11%** (~**Rp 396 per pesan**).

Harga jual standar dikunci di **Rp 2.500 per transaksi/invoice**. Contoh paket: **Rp 100.000 = 40 nota**, **Rp 250.000 = 100 nota**. Kuota tidak hangus.

Kuota onboarding dipecah: **15 nota gratis saat daftar + 15 nota bonus setelah top-up berbayar pertama**, agar 1.000 pesan gratis Meta tidak habis oleh tester yang tidak bayar.

HPP variabel worst-case di luar kuota gratis Meta: **~Rp 650–850/nota** (LLM berbayar ~Rp 30–50 + maks. 2 pesan Meta ~Rp 600–800; plus ~0,7% QRIS pada top-up). Margin kotor **~Rp 1.650–1.850/nota (~66%–74%)**. PDF 100% kode open-source in-house (**Rp 0/PDF**).

Guardrail biaya balasan:

- **Chat WA dikunci 2 balasan per order:** balasan ke-1 draf rekap, balasan ke-2 PDF dengan ringkasan di caption. Tidak ada balasan basa-basi.
- **Aksi sekunder** (`dp`, `lunas`, `piutang`, `rekap besok`, `topup`, edit) diarahkan ke link web bertanda tangan (biaya Meta Rp 0).
- **Tanya-tanya umum / CS DealNota:** nomor WA CS biasa (Rp 0/pesan) atau link Panduan/FAQ.

Biaya tetap Fase 1: **~Rp 105.000/bulan** (Railway Rp 85rb + SIM aktif Rp 20rb). Titik impas **~64 nota berbayar/bulan** (~42/bulan selama masih di kuota gratis Meta).

## Input Universal, Debounce, dan Identitas Pembeli

Forward chat WA, tempel pesan WA/IG, dan ketikan manual masuk parser yang sama. Timestamp WA pada teks tempelan dibuang otomatis. Router perintah deterministik memisahkan perintah pendek dari isi pesanan.

Beberapa bubble dari penjual yang sama dalam **5–8 detik** disimpan di Postgres dan digabung sebelum parser. Setelah Balasan #1, jendela revisi memakai debounce **10 detik**. Penundaan memakai antrean durable, bukan `setTimeout` di memori.

Pesan terusan WhatsApp Cloud API **tidak membawa nama atau nomor pengirim asli**. Payload hanya menandai `forwarded: true`.

- Penjual boleh mengetik 1 baris nama (contoh: `Bu Sari`) di jendela debounce, atau mengirim screenshot chat.
- Jika nama kosong, Balasan #1 memakai `Pembeli: [belum diisi]` dan meminta `Balas "[Nama], OK"`. Balasan #2 mengirim PDF. Total tetap 2 balasan.
- Prefix nama (`Bu`/`Ibu`/`Toko`/`Pak`) dinormalisasi. Jika harga khusus pembeli masih ditahan, PDF otomatis tidak terbit.
- Buffer ditutup setelah Balasan #1. Lebih dari 1 pembeli atau alamat dalam 1 batch menahan PDF.

## Staged Scope

### v1

1. Penjual mengirim pesanan lewat forward, tempel, atau ketik manual.
2. Bot menindaklanjuti field yang kurang dalam 2 balasan WA.
3. Penjual mengonfirmasi; sistem menerbitkan invoice PDF.
4. `piutang`, `dp` / `bayar`, `lunas`, `batal`, `rekap besok`, dan `topup` memakai perintah atau link web bertanda tangan.
5. Kredit invoice dipotong secara atomik dan idempoten.
6. Top-up QRIS otomatis Midtrans/Duitku aktif sejak klien berbayar eksternal pertama.

### v2

- Kuota batch harian per supplier
- Pengingat otomatis
- Retur
- Kirim sebagian
