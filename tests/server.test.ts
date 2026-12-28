import { createServer } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { createApp, createRuntime, signWhatsAppBody } from "../src/server/app";
import { loadConfig } from "../src/server/config";
import { createFakeClock } from "./helpers";

async function withServer(
  run: (baseUrl: string, runtime: ReturnType<typeof createRuntime>) => Promise<void>,
): Promise<void> {
  const clock = createFakeClock(1_000);
  const runtime = createRuntime({
    config: {
      ...loadConfig(),
      debounceMs: 10_000,
      llmApiKey: "",
      databaseUrl: "",
    },
    clock,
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
    await run(`http://127.0.0.1:${address.port}`, runtime);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

describe("HTTP server", () => {
  afterEach(() => {
    // servers are closed in withServer
  });

  it("serves health, simulator, WhatsApp challenge, and QRIS idempotency", async () => {
    await withServer(async (baseUrl) => {
      const health = await fetch(`${baseUrl}/health`);
      expect(health.status).toBe(200);
      expect(await health.json()).toEqual({ ok: true });

      const simulator = await fetch(`${baseUrl}/simulator`);
      expect(simulator.status).toBe(200);
      expect(await simulator.text()).toContain("DealNota Simulator");

      const challenge = await fetch(
        `${baseUrl}/webhook/whatsapp?hub.mode=subscribe&hub.verify_token=phase0-verify&hub.challenge=abc123`,
      );
      expect(await challenge.text()).toBe("abc123");

      const raw = JSON.stringify({
        tenant_id: "tenant-pilot",
        external_payment_id: "qris-1",
        notes: 20,
        price_idr: 50_000,
        status: "settlement",
        provider: "midtrans",
      });
      const first = await fetch(`${baseUrl}/webhook/qris`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-payment-webhook-secret": "phase0-qris-secret",
        },
        body: raw,
      });
      const firstBody = (await first.json()) as { alreadyProcessed: boolean; balance: number };
      expect(firstBody.alreadyProcessed).toBe(false);

      const second = await fetch(`${baseUrl}/webhook/qris`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-payment-webhook-secret": "phase0-qris-secret",
        },
        body: raw,
      });
      const secondBody = (await second.json()) as { alreadyProcessed: boolean };
      expect(secondBody.alreadyProcessed).toBe(true);
    });
  });

  it("rejects unsigned WhatsApp webhooks and issues a downloadable PDF from the simulator", async () => {
    await withServer(async (baseUrl, runtime) => {
      const unsigned = await fetch(`${baseUrl}/webhook/whatsapp`, {
        method: "POST",
        body: "{}",
      });
      expect(unsigned.status).toBe(401);

      const signed = await fetch(`${baseUrl}/webhook/whatsapp`, {
        method: "POST",
        headers: {
          "x-hub-signature-256": signWhatsAppBody("{}", "phase0-app-secret"),
        },
        body: "{}",
      });
      expect(signed.status).toBe(200);

      await fetch(`${baseUrl}/api/simulate`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: "mba mawar 2 iket buat besok" }),
      });
      (runtime.clock as ReturnType<typeof createFakeClock>).advance(10_000);
      const flush = await fetch(`${baseUrl}/api/simulate/flush`, { method: "POST" });
      const draft = (await flush.json()) as { reply: string };
      expect(draft.reply).toContain("Harga: [belum diisi]");

      const invoice = await fetch(`${baseUrl}/api/simulate`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: "Bu Sari, mawar 75rb, OK" }),
      });
      const invoiceBody = (await invoice.json()) as { pdfUrl: string; reply: string };
      expect(invoiceBody.reply).toContain("Rp 150.000");
      const pdf = await fetch(`${baseUrl}${invoiceBody.pdfUrl}`);
      const bytes = Buffer.from(await pdf.arrayBuffer());
      expect(bytes.subarray(0, 4).toString("utf8")).toBe("%PDF");
    });
  });
});
