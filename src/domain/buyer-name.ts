const BUYER_PREFIXES = [
  "bapak",
  "toko",
  "ibu",
  "mba",
  "mbak",
  "mas",
  "pak",
  "bu",
  "kak",
  "bang",
];

export function normalizeBuyerName(name: string): string {
  const tokens = name
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((token) => token.length > 0);

  while (tokens.length > 1) {
    const first = tokens[0];
    if (first === undefined || !BUYER_PREFIXES.includes(first)) {
      break;
    }
    tokens.shift();
  }

  return tokens.join(" ");
}

export function displayBuyerName(name: string): string {
  return name.trim().replace(/\s+/g, " ");
}
