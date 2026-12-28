# DealNota — User Flow & UX Spec (v1)

Dokumen ini mengunci alur penggunaan (*user flow*) dan standar tampilan DealNota agar konsisten saat coding, testing lapangan, maupun onboarding co-founder.

Prinsip utama: **tanpa dashboard wajib, penjual tetap pegang penuh chat ke pembeli, bot bekerja diam-diam di belakang layar dengan chat WA dikunci 2 balasan per order (draf + PDF).**

---

## 1. Alur Utama: Input Pesanan → Nota PDF (2 Balasan Bot)

Input universal: forward chat WA, tempel pesan WA/IG (timestamp WA dibuang otomatis), atau ketik manual. Router perintah deterministik memisahkan isi pesanan dari perintah pendek.

```mermaid
flowchart TD
    A[Penjual terima order dari pembeli] --> B[Forward, tempel, atau ketik pesanan ke DealNota]
    B --> C{Ketik nama pembeli\ndalam 6 detik?}
    C -- Ya / Screenshot ada header --> D[Debounce buffer 5-8 detik\nRead receipt biru langsung aktif]
    C -- Lupa ketik nama --> D
    D --> E[Balasan Bot #1: Draf Rekap Lengkap\nItem, qty, total]
    E --> F{Status nama &\nisi draf}
    F -- Lengkap & benar --> G[Penjual balas: OK]
    F -- Nama belum ada --> H[Penjual balas: Bu Sari, OK]
    F -- Perlu revisi --> I[Jendela revisi 10 detik\natau link edit web Rp 0]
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
- **Chat WA dikunci 2 balasan per order.** Aksi sekunder (`dp`, `lunas`, `piutang`, `rekap besok`, `topup`, edit) memakai link web bertanda tangan (biaya Meta Rp 0). Setelah Balasan #1, revisi memakai debounce 10 detik.

### Aturan Auto-Learn Harga (Nol Input SKU di Awal)
Pembeli **tidak perlu isi template** dan penjual **tidak wajib input katalog SKU di awal**:
- **Transaksi pertama (harga item belum dikenal):** penjual *forward* chat bebas pembeli (misal `"mba mawar 2 iket buat besok"`). Di Balasan #1 bot menulis `Mawar × 2 — Harga: [belum diisi]` dan memandu: `Balas misal: "Bu Sari, mawar 75rb, OK"`. Penjual balas 1 baris itu → Balasan #2 langsung kirim PDF nota **sekaligus menyimpan `Mawar = Rp 75.000`** ke `item_price_memory` toko tersebut.
- **Transaksi ke-2 dan seterusnya:** saat penjual *forward* `"mawar 2 iket"`, bot otomatis mengisi `Rp 75.000` di Balasan #1. Penjual cukup balas `OK` (atau timpa jika harga berubah, misal `"mawar 80rb, OK"`, yang otomatis memperbarui memori harga).
- **Opsi bonus (tidak wajib):** usaha dengan harga baku (misal cuci sepatu) boleh kirim **1 foto daftar harga** saat onboarding untuk mengisi memori harga awal.
- Jika harga khusus pembeli masih ditahan, PDF otomatis tidak terbit sampai penjual mengonfirmasi.

---

## 2. Alur Piutang: DP, Cicilan, Lunas, dan Batal

Status memakai 3 sumbu: `order_status`, `delivery_status`, `payment_status`, plus `invoiced_at`. DP sebelum invoice tetap tercatat.

| Perintah Penjual | Efek status | Efek ke PDF / Rekap |
| --- | --- | --- |
| `dp 500rb` / `bayar 500rb` | `payment_status = partial` | Mencatat `order_payments`, memperbarui `Sudah Bayar` & `Sisa Tagihan` |
| `lunas` | `payment_status = paid` | Menutup piutang, badge `LUNAS` |
| `batal [alasan]` | `order_status = cancelled` | Watermark diagonal `DIBATALKAN` agar tidak tertagih ulang |
| `piutang` | — | Ringkasan tagihan belum lunas; aksi lanjutan di link web Rp 0 |

---

## 3. Alur Top-Up Kuota (QRIS Default)

Aktif sejak klien berbayar eksternal pertama. Gateway: Midtrans (utama) atau Duitku (cadangan).

```mermaid
flowchart LR
    A[Caption ke penjual:\nSisa kuota 5 nota] --> B[Penjual ketik: topup]
    B --> C[Pilihan paket\n50rb / 100rb / 250rb]
    C --> D[Penjual pilih paket]
    D --> E[QRIS dinamis\nMidtrans / Duitku]
    E --> F[Penjual scan & bayar]
    F --> G[Webhook terverifikasi 2-5 detik\nSaldo +kuota & konfirmasi masuk]
```

- **Default metode bayar:** QRIS (~0,7%) . Registrasi dan biaya bulanan gateway Rp 0.
- **Peringatan kuota rendah:** saat sisa **≤ 5 nota**, caption ke penjual memberi peringatan. Opsi **+3 nota darurat**.
- **Cadangan darurat:** perintah admin `/topup` di WA, di samping webhook QRIS otomatis.
- **Anti-nyangkut:** perintah `cek bayar` jika notifikasi webhook terlambat.
- Onboarding: **15 nota gratis** saat daftar + **15 nota bonus** setelah top-up berbayar pertama.

---

## 4. Standar Visual PDF Nota (Wajib Terbaca < 3 Detik di Layar HP)

Karena DealNota tidak memaksa dashboard, **PDF nota dan pesan rekap WA adalah wajah produk.** PDF mobile-first wajib memuat:

1. **Header toko:** nama toko, nomor WA toko.
2. **Badge status:** `BELUM BAYAR` / `CICILAN` / `LUNAS` / watermark diagonal `DIBATALKAN`.
3. **Kode pendek** (`#104`) + timestamp `Rev-N`.
4. **Pembeli dan jadwal kirim.**
5. **Tabel item** dengan satuan eksplisit; angka rata kanan.
6. **Riwayat DP/pembayaran** + **`Sisa Tagihan`** yang menonjol.
7. **Rekening toko dan/atau gambar QRIS statis toko.** DealNota tidak pernah menahan dana pembeli merchant.

Jangan cetak sisa kuota DealNota di dalam PDF. Sisa kuota hanya di caption ke penjual.

---

## 5. UX Checklist Sebelum Pilot Klien Pertama (Q1)
- [ ] Pemilik toko paham alur input pesanan → PDF dalam < 2 menit tanpa panduan panjang.
- [ ] PDF nota tajam dan terbaca tanpa *zoom* berlebih di layar HP Android 6 inci.
- [ ] Status `CICILAN` dan watermark `DIBATALKAN` mustahil tertukar dengan nota aktif.
- [ ] 1 video demo 20–30 detik (input pesanan → PDF keluar) siap di HP founder untuk demo di toko.
- [ ] Peringatan sisa kuota ≤ 5 nota muncul di caption ke penjual, bukan di PDF.
