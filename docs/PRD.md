# DealNota — Product Requirements (v1)

Dokumen ini merangkum apa yang dibangun di v1, untuk siapa, dan bagaimana keberhasilannya diukur di 2027. Baca dalam sekitar 5 menit.

## 1. Ringkasan Produk

DealNota adalah asisten admin WhatsApp 1-on-1 untuk grosir, supplier PO, katering, dan jasa B2B/konsultatif.

Penjual tetap membalas pembeli sendiri di WA. Setelah deal, penjual cukup **forward chat pesanan** ke bot DealNota. Bot menghasilkan **PDF nota bermerek toko** dan **mencatat piutang otomatis**. Tidak ada dashboard wajib. Tidak ada input katalog SKU.

Pembeli tidak pernah diajak chat oleh bot. Satu-satunya lawan bicara DealNota adalah penjual.

Input pesanan bersifat universal: forward chat WA, tempel pesan WA/IG (timestamp WA dibuang otomatis), atau ketik manual. Router perintah deterministik memisahkan isi pesanan dari perintah pendek.

## 2. Target Pengguna (v1) vs Yang Dihindari

**Target**

- Sweet spot: merchant B2B/PO Indonesia dengan **30–200 nota/bulan**.
- Transaksi rata-rata **Rp 200.000–jutaan**.
- Ada negosiasi di WA, lalu DP, tempo, atau cicilan.
- Pemilik memegang WA sendiri dan malas buka dashboard.

Posisi ini dibedakan dari alat flat-rate murah seperti PosAgen, dan dari tier enterprise seperti Canggih AI (Rp 499rb–1,5 jt/bulan).

**Hindari di v1**

- Eceran tunai **di bawah Rp 100.000**.
- Distributor besar yang butuh ERP penuh plus sync marketplace.

## 3. Alur Pengguna (End-to-End)

### Onboarding (2 menit)

1. Penjual menyimpan nomor bot.
2. Mengirim nama toko, plus info rekening, QRIS statis toko, dan logo jika ada.
3. Mendapat **15 nota gratis**. **15 nota bonus** cair setelah top-up berbayar pertama.

### Buat Nota

1. Penjual mengirim pesanan lewat forward, tempel, atau ketik manual (1 atau beberapa bubble).
2. Dalam jeda **5–8 detik**, penjual boleh mengetik nama pembeli, atau mengirim screenshot chat.
3. Bot merangkum **1 balasan konfirmasi**. Jika identitas kosong: `Pembeli: [belum diisi]` — penjual membalas `"[Nama], OK"`.
4. Setelah `OK`, bot mengirim **PDF nota + ringkasan di caption** (1 pesan). Chat WA dikunci **2 balasan per order**.

Invoice terbit hanya setelah penjual mengonfirmasi. Total rupiah dihitung sistem, bukan model. Sisa kuota DealNota tidak dicetak di PDF; hanya di caption ke penjual.

### Revisi dan aksi sekunder

- Setelah Balasan #1, jendela revisi memakai debounce **10 detik**.
- Aksi `dp`, `lunas`, `piutang`, `rekap besok`, `topup`, dan edit lanjutan memakai **link web bertanda tangan** (biaya Meta Rp 0).

### Model status 3 sumbu

- `order_status`: `draft` | `awaiting_confirmation` | `confirmed` | `cancelled`
- `delivery_status`: `pending` | `delivered`
- `payment_status`: `unpaid` | `partial` | `paid`
- `invoiced_at`: terisi saat PDF terbit. DP sebelum invoice tetap tercatat di `payment_status = partial`.

### Kelola Piutang & Perintah Penjual

| Perintah | Fungsi |
|---|---|
| `rekap besok` | Rekap pesanan untuk keesokan hari |
| `piutang` | Daftar tagihan yang masih terbuka |
| `dp` / `bayar [nominal]` | Catat DP atau cicilan |
| `lunas` | Tandai tagihan lunas |
| `batal [alasan]` | Batalkan pesanan |

Perintah ini boleh diketik di WA, lalu dilanjutkan di link web bertanda tangan agar chat tetap 2 balasan.

### Top-Up Kuota

Aktif sejak **klien berbayar eksternal pertama**. Tidak ditunda ke Fase 2.

1. Penjual mengetik `topup` atau membuka link top-up.
2. Memilih paket: **Rp 50.000 / 20 nota**, **Rp 100.000 / 40 nota**, **Rp 250.000 / 100 nota**.
3. Membayar via **QRIS dinamis Midtrans** (utama, daftar KTP perorangan) atau **Duitku** (cadangan). Registrasi Rp 0, biaya bulanan Rp 0, biaya transaksi ~0,7%.
4. Saldo kuota masuk otomatis setelah webhook terverifikasi. Cadangan darurat: perintah admin `/topup` di WA.

Kuota tidak hangus. Tidak ada biaya bulanan. Peringatan ke penjual saat sisa **≤ 5 nota**, plus opsi **+3 nota darurat**.

## 4. Scope v1 vs Ditunda ke v2

**Masuk v1**

- Model status 3 sumbu + `invoiced_at`.
- Input universal + router perintah deterministik.
- Pembayaran sebagian / DP lewat tabel `order_payments`.
- Pembatalan pesanan.
- Tabel `buyers` (identitas pembeli per toko).
- Debounce multi-bubble 5–8 detik; jendela revisi 10 detik setelah Balasan #1.
- Chat WA dikunci 2 balasan per order; aksi sekunder ke link web bertanda tangan.
- QRIS top-up otomatis Midtrans/Duitku sejak klien berbayar eksternal pertama.
- **Auto-Learn Harga Pasif (Nol Setup SKU):** pembeli tetap chat bebas tanpa template; penjual tidak wajib input katalog SKU di awal. Harga terakhir per item tersimpan otomatis di `item_price_memory` setelah transaksi pertama (opsional: kirim 1 foto daftar harga saat onboarding untuk usaha dengan pricelist baku).
- **Aturan Diskon Volume & Anti-Unlimited:** harga standar Rp 2.500/nota; batas bawah (*hard floor*) Rp 2.000/nota hanya untuk paket borong prabayar multi-toko/volume besar (misal 500 nota = Rp 1.000.000); dilarang menjual paket langganan *flat unlimited* (menghindari margin bocor karena biaya pesan Meta per transaksi); kompensasi referral diberikan berupa bonus +20 nota hanya setelah toko rujukan benar-benar melakukan top-up berbayar.

**Ditunda ke v2**

- Retur barang.
- Kirim sebagian (*partial delivery*).
- Pengingat piutang otomatis ke nomor pembeli.
- Multi-staf per toko.
- Ekspor akuntansi.

## 5. KPI Kuartalan 2027

### Q1 (Feb–Mar)

- **Bisnis:** 3–5 klien bayar, ≥20 demo lapangan, ≥60% top-up ulang.
- **Teknis:** PDF <10 detik, akurasi parsing ≥85%, 0 kebocoran antar-toko (RLS), chat WA dikunci 2 balasan.
- **UX:** onboarding <2 menit.

### Q2 (Apr–Jun)

- **Bisnis:** 15–20 klien aktif, konversi demo→bayar ≥25%.
- **Teknis:** top-up QRIS otomatis & idempotent, link revisi web, uptime ≥99%, backup harian.

### Q3 (Jul–Sep)

- **Bisnis:** 35–40 klien aktif, ≥25% dari referral.
- **Teknis:** rate-limiting / anti-replay webhook, audit log pembayaran.

### Q4 (Okt–Des)

- **Bisnis:** 50–80 klien aktif, retensi ≥70%, churn <10%/bln.
- **Teknis:** alert error otomatis, kesiapan multi-staf & ekspor Excel.
- **Ekspansi 2028:** add-on langganan, duplikasi kota, iklan.
