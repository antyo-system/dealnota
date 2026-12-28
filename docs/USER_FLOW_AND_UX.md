# NotaWA — User Flow & UX Spec (v1)

Dokumen ini mengunci alur penggunaan (*user flow*) dan standar tampilan NotaWA agar konsisten saat coding, testing lapangan, maupun onboarding co-founder.

Prinsip utama: **tanpa dashboard wajib, penjual tetap pegang penuh chat ke pembeli, bot bekerja diam-diam di belakang layar dengan maksimal 3 balasan per order (target normal: 2 balasan).**

---

## 1. Alur Utama: Forward Chat → Nota PDF (Target 2 Balasan Bot)

```mermaid
flowchart TD
    A[Penjual terima order dari pembeli di WA] --> B[Penjual forward 1-5 bubble chat ke NotaWA]
    B --> C{Ketik nama pembeli\ndalam 6 detik?}
    C -- Ya / Screenshot ada header --> D[Debounce buffer 5-8 detik\nRead receipt biru langsung aktif]
    C -- Lupa ketik nama --> D
    D --> E[Balasan Bot #1: Draf Rekap Lengkap\nItem, qty, total, sisa kuota]
    E --> F{Status nama &\nisi draf}
    F -- Lengkap & benar --> G[Penjual balas: OK]
    F -- Nama belum ada --> H[Penjual balas: Bu Sari, OK]
    F -- Perlu revisi kecil --> I[Penjual ketik koreksi 1x\natau klik link edit web Rp 0]
    G --> J[Balasan Bot #2: PDF Nota + Caption\nSaldo kuota otomatis -1]
    H --> J
    I --> E
    J --> K[Penjual forward PDF ke pembeli]
```

### Aturan Micro-Interaction (Anti-Bocor Biaya Meta)
- **Tidak ada balasan basa-basi.** Jangan kirim `"Oke sebentar ya"` atau `"Pesan diterima"`. Cukup aktifkan *read receipt* (centang biru) + *typing indicator* selama jendela *debounce* 5–8 detik.
- **Identitas pembeli tanpa balasan ekstra.** Pesan *forward* WA tidak membawa nama/nomor pengirim asli.
  - Jalur normal: penjual *forward* chat lalu langsung ketik 1 baris nama (misal `Bu Sari`) dalam 6 detik. Jika pelanggan sudah ada di tabel `buyers`, alamat otomatis terisi.
  - Jalur lupa: Balasan #1 tetap menampilkan semua item + prompt `Balas "Bu Sari, OK" untuk cetak nota`. Total tetap 2 balasan.
- **Pencegahan order tercampur.** Buffer 5–8 detik otomatis ditutup begitu Balasan #1 terkirim. Jika parser mendeteksi >1 alamat atau pembeli berbeda dalam 1 tarikan, bot menahan PDF dan meminta konfirmasi singkat.
- **Revisi berat = Rp 0 biaya Meta.** Maksimal 3 balasan bot per order. Di bawah Balasan #1 selalu ada link edit web ringan (tanpa login, *signed token*) untuk edit banyak item sekaligus.

### Aturan Auto-Learn Harga (Nol Input SKU di Awal)
Pembeli **tidak perlu isi template** dan penjual **tidak wajib input katalog SKU di awal**:
- **Transaksi pertama (harga item belum dikenal):** penjual *forward* chat bebas pembeli (misal `"mba mawar 2 iket buat besok"`). Di Balasan #1 bot menulis `Mawar × 2 — Harga: [belum diisi]` dan memandu: `Balas misal: "Bu Sari, mawar 75rb, OK"`. Penjual balas 1 baris itu → Balasan #2 langsung kirim PDF nota **sekaligus menyimpan `Mawar = Rp 75.000`** ke `item_price_memory` toko tersebut.
- **Transaksi ke-2 dan seterusnya:** saat penjual *forward* `"mawar 2 iket"`, bot otomatis mengisi `Rp 75.000` di Balasan #1. Penjual cukup balas `OK` (atau timpa jika harga berubah, misal `"mawar 80rb, OK"`, yang otomatis memperbarui memori harga).
- **Opsi bonus (tidak wajib):** usaha dengan harga baku (misal cuci sepatu) boleh kirim **1 foto daftar harga** saat onboarding untuk mengisi memori harga awal.

---

## 2. Alur Piutang: DP, Cicilan, Lunas, dan Batal

Penjual cukup membalas di chat NotaWA dengan perintah pendek tanpa membuka dashboard:

| Perintah Penjual | Status Order | Efek ke PDF / Rekap |
| --- | --- | --- |
| `dp 500rb` / `bayar 500rb` | `partially_paid` | Mencatat pembayaran di `order_payments`, memperbarui `Sudah Bayar` & `Sisa Tagihan` |
| `lunas` | `paid` | Menutup piutang, menerbitkan/memperbarui cap `LUNAS` |
| `batal [alasan]` | `cancelled` | Berlaku sebelum `paid`; nota diberi watermark diagonal `DIBATALKAN` agar tidak tertagih ulang |
| `piutang` | — | Menampilkan ringkasan tagihan belum lunas & jatuh tempo dalam 1 pesan WA ringkas |

---

## 3. Alur Top-Up Kuota (QRIS Default)

```mermaid
flowchart LR
    A[Footer nota tampilkan\nSisa kuota: 5 nota] --> B[Penjual ketik: topup]
    B --> C[Bot kirim pilihan paket\n50rb / 100rb / 250rb]
    C --> D[Penjual pilih paket]
    D --> E[Bot kirim gambar QRIS dinamis\nPayment Gateway]
    E --> F[Penjual scan & bayar]
    F --> G[Webhook terverifikasi 2-5 detik\nSaldo +kuota & konfirmasi masuk]
```

- **Default metode bayar:** QRIS (~0,78% termasuk PPN) untuk paket Rp 50.000 (20 nota) dan Rp 100.000 (40 nota). Virtual Account hanya untuk paket ≥ Rp 250.000 agar biaya admin flat tidak memakan margin.
- **Fallback Q1 (pilot 3–5 klien pertama):** jika verifikasi Payment Gateway masih berjalan, transfer manual dicek dari mutasi asli lalu saldo ditambahkan lewat perintah admin.
- **Anti-nyangkut:** tersedia perintah `cek bayar` jika notifikasi webhook terlambat.

---

## 4. Standar Visual PDF Nota (Wajib Terbaca < 3 Detik di Layar HP)

Karena NotaWA tidak memaksa dashboard, **PDF nota dan pesan rekap WA adalah wajah produk.**

1. **Header Toko (Atas):** Nama toko (tebal), nomor WA toko, nomor nota otomatis (`NTW-YYYYMM-XXXX`), tanggal terbit, dan tanggal jatuh tempo (jika tempo).
2. **Blok Pembeli:** Nama pembeli (dan alamat jika tersimpan), dipisah jelas dari info toko.
3. **Tabel Item:** Maksimal 4 kolom (`Item`, `Qty`, `Harga`, `Subtotal`) dengan angka rata kanan (*tabular numbers*) agar mudah dicek di layar HP.
4. **Blok Total & Status Bayar (Kanan Bawah — Hierarki Tertinggi):**
   - Total Tagihan (ukuran paling besar & kontras tinggi).
   - Jika `partially_paid`: tampilkan baris `Sudah Bayar (DP/Cicilan)` dan highlight tebal **`Sisa Tagihan`**.
   - Badge status jelas: **LUNAS** (hijau), **BELUM LUNAS / CICILAN** (amber/merah terkendali), atau **watermark diagonal `DIBATALKAN`** untuk status `cancelled`.
5. **Footer Ringkas:** Rekening tujuan transfer toko (opsional) + 1 baris branding halus `Dibuat dengan NotaWA` (mesin referral organik gratis setiap kali nota diteruskan ke pembeli).

---

## 5. UX Checklist Sebelum Pilot Klien Pertama (Q1)
- [ ] Pemilik toko paham alur *forward* → PDF dalam < 2 menit tanpa panduan panjang.
- [ ] PDF nota tajam dan terbaca tanpa *zoom* berlebih di layar HP Android 6 inci.
- [ ] Status `CICILAN` dan watermark `DIBATALKAN` mustahil tertukar dengan nota aktif.
- [ ] 1 video demo 20–30 detik (forward chat → PDF keluar) siap di HP founder untuk demo di toko.
