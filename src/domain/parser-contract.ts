import { z } from "zod";
import { parseIndonesianIdr } from "./idr";

export const LlmParserItemSchema = z.strictObject({
  name: z.string().trim().min(1),
  qty: z.number().int().positive(),
  unit: z.string().trim().min(1).nullable(),
  unitPriceIdr: z.number().int().positive().nullable(),
});
export type LlmParserItem = z.infer<typeof LlmParserItemSchema>;

export const LlmParserOutputSchema = z.strictObject({
  buyerName: z.string().trim().min(1).nullable(),
  items: z.array(LlmParserItemSchema).min(1),
  notes: z.string().trim().min(1).nullable(),
});
export type LlmParserOutput = z.infer<typeof LlmParserOutputSchema>;

export type OrderParserPort = {
  parse(text: string): LlmParserOutput;
};

const HONORIFICS = new Set([
  "mba",
  "mbak",
  "mas",
  "pak",
  "bu",
  "ibu",
  "bang",
  "kak",
]);

const UNIT_WORDS = new Set([
  "iket",
  "ikat",
  "pcs",
  "pc",
  "buah",
  "kg",
  "gram",
  "pack",
  "paket",
  "box",
  "lusin",
  "tangkai",
]);

export function normalizeItemName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

export function parseLlmParserOutput(input: unknown): LlmParserOutput {
  return LlmParserOutputSchema.parse(input);
}

export function parseForwardedOrderText(text: string): LlmParserOutput {
  const normalized = text.trim().replace(/\s+/g, " ");
  if (normalized.length === 0) {
    throw new Error("forwarded order text is empty");
  }

  const tokens = normalized.split(" ");
  let notes: string | null = null;
  const working = [...tokens];

  const buatIndex = working.findIndex(
    (token, index) =>
      token.toLowerCase() === "buat" &&
      index + 1 < working.length &&
      working[index + 1] !== undefined,
  );
  if (buatIndex >= 0) {
    notes = working.slice(buatIndex).join(" ");
    working.splice(buatIndex);
  }

  while (working.length > 0) {
    const first = working[0];
    if (first === undefined) {
      break;
    }
    if (HONORIFICS.has(first.toLowerCase())) {
      working.shift();
      continue;
    }
    break;
  }

  const qtyIndex = working.findIndex((token) => /^\d+$/.test(token));
  if (qtyIndex < 0) {
    throw new Error("forwarded order text is missing quantity");
  }

  const qtyToken = working[qtyIndex];
  if (qtyToken === undefined) {
    throw new Error("forwarded order text is missing quantity");
  }
  const qty = Number(qtyToken);
  if (!Number.isInteger(qty) || qty <= 0) {
    throw new Error("quantity must be a positive integer");
  }

  const nameTokens = working.slice(0, qtyIndex);
  if (nameTokens.length === 0) {
    throw new Error("forwarded order text is missing item name");
  }

  const afterQty = working.slice(qtyIndex + 1);
  let unit: string | null = null;
  let unitPriceIdr: number | null = null;

  if (afterQty.length > 0) {
    const maybeUnit = afterQty[0];
    if (maybeUnit !== undefined && UNIT_WORDS.has(maybeUnit.toLowerCase())) {
      unit = maybeUnit.toLowerCase();
      afterQty.shift();
    }
  }

  if (afterQty.length > 0) {
    const priceText = afterQty.join(" ").replace(/^@\s*/, "");
    unitPriceIdr = parseIndonesianIdr(priceText);
  }

  return parseLlmParserOutput({
    buyerName: null,
    items: [
      {
        name: nameTokens.join(" "),
        qty,
        unit,
        unitPriceIdr,
      },
    ],
    notes,
  });
}

export const deterministicOrderParser: OrderParserPort = {
  parse: parseForwardedOrderText,
};
