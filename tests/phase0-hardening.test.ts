import { createServer } from "node:http";
import { describe, expect, it } from "vitest";
import { createInMemoryStore } from "../src/adapters/in-memory-store";
import { createMetaWhatsAppClient } from "../src/adapters/meta-whatsapp-client";
import { createOutboundGuard } from "../src/domain/outbound-guard";
import { createNotaEngine } from "../src/domain/nota-engine";
import { parseLlmParserOutput } from "../src/domain/parser-contract";
import { createApp, createRuntime, signWhatsAppBody } from "../src/server/app";
import { loadConfig } from "../src/server/config";
import { MEDIA_FALLBACK_TEXT } from "../src/server/whatsapp-payload";
import { createFakeClock } from "./helpers";

type RecordedCall = {
  url: string;
  body: Record<string, unknown>;
};

function jsonResponse(status = 200): Response {
  return new Response("{}", {
    status,
    headers: { "content-type": "application/json" },
  });
}

async function withWhatsAppServer(
  input: {
    debounceMs?: number;
    dailyLimit?: number;
    fetchImpl?: typeof fetch;
    failReactions?: boolean;
  },
  run: (
    baseUrl: string,
    runtime: ReturnType<typeof createRuntime>,
    calls: RecordedCall[],
  ) => Promise<void>,
): Promise<void> {
  const calls: RecordedCall[] = [];
  const fetchImpl: typeof fetch =
    input.fetchImpl ??
    (async (url, init) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      calls.push({ url: String(url), body });
      if (input.failReactions === true && body.type === "reaction") {
        return jsonResponse(500);
      }
      return jsonResponse(200);
    });

  const clock = createFakeClock(1_000);
  const config = {
    ...loadConfig(),
    debounceMs: input.debounceMs ?? 10_000,
    llmApiKey: "",
    databaseUrl: "",
    whatsappToken: "test-token",
    whatsappPhoneNumberId: "phone-1",
    tenantDailyMsgLimit: input.dailyLimit ?? 100,
    defaultTenantPhone: "628111000000",
  };
  const runtime = createRuntime({
    config,
    clock,
    store: createInMemoryStore([
      {
        id: config.defaultTenantId,
        displayName: "Toko Pilot",
        whatsappPhone: config.defaultTenantPhone,
        creditBalance: 15,
        bankName: "BCA",
        bankAccountNumber: "1234567890",
        bankAccountHolder: "Toko Pilot",
      },
    ]),
    whatsapp: createMetaWhatsAppClient({
      verifyToken: config.whatsappVerifyToken,
      appSecret: config.whatsappAppSecret,
      accessToken: config.whatsappToken,
      phoneNumberId: config.whatsappPhoneNumberId,
      fetchImpl,
    }),
  });
  const server = createServer((req, res) => {
    void createApp(runtime)(req, res);
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("server address missing");
  }
  try {
    await run(`http://127.0.0.1:${address.port}`, runtime, calls);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

function textWebhook(messageId: string, body: string): string {
  return JSON.stringify({
    object: "whatsapp_business_account",
    entry: [
      {
        changes: [
          {
            value: {
              messages: [
                {
                  from: "628111000000",
                  id: messageId,
                  type: "text",
                  text: { body },
                },
              ],
            },
          },
        ],
      },
    ],
  });
}

function mediaWebhook(messageId: string, type: string): string {
  return JSON.stringify({
    object: "whatsapp_business_account",
    entry: [
      {
        changes: [
          {
            value: {
              messages: [
                {
                  from: "628111000000",
                  id: messageId,
                  type,
                  [type]: { id: "media-1" },
                },
              ],
            },
          },
        ],
      },
    ],
  });
}

async function postWebhook(baseUrl: string, raw: string): Promise<Response> {
  return fetch(`${baseUrl}/webhook/whatsapp`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-hub-signature-256": signWhatsAppBody(raw, "phase0-app-secret"),
    },
    body: raw,
  });
}

describe("Phase 0 WhatsApp hardening", () => {
  it("sends an instant eyes reaction when an order message is queued", async () => {
    await withWhatsAppServer({}, async (baseUrl, _runtime, calls) => {
      const response = await postWebhook(
        baseUrl,
        textWebhook("wamid.order-1", "mawar 2 iket"),
      );
      expect(response.status).toBe(200);
      expect(calls).toHaveLength(1);
      expect(calls[0]?.body).toMatchObject({
        type: "reaction",
        reaction: { message_id: "wamid.order-1", emoji: "👀" },
      });
    });
  });

  it("keeps processing when the reaction call fails", async () => {
    await withWhatsAppServer({ failReactions: true }, async (baseUrl, runtime) => {
      const response = await postWebhook(
        baseUrl,
        textWebhook("wamid.order-2", "mawar 2 iket"),
      );
      expect(response.status).toBe(200);
      expect(runtime.engine.getConversation().buffer).toHaveLength(1);
    });
  });

  it("replies in Indonesian when the merchant sends image, audio, voice, or document", async () => {
    await withWhatsAppServer({}, async (baseUrl, _runtime, calls) => {
      for (const type of ["image", "audio", "voice", "document"] as const) {
        const response = await postWebhook(
          baseUrl,
          mediaWebhook(`wamid.${type}`, type),
        );
        expect(response.status).toBe(200);
      }
      const texts = calls.filter((call) => call.body.type === "text");
      expect(texts).toHaveLength(4);
      for (const call of texts) {
        expect(call.body).toMatchObject({
          type: "text",
          text: { body: MEDIA_FALLBACK_TEXT },
        });
      }
    });
  });

  it("sends at most 2 outbound text messages for the normal order-to-PDF flow", async () => {
    await withWhatsAppServer({ debounceMs: 0 }, async (baseUrl, runtime, calls) => {
      await postWebhook(baseUrl, textWebhook("wamid.flow-1", "mawar 2 iket"));
      const draftTexts = calls.filter((call) => call.body.type === "text");
      expect(draftTexts).toHaveLength(1);
      const draftBody = draftTexts[0]?.body.text as { body: string };
      expect(draftBody.body).toContain("Balas");
      expect(draftBody.body).toContain("Revisi tanpa chat:");

      await postWebhook(
        baseUrl,
        textWebhook("wamid.flow-2", "Bu Sari, mawar 75rb, OK"),
      );
      const outboundTexts = calls.filter((call) => call.body.type === "text");
      expect(outboundTexts).toHaveLength(2);
      expect(runtime.engine.getReplyCount()).toBe(2);
      const invoiceBody = outboundTexts[1]?.body.text as { body: string };
      expect(invoiceBody.body).toContain("Rp 150.000");
    });
  });
});

describe("per-tenant outbound rate limiter", () => {
  it("blocks outbound text after the tenant daily limit", async () => {
    const store = createInMemoryStore();
    const guard = createOutboundGuard({
      limit: 2,
      store,
      now: () => Date.parse("2026-12-28T00:00:00.000Z"),
    });

    expect(await guard.tryConsume("tenant-a")).toBe(true);
    expect(await guard.tryConsume("tenant-a")).toBe(true);
    expect(await guard.tryConsume("tenant-a")).toBe(false);
    expect(await guard.tryConsume("tenant-b")).toBe(true);
    expect(await store.getDailyOutboundCount("tenant-a", "2026-12-28")).toBe(2);
  });

  it("does not send WhatsApp text after the daily tenant cap", async () => {
    await withWhatsAppServer({ dailyLimit: 1 }, async (baseUrl, _runtime, calls) => {
      await postWebhook(baseUrl, mediaWebhook("wamid.media-a", "image"));
      await postWebhook(baseUrl, mediaWebhook("wamid.media-b", "document"));
      const texts = calls.filter((call) => call.body.type === "text");
      expect(texts).toHaveLength(1);
    });
  });
});

describe("item price memory persistence and auto-fill", () => {
  it("saves confirmed prices on the tenant store and auto-fills the next draft", async () => {
    const store = createInMemoryStore();
    const clock = createFakeClock();
    const engine = createNotaEngine({
      tenantId: "tenant-a",
      clock,
      itemPrices: store,
      webEditUrl: "https://dealnota.app/edit/order-1",
    });

    engine.receiveForwarded("mba mawar 2 iket buat besok");
    clock.advance(10_000);
    const firstDraft = await engine.tick();
    expect(firstDraft?.text).toContain("Harga: [belum diisi]");

    const invoice = await engine.sellerMessage("Bu Sari, mawar 75rb, OK");
    expect(invoice.kind).toBe("invoice");
    expect(await store.lookupItemPrice("tenant-a", "mawar")).toMatchObject({
      lastUnitPrice: 75_000,
    });

    const engine2 = createNotaEngine({
      tenantId: "tenant-a",
      clock,
      itemPrices: store,
    });
    engine2.receiveForwarded("Mawar 2 iket Bu Siti");
    clock.advance(10_000);
    const secondDraft = await engine2.tick();
    expect(secondDraft?.text).toContain("Rp 75.000");
    expect(secondDraft?.text).toContain(
      "Harga diisi otomatis dari pesanan sebelumnya.",
    );
    expect(engine2.getDraft()?.items[0]?.unitPriceIdr).toBe(75_000);
  });

  it("treats a zero unit price as missing and fills it from tenant memory", async () => {
    const store = createInMemoryStore();
    await store.rememberItemPrice({
      tenantId: "tenant-a",
      normalizedItemName: "mawar",
      lastUnitPrice: 80_000,
      updatedAt: 1,
    });
    const clock = createFakeClock();
    const engine = createNotaEngine({
      tenantId: "tenant-a",
      clock,
      itemPrices: store,
      parser: {
        parse() {
          return parseLlmParserOutput({
            buyerName: "Bu Siti",
            items: [{ name: "Mawar", qty: 2, unit: "iket", unitPriceIdr: 0 }],
            notes: null,
          });
        },
      },
    });

    engine.receiveForwarded("Mawar 2 iket Bu Siti");
    clock.advance(10_000);
    const draft = await engine.tick();
    expect(draft?.text).toContain("Rp 80.000");
    expect(engine.getDraft()?.items[0]?.priceSource).toBe("tenant");
  });
});
