export const STANDARD_PRICE_PER_NOTE_IDR = 2_500;
export const VOLUME_FLOOR_PER_NOTE_IDR = 2_000;
export const ONBOARDING_CREDIT_BALANCE = 15;
export const FIRST_TOPUP_BONUS_NOTES = 15;
export const REFERRAL_BONUS_NOTES = 20;
export const LOW_QUOTA_THRESHOLD = 5;
export const EMERGENCY_GRACE_NOTES = 3;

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
  externalPaymentId: string | null;
};

export type CreditLedger = {
  getBalance(tenantId: string): number;
  isLowQuota(tenantId: string): boolean;
  ensureTenant(tenantId: string, openingBalance?: number): void;
  applyTopUp(input: {
    tenantId: string;
    paymentId: string;
    notes: number;
    priceIdr: number;
    unlimited?: boolean;
  }): {
    balance: number;
    alreadyProcessed: boolean;
    notesAdded: number;
    bonusNotes: number;
  };
  grantAdminTopUp(input: {
    tenantId: string;
    qty: number;
    idempotencyKey: string;
  }): { balance: number; alreadyProcessed: boolean };
  grantEmergencyGrace(input: {
    tenantId: string;
    idempotencyKey: string;
  }): { balance: number; alreadyProcessed: boolean };
  deductInvoiceCredit(input: {
    tenantId: string;
    orderId: string;
    idempotencyKey: string;
    invoiced: boolean;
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

  if (perNote <= STANDARD_PRICE_PER_NOTE_IDR && perNote >= VOLUME_FLOOR_PER_NOTE_IDR) {
    return {
      notes: input.notes,
      priceIdr: input.priceIdr,
      pricePerNoteIdr: perNote,
    };
  }

  throw new Error(
    "package price must be Rp 2.500/nota or a volume prepaid deal at or above Rp 2.000/nota",
  );
}

export function createCreditLedger(): CreditLedger {
  const balances = new Map<string, number>();
  const entries: CreditLedgerEntry[] = [];
  const paidTopUpTenants = new Set<string>();
  const firstTopUpBonusGranted = new Set<string>();
  const emergencyGraceGranted = new Set<string>();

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

  function credit(
    tenantId: string,
    amount: number,
    entryType: CreditEntryType,
    idempotencyKey: string,
    externalPaymentId: string | null,
    orderId: string | null = null,
  ): number {
    const current = requireTenant(tenantId);
    const balance = current + amount;
    if (balance < 0) {
      throw new Error("insufficient credits");
    }
    balances.set(tenantId, balance);
    entries.push({
      tenantId,
      orderId,
      entryType,
      amount,
      balanceAfter: balance,
      idempotencyKey,
      externalPaymentId,
    });
    return balance;
  }

  return {
    getBalance(tenantId) {
      return requireTenant(tenantId);
    },
    isLowQuota(tenantId) {
      return requireTenant(tenantId) <= LOW_QUOTA_THRESHOLD;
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
          externalPaymentId: null,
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
          existing.externalPaymentId !== input.paymentId
        ) {
          throw new Error("idempotency_key already used for a different operation");
        }
        return {
          balance: existing.balanceAfter,
          alreadyProcessed: true,
          notesAdded: 0,
          bonusNotes: 0,
        };
      }

      const duplicateExternal = entries.find(
        (entry) =>
          entry.tenantId === input.tenantId &&
          entry.entryType === "topup" &&
          entry.externalPaymentId === input.paymentId,
      );
      if (duplicateExternal !== undefined) {
        return {
          balance: duplicateExternal.balanceAfter,
          alreadyProcessed: true,
          notesAdded: 0,
          bonusNotes: 0,
        };
      }

      let balance = credit(
        input.tenantId,
        pack.notes,
        "topup",
        input.paymentId,
        input.paymentId,
      );
      let bonusNotes = 0;
      if (!firstTopUpBonusGranted.has(input.tenantId)) {
        firstTopUpBonusGranted.add(input.tenantId);
        bonusNotes = FIRST_TOPUP_BONUS_NOTES;
        balance = credit(
          input.tenantId,
          bonusNotes,
          "manual_adjustment",
          `first-topup-bonus:${input.tenantId}`,
          null,
        );
      }
      paidTopUpTenants.add(input.tenantId);
      return {
        balance,
        alreadyProcessed: false,
        notesAdded: pack.notes,
        bonusNotes,
      };
    },
    grantAdminTopUp(input) {
      if (!Number.isInteger(input.qty) || input.qty <= 0) {
        throw new Error("admin top-up qty must be a positive integer");
      }
      const existing = findEntry(input.idempotencyKey);
      if (existing !== undefined) {
        return { balance: existing.balanceAfter, alreadyProcessed: true };
      }
      const balance = credit(
        input.tenantId,
        input.qty,
        "manual_adjustment",
        input.idempotencyKey,
        null,
      );
      return { balance, alreadyProcessed: false };
    },
    grantEmergencyGrace(input) {
      const existing = findEntry(input.idempotencyKey);
      if (existing !== undefined) {
        return { balance: existing.balanceAfter, alreadyProcessed: true };
      }
      if (emergencyGraceGranted.has(input.tenantId)) {
        throw new Error("emergency grace notes already granted");
      }
      emergencyGraceGranted.add(input.tenantId);
      const balance = credit(
        input.tenantId,
        EMERGENCY_GRACE_NOTES,
        "manual_adjustment",
        input.idempotencyKey,
        null,
      );
      return { balance, alreadyProcessed: false };
    },
    deductInvoiceCredit(input) {
      if (!input.invoiced) {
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

      const balance = credit(
        input.tenantId,
        -1,
        "invoice_deduction",
        input.idempotencyKey,
        null,
        input.orderId,
      );
      return { balance, alreadyProcessed: false };
    },
    grantReferralBonus(input) {
      if (
        !input.referredHasPaidTopUp &&
        !paidTopUpTenants.has(input.referredTenantId)
      ) {
        throw new Error(
          "referral bonus is granted only after the referred tenant completes a paid top-up",
        );
      }

      const existing = findEntry(input.idempotencyKey);
      if (existing !== undefined) {
        return { balance: existing.balanceAfter, alreadyProcessed: true };
      }

      const balance = credit(
        input.tenantId,
        REFERRAL_BONUS_NOTES,
        "manual_adjustment",
        input.idempotencyKey,
        null,
      );
      return { balance, alreadyProcessed: false };
    },
  };
}

export function isAdminWaNumber(
  phone: string,
  adminNumbers: readonly string[],
): boolean {
  const normalized = phone.replace(/[^\d]/g, "");
  return adminNumbers.some((entry) => entry.replace(/[^\d]/g, "") === normalized);
}

export type QrisWebhookPayload = {
  provider: "midtrans" | "duitku";
  externalPaymentId: string;
  tenantId: string;
  notes: number;
  priceIdr: number;
  status: string;
};

export function parseQrisWebhook(body: unknown): QrisWebhookPayload {
  if (typeof body !== "object" || body === null) {
    throw new Error("QRIS webhook payload must be an object");
  }
  const record = body as Record<string, unknown>;
  const providerRaw = String(record.provider ?? record.payment_provider ?? "");
  const provider =
    providerRaw.toLowerCase() === "duitku" ? "duitku" : "midtrans";
  const externalPaymentId = String(
    record.external_payment_id ??
      record.transaction_id ??
      record.order_id ??
      record.merchantOrderId ??
      "",
  ).trim();
  const tenantId = String(record.tenant_id ?? record.tenantId ?? "").trim();
  const notes = Number(record.notes ?? record.quota ?? 0);
  const priceIdr = Number(record.price_idr ?? record.gross_amount ?? record.amount ?? 0);
  const status = String(
    record.status ?? record.transaction_status ?? record.resultCode ?? "",
  ).toLowerCase();

  if (externalPaymentId.length === 0 || tenantId.length === 0) {
    throw new Error("QRIS webhook requires tenant_id and external payment id");
  }

  return {
    provider,
    externalPaymentId,
    tenantId,
    notes,
    priceIdr,
    status,
  };
}

export function isSuccessfulQrisStatus(status: string): boolean {
  return ["settlement", "capture", "success", "00", "paid"].includes(status);
}
