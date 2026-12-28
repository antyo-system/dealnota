# NotaWA

NotaWA adalah bot admin WhatsApp resmi 1-on-1 untuk grosir dan supplier B2B di Indonesia. Penjual meneruskan pesanan ke nomor Cloud API resmi. Bot merapikan data yang kurang, membuat invoice PDF, dan mencatat piutang. Pembeli tetap memakai WhatsApp seperti biasa.

## Vision

Setiap grosir dan supplier B2B Indonesia bisa menagih, merekap, dan menagih ulang piutang dari WhatsApp yang sudah mereka pakai setiap hari. Administrasi pesanan selesai di satu percakapan resmi, dengan angka yang selalu dihitung oleh sistem.

## The Problem

Pesanan grosir datang sebagai chat bebas: teks, foto, atau voice note. Jumlah, satuan, harga, dan alamat sering tidak lengkap. Rekap harian dikerjakan manual. Invoice dibuat belakangan. Piutang tercatat di buku atau spreadsheet yang mudah tercecer.

Alat yang memaksa pembeli pindah aplikasi jarang dipakai. Bot tidak resmi (WhatsApp Web, Baileys, atau bot grup) berisiko diblokir dan tidak cocok untuk operasional usaha.

## The Solution

NotaWA memakai **WhatsApp Business Cloud API resmi** dalam percakapan **1-on-1** dengan penjual.

- **Zero-input di sisi pembeli.** Pembeli tetap chat ke penjual seperti biasa. Penjual yang meneruskan pesanan ke NotaWA.
- **Berlaku untuk WA Biasa dan WA Business.** Pembeli tidak perlu mengganti jenis akun.
- **Human-in-the-loop.** Bot menanyakan field yang kurang. Penjual yang mengonfirmasi sebelum invoice terbit.
- **Hitungan deterministik.** Model bahasa hanya mengekstrak JSON. Total rupiah dihitung TypeScript sebagai bilangan bulat.
- **Rekening langsung ke penjual.** Pembayaran masuk ke rekening penjual. NotaWA tidak menahan dana.
- **Kuota invoice prabayar yang tidak hangus.** Kredit invoice dibeli di muka dan tetap berlaku sampai terpakai.

## Competitive Positioning

Pemain Indonesia yang sudah ada antara lain [PosAgen](https://posagen.com/), [Invobis](https://invobis.id/), dan [Caleo](https://caleo.id/). NotaWA mengambil irisan yang lebih sempit: **forward-only 1-on-1 WhatsApp, tanpa dashboard, fokus pada piutang B2B (piutang, DP/cicilan) dan rekap supplier harian**.

## Core Order Flow (7 Strict States)

Alur pesanan maju satu arah, dengan cabang batal dari setiap status terbuka:

`pending_check` -> `confirmed` -> `delivered` -> `invoiced` -> `partially_paid` -> `paid`

`cancelled` adalah status terminal dari `pending_check`, `confirmed`, `delivered`, `invoiced`, atau `partially_paid`.

1. **`pending_check`** — Pesanan preorder atau data belum lengkap. Bot menanyakan field yang kurang kepada penjual.
2. **`confirmed`** — Penjual mengonfirmasi isi pesanan. Stok siap (`ready-stock`) langsung masuk status ini dan melewati `pending_check`.
3. **`delivered`** — Barang sudah sampai, atau diambil sendiri (`self-pickup`). Foto bukti kirim bersifat opsional. Ongkir atau gabung rute dicatat manual oleh penjual.
4. **`invoiced`** — Invoice PDF diterbitkan. Status piutang: `piutang`. Kredit invoice dipotong secara atomik saat invoice diterbitkan.
5. **`partially_paid`** — Ada DP atau cicilan, sisa tagihan masih terbuka. Perintah `dp` / `bayar` mencatat pembayaran parsial.
6. **`paid`** — Penjual menandai `lunas`, atau `paid_amount_idr` sudah sama dengan `total_idr`.
7. **`cancelled`** — Penjual membatalkan pesanan dengan perintah `batal`.

Catatan operasional:

- Foto pengiriman opsional; pesanan tetap bisa maju tanpa foto.
- Ongkir dan join-route diisi manual, tidak dihitung otomatis oleh model.
- Self-pickup tidak membutuhkan alamat kirim.
- DP di muka boleh dicatat sebelum `invoiced`; status `partially_paid` / `paid` dipakai setelah invoice terbit.
- Perintah penjual v1: `rekap besok`, `piutang`, `dp` / `bayar`, `lunas`, `batal`.

## Tech Stack

- **Next.js App Router** (TypeScript strict) di **Vercel**
- **Supabase**: Postgres + Row Level Security + Storage
- **Meta WhatsApp Business Cloud API** (webhook bertanda tangan, idempoten)
- **Vercel AI SDK** (`generateObject` + Zod) hanya untuk ekstraksi field pesanan
- **`@react-pdf/renderer` atau `pdf-lib`** untuk PDF invoice di runtime serverless
- **Midtrans / Xendit QRIS** pada Fase 2 untuk top-up kuota di dalam chat

Batas yang tidak boleh dilanggar ada di [AGENTS.md](./AGENTS.md). Skema awal ada di [`supabase/migrations/001_initial_schema.sql`](./supabase/migrations/001_initial_schema.sql). Kontrak domain ada di [`src/domain/order-schema.ts`](./src/domain/order-schema.ts).

## Unit Economics (Meta Indonesia Pricing per Oct 1, 2026)

Per 1 Oktober 2026, setiap nomor mendapat **1.000 pesan layanan gratis per bulan**. Setelah kuota itu, tarif Meta adalah **Rp 356,65 + PPN 11%** (~**Rp 396 per pesan**).

Harga jual standar dikunci di **Rp 2.500 per transaksi/invoice**. Contoh paket: **Rp 100.000 = 40 nota**, **Rp 250.000 = 100 nota**. Kuota tidak hangus. Tenant baru mendapat **30 invoice onboarding gratis**.

Guardrail biaya balasan:

- **Alur normal (2 balasan bot, COGS ~Rp 850, margin ~64%):** tidak ada balasan basa-basi (`"Oke, sebentar ya"`—cukup read receipt / centang biru gratis), balasan ke-1 langsung draf rekap lengkap, balasan ke-2 langsung kirim PDF invoice dengan ringkasan di caption-nya (1 pesan Meta, bukan 2).
- **Hard cap di WA: maksimal 3 balasan bot per order** (draf awal + 1x revisi + kirim PDF, COGS ~Rp 1.270, tetap untung bersih ~Rp 1.200 / ~48%).
- **Revisi lanjutan (>1x revisi):** bot tetap melayani dengan mengirim 1 link halaman edit cepat tanpa login (biaya Meta Rp 0), lalu klik *Terbitkan Nota* untuk menurunkan PDF ke WA.
- **Tanya-tanya umum / CS NotaWA:** arahkan ke nomor WA CS biasa (Rp 0/pesan) atau link Panduan/FAQ.

## Multi-Bubble Forward (Debounce Buffer)

Beberapa bubble yang diteruskan penjual yang sama dalam **5–8 detik** disimpan di Postgres dan digabung menjadi 1 konteks sebelum memanggil parser AI. Penundaan memakai antrean serverless yang durable (Upstash QStash atau Vercel Workflow), bukan `setTimeout` di memori.

## Forward Buyer Identity & Multi-Buyer Safety

Pesan terusan WhatsApp Cloud API **tidak membawa nama atau nomor pengirim asli**. Payload hanya menandai `forwarded: true`. Identitas pembeli harus datang dari kebiasaan penjual, bukan dari metadata Meta.

Pola UX tanpa balasan ekstra:

- **Kebiasaan utama:** penjual meneruskan bubble, lalu langsung mengetik 1 baris nama pembeli (contoh: `Bu Sari`) di jendela debounce yang sama, **atau** mengirim screenshot chat yang menampilkan nama kontak di bagian atas.
- **Fallback tanpa balasan Meta tambahan:** jika nama pembeli belum ada, Balasan #1 tetap mengeluarkan draf item/total lengkap dengan `Pembeli: [belum diisi]` dan meminta `Balas "[Nama], OK" untuk langsung terbitkan nota`. Balasan #2 langsung mengirim PDF, tetap **2 balasan**.
- **Cegah campur pembeli:** kunci/tutup debounce buffer segera setelah Balasan #1 terkirim. Jika parser mendeteksi lebih dari 1 pembeli atau alamat berbeda dalam 1 batch, tahan penerbitan PDF dan minta konfirmasi.
- Pembeli berulang disimpan di `buyers` per tenant agar alamat dan telepon terisi otomatis pada pesanan berikutnya.

## Staged Scope

### v1

1. Penjual meneruskan pesanan ke nomor NotaWA.
2. Bot menindaklanjuti field yang kurang.
3. Perintah `rekap besok` menghasilkan rekap supplier untuk keesokan hari.
4. Penjual mengonfirmasi pesanan; sistem menerbitkan invoice PDF.
5. Perintah `piutang`, `dp` / `bayar`, `lunas`, dan `batal` mencatat piutang, DP/cicilan, pelunasan, dan pembatalan.
6. Kredit invoice dipotong secara atomik dan idempoten.

### v2

Dikerjakan setelah **3 klien berbayar**:

- Kuota batch harian per supplier
- Pengingat otomatis
- Top-up QRIS di dalam chat
- Retur
- Kirim sebagian
