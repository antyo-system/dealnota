export const STANDARD_PRICE_PER_NOTE_IDR = 2_500;
export const VOLUME_FLOOR_PER_NOTE_IDR = 2_000;
export const ONBOARDING_CREDIT_BALANCE = 30;
export const REFERRAL_BONUS_NOTES = 20;

export const STANDARD_PACKAGES = [
  { id: "starter", priceIdr: 50_000, notes: 20 },
  { id: "standard", priceIdr: 100_000, notes: 40 },
  { id: "grosir", priceIdr: 250_000, notes: 100 },
] as const;

export type CreditEntryType =
  | "onboarding_bonus"
  | "topup"
  | "invoice_deduction"
  | "manual_adjustment";

export type CreditLedgerEntry = {
  tenantId: string;
  orderId: string | null;
  entryType: CreditEntryType;
  amount: number;
  balanceAfter: number;
  idempotencyKey: string;
};

export type CreditLedger = {
  getBalance(tenantId: string): number;
  ensureTenant(tenantId: string, openingBalance?: number): void;
  applyTopUp(input: {
    tenantId: string;
    paymentId: string;
    notes: number;
    priceIdr: number;
    unlimited?: boolean;
  }): { balance: number; alreadyProcessed: boolean; notesAdded: number };
  deductInvoiceCredit(input: {
    tenantId: string;
    orderId: string;
    idempotencyKey: string;
    orderStatus: string;
  }): { balance: number; alreadyProcessed: boolean };
  grantReferralBonus(input: {
    tenantId: string;
    referredTenantId: string;
    referredHasPaidTopUp: boolean;
    idempotencyKey: string;
  }): { balance: number; alreadyProcessed: boolean };
};

export function pricePerNoteIdr(priceIdr: number, notes: number): number {
  if (!Number.isInteger(priceIdr) || priceIdr <= 0) {
    throw new Error("priceIdr must be a positive integer");
  }
  if (!Number.isInteger(notes) || notes <= 0) {
    throw new Error("notes must be a positive integer");
  }
  if (priceIdr % notes !== 0) {
    throw new Error("package price must divide evenly into whole rupiah per nota");
  }
  return priceIdr / notes;
}

export function assertSellablePackage(input: {
  notes: number;
  priceIdr: number;
  unlimited?: boolean;
}): { notes: number; priceIdr: number; pricePerNoteIdr: number } {
  if (input.unlimited === true) {
    throw new Error("flat unlimited packages are not allowed");
  }
  if (!Number.isInteger(input.notes) || input.notes <= 0) {
    throw new Error("notes must be a finite positive integer");
  }

  const perNote = pricePerNoteIdr(input.priceIdr, input.notes);
  if (perNote < VOLUME_FLOOR_PER_NOTE_IDR) {
    throw new Error("price per nota cannot be below Rp 2.000");
  }

  const standard = STANDARD_PACKAGES.find(
    (pack) => pack.notes === input.notes && pack.priceIdr === input.priceIdr,
  );
  if (standard !== undefined) {
    return {
      notes: standard.notes,
      priceIdr: standard.priceIdr,
      pricePerNoteIdr: STANDARD_PRICE_PER_NOTE_IDR,
    };
  }

  if (perNote < STANDARD_PRICE_PER_NOTE_IDR && perNote >= VOLUME_FLOOR_PER_NOTE_IDR) {
    return {
      notes: input.notes,
      priceIdr: input.priceIdr,
      pricePerNoteIdr: perNote,
    };
  }

  if (perNote === STANDARD_PRICE_PER_NOTE_IDR) {
    return {
      notes: input.notes,
      priceIdr: input.priceIdr,
      pricePerNoteIdr: perNote,
    };
  }

  throw new Error("package price must be Rp 2.500/nota or a volume prepaid deal at or above Rp 2.000/nota");
}

export function createCreditLedger(): CreditLedger {
  const balances = new Map<string, number>();
  const entries: CreditLedgerEntry[] = [];
  const paidTopUpTenants = new Set<string>();

  function requireTenant(tenantId: string): number {
    const balance = balances.get(tenantId);
    if (balance === undefined) {
      throw new Error("tenant not found");
    }
    return balance;
  }

  function findEntry(idempotencyKey: string): CreditLedgerEntry | undefined {
    return entries.find((entry) => entry.idempotencyKey === idempotencyKey);
  }

  return {
    getBalance(tenantId) {
      return requireTenant(tenantId);
    },
    ensureTenant(tenantId, openingBalance = ONBOARDING_CREDIT_BALANCE) {
      if (balances.has(tenantId)) {
        return;
      }
      if (!Number.isInteger(openingBalance) || openingBalance < 0) {
        throw new Error("openingBalance must be a non-negative integer");
      }
      balances.set(tenantId, openingBalance);
      if (openingBalance > 0) {
        entries.push({
          tenantId,
          orderId: null,
          entryType: "onboarding_bonus",
          amount: openingBalance,
          balanceAfter: openingBalance,
          idempotencyKey: `onboarding:${tenantId}`,
        });
      }
    },
    applyTopUp(input) {
      const pack = assertSellablePackage(input);
      const existing = findEntry(input.paymentId);
      if (existing !== undefined) {
        if (
          existing.tenantId !== input.tenantId ||
          existing.entryType !== "topup" ||
          existing.amount !== pack.notes
        ) {
          throw new Error("idempotency_key already used for a different operation");
        }
        return {
          balance: existing.balanceAfter,
          alreadyProcessed: true,
          notesAdded: 0,
        };
      }

      const current = requireTenant(input.tenantId);
      const balance = current + pack.notes;
      balances.set(input.tenantId, balance);
      entries.push({
        tenantId: input.tenantId,
        orderId: null,
        entryType: "topup",
        amount: pack.notes,
        balanceAfter: balance,
        idempotencyKey: input.paymentId,
      });
      paidTopUpTenants.add(input.tenantId);
      return { balance, alreadyProcessed: false, notesAdded: pack.notes };
    },
    deductInvoiceCredit(input) {
      if (
        input.orderStatus !== "invoiced" &&
        input.orderStatus !== "partially_paid" &&
        input.orderStatus !== "paid"
      ) {
        throw new Error("invoice credit can be deducted only after the order is invoiced");
      }

      const existing = findEntry(input.idempotencyKey);
      if (existing !== undefined) {
        if (
          existing.tenantId !== input.tenantId ||
          existing.orderId !== input.orderId ||
          existing.entryType !== "invoice_deduction"
        ) {
          throw new Error("idempotency_key already used for a different operation");
        }
        return { balance: existing.balanceAfter, alreadyProcessed: true };
      }

      const priorDeduction = entries.find(
        (entry) =>
          entry.orderId === input.orderId &&
          entry.entryType === "invoice_deduction",
      );
      if (priorDeduction !== undefined) {
        return { balance: priorDeduction.balanceAfter, alreadyProcessed: true };
      }

      const current = requireTenant(input.tenantId);
      if (current < 1) {
        throw new Error("insufficient credits");
      }

      const balance = current - 1;
      balances.set(input.tenantId, balance);
      entries.push({
        tenantId: input.tenantId,
        orderId: input.orderId,
        entryType: "invoice_deduction",
        amount: -1,
        balanceAfter: balance,
        idempotencyKey: input.idempotencyKey,
      });
      return { balance, alreadyProcessed: false };
    },
    grantReferralBonus(input) {
      if (!input.referredHasPaidTopUp && !paidTopUpTenants.has(input.referredTenantId)) {
        throw new Error("referral bonus is granted only after the referred tenant completes a paid top-up");
      }

      const existing = findEntry(input.idempotencyKey);
      if (existing !== undefined) {
        return { balance: existing.balanceAfter, alreadyProcessed: true };
      }

      const current = requireTenant(input.tenantId);
      const balance = current + REFERRAL_BONUS_NOTES;
      balances.set(input.tenantId, balance);
      entries.push({
        tenantId: input.tenantId,
        orderId: null,
        entryType: "manual_adjustment",
        amount: REFERRAL_BONUS_NOTES,
        balanceAfter: balance,
        idempotencyKey: input.idempotencyKey,
      });
      return { balance, alreadyProcessed: false };
    },
  };
}
