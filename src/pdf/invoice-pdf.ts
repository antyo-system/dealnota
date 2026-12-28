import PDFDocument from "pdfkit";
import { formatIdr } from "../domain/idr";
import {
  assertPdfInvoiceDataHasNoQuota,
  type PdfInvoiceData,
} from "../domain/pdf-invoice-data";
import { invoiceBadge } from "../domain/status-model";

type InvoiceBadge = ReturnType<typeof invoiceBadge>;

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN_X = 42;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2;
const ACCENT_HEIGHT = 6;
const CONTENT_TOP = 26;
const FOOTER_Y = PAGE_HEIGHT - 32;
const CONTENT_BOTTOM = FOOTER_Y - 16;

const COLORS = {
  cobalt: "#1D4ED8",
  ink: "#0F172A",
  slate: "#475569",
  muted: "#64748B",
  border: "#E2E8F0",
  surface: "#F8FAFC",
  ice: "#EFF6FF",
  headerBar: "#F1F5F9",
  white: "#FFFFFF",
  cancelled: "#B91C1C",
  paidBg: "#DCFCE7",
  paidText: "#166534",
} as const;

const BADGE_STYLES: Record<InvoiceBadge, { bg: string; text: string }> = {
  LUNAS: { bg: "#DCFCE7", text: "#166534" },
  CICILAN: { bg: "#FEF3C7", text: "#92400E" },
  "BELUM BAYAR": { bg: "#DBEAFE", text: "#1E40AF" },
  DIBATALKAN: { bg: "#FEE2E2", text: "#991B1B" },
};

const TABLE = {
  itemX: MARGIN_X,
  itemW: 248,
  qtyX: MARGIN_X + 248,
  qtyW: 72,
  hargaX: MARGIN_X + 320,
  hargaW: 96,
  subtotalX: MARGIN_X + 416,
  subtotalW: CONTENT_WIDTH - 416,
  headerH: 26,
  padX: 10,
  padY: 7,
} as const;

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

function pngDimensions(png: Uint8Array): { width: number; height: number } {
  if (png.length < 24) {
    return { width: 110, height: 110 };
  }
  const buffer = Buffer.from(png);
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  if (width <= 0 || height <= 0) {
    return { width: 110, height: 110 };
  }
  return { width, height };
}

function drawAccentBar(doc: PDFKit.PDFDocument): void {
  doc.save();
  doc.rect(0, 0, PAGE_WIDTH, ACCENT_HEIGHT).fill(COLORS.cobalt);
  doc.restore();
}

function drawFooter(doc: PDFKit.PDFDocument): void {
  doc.save();
  doc
    .font("Helvetica")
    .fontSize(8.5)
    .fillColor(COLORS.muted)
    .text("Nota resmi via DealNota • dealnota.com", MARGIN_X, FOOTER_Y, {
      width: CONTENT_WIDTH,
      align: "center",
      lineBreak: false,
    });
  doc.restore();
}

function drawCancelledWatermark(doc: PDFKit.PDFDocument): void {
  doc.save();
  doc.opacity(0.18);
  doc.fillColor(COLORS.cancelled);
  doc.font("Helvetica-Bold").fontSize(64);
  doc.rotate(-30, { origin: [PAGE_WIDTH / 2, PAGE_HEIGHT / 2] });
  const label = "DIBATALKAN";
  const textWidth = doc.widthOfString(label);
  doc.text(label, (PAGE_WIDTH - textWidth) / 2, PAGE_HEIGHT / 2 - 28, {
    lineBreak: false,
  });
  doc.restore();
}

function startPage(doc: PDFKit.PDFDocument): number {
  drawAccentBar(doc);
  return CONTENT_TOP;
}

function ensureSpace(
  doc: PDFKit.PDFDocument,
  y: number,
  needed: number,
): number {
  if (y + needed <= CONTENT_BOTTOM) {
    return y;
  }
  doc.addPage({ size: "A4", margin: 0 });
  return startPage(doc);
}

function drawStatusPill(
  doc: PDFKit.PDFDocument,
  badge: InvoiceBadge,
  rightX: number,
  y: number,
): number {
  const style = BADGE_STYLES[badge];
  doc.font("Helvetica-Bold").fontSize(8.5);
  const textWidth = doc.widthOfString(badge);
  const pillW = textWidth + 18;
  const pillH = 18;
  const pillX = rightX - pillW;
  doc.roundedRect(pillX, y, pillW, pillH, 9).fill(style.bg);
  doc
    .fillColor(style.text)
    .text(badge, pillX, y + 4.4, {
      width: pillW,
      align: "center",
      lineBreak: false,
    });
  return pillH;
}

function drawHeader(
  doc: PDFKit.PDFDocument,
  data: PdfInvoiceData,
  badge: InvoiceBadge,
  y: number,
): number {
  const rightX = MARGIN_X + CONTENT_WIDTH;
  const leftWidth = CONTENT_WIDTH - 168;

  doc.font("Helvetica-Bold").fontSize(20).fillColor(COLORS.ink);
  const storeNameHeight = doc.heightOfString(data.storeName, { width: leftWidth });
  doc.text(data.storeName, MARGIN_X, y, { width: leftWidth });

  const phoneY = y + storeNameHeight + 3;
  doc
    .font("Helvetica")
    .fontSize(10)
    .fillColor(COLORS.slate)
    .text(data.storePhone, MARGIN_X, phoneY, { width: leftWidth });

  const pillH = drawStatusPill(doc, badge, rightX, y);
  const meta = `${data.shortCode} • Rev-${data.revisionCount}`;
  doc
    .font("Helvetica")
    .fontSize(9.5)
    .fillColor(COLORS.slate)
    .text(meta, MARGIN_X, y + pillH + 8, {
      width: CONTENT_WIDTH,
      align: "right",
    });
  doc
    .font("Helvetica")
    .fontSize(9)
    .fillColor(COLORS.muted)
    .text(data.issuedAt, MARGIN_X, y + pillH + 22, {
      width: CONTENT_WIDTH,
      align: "right",
    });

  const leftBottom = phoneY + 14;
  const rightBottom = y + pillH + 36;
  return Math.max(leftBottom, rightBottom) + 14;
}

function drawBuyerCard(
  doc: PDFKit.PDFDocument,
  data: PdfInvoiceData,
  y: number,
): number {
  const padX = 12;
  const padY = 10;
  const innerW = CONTENT_WIDTH - padX * 2;
  doc.font("Helvetica").fontSize(11);
  const buyerLine = `Pembeli: ${data.buyerName}`;
  const buyerH = doc.heightOfString(buyerLine, { width: innerW });
  let cardH = padY * 2 + buyerH;
  let scheduleH = 0;
  if (data.deliverySchedule !== null) {
    doc.fontSize(10);
    scheduleH = doc.heightOfString(`Jadwal: ${data.deliverySchedule}`, {
      width: innerW,
    });
    cardH += 4 + scheduleH;
  }

  y = ensureSpace(doc, y, cardH);
  doc
    .roundedRect(MARGIN_X, y, CONTENT_WIDTH, cardH, 8)
    .fillAndStroke(COLORS.surface, COLORS.border);

  doc
    .font("Helvetica")
    .fontSize(11)
    .fillColor(COLORS.ink)
    .text(buyerLine, MARGIN_X + padX, y + padY, { width: innerW });

  if (data.deliverySchedule !== null) {
    doc
      .font("Helvetica")
      .fontSize(10)
      .fillColor(COLORS.slate)
      .text(`Jadwal: ${data.deliverySchedule}`, MARGIN_X + padX, y + padY + buyerH + 4, {
        width: innerW,
      });
  }

  return y + cardH + 16;
}

function drawTableHeader(doc: PDFKit.PDFDocument, y: number): number {
  doc.save();
  doc.roundedRect(MARGIN_X, y, CONTENT_WIDTH, TABLE.headerH, 6).fill(COLORS.headerBar);
  doc.rect(MARGIN_X, y + TABLE.headerH - 6, CONTENT_WIDTH, 6).fill(COLORS.headerBar);
  doc.restore();

  const textY = y + 8;
  doc.font("Helvetica-Bold").fontSize(9).fillColor(COLORS.slate);
  doc.text("Item", TABLE.itemX + TABLE.padX, textY, {
    width: TABLE.itemW - TABLE.padX * 2,
    lineBreak: false,
  });
  doc.text("Qty", TABLE.qtyX, textY, {
    width: TABLE.qtyW - TABLE.padX,
    align: "right",
    lineBreak: false,
  });
  doc.text("Harga", TABLE.hargaX, textY, {
    width: TABLE.hargaW - TABLE.padX,
    align: "right",
    lineBreak: false,
  });
  doc.text("Subtotal", TABLE.subtotalX, textY, {
    width: TABLE.subtotalW - TABLE.padX,
    align: "right",
    lineBreak: false,
  });
  return y + TABLE.headerH;
}

function itemRowHeight(doc: PDFKit.PDFDocument, name: string): number {
  doc.font("Helvetica").fontSize(10);
  const nameHeight = doc.heightOfString(name, {
    width: TABLE.itemW - TABLE.padX * 2,
  });
  return Math.max(22, nameHeight + TABLE.padY * 2);
}

function drawItemRow(
  doc: PDFKit.PDFDocument,
  item: PdfInvoiceData["items"][number],
  y: number,
  rowH: number,
): void {
  const qty = item.unit === null ? String(item.qty) : `${item.qty} ${item.unit}`;
  const textY = y + TABLE.padY;
  doc.font("Helvetica").fontSize(10).fillColor(COLORS.ink);
  doc.text(item.name, TABLE.itemX + TABLE.padX, textY, {
    width: TABLE.itemW - TABLE.padX * 2,
  });
  doc.fillColor(COLORS.slate);
  doc.text(qty, TABLE.qtyX, textY, {
    width: TABLE.qtyW - TABLE.padX,
    align: "right",
  });
  doc.text(formatIdr(item.unitPriceIdr), TABLE.hargaX, textY, {
    width: TABLE.hargaW - TABLE.padX,
    align: "right",
  });
  doc.fillColor(COLORS.ink);
  doc.text(formatIdr(item.lineTotalIdr), TABLE.subtotalX, textY, {
    width: TABLE.subtotalW - TABLE.padX,
    align: "right",
  });
  doc
    .moveTo(MARGIN_X, y + rowH)
    .lineTo(MARGIN_X + CONTENT_WIDTH, y + rowH)
    .lineWidth(0.6)
    .strokeColor(COLORS.border)
    .stroke();
}

function drawItemsTable(
  doc: PDFKit.PDFDocument,
  data: PdfInvoiceData,
  y: number,
): number {
  y = ensureSpace(doc, y, TABLE.headerH + 22);
  y = drawTableHeader(doc, y);

  for (const item of data.items) {
    const rowH = itemRowHeight(doc, item.name);
    if (y + rowH > CONTENT_BOTTOM) {
      doc.addPage({ size: "A4", margin: 0 });
      y = startPage(doc);
      y = drawTableHeader(doc, y);
    }
    drawItemRow(doc, item, y, rowH);
    y += rowH;
  }

  return y + 16;
}

function paymentHistoryLine(payment: PdfInvoiceData["payments"][number]): string {
  const note = payment.note === null ? "" : `  ${payment.note}`;
  return `${payment.recordedAt}  ${formatIdr(payment.amountIdr)}${note}`;
}

function summaryBoxHeight(
  doc: PDFKit.PDFDocument,
  data: PdfInvoiceData,
  boxW: number,
): number {
  const innerW = boxW - 24;
  let height = 12;
  height += 16;
  if (data.shippingIdr > 0) {
    height += 16;
  }
  height += 2 + 18;
  if (data.payments.length > 0) {
    height += 4 + 14;
    doc.font("Helvetica").fontSize(9);
    for (const payment of data.payments) {
      height +=
        doc.heightOfString(paymentHistoryLine(payment), { width: innerW }) + 3;
    }
  }
  height += 8 + 26 + 12;
  return height;
}

function drawSummaryRow(
  doc: PDFKit.PDFDocument,
  label: string,
  value: string,
  x: number,
  y: number,
  width: number,
  options: { bold?: boolean; color?: string; size?: number },
): number {
  const size = options.size ?? 10;
  const font = options.bold === true ? "Helvetica-Bold" : "Helvetica";
  const color = options.color ?? COLORS.slate;
  doc.font(font).fontSize(size).fillColor(color);
  doc.text(label, x, y, { width: width * 0.46, lineBreak: false });
  doc.text(value, x + width * 0.46, y, {
    width: width * 0.54,
    align: "right",
    lineBreak: false,
  });
  return y + size + 6;
}

function drawTotalsBlock(
  doc: PDFKit.PDFDocument,
  data: PdfInvoiceData,
  y: number,
): number {
  const boxW = 268;
  const boxX = MARGIN_X + CONTENT_WIDTH - boxW;
  const boxH = summaryBoxHeight(doc, data, boxW);
  y = ensureSpace(doc, y, boxH);

  doc
    .roundedRect(boxX, y, boxW, boxH, 8)
    .fillAndStroke(COLORS.white, COLORS.border);

  const innerX = boxX + 12;
  const innerW = boxW - 24;
  let cursor = y + 12;
  cursor = drawSummaryRow(
    doc,
    "Subtotal",
    formatIdr(data.subtotalIdr),
    innerX,
    cursor,
    innerW,
    {},
  );
  if (data.shippingIdr > 0) {
    cursor = drawSummaryRow(
      doc,
      "Ongkir",
      formatIdr(data.shippingIdr),
      innerX,
      cursor,
      innerW,
      {},
    );
  }
  cursor += 2;
  cursor = drawSummaryRow(
    doc,
    "Total",
    formatIdr(data.totalIdr),
    innerX,
    cursor,
    innerW,
    { bold: true, color: COLORS.ink, size: 12 },
  );

  if (data.payments.length > 0) {
    cursor += 4;
    doc
      .font("Helvetica-Bold")
      .fontSize(9.5)
      .fillColor(COLORS.ink)
      .text("Riwayat Bayar", innerX, cursor, { width: innerW });
    cursor += 14;
    doc.font("Helvetica").fontSize(9).fillColor(COLORS.slate);
    for (const payment of data.payments) {
      const line = paymentHistoryLine(payment);
      const lineH = doc.heightOfString(line, { width: innerW });
      doc.text(line, innerX, cursor, { width: innerW });
      cursor += lineH + 3;
    }
  }

  cursor += 8;
  const remainingBg = data.remainingIdr === 0 ? COLORS.paidBg : COLORS.ice;
  const remainingFg = data.remainingIdr === 0 ? COLORS.paidText : COLORS.cobalt;
  doc.roundedRect(innerX, cursor, innerW, 26, 6).fill(remainingBg);
  doc.font("Helvetica-Bold").fontSize(10).fillColor(remainingFg);
  doc.text("Sisa Tagihan", innerX + 8, cursor + 8, {
    width: innerW * 0.46,
    lineBreak: false,
  });
  doc.text(formatIdr(data.remainingIdr), innerX + innerW * 0.46, cursor + 8, {
    width: innerW * 0.54 - 8,
    align: "right",
    lineBreak: false,
  });

  return y + boxH + 16;
}

function paymentCardHeight(
  doc: PDFKit.PDFDocument,
  data: PdfInvoiceData,
): number {
  const pad = 12;
  let height = pad * 2;
  if (data.bankAccountNumber !== null) {
    const line =
      `Transfer: ${data.bankName ?? ""} ${data.bankAccountNumber} a.n. ${data.bankAccountHolder ?? ""}`.trim();
    doc.font("Helvetica").fontSize(10);
    height += doc.heightOfString(line, { width: CONTENT_WIDTH - pad * 2 });
  }
  if (data.qrisImagePng !== null) {
    if (data.bankAccountNumber !== null) {
      height += 10;
    }
    const dims = pngDimensions(data.qrisImagePng);
    const qrisH = (dims.height / dims.width) * 110;
    height += qrisH + 12;
  }
  return height;
}

function drawPaymentCard(
  doc: PDFKit.PDFDocument,
  data: PdfInvoiceData,
  y: number,
): number {
  if (data.bankAccountNumber === null && data.qrisImagePng === null) {
    return y;
  }

  const cardH = paymentCardHeight(doc, data);
  y = ensureSpace(doc, y, cardH);
  doc
    .roundedRect(MARGIN_X, y, CONTENT_WIDTH, cardH, 8)
    .fillAndStroke(COLORS.white, COLORS.border);

  const pad = 12;
  let cursor = y + pad;
  if (data.bankAccountNumber !== null) {
    const line =
      `Transfer: ${data.bankName ?? ""} ${data.bankAccountNumber} a.n. ${data.bankAccountHolder ?? ""}`.trim();
    doc
      .font("Helvetica")
      .fontSize(10)
      .fillColor(COLORS.ink)
      .text(line, MARGIN_X + pad, cursor, { width: CONTENT_WIDTH - pad * 2 });
    cursor += doc.heightOfString(line, { width: CONTENT_WIDTH - pad * 2 });
  }

  if (data.qrisImagePng !== null) {
    if (data.bankAccountNumber !== null) {
      cursor += 10;
    }
    const dims = pngDimensions(data.qrisImagePng);
    const qrisW = 110;
    const qrisH = (dims.height / dims.width) * qrisW;
    const framePad = 6;
    doc
      .roundedRect(
        MARGIN_X + pad,
        cursor,
        qrisW + framePad * 2,
        qrisH + framePad * 2,
        6,
      )
      .fillAndStroke(COLORS.surface, COLORS.border);
    doc.image(Buffer.from(data.qrisImagePng), MARGIN_X + pad + framePad, cursor + framePad, {
      width: qrisW,
    });
  }

  return y + cardH;
}

function stampPages(doc: PDFKit.PDFDocument, cancelled: boolean): void {
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i += 1) {
    doc.switchToPage(range.start + i);
    if (cancelled) {
      drawCancelledWatermark(doc);
    }
    drawFooter(doc);
  }
}

export async function renderInvoicePdf(data: PdfInvoiceData): Promise<Buffer> {
  assertPdfInvoiceDataHasNoQuota(data);

  const doc = new PDFDocument({
    size: "A4",
    margin: 0,
    bufferPages: true,
    info: {
      Title: `Nota ${data.shortCode}`,
      Author: data.storeName,
    },
  });

  const badge = invoiceBadge({
    orderStatus: data.orderStatus,
    paymentStatus: data.paymentStatus,
  });

  let y = startPage(doc);
  y = drawHeader(doc, data, badge, y);
  y = drawBuyerCard(doc, data, y);
  y = drawItemsTable(doc, data, y);
  y = drawTotalsBlock(doc, data, y);
  drawPaymentCard(doc, data, y);
  stampPages(doc, data.orderStatus === "cancelled");

  const pdf = await collectPdf(doc);
  const asText = pdf.toString("latin1");
  if (/remainingQuota|creditBalance|sisa kuota/i.test(asText)) {
    throw new Error("generated PDF leaked quota information");
  }
  return pdf;
}
