# AGENTS.md

Brief engineering deterministik untuk agen coding (Cursor, Claude Code, Codex). Ikuti batas ini pada setiap perubahan.

## Non-negotiable boundaries

1. **Official WhatsApp Cloud API only.** Jangan memakai Baileys, WhatsApp Web, session scraping, atau bot grup.
2. **Never message end-buyers directly.** Satu-satunya lawan bicara bot adalah penjual (tenant) pada chat 1-on-1.
3. **LLM extracts JSON only.** Panggil model hanya untuk ekstraksi terstruktur (`generateObject` + Zod). TypeScript menghitung total IDR sebagai integer. Jangan biarkan model menghitung uang, status, atau kredit.
4. **Strict multi-tenant isolation.** Setiap baris bisnis terikat `tenant_id`. RLS wajib aktif. Query aplikasi selalu memfilter tenant yang sama.
5. **Target 2 WA bot replies per invoice, hard cap 3 per order.** Never send filler replies (`"Oke, sebentar ya"`—send read receipts only). Always attach the invoice summary in the PDF document caption (1 Meta message, not 2). Route overflow revisions (>1x) to a zero-Meta-cost quick-edit web link.
6. **Human-in-the-loop.** Invoice terbit hanya setelah penjual mengonfirmasi.
7. **Integer IDR only.** Simpan dan hitung uang sebagai `bigint` / integer. Jangan memakai float.
8. **Idempotent side effects.** Webhook Meta dan pemotongan kredit harus aman diulang.
9. **Multi-bubble debounce buffer (5–8s).** Store rapid consecutive forwarded messages per `tenant_id` in `incoming_message_buffer`, immediately return `200 OK` to Meta, and flush merged messages after 5–8 seconds of inactivity via a durable queue (Upstash QStash or Vercel Workflow—never in-memory `setTimeout`). Close/lock the buffer immediately after Reply #1 is sent.
10. **Forwarded messages have no original buyer identity.** WhatsApp Cloud API forwards carry `forwarded: true` only—no original sender name or phone. Buyer name comes from a seller-typed line in the same debounce window, a chat screenshot, or the fallback `Pembeli: [belum diisi]` + `Balas "[Nama], OK" untuk langsung terbitkan nota` so Reply #2 still sends the PDF (2 replies total). If one batch contains more than one distinct buyer or address, hold PDF issuance and ask for confirmation.
11. **Payments and cancellation are ledgered.** Record `dp` / `bayar` through `public.record_order_payment`. Never let `paid_amount_idr` exceed `total_idr`. `lunas` marks `paid`. `batal` marks `cancelled`.

## Target folder structure

```
src/app/api/webhook/whatsapp/route.ts
src/domain/order-schema.ts
src/domain/state-machine.ts
src/services/whatsapp-client.ts
src/services/order-parser.ts
src/services/invoice-pdf.ts
src/services/credit-service.ts
supabase/migrations/001_initial_schema.sql
```

Kontrak yang sudah ada di starter ini:

- `src/domain/order-schema.ts` — Zod, transisi status, `computeOrderTotals()`, `computeRemainingIdr()`
- `supabase/migrations/001_initial_schema.sql` — enum, tabel, RLS, RPC `deduct_invoice_credit` / `record_order_payment`, `buyers`, `order_payments`, buffer `incoming_message_buffer`

`src/domain/state-machine.ts` harus memakai `ALLOWED_TRANSITIONS` dan `canTransition()` dari `order-schema.ts`. Jangan menduplikasi aturan transisi.

## Domain rules the code must enforce

- Status ketat: `pending_check` -> `confirmed` -> `delivered` -> `invoiced` -> `partially_paid` -> `paid`, plus terminal `cancelled`
- Transisi yang diizinkan hanya yang ada di `ALLOWED_TRANSITIONS`
- Ready-stock (`is_preorder = false`) mulai di `confirmed` dan melewati `pending_check`
- Foto bukti kirim opsional (`delivery_proof_url`)
- Ongkir / join-route diisi manual
- Self-pickup (`is_self_pickup = true`) tidak membutuhkan alamat kirim
- Perintah penjual v1: `rekap besok`, `piutang`, `dp` / `bayar`, `lunas`, `batal`
- `orders.buyer_id` harus milik `tenant_id` yang sama; pembeli berulang mengisi telepon/alamat dari `buyers`
- `paid_amount_idr` selalu integer, `>= 0`, dan `<= total_idr`; sisa tagihan dihitung `computeRemainingIdr()`
- DP di muka boleh dicatat sebelum `invoiced`; `partially_paid` / `paid` dipakai setelah invoice terbit
- Jika invoice terbit dan `paid_amount_idr = total_idr`, status langsung `paid`
- Potong 1 kredit saat invoice terbit melalui `public.deduct_invoice_credit` (status `invoiced`, `partially_paid`, atau `paid`)
- Tenant baru mulai dengan 30 kredit onboarding

## 7-step Build Order

Kerjakan berurutan. Jangan loncat ke parser atau PDF sebelum webhook dan state machine lulus tes.

1. **Bootstrap** Next.js App Router, TypeScript `strict`, Vitest, dan ESLint.
2. **Apply migration** `supabase/migrations/001_initial_schema.sql` ke proyek Supabase.
3. **Implement signed & idempotent WhatsApp webhook** di `src/app/api/webhook/whatsapp/route.ts`: verifikasi `X-Hub-Signature-256` dengan `WHATSAPP_APP_SECRET`, verifikasi challenge GET, dan abaikan `meta_message_id` yang sudah ada di `webhook_events`. Tulis pesan masuk ke `incoming_message_buffer`, lalu flush debounce durable 5–8 detik sebelum memanggil `order-parser`.
4. **State machine + tests** di `src/domain/state-machine.ts`. Tolak transisi mundur atau loncat status. Ready-stock mulai di `confirmed`. Izinkan `cancelled` dari status terbuka, serta `invoiced`/`partially_paid` -> `partially_paid`/`paid`.
5. **AI parser** di `src/services/order-parser.ts`: `generateObject` + Zod menghasilkan `ParsedOrderDraft`. Jika field wajib kurang, balas follow-up ke penjual. Jangan hitung total di prompt. Jika nama pembeli kosong, Reply #1 memakai `Pembeli: [belum diisi]`. Jika satu batch berisi lebih dari satu pembeli/alamat, tahan PDF dan minta konfirmasi.
6. **Commands + invoice + credit + payments**: `rekap besok`, `piutang`, `dp` / `bayar`, `lunas`, `batal`, terbitkan PDF, panggil `deduct_invoice_credit` dengan `idempotency_key` stabil per invoice, dan catat pembayaran melalui `record_order_payment`.
7. **Gate**: jalankan typecheck, lint, dan test. Jangan anggap selesai jika salah satu gagal.

## Environment

Salin `.env.example` ke `.env.local`. Jangan commit secret. `SUPABASE_SERVICE_ROLE_KEY` hanya dipakai di server.

## Out of scope until v2

Jangan implementasi batch quota harian, auto-reminder, top-up QRIS, retur, atau kirim sebagian sebelum 3 klien berbayar. Midtrans/Xendit hanya untuk Fase 2.
