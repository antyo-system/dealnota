# NotaWA — Unit Economics & Biaya

Angka di dokumen ini adalah HPP dan biaya operasional untuk founder. Semua rupiah adalah estimasi konservatif setelah tarif Meta Indonesia efektif Oktober 2026.

## 1. Harga Jual & Paket Kuota

Harga jual: **Rp 2.500 / nota**. Tanpa biaya bulanan. Kuota tidak hangus.

| Paket | Harga | Isi |
|---|---|---|
| Onboarding | Gratis | 30 nota |
| Starter | Rp 50.000 | 20 nota |
| Standar | Rp 100.000 | 40 nota |
| Grosir | Rp 250.000 | 100 nota |

### Aturan Nego, Paket Volume & Referral

- Harga standar: **Rp 2.500/nota**.
- Batas bawah (*hard floor*) borong/multi-toko prabayar: **Rp 2.000/nota** (contoh 500 nota = Rp 1.000.000, margin bersih tetap >Rp 730–1.150/nota).
- Larangan paket *flat unlimited* bulanan (karena biaya Meta per pesan bersifat variabel per transaksi).
- Referral: bonus **+20 nota** hanya cair setelah klien yang direferensikan menyelesaikan top-up berbayar pertama.

## 2. Rincian HPP Variabel per 1 Nota

Hitungan di bawah berlaku **setelah** 1.000 pesan Service gratis Meta per bulan habis.

### Meta WhatsApp Cloud API

Tarif Service Message Indonesia (efektif Okt 2026): **Rp 356,65 + PPN 11% ≈ Rp 396/pesan keluar**.

- Alur normal (2 balasan: ringkasan + PDF): **~Rp 792**.
- Batas atas / worst-case (3 balasan, ada 1x revisi di WA): **~Rp 1.188**.

Read receipt gratis. Jangan kirim balasan basa-basi.

### Komponen lain

| Komponen | Estimasi per nota |
|---|---|
| LLM Parser (teks chat → JSON) | ~Rp 30 – Rp 60 |
| Payment Gateway QRIS (0,7% + PPN 11% ≈ 0,78%) | ~Rp 20/nota |
| PDF generation & storage sementara | ~Rp 0 – Rp 10 |

Catatan QRIS: biaya gateway kira-kira **Rp 390 per top-up Rp 50.000** dan **Rp 780 per top-up Rp 100.000**. Jadikan QRIS metode default. Virtual Account bank (~Rp 4.000–4.400 flat) hanya untuk paket **≥ Rp 250.000**, atau biaya admin ditanggung pembeli.

### Total

- **HPP variabel:** ~Rp 850 (normal) s.d. ~Rp 1.270 (worst-case).
- **Profit kotor per nota:** ~Rp 1.230 – Rp 1.650.
- **Estimasi konservatif:** **~Rp 1.500/nota** atau **~60%**.

## 3. Profit Bersih per Paket Top-Up (QRIS)

| Paket | Rata-rata | Rentang setelah kuota Meta habis | Selama masih di 1.000 pesan gratis Meta |
|---|---|---|---|
| Rp 50.000 (20 nota) | ~Rp 30.000 | Rp 24.200 – Rp 32.600 | ~Rp 48.000 |
| Rp 100.000 (40 nota) | ~Rp 60.000 | Rp 48.400 – Rp 65.200 | ~Rp 96.000 |

Rentang mengikuti HPP normal vs worst-case, dikurangi biaya QRIS paket.

## 4. Biaya Tetap (Fixed Cost Server & Operasional)

### Fase Awal (1–30 klien, Q1–Q2 2027)

| Item | Biaya |
|---|---|
| Domain | ~Rp 150rb–250rb/tahun ≈ Rp 15rb–20rb/bln |
| Nomor SIM khusus bot WA | ~Rp 20rb/bln |
| Vercel Hobby | Rp 0 |
| Supabase Free | Rp 0 |
| Upstash Free | Rp 0 |
| Payment Gateway | Rp 0/bln |
| **Total** | **~Rp 40.000/bulan** |

### Fase Skala (50–100 klien, Q3–Q4 2027)

| Item | Biaya |
|---|---|
| Vercel Pro | $20 ≈ Rp 330rb |
| Supabase Pro | $25 ≈ Rp 410rb |
| Upstash / Monitoring | ~Rp 100rb–160rb |
| Domain + SIM | ~Rp 40rb |
| **Total** | **~Rp 880.000–Rp 950.000/bulan** |

## 5. Titik Impas (BEP) & Simulasi Bulanan

Asumsi profit kotor konservatif **~Rp 1.500/nota**.

- **Fase Awal:** cukup **~30 nota/bulan** (~1 klien kecil) sudah nutup biaya domain & SIM.
- **Fase Skala:** butuh **~650 nota/bulan** (~7 klien menengah) untuk nutup server Pro ~Rp 950rb/bulan.

### Simulasi

| Skala | Volume | Omzet | Profit bersih setelah server Pro |
|---|---|---|---|
| 50 klien × 100 nota | 5.000 nota/bln | Rp 12,5 jt | **~Rp 6,5 jt/bulan** |
| 100 klien × 100 nota | 10.000 nota/bln | Rp 25 jt | **~Rp 14 jt/bulan** |

Hitungan kasar 50 klien: 5.000 × Rp 1.500 = Rp 7,5 jt profit kotor, dikurangi ~Rp 950rb server ≈ Rp 6,5 jt. Skala 100 klien mengikuti pola yang sama.
