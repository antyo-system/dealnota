import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { PdfInvoiceData } from "../src/domain/pdf-invoice-data";
import { renderInvoicePdf } from "../src/pdf/invoice-pdf";

const QRIS_PNG = Uint8Array.from(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    "base64",
  ),
);

function baseInvoice(overrides: Partial<PdfInvoiceData> = {}): PdfInvoiceData {
  return {
    storeName: "Toko Melati Florist",
    storePhone: "628111000000",
    shortCode: "#104",
    revisionCount: 2,
    issuedAt: "2026-12-28T08:00:00.000Z",
    buyerName: "Bu Sari",
    deliverySchedule: "besok pagi",
    deliveryStatus: "pending",
    orderStatus: "confirmed",
    paymentStatus: "unpaid",
    items: [
      {
        name: "Mawar merah premium dengan wrapping kertas kraft dan pita satin",
        qty: 2,
        unit: "iket",
        unitPriceIdr: 75_000,
        lineTotalIdr: 150_000,
      },
      {
        name: "Baby breath",
        qty: 1,
        unit: null,
        unitPriceIdr: 25_000,
        lineTotalIdr: 25_000,
      },
    ],
    subtotalIdr: 175_000,
    shippingIdr: 15_000,
    totalIdr: 190_000,
    paidAmountIdr: 0,
    remainingIdr: 190_000,
    payments: [],
    bankName: "BCA",
    bankAccountNumber: "1234567890",
    bankAccountHolder: "Toko Melati",
    qrisImagePng: QRIS_PNG,
    ...overrides,
  };
}

function inflatePdfStreams(pdf: Buffer): string {
  const raw = pdf.toString("latin1");
  const chunks: string[] = [raw];
  const streamPattern = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match = streamPattern.exec(raw);
  while (match !== null) {
    const payload = match[1];
    if (payload !== undefined) {
      try {
        chunks.push(inflateSync(Buffer.from(payload, "latin1")).toString("latin1"));
      } catch {
        chunks.push(payload);
      }
    }
    match = streamPattern.exec(raw);
  }
  return chunks.join("\n");
}

function decodePdfHexText(extracted: string): string {
  const parts: string[] = [];
  const hexPattern = /<([0-9A-Fa-f]+)>/g;
  let match = hexPattern.exec(extracted);
  while (match !== null) {
    const hex = match[1];
    if (hex !== undefined && hex.length % 2 === 0) {
      parts.push(Buffer.from(hex, "hex").toString("latin1"));
    }
    match = hexPattern.exec(extracted);
  }
  return parts.join("");
}

function pdfContains(pdf: Buffer, needle: string): boolean {
  const extracted = inflatePdfStreams(pdf);
  if (extracted.includes(needle)) {
    return true;
  }
  return decodePdfHexText(extracted).includes(needle);
}

describe("invoice PDF visual states", () => {
  it("renders BELUM BAYAR with store hero, payment card, and remaining balance", async () => {
    const pdf = await renderInvoicePdf(baseInvoice());
    expect(pdf.subarray(0, 4).toString("utf8")).toBe("%PDF");
    expect(pdfContains(pdf, "BELUM BAYAR")).toBe(true);
    expect(pdfContains(pdf, "Toko Melati Florist")).toBe(true);
    expect(pdfContains(pdf, "Pembeli: Bu Sari")).toBe(true);
    expect(pdfContains(pdf, "Jadwal: besok pagi")).toBe(true);
    expect(pdfContains(pdf, "Sisa Tagihan")).toBe(true);
    expect(pdfContains(pdf, "Transfer: BCA 1234567890 a.n. Toko Melati")).toBe(true);
    expect(pdfContains(pdf, "Nota resmi via DealNota")).toBe(true);
    expect(pdfContains(pdf, "dealnota.com")).toBe(true);
    expect(pdf.toString("latin1")).not.toMatch(/remainingQuota|creditBalance|sisa kuota/i);
  });

  it("renders CICILAN with payment history", async () => {
    const pdf = await renderInvoicePdf(
      baseInvoice({
        paymentStatus: "partial",
        paidAmountIdr: 50_000,
        remainingIdr: 140_000,
        payments: [{ amountIdr: 50_000, recordedAt: "2026-12-28", note: "DP" }],
      }),
    );
    expect(pdf.subarray(0, 4).toString("utf8")).toBe("%PDF");
    expect(pdfContains(pdf, "CICILAN")).toBe(true);
    expect(pdfContains(pdf, "Riwayat Bayar")).toBe(true);
    expect(pdfContains(pdf, "2026-12-28")).toBe(true);
    expect(pdfContains(pdf, "DP")).toBe(true);
    expect(pdf.toString("latin1")).not.toMatch(/remainingQuota|creditBalance|sisa kuota/i);
  });

  it("renders LUNAS when the remaining balance is zero", async () => {
    const pdf = await renderInvoicePdf(
      baseInvoice({
        paymentStatus: "paid",
        paidAmountIdr: 190_000,
        remainingIdr: 0,
        payments: [{ amountIdr: 190_000, recordedAt: "2026-12-28", note: "lunas" }],
        bankAccountNumber: null,
        qrisImagePng: null,
      }),
    );
    expect(pdf.subarray(0, 4).toString("utf8")).toBe("%PDF");
    expect(pdfContains(pdf, "LUNAS")).toBe(true);
    expect(pdfContains(pdf, "Sisa Tagihan")).toBe(true);
    expect(pdfContains(pdf, "Rp 0")).toBe(true);
    expect(pdf.toString("latin1")).not.toMatch(/remainingQuota|creditBalance|sisa kuota/i);
  });

  it("renders DIBATALKAN with the cancelled watermark label", async () => {
    const pdf = await renderInvoicePdf(
      baseInvoice({
        orderStatus: "cancelled",
        paymentStatus: "unpaid",
      }),
    );
    expect(pdf.subarray(0, 4).toString("utf8")).toBe("%PDF");
    expect(pdfContains(pdf, "DIBATALKAN")).toBe(true);
    expect(pdfContains(pdf, "Nota resmi via DealNota")).toBe(true);
    expect(pdfContains(pdf, "dealnota.com")).toBe(true);
    expect(pdf.toString("latin1")).not.toMatch(/remainingQuota|creditBalance|sisa kuota/i);
  });
});
