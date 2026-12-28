import { createHmac, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createInMemoryStore } from "../adapters/in-memory-store";
import { heuristicParser } from "../adapters/heuristic-parser";
import { createMetaWhatsAppClient } from "../adapters/meta-whatsapp-client";
import { createOpenAICompatibleLlmParser } from "../adapters/openai-compatible-llm-parser";
import type { AppStore } from "../adapters/store";
import {
  createCreditLedger,
  isSuccessfulQrisStatus,
  parseQrisWebhook,
  type CreditLedger,
} from "../domain/credit-ledger";
import { computeRemainingIdr } from "../domain/order-schema";
import { createNotaEngine, type Clock, type NotaEngine } from "../domain/nota-engine";
import type { PdfInvoiceData } from "../domain/pdf-invoice-data";
import {
  createMemorySignedLinkStore,
  createSignedToken,
  verifySignedToken,
} from "../domain/signed-links";
import { renderInvoicePdf } from "../pdf/invoice-pdf";
import type { AppConfig } from "./config";
import { SIMULATOR_PAGE } from "./simulator-page";

export type AppRuntime = {
  config: AppConfig;
  store: AppStore;
  credits: CreditLedger;
  clock: Clock;
  engine: NotaEngine;
  pdfs: Map<string, Buffer>;
};

function json(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(payload),
  });
  res.end(payload);
}

function text(res: ServerResponse, status: number, body: string, type = "text/plain"): void {
  res.writeHead(status, { "content-type": `${type}; charset=utf-8` });
  res.end(body);
}

async function readRaw(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function parseUrl(req: IncomingMessage): URL {
  return new URL(req.url ?? "/", "http://127.0.0.1");
}

function verifyQrisSecret(header: string | undefined, secret: string): boolean {
  if (header === undefined) {
    return false;
  }
  const actual = Buffer.from(header);
  const expected = Buffer.from(secret);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function createRuntime(input: {
  config: AppConfig;
  store?: AppStore;
  credits?: CreditLedger;
  clock?: Clock;
}): AppRuntime {
  const store =
    input.store ??
    createInMemoryStore([
      {
        id: input.config.defaultTenantId,
        displayName: "Toko Pilot",
        whatsappPhone: input.config.defaultTenantPhone,
        creditBalance: 15,
        bankName: "BCA",
        bankAccountNumber: "1234567890",
        bankAccountHolder: "Toko Pilot",
      },
    ]);
  const credits = input.credits ?? createCreditLedger();
  credits.ensureTenant(input.config.defaultTenantId);
  const clock = input.clock ?? { now: () => Date.now() };
  const parser =
    input.config.llmApiKey.length > 0
      ? createOpenAICompatibleLlmParser({
          apiKey: input.config.llmApiKey,
          baseUrl: input.config.llmBaseUrl,
        })
      : heuristicParser;

  const engine = createNotaEngine({
    tenantId: input.config.defaultTenantId,
    tenantPhone: input.config.defaultTenantPhone,
    clock,
    parser,
    credits,
    debounceMs: input.config.debounceMs,
    adminWaNumbers: input.config.adminWaNumbers,
    webEditUrl: `${input.config.publicBaseUrl}/simulator`,
    findTenantByPhone: (phone) => {
      if (phone.replace(/[^\d]/g, "") === input.config.defaultTenantPhone) {
        return input.config.defaultTenantId;
      }
      return null;
    },
  });

  return {
    config: input.config,
    store,
    credits,
    clock,
    engine,
    pdfs: new Map<string, Buffer>(),
  };
}

async function persistInvoice(
  runtime: AppRuntime,
  reply: Awaited<ReturnType<NotaEngine["sellerMessage"]>>,
): Promise<string | null> {
  if (reply.kind !== "invoice" || reply.pdfReady === null || reply.order === null) {
    return null;
  }
  const tenant = await runtime.store.getTenantById(runtime.config.defaultTenantId);
  const data: PdfInvoiceData = {
    storeName: tenant?.displayName ?? "Toko Pilot",
    storePhone: tenant?.whatsappPhone ?? runtime.config.defaultTenantPhone,
    shortCode: reply.order.shortCode,
    revisionCount: reply.order.revisionCount,
    issuedAt: new Date(runtime.clock.now()).toISOString(),
    buyerName: reply.pdfReady.buyerName,
    deliverySchedule: reply.pdfReady.notes,
    deliveryStatus: reply.order.deliveryStatus,
    orderStatus: reply.order.orderStatus,
    paymentStatus: reply.order.paymentStatus,
    items: reply.pdfReady.items,
    subtotalIdr: reply.pdfReady.subtotalIdr,
    shippingIdr: reply.pdfReady.shippingIdr,
    totalIdr: reply.pdfReady.totalIdr,
    paidAmountIdr: reply.order.paidAmountIdr,
    remainingIdr: computeRemainingIdr(
      reply.pdfReady.totalIdr,
      reply.order.paidAmountIdr,
    ),
    payments: [],
    bankName: tenant?.bankName ?? null,
    bankAccountNumber: tenant?.bankAccountNumber ?? null,
    bankAccountHolder: tenant?.bankAccountHolder ?? null,
    qrisImagePng: null,
  };
  const pdf = await renderInvoicePdf(data);
  runtime.pdfs.set(reply.order.id, pdf);
  await runtime.store.saveOrder({
    ...reply.order,
    buyerName: reply.pdfReady.buyerName,
    items: reply.pdfReady.items,
    notes: reply.pdfReady.notes,
    payments: [],
  });
  return `/pdf/${reply.order.id}`;
}

export function createApp(runtime: AppRuntime) {
  const wa = createMetaWhatsAppClient({
    verifyToken: runtime.config.whatsappVerifyToken,
    appSecret: runtime.config.whatsappAppSecret,
    accessToken: runtime.config.whatsappToken,
    phoneNumberId: runtime.config.whatsappPhoneNumberId,
  });
  const signedLinks = createMemorySignedLinkStore();

  return async function handle(
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> {
    const url = parseUrl(req);
    const method = req.method ?? "GET";

    try {
      if (method === "GET" && url.pathname === "/health") {
        json(res, 200, { ok: true });
        return;
      }

      if (method === "GET" && url.pathname === "/simulator") {
        text(res, 200, SIMULATOR_PAGE, "text/html");
        return;
      }

      if (method === "GET" && url.pathname.startsWith("/pdf/")) {
        const orderId = url.pathname.slice("/pdf/".length);
        const pdf = runtime.pdfs.get(orderId);
        if (pdf === undefined) {
          json(res, 404, { error: "pdf not found" });
          return;
        }
        res.writeHead(200, {
          "content-type": "application/pdf",
          "content-disposition": `attachment; filename="${orderId}.pdf"`,
        });
        res.end(pdf);
        return;
      }

      if (method === "POST" && url.pathname === "/api/simulate") {
        const body = JSON.parse(await readRaw(req)) as { text?: string };
        const message = body.text?.trim() ?? "";
        if (message.length === 0) {
          json(res, 400, { error: "text is required" });
          return;
        }

        const incoming = await runtime.engine.handleIncoming(message, {
          forwarded: true,
        });
        if (incoming !== null) {
          const pdfUrl = await persistInvoice(runtime, incoming);
          json(res, 200, { reply: incoming.text, pdfUrl, kind: incoming.kind });
          return;
        }

        runtime.clock.now();
        json(res, 200, {
          reply: null,
          pending: true,
          flushAfterMs: runtime.config.debounceMs,
        });
        return;
      }

      if (method === "POST" && url.pathname === "/api/simulate/flush") {
        const reply = await runtime.engine.tick();
        json(res, 200, { reply: reply?.text ?? null, kind: reply?.kind ?? null });
        return;
      }

      if (method === "GET" && url.pathname === "/webhook/whatsapp") {
        const challenge = wa.verifyChallenge({
          mode: url.searchParams.get("hub.mode") ?? undefined,
          token: url.searchParams.get("hub.verify_token") ?? undefined,
          challenge: url.searchParams.get("hub.challenge") ?? undefined,
        });
        text(res, 200, challenge);
        return;
      }

      if (method === "POST" && url.pathname === "/webhook/whatsapp") {
        const raw = await readRaw(req);
        const signature = req.headers["x-hub-signature-256"];
        const header = Array.isArray(signature) ? signature[0] : signature;
        if (!wa.verifySignature(raw, header)) {
          json(res, 401, { error: "invalid signature" });
          return;
        }
        json(res, 200, { ok: true });
        return;
      }

      if (method === "POST" && url.pathname === "/webhook/qris") {
        const secretHeader = req.headers["x-payment-webhook-secret"];
        const header = Array.isArray(secretHeader) ? secretHeader[0] : secretHeader;
        if (!verifyQrisSecret(header, runtime.config.paymentWebhookSecret)) {
          json(res, 401, { error: "invalid payment webhook secret" });
          return;
        }
        const payload = parseQrisWebhook(JSON.parse(await readRaw(req)) as unknown);
        if (!isSuccessfulQrisStatus(payload.status)) {
          json(res, 200, { ok: true, ignored: true });
          return;
        }
        runtime.credits.ensureTenant(payload.tenantId);
        const result = runtime.credits.applyTopUp({
          tenantId: payload.tenantId,
          paymentId: payload.externalPaymentId,
          notes: payload.notes,
          priceIdr: payload.priceIdr,
        });
        json(res, 200, result);
        return;
      }

      const orderMatch = url.pathname.match(/^\/o\/([^/]+)$/);
      if (orderMatch?.[1] !== undefined && (method === "GET" || method === "POST")) {
        const token = decodeURIComponent(orderMatch[1]);
        const order = runtime.engine.getOrder();
        if (order === null) {
          json(res, 404, { error: "order not found" });
          return;
        }
        const payload = verifySignedToken({
          token,
          secret: runtime.config.signedLinkSecret,
          now: runtime.clock.now(),
          expectedTenantId: runtime.config.defaultTenantId,
          currentOrderVersion: order.orderVersion,
          store: signedLinks,
          consume: method === "POST",
        });
        if (payload.orderId !== order.id) {
          json(res, 403, { error: "order mismatch" });
          return;
        }
        if (method === "GET") {
          const stored = await runtime.store.getOrder(order.tenantId, order.id);
          text(
            res,
            200,
            `<!doctype html><html><body><h1>Nota ${order.shortCode}</h1><p>Sisa ${computeRemainingIdr(order.totalIdr, order.paidAmountIdr)}</p><p><a href="/pdf/${order.id}">Unduh PDF</a></p><pre>${JSON.stringify(stored, null, 2)}</pre></body></html>`,
            "text/html",
          );
          return;
        }
        json(res, 200, { ok: true, orderId: order.id });
        return;
      }

      if (method === "GET" && url.pathname === "/api/signed-link") {
        const order = runtime.engine.getOrder();
        if (order === null) {
          json(res, 404, { error: "order not found" });
          return;
        }
        const token = createSignedToken(
          {
            tenantId: order.tenantId,
            orderId: order.id,
            orderVersion: order.orderVersion,
          },
          runtime.config.signedLinkSecret,
          runtime.clock.now(),
          runtime.config.signedLinkTtlMs,
        );
        json(res, 200, { token, url: `/o/${token}` });
        return;
      }

      json(res, 404, { error: "not found" });
    } catch (error) {
      const message = error instanceof Error ? error.message : "unknown error";
      json(res, 400, { error: message });
    }
  };
}

export function signWhatsAppBody(rawBody: string, secret: string): string {
  return `sha256=${createHmac("sha256", secret).update(rawBody).digest("hex")}`;
}
