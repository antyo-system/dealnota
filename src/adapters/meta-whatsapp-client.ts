import { createHmac, timingSafeEqual } from "node:crypto";

export type MetaWhatsAppClient = {
  verifyChallenge(query: {
    mode?: string;
    token?: string;
    challenge?: string;
  }): string;
  verifySignature(rawBody: string, signatureHeader: string | undefined): boolean;
  sendText(to: string, body: string): Promise<void>;
  sendReaction(to: string, messageId: string, emoji: string): Promise<void>;
};

export function createMetaWhatsAppClient(input: {
  verifyToken: string;
  appSecret: string;
  accessToken?: string;
  phoneNumberId?: string;
  fetchImpl?: typeof fetch;
}): MetaWhatsAppClient {
  const fetchImpl = input.fetchImpl ?? fetch;

  function credentialsReady(): boolean {
    return (
      input.accessToken !== undefined &&
      input.phoneNumberId !== undefined &&
      input.accessToken.length > 0 &&
      input.phoneNumberId.length > 0
    );
  }

  async function postMessage(body: Record<string, unknown>): Promise<void> {
    if (!credentialsReady() || input.phoneNumberId === undefined) {
      return;
    }
    const response = await fetchImpl(
      `https://graph.facebook.com/v21.0/${input.phoneNumberId}/messages`,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${input.accessToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      },
    );
    if (!response.ok) {
      throw new Error(`WhatsApp send failed with status ${response.status}`);
    }
  }

  return {
    verifyChallenge(query) {
      if (query.mode !== "subscribe" || query.token !== input.verifyToken) {
        throw new Error("WhatsApp webhook verification failed");
      }
      if (query.challenge === undefined || query.challenge.length === 0) {
        throw new Error("WhatsApp webhook challenge is missing");
      }
      return query.challenge;
    },
    verifySignature(rawBody, signatureHeader) {
      if (signatureHeader === undefined || !signatureHeader.startsWith("sha256=")) {
        return false;
      }
      const expected = createHmac("sha256", input.appSecret)
        .update(rawBody)
        .digest("hex");
      const actual = signatureHeader.slice("sha256=".length);
      const expectedBuf = Buffer.from(expected, "hex");
      const actualBuf = Buffer.from(actual, "hex");
      return (
        expectedBuf.length === actualBuf.length &&
        timingSafeEqual(expectedBuf, actualBuf)
      );
    },
    async sendText(to, body) {
      await postMessage({
        messaging_product: "whatsapp",
        to,
        type: "text",
        text: { body },
      });
    },
    async sendReaction(to, messageId, emoji) {
      await postMessage({
        messaging_product: "whatsapp",
        to,
        type: "reaction",
        reaction: {
          message_id: messageId,
          emoji,
        },
      });
    },
  };
}
