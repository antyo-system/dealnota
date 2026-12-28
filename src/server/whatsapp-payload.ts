export const MEDIA_MESSAGE_TYPES = ["image", "audio", "voice", "document"] as const;
export type MediaMessageType = (typeof MEDIA_MESSAGE_TYPES)[number];

export const MEDIA_FALLBACK_TEXT =
  "DealNota saat ini hanya memproses pesan teks. Silakan kirim atau teruskan teks pesanannya, nanti saya bantu buatkan notanya.";

export type IncomingWhatsAppMessage = {
  id: string;
  from: string;
  type: string;
  text: string | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function readString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

function extractInteractiveText(interactive: unknown): string | null {
  if (!isRecord(interactive)) {
    return null;
  }
  const buttonReply = interactive.button_reply;
  if (isRecord(buttonReply)) {
    return readString(buttonReply.title) ?? readString(buttonReply.id);
  }
  const listReply = interactive.list_reply;
  if (isRecord(listReply)) {
    return readString(listReply.title) ?? readString(listReply.id);
  }
  return null;
}

function extractMessageText(message: Record<string, unknown>): string | null {
  const type = readString(message.type);
  if (type === "text" && isRecord(message.text)) {
    return readString(message.text.body);
  }
  if (type === "interactive") {
    return extractInteractiveText(message.interactive);
  }
  if (type === "button" && isRecord(message.button)) {
    return readString(message.button.text) ?? readString(message.button.payload);
  }
  return null;
}

export function isMediaMessageType(type: string): type is MediaMessageType {
  return (MEDIA_MESSAGE_TYPES as readonly string[]).includes(type);
}

export function parseWhatsAppWebhookMessages(
  payload: unknown,
): IncomingWhatsAppMessage[] {
  if (!isRecord(payload) || !Array.isArray(payload.entry)) {
    return [];
  }

  const messages: IncomingWhatsAppMessage[] = [];

  for (const entry of payload.entry) {
    if (!isRecord(entry) || !Array.isArray(entry.changes)) {
      continue;
    }
    for (const change of entry.changes) {
      if (!isRecord(change) || !isRecord(change.value)) {
        continue;
      }
      const rawMessages = change.value.messages;
      if (!Array.isArray(rawMessages)) {
        continue;
      }
      for (const raw of rawMessages) {
        if (!isRecord(raw)) {
          continue;
        }
        const id = readString(raw.id);
        const from = readString(raw.from);
        const type = readString(raw.type);
        if (id === null || from === null || type === null) {
          continue;
        }
        messages.push({
          id,
          from,
          type,
          text: extractMessageText(raw),
        });
      }
    }
  }

  return messages;
}
