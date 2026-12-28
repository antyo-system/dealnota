function assertIntegerIdr(value: number, field: string): void {
  if (!Number.isInteger(value) || !Number.isSafeInteger(value)) {
    throw new Error(`${field} must be a safe integer IDR amount`);
  }
}

export function formatIdr(amountIdr: number): string {
  assertIntegerIdr(amountIdr, "amountIdr");
  if (amountIdr < 0) {
    throw new Error("amountIdr must be a non-negative integer");
  }

  const digits = String(amountIdr);
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `Rp ${grouped}`;
}

export function parseIndonesianIdr(raw: string): number | null {
  const trimmed = raw.trim().toLowerCase().replace(/^rp\.?\s*/, "");
  if (trimmed.length === 0) {
    return null;
  }

  const match = trimmed.match(
    /^(\d{1,3}(?:\.\d{3})+|\d+)(?:[.,](\d+))?\s*(rb|ribu|jt|juta)?$/,
  );
  if (!match) {
    return null;
  }

  const wholeRaw = match[1];
  const fractionRaw = match[2];
  const suffix = match[3];
  if (wholeRaw === undefined) {
    return null;
  }

  if (fractionRaw !== undefined && suffix === undefined) {
    return null;
  }

  const wholeDigits = wholeRaw.replace(/\./g, "");
  if (!/^\d+$/.test(wholeDigits)) {
    return null;
  }

  let amount = Number(wholeDigits);
  if (!Number.isSafeInteger(amount)) {
    return null;
  }

  if (suffix === "rb" || suffix === "ribu") {
    amount *= 1000;
  } else if (suffix === "jt" || suffix === "juta") {
    amount *= 1_000_000;
  }

  if (fractionRaw !== undefined) {
    return null;
  }

  if (!Number.isSafeInteger(amount) || amount <= 0) {
    return null;
  }

  return amount;
}
