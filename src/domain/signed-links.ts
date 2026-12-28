import { createHmac, timingSafeEqual } from "node:crypto";

export const DEFAULT_SIGNED_LINK_TTL_MS = 30 * 60 * 1000;

export type SignedLinkPayload = {
  tenantId: string;
  orderId: string;
  orderVersion: number;
  exp: number;
};

export type SignedLinkStore = {
  hasUsed(tokenHash: string): boolean;
  markUsed(tokenHash: string, payload: SignedLinkPayload): void;
};

export function createMemorySignedLinkStore(): SignedLinkStore {
  const used = new Set<string>();
  return {
    hasUsed(tokenHash) {
      return used.has(tokenHash);
    },
    markUsed(tokenHash) {
      used.add(tokenHash);
    },
  };
}

function encode(value: string): string {
  return Buffer.from(value, "utf8").toString("base64url");
}

function decode(value: string): string {
  return Buffer.from(value, "base64url").toString("utf8");
}

function sign(payloadPart: string, secret: string): string {
  return createHmac("sha256", secret).update(payloadPart).digest("base64url");
}

export function hashToken(token: string): string {
  return createHmac("sha256", "dealnota-token-hash").update(token).digest("hex");
}

export function createSignedToken(
  payload: Omit<SignedLinkPayload, "exp">,
  secret: string,
  now: number,
  ttlMs = DEFAULT_SIGNED_LINK_TTL_MS,
): string {
  const full: SignedLinkPayload = {
    ...payload,
    exp: now + ttlMs,
  };
  const payloadPart = encode(JSON.stringify(full));
  return `${payloadPart}.${sign(payloadPart, secret)}`;
}

export function verifySignedToken(input: {
  token: string;
  secret: string;
  now: number;
  expectedTenantId: string;
  currentOrderVersion: number;
  store: SignedLinkStore;
  consume?: boolean;
}): SignedLinkPayload {
  const parts = input.token.split(".");
  const payloadPart = parts[0];
  const signature = parts[1];
  if (payloadPart === undefined || signature === undefined || parts.length !== 2) {
    throw new Error("signed link is malformed");
  }

  const expected = sign(payloadPart, input.secret);
  const actualBuf = Buffer.from(signature);
  const expectedBuf = Buffer.from(expected);
  if (
    actualBuf.length !== expectedBuf.length ||
    !timingSafeEqual(actualBuf, expectedBuf)
  ) {
    throw new Error("signed link signature is invalid");
  }

  const payload = JSON.parse(decode(payloadPart)) as SignedLinkPayload;
  if (payload.exp < input.now) {
    throw new Error("signed link has expired");
  }
  if (payload.tenantId !== input.expectedTenantId) {
    throw new Error("signed link tenant mismatch");
  }
  if (payload.orderVersion !== input.currentOrderVersion) {
    throw new Error("signed link order version mismatch");
  }

  const tokenHash = hashToken(input.token);
  if (input.store.hasUsed(tokenHash)) {
    throw new Error("signed link has already been used");
  }
  if (input.consume === true) {
    input.store.markUsed(tokenHash, payload);
  }

  return payload;
}
