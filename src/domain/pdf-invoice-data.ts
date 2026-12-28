import type { DeliveryStatus, OrderLifecycleStatus, PaymentStatus } from "./status-model";

export type PdfInvoiceItem = {
  name: string;
  qty: number;
  unit: string | null;
  unitPriceIdr: number;
  lineTotalIdr: number;
};

export type PdfPaymentHistoryItem = {
  amountIdr: number;
  recordedAt: string;
  note: string | null;
};

export type PdfInvoiceData = {
  storeName: string;
  storePhone: string;
  shortCode: string;
  revisionCount: number;
  issuedAt: string;
  buyerName: string;
  deliverySchedule: string | null;
  deliveryStatus: DeliveryStatus;
  orderStatus: OrderLifecycleStatus;
  paymentStatus: PaymentStatus;
  items: PdfInvoiceItem[];
  subtotalIdr: number;
  shippingIdr: number;
  totalIdr: number;
  paidAmountIdr: number;
  remainingIdr: number;
  payments: PdfPaymentHistoryItem[];
  bankName: string | null;
  bankAccountNumber: string | null;
  bankAccountHolder: string | null;
  qrisImagePng: Uint8Array | null;
};

export function assertPdfInvoiceDataHasNoQuota(data: PdfInvoiceData): void {
  const serialized = JSON.stringify(data);
  if (
    /remainingQuota|creditBalance|credit_balance|sisa kuota|sisa nota/i.test(
      serialized,
    )
  ) {
    throw new Error("PDF invoice data must not include quota or credit balance");
  }
}
