# NotaWA — Arsitektur

Ringkasan teknis v1: alur pesan, model data, dan aturan yang menjaga biaya serta isolasi toko.

## 1. Prinsip Arsitektur

- **Zero-dashboard untuk penjual.** Operasional harian selesai di chat WhatsApp 1-on-1.
- **Multi-tenant terisolasi ketat.** Setiap baris bisnis terikat `tenant_id`.
- **Biaya Meta terjaga secara deterministik di level database.** Batas balasan bot dikunci di skema, bukan hanya di kode aplikasi.
- **Pembayaran dan webhook bersifat idempotent.** Pengiriman ulang tidak boleh menghasilkan nota dobel atau saldo dobel.

Batas tambahan yang selalu berlaku:

- Hanya WhatsApp Cloud API resmi.
- Bot hanya berbicara dengan penjual, tidak pernah dengan pembeli.
- LLM hanya mengekstrak JSON. TypeScript menghitung total IDR sebagai integer.
- Invoice terbit hanya setelah penjual mengonfirmasi.

## 2. Diagram Alur Sistem

```mermaid
flowchart LR
  Penjual["Penjual (WA)"] --> MetaWH["Meta WhatsApp Cloud API Webhook"]
  MetaWH --> API["Next.js / Serverless API<br/>Verify Signature"]
  API --> Buffer["Durable Debounce Buffer<br/>incoming_message_buffer + Upstash QStash / Workflow<br/>jeda 5–8 detik<br/>dilarang setTimeout di memori"]
  Buffer --> Parser["LLM Parser<br/>Strict Schema"]
  Parser --> DB["Supabase Postgres<br/>RLS aktif"]
  DB --> PDF["PDF Generator"]
  PDF --> Reply["Meta API Reply<br/>maks 3 balasan/order"]
  Reply --> Penjual

  PG["Payment Gateway<br/>Midtrans / Xendit / Duitku QRIS"] --> PayWH["Payment Webhook<br/>Verify Signature + Idempotent credit_ledger"]
  PayWH --> Saldo["Saldo Kuota + Fallback Cek Status"]
  Saldo --> DB
```

Alur pesan masuk:

1. Meta memanggil webhook. API menolak request tanpa signature valid, lalu langsung membalas `200 OK`.
2. Pesan disimpan di `incoming_message_buffer`. Setelah 5–8 detik tanpa pesan baru, antrean durable menggabungkan bubble.
3. Parser mengeluarkan draf terstruktur. Field wajib yang kosong ditanyakan ke penjual.
4. Setelah `OK`, sistem menerbitkan PDF, memotong 1 kredit secara atomik, dan membalas penjual.

Alur top-up terpisah dari alur nota. Status pembayaran hanya berasal dari Payment Gateway, bukan dari chat.

## 3. Model Data Inti

| Tabel | Kontrak |
|---|---|
| `tenants` | Satu toko = satu nomor WA penjual. Saldo kuota mulai 30 nota onboarding. |
| `buyers` | Identitas pembeli unik per tenant (nama dinormalisasi). Pembeli berulang mengisi telepon/alamat otomatis. |
| `orders` | 7 status ketat. `bot_reply_count <= 3`. Ada `paid_amount_idr` dan `cancellation_reason`. Total dan sisa tagihan integer. |
| `order_payments` | Ledger cicilan/DP. RPC atomik `record_order_payment()`. `paid_amount_idr` tidak boleh melebihi `total_idr`. |
| `credit_ledger` | Mutasi saldo kuota. Top-up memakai `payment_id` unik. Potong 1 kredit saat invoice terbit lewat `deduct_invoice_credit`. |
| `incoming_message_buffer` | Buffer multi-bubble per tenant. Dikunci setelah Reply #1 agar batch berikutnya tidak tercampur. |
| `item_price_memory` | `id`, `tenant_id`, `buyer_id` (nullable, untuk harga khusus pelanggan tertentu), `normalized_item_name`, `last_unit_price_idr` (integer), `unit_label` (nullable), `updated_at`. Unique constraint per `(tenant_id, COALESCE(buyer_id, '00000000-0000-0000-0000-000000000000'), normalized_item_name)` agar lookup harga terakhir cepat dan deterministik. |

Status pesanan maju satu arah:

`pending_check` → `confirmed` → `delivered` → `invoiced` → `partially_paid` → `paid`

`cancelled` adalah status terminal dari status terbuka. Ready-stock mulai di `confirmed` dan melewati `pending_check`.

Pesan terusan Cloud API tidak membawa nama atau nomor pembeli asli. Identitas datang dari ketikan penjual, screenshot, atau fallback `Pembeli: [belum diisi]`.

### Kontrak LLM Parser (Strict JSON-Only)

- LLM (via API seperti Gemini Flash / OpenAI mini) **hanya** bertugas mengubah teks chat bebas atau foto pricelist menjadi JSON terstruktur (`buyer_name`, `items[{name, qty, unit, unit_price_idr|null}]`, `notes`).
- Semua perhitungan uang (`qty * unit_price_idr`, subtotal, total, DP, sisa tagihan) **wajib dihitung secara deterministik di kode TypeScript menggunakan integer Rupiah**, bukan oleh LLM.

### Acceptance Test Wajib (Saat Build MVP)

- Forward `"mba mawar 2 iket buat besok"` (tanpa harga) → Balasan #1 minta harga + nama → penjual balas `"Bu Sari, mawar 75rb, OK"` → PDF keluar + tersimpan di `item_price_memory` → transaksi ke-2 `"mawar 2 iket"` otomatis terisi `Rp 75.000` dan hitung `Rp 150.000`.

## 4. Aturan Keamanan & Anti-Bug Kritis

- **Isolasi tenant** wajib dengan PostgreSQL Row-Level Security (`FORCE ROW LEVEL SECURITY`) di semua tabel. Query aplikasi selalu memfilter tenant yang sama.
- **Verifikasi kriptografi** webhook Meta (`X-Hub-Signature-256`) dan Payment Gateway. Tolak request tanpa signature valid.
- **Jangan pernah memvalidasi pembayaran dari foto/screenshot transfer.** Status lunas top-up hanya dari gateway atau cek status resmi.
- **Idempotency key wajib** pada webhook Meta (`message_id`) dan Payment Gateway (`payment_id`) agar tidak ada nota dobel atau saldo dobel.
- **Fallback cek status** transaksi `pending` via cron atau perintah `cek bayar` agar kuota tidak pernah hilang jika webhook sempat gagal.
- Uang disimpan sebagai integer IDR. Model tidak boleh menghitung total, status, atau kredit.
