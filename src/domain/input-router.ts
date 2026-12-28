import { parseIndonesianIdr } from "./idr";

export type RoutedInput =
  | { kind: "command"; command: SellerCommand }
  | { kind: "order"; text: string; buyerNameHint: string | null; forwarded: boolean };

export type SellerCommand =
  | { name: "ok" }
  | { name: "dp" | "bayar"; amountIdr: number }
  | { name: "lunas" }
  | { name: "batal"; reason: string | null }
  | { name: "rekap" }
  | { name: "piutang" }
  | { name: "topup"; phone: string | null; qty: number | null; admin: boolean };

const WA_BRACKET_PREFIX =
  /^\[(\d{1,2}[:.]\d{2}(?::\d{2})?),\s*(\d{1,2}\/\d{1,2}\/\d{2,4})\]\s*([^:]+):\s*/i;
const WA_DASH_PREFIX =
  /^(\d{1,2}\/\d{1,2}\/\d{2,4}),\s*(\d{1,2}[:.]\d{2})\s*-\s*([^:]+):\s*/i;

export function stripCopyPasteEnvelope(raw: string): {
  text: string;
  buyerNameHint: string | null;
} {
  const trimmed = raw.trim();
  const bracket = trimmed.match(WA_BRACKET_PREFIX);
  if (bracket?.[3] !== undefined) {
    return {
      text: trimmed.slice(bracket[0].length).trim(),
      buyerNameHint: bracket[3].trim(),
    };
  }

  const dashed = trimmed.match(WA_DASH_PREFIX);
  if (dashed?.[3] !== undefined) {
    return {
      text: trimmed.slice(dashed[0].length).trim(),
      buyerNameHint: dashed[3].trim(),
    };
  }

  return { text: trimmed, buyerNameHint: null };
}

export function routeSellerInput(
  raw: string,
  options?: { forwarded?: boolean },
): RoutedInput {
  const stripped = stripCopyPasteEnvelope(raw);
  const text = stripped.text;
  const lower = text.toLowerCase();

  if (lower === "ok" || lower === "oke") {
    return { kind: "command", command: { name: "ok" } };
  }
  if (lower === "lunas") {
    return { kind: "command", command: { name: "lunas" } };
  }
  if (lower === "rekap" || lower === "rekap besok") {
    return { kind: "command", command: { name: "rekap" } };
  }
  if (lower === "piutang") {
    return { kind: "command", command: { name: "piutang" } };
  }
  if (lower === "batal" || lower.startsWith("batal ")) {
    const reason = text.slice(5).trim();
    return {
      kind: "command",
      command: { name: "batal", reason: reason.length > 0 ? reason : null },
    };
  }

  const payment = lower.match(/^(dp|bayar)\s+(.+)$/);
  if (payment?.[1] !== undefined && payment[2] !== undefined) {
    const amountIdr = parseIndonesianIdr(payment[2]);
    if (amountIdr === null) {
      throw new Error("payment amount must be a positive integer IDR");
    }
    return {
      kind: "command",
      command: {
        name: payment[1] === "dp" ? "dp" : "bayar",
        amountIdr,
      },
    };
  }

  const adminTopup = text.match(/^\/topup\s+(\+?\d{8,15})\s+(\d+)$/i);
  if (adminTopup?.[1] !== undefined && adminTopup[2] !== undefined) {
    return {
      kind: "command",
      command: {
        name: "topup",
        phone: adminTopup[1],
        qty: Number(adminTopup[2]),
        admin: true,
      },
    };
  }

  if (lower === "topup" || lower === "/topup") {
    return {
      kind: "command",
      command: { name: "topup", phone: null, qty: null, admin: false },
    };
  }

  return {
    kind: "order",
    text,
    buyerNameHint: stripped.buyerNameHint,
    forwarded: options?.forwarded === true,
  };
}
