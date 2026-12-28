# DealNota — Arsitektur

Ringkasan teknis v1: alur pesan, model data, hosting, dan aturan yang menjaga biaya serta isolasi toko.

## 1. Prinsip Arsitektur

- **Zero-dashboard untuk penjual.** Operasional harian selesai di chat WhatsApp 1-on-1.
- **Multi-tenant terisolasi ketat.** Setiap baris bisnis terikat `tenant_id`.
- **Biaya Meta terjaga secara deterministik.** Chat WA dikunci 2 balasan per order; aksi sekunder ke link web bertanda tangan.
- **Pembayaran dan webhook bersifat idempotent.** Pengiriman ulang tidak boleh menghasilkan nota dobel atau saldo dobel.

Batas tambahan yang selalu berlaku:

- Hanya WhatsApp Cloud API resmi.
- Bot hanya berbicara dengan penjual, tidak pernah dengan pembeli.
- LLM hanya mengekstrak JSON. TypeScript menghitung total IDR sebagai integer.
- Invoice terbit hanya setelah penjual mengonfirmasi.
- DealNota tidak menahan dana pembeli merchant.

## 2. Diagram Alur Sistem

```mermaid
flowchart LR
  Penjual["Penjual (WA)"] --> MetaWH["Meta WhatsApp Cloud API Webhook"]
  MetaWH --> API["Node.js API<br/>Verify Signature"]
  API --> Router["Command Router<br/>deterministik"]
  Router --> Buffer["Durable Debounce Buffer<br/>incoming_message_buffer<br/>5–8 detik; revisi 10 detik setelah Reply #1<br/>dilarang setTimeout di memori"]
  Buffer --> Parser["LLM Parser<br/>Strict Schema"]
  Parser --> DB["Postgres<br/>RLS aktif"]
  DB --> PDF["PDF Generator in-house"]
  PDF --> Reply["Meta API Reply<br/>2 balasan/order"]
  Reply --> Penjual

  PG["Payment Gateway<br/>Midtrans primary / Duitku fallback QRIS"] --> PayWH["Payment Webhook<br/>Verify Signature + Idempotent credit_ledger"]
  PayWH --> Saldo["Saldo Kuota + Fallback Cek Status"]
  Saldo --> DB
```

Alur pesan masuk:

1. Meta memanggil webhook. API menolak request tanpa signature valid, lalu langsung membalas `200 OK`.
2. Router perintah memisahkan perintah pendek dari isi pesanan. Input universal: forward WA, tempel WA/IG (timestamp WA dibuang), atau ketik manual.
3. Pesan disimpan di `incoming_message_buffer`. Setelah 5–8 detik tanpa pesan baru, antrean durable menggabungkan bubble. Setelah Balasan #1, jendela revisi 10 detik.
4. Parser mengeluarkan draf terstruktur. Field wajib yang kosong ditanyakan ke penjual.
5. Setelah `OK`, sistem menerbitkan PDF, memotong 1 kredit secara atomik, dan membalas penjual.

Alur top-up QRIS otomatis aktif sejak klien berbayar eksternal pertama. Status pembayaran hanya berasal dari Midtrans/Duitku, bukan dari chat. Cadangan darurat: perintah admin `/topup`.

## 3. Hosting Bertahap

- **Fase 0 (pilot internal, 0 klien berbayar eksternal):** Rp 0. Meta Test Number (maks. 5 penerima), Supabase Free + `pg_dump` manual mingguan, LLM simulator/dev hanya untuk uji internal non-komersial.
- **Fase 1 (klien berbayar eksternal pertama):** Railway Hobby ($5 ≈ Rp 85rb/bulan) menjalankan Node.js + Postgres + backup harian otomatis ke Cloudflare R2. Cadangan lokal: Biznet Gio NEO Lite (~Rp 100rb–120rb/bulan).
- **Vercel Hobby (non-komersial) + Supabase Free (auto-pause 7 hari, tanpa backup otomatis) tidak dipakai untuk klien berbayar.**
- **Zero-Burn:** Railway Hobby dinyalakan setelah top-up prabayar klien masuk Rp 250rb–300rb.

## 4. Model Data Inti

| Tabel | Kontrak |
|---|---|
| `tenants` | Satu toko = satu nomor WA penjual. Onboarding: 15 nota gratis + 15 bonus setelah top-up berbayar pertama. |
| `buyers` | Identitas pembeli unik per tenant. Prefix nama (`Bu`/`Ibu`/`Toko`/`Pak`) dinormalisasi. |
| `orders` | 3 sumbu: `order_status` (`draft` \| `awaiting_confirmation` \| `confirmed` \| `cancelled`), `delivery_status` (`pending` \| `delivered`), `payment_status` (`unpaid` \| `partial` \| `paid`), plus `invoiced_at`. `bot_reply_count <= 2`. Total dan sisa tagihan integer. |
| `order_payments` | Ledger cicilan/DP. RPC atomik `record_order_payment()`. `unique(tenant_id, wa_message_id)`. `paid_amount_idr` tidak boleh melebihi `total_idr`. |
| `credit_ledger` | Mutasi saldo kuota. Top-up memakai `payment_id` unik. Potong 1 kredit saat invoice terbit. |
| `incoming_message_buffer` | Buffer multi-bubble per tenant. Dikunci setelah Reply #1. |
| `item_price_memory` | `id`, `tenant_id`, `buyer_id` (nullable), `normalized_item_name`, `normalized_unit`, `last_unit_price_idr` (integer), `unit_label` (nullable), `updated_at`. Unique constraint per `(tenant_id, COALESCE(buyer_id, '00000000-0000-0000-0000-000000000000'), normalized_item_name)` agar lookup harga terakhir cepat dan deterministik. |

DP sebelum invoice: `payment_status = partial` sementara `invoiced_at` masih kosong.

Pesan terusan Cloud API tidak membawa nama atau nomor pembeli asli. Identitas datang dari ketikan penjual, screenshot, atau fallback `Pembeli: [belum diisi]`. Jika harga khusus pembeli masih ditahan, PDF otomatis tidak terbit.

### Kontrak LLM Parser (Strict JSON-Only)

- LLM (via API seperti Gemini Flash / OpenAI mini) **hanya** bertugas mengubah teks chat bebas atau foto pricelist menjadi JSON terstruktur (`buyer_name`, `items[{name, qty, unit, unit_price_idr|null}]`, `notes`).
- Semua perhitungan uang (`qty * unit_price_idr`, subtotal, total, DP, sisa tagihan) **wajib dihitung secara deterministik di kode TypeScript menggunakan integer Rupiah**, bukan oleh LLM.

### Kontrak PDF

PDF in-house, Rp 0 biaya platform. Wajib: header toko, badge status, kode pendek + `Rev-N`, pembeli dan jadwal kirim, tabel item bersatuan, riwayat DP + `Sisa Tagihan`, rekening/QRIS statis toko. Sisa kuota DealNota tidak dicetak di PDF.

### Acceptance Test Wajib (Saat Build MVP)

- Forward `"mba mawar 2 iket buat besok"` (tanpa harga) → Balasan #1 minta harga + nama → penjual balas `"Bu Sari, mawar 75rb, OK"` → PDF keluar + tersimpan di `item_price_memory` → transaksi ke-2 `"mawar 2 iket"` otomatis terisi `Rp 75.000` dan hitung `Rp 150.000`.

## 5. Aturan Keamanan & Anti-Bug Kritis

- **Isolasi tenant** wajib dengan PostgreSQL Row-Level Security (`FORCE ROW LEVEL SECURITY`) di semua tabel. Query aplikasi selalu memfilter tenant yang sama.
- **Verifikasi kriptografi** webhook Meta (`X-Hub-Signature-256`) dan Payment Gateway. Tolak request tanpa signature valid.
- **Jangan pernah memvalidasi pembayaran dari foto/screenshot transfer.** Status lunas top-up hanya dari gateway atau cek status resmi.
- **Idempotency key wajib** pada webhook Meta (`message_id`) dan Payment Gateway (`payment_id`). `order_payments` juga unik per `(tenant_id, wa_message_id)`.
- **Link web bertanda tangan:** TTL pendek, cek `order_version` sekali pakai, dan cek `tenant_id` di server.
- **Fallback cek status** transaksi `pending` via cron atau perintah `cek bayar`. Peringatan sisa kuota ≤ 5 nota; opsi +3 nota darurat.
- Uang disimpan sebagai integer IDR. Model tidak boleh menghitung total, status, atau kredit.
