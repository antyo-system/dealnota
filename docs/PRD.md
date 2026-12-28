# NotaWA — Product Requirements (v1)

Dokumen ini merangkum apa yang dibangun di v1, untuk siapa, dan bagaimana keberhasilannya diukur di 2027. Baca dalam sekitar 5 menit.

## 1. Ringkasan Produk

NotaWA adalah asisten admin WhatsApp 1-on-1 untuk grosir, supplier PO, katering, dan jasa B2B/konsultatif.

Penjual tetap membalas pembeli sendiri di WA. Setelah deal, penjual cukup **forward chat pesanan** ke bot NotaWA. Bot menghasilkan **PDF nota bermerek toko** dan **mencatat piutang otomatis**. Tidak ada dashboard wajib. Tidak ada input katalog SKU.

Pembeli tidak pernah diajak chat oleh bot. Satu-satunya lawan bicara NotaWA adalah penjual.

## 2. Target Pengguna (v1) vs Yang Dihindari

**Target**

- Transaksi rata-rata **Rp 200.000–jutaan**.
- Ada negosiasi di WA, lalu DP, tempo, atau cicilan.
- Pemilik memegang WA sendiri dan malas buka dashboard.

**Hindari di v1**

- Eceran tunai **di bawah Rp 100.000**.
- Distributor besar yang butuh ERP penuh plus sync marketplace.

## 3. Alur Pengguna (End-to-End)

### Onboarding (2 menit)

1. Penjual menyimpan nomor bot.
2. Mengirim nama toko, plus info rekening dan logo jika ada.
3. Mendapat **30 nota gratis**.

### Buat Nota (Forward-Only)

1. Penjual forward **1 atau beberapa bubble** chat pembeli.
2. Dalam jeda **5–8 detik**, penjual boleh mengetik nama pembeli, atau mengirim screenshot chat.
3. Bot merangkum **1 balasan konfirmasi**. Jika identitas kosong: `Pembeli: [belum diisi]` — penjual membalas `"[Nama], OK"`.
4. Setelah `OK`, bot mengirim **PDF nota + ringkasan dalam 1 pesan**.

Invoice terbit hanya setelah penjual mengonfirmasi. Total rupiah dihitung sistem, bukan model.

### Revisi

- Maksimal **1x revisi di WA**.
- Batas keras: **3 balasan bot per order**.
- Revisi lebih lanjut lewat **link web edit cepat tanpa login** (biaya Meta Rp 0).

### Kelola Piutang & Perintah Penjual

| Perintah | Fungsi |
|---|---|
| `rekap besok` | Rekap pesanan untuk keesokan hari |
| `piutang` | Daftar tagihan yang masih terbuka |
| `dp` / `bayar [nominal]` | Catat DP atau cicilan |
| `lunas` | Tandai tagihan lunas |
| `batal [alasan]` | Batalkan pesanan |

### Top-Up Kuota

1. Penjual mengetik `topup`.
2. Memilih paket: **Rp 50.000 / 20 nota**, **Rp 100.000 / 40 nota**, **Rp 250.000 / 100 nota**.
3. Membayar via **QRIS dinamis Payment Gateway**. Pada 3–5 klien pilot pertama, pembayaran boleh dicek manual oleh admin.
4. Saldo kuota masuk otomatis setelah pembayaran terverifikasi.

Kuota tidak hangus. Tidak ada biaya bulanan.

## 4. Scope v1 vs Ditunda ke v2

**Masuk v1**

- 7 status pesanan: `pending_check`, `confirmed`, `delivered`, `invoiced`, `partially_paid`, `paid`, `cancelled`.
- Pembayaran sebagian / DP lewat tabel `order_payments`.
- Pembatalan pesanan.
- Tabel `buyers` (identitas pembeli per toko).
- Debounce multi-bubble 5–8 detik.
- Batas 3 balasan WA per order.
- QRIS top-up kuota.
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
- **Teknis:** PDF <10 detik, akurasi parsing ≥85%, 0 kebocoran antar-toko (RLS), batas 3 balasan aktif.
- **UX:** onboarding <2 menit.

### Q2 (Apr–Jun)

- **Bisnis:** 15–20 klien aktif, konversi demo→bayar ≥25%.
- **Teknis:** top-up QRIS otomatis & idempotent, link revisi web, uptime ≥99%, backup harian.

### Q3 (Jul–Sep)

- **Bisnis:** 35–40 klien aktif, ≥25% dari referral.
- **Teknis:** migrasi server Pro, rate-limiting / anti-replay webhook, audit log pembayaran.

### Q4 (Okt–Des)

- **Bisnis:** 50–80 klien aktif, retensi ≥70%, churn <10%/bln.
- **Teknis:** alert error otomatis, kesiapan multi-staf & ekspor Excel.
- **Ekspansi 2028:** add-on langganan, duplikasi kota, iklan.
