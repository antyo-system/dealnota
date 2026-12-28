import PDFDocument from "pdfkit";
import { formatIdr } from "../domain/idr";
import {
  assertPdfInvoiceDataHasNoQuota,
  type PdfInvoiceData,
} from "../domain/pdf-invoice-data";
import { invoiceBadge } from "../domain/status-model";

function collectPdf(doc: PDFKit.PDFDocument): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => {
      chunks.push(chunk);
    });
    doc.on("end", () => {
      resolve(Buffer.concat(chunks));
    });
    doc.on("error", reject);
    doc.end();
  });
}

export async function renderInvoicePdf(data: PdfInvoiceData): Promise<Buffer> {
  assertPdfInvoiceDataHasNoQuota(data);

  const doc = new PDFDocument({
    size: "A4",
    margin: 36,
    info: {
      Title: `Nota ${data.shortCode}`,
      Author: data.storeName,
    },
  });

  const badge = invoiceBadge({
    orderStatus: data.orderStatus,
    paymentStatus: data.paymentStatus,
  });

  doc.fontSize(18).text(data.storeName, { continued: false });
  doc.fontSize(10).fillColor("#444444").text(data.storePhone);
  doc.moveDown(0.4);
  doc
    .fillColor("#111111")
    .fontSize(12)
    .text(`${data.shortCode}  Rev-${data.revisionCount}  ${data.issuedAt}`);
  doc.moveDown(0.3);
  doc.fontSize(14).fillColor(badge === "LUNAS" ? "#0a7a32" : "#9a3412").text(badge);
  doc.moveDown(0.6);

  doc.fillColor("#111111").fontSize(12).text(`Pembeli: ${data.buyerName}`);
  if (data.deliverySchedule !== null) {
    doc.fontSize(10).text(`Jadwal: ${data.deliverySchedule}`);
  }
  doc.moveDown(0.6);

  doc.fontSize(11).text("Item", 36, doc.y, { continued: true, width: 180 });
  doc.text("Qty", 220, doc.y, { continued: true, width: 70 });
  doc.text("Harga", 300, doc.y, { continued: true, width: 90 });
  doc.text("Subtotal", 400, doc.y);
  doc.moveDown(0.3);

  for (const item of data.items) {
    const qty = item.unit === null ? String(item.qty) : `${item.qty} ${item.unit}`;
    const y = doc.y;
    doc.fontSize(10).text(item.name, 36, y, { width: 180 });
    doc.text(qty, 220, y, { width: 70 });
    doc.text(formatIdr(item.unitPriceIdr), 300, y, { width: 90 });
    doc.text(formatIdr(item.lineTotalIdr), 400, y, { width: 120 });
    doc.moveDown(0.4);
  }

  doc.moveDown(0.5);
  doc.fontSize(11).text(`Subtotal: ${formatIdr(data.subtotalIdr)}`);
  if (data.shippingIdr > 0) {
    doc.text(`Ongkir: ${formatIdr(data.shippingIdr)}`);
  }
  doc.fontSize(16).text(`Total: ${formatIdr(data.totalIdr)}`);
  doc.moveDown(0.4);

  if (data.payments.length > 0) {
    doc.fontSize(11).text("Riwayat bayar:");
    for (const payment of data.payments) {
      const note = payment.note === null ? "" : ` (${payment.note})`;
      doc.fontSize(10).text(
        `${payment.recordedAt}  ${formatIdr(payment.amountIdr)}${note}`,
      );
    }
  }

  doc.moveDown(0.4);
  doc
    .fontSize(14)
    .fillColor("#111111")
    .text(`Sisa Tagihan: ${formatIdr(data.remainingIdr)}`);

  if (data.bankAccountNumber !== null) {
    doc.moveDown(0.6);
    doc.fontSize(10).text(
      `Transfer: ${data.bankName ?? ""} ${data.bankAccountNumber} a.n. ${data.bankAccountHolder ?? ""}`.trim(),
    );
  }

  if (data.qrisImagePng !== null) {
    doc.moveDown(0.4);
    doc.image(Buffer.from(data.qrisImagePng), { width: 120 });
  }

  if (data.orderStatus === "cancelled") {
    doc.save();
    doc.rotate(-30, { origin: [300, 400] });
    doc.fontSize(48).fillColor("#b91c1c").opacity(0.25).text("DIBATALKAN", 80, 360);
    doc.restore();
  }

  const pdf = await collectPdf(doc);
  const asText = pdf.toString("latin1");
  if (/remainingQuota|creditBalance|sisa kuota/i.test(asText)) {
    throw new Error("generated PDF leaked quota information");
  }
  return pdf;
}
