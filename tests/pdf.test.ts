import { describe, expect, it } from "vitest";
import { renderInvoicePdf } from "../src/pdf/invoice-pdf";
import type { PdfInvoiceData } from "../src/domain/pdf-invoice-data";

const sample: PdfInvoiceData = {
  storeName: "Toko Pilot",
  storePhone: "628111000000",
  shortCode: "#104",
  revisionCount: 1,
  issuedAt: "2026-12-28T08:00:00.000Z",
  buyerName: "Bu Sari",
  deliverySchedule: "besok",
  deliveryStatus: "pending",
  orderStatus: "confirmed",
  paymentStatus: "partial",
  items: [
    {
      name: "Mawar",
      qty: 2,
      unit: "iket",
      unitPriceIdr: 75_000,
      lineTotalIdr: 150_000,
    },
  ],
  subtotalIdr: 150_000,
  shippingIdr: 0,
  totalIdr: 150_000,
  paidAmountIdr: 50_000,
  remainingIdr: 100_000,
  payments: [{ amountIdr: 50_000, recordedAt: "2026-12-28", note: "DP" }],
  bankName: "BCA",
  bankAccountNumber: "123",
  bankAccountHolder: "Toko Pilot",
  qrisImagePng: null,
};

describe("invoice PDF", () => {
  it("renders a PDF binary without quota fields", async () => {
    const pdf = await renderInvoicePdf(sample);
    expect(pdf.subarray(0, 4).toString("utf8")).toBe("%PDF");
    expect(pdf.toString("latin1")).not.toMatch(/remainingQuota|creditBalance|sisa kuota/i);
  });
});
