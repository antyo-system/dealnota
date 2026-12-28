export const DEFAULT_TENANT_DAILY_MSG_LIMIT = 100;
export const ORDER_FLOW_OUTBOUND_CAP = 2;

export type DailyOutboundStore = {
  getDailyOutboundCount(tenantId: string, dayKey: string): Promise<number>;
  incrementDailyOutboundCount(tenantId: string, dayKey: string): Promise<number>;
};

export function utcDayKey(nowMs: number): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

export function createOutboundGuard(input: {
  limit: number;
  store: DailyOutboundStore;
  now: () => number;
}): {
  tryConsume(tenantId: string): Promise<boolean>;
  remaining(tenantId: string): Promise<number>;
} {
  const limit =
    Number.isInteger(input.limit) && input.limit > 0
      ? input.limit
      : DEFAULT_TENANT_DAILY_MSG_LIMIT;

  return {
    async tryConsume(tenantId) {
      const dayKey = utcDayKey(input.now());
      const current = await input.store.getDailyOutboundCount(tenantId, dayKey);
      if (current >= limit) {
        return false;
      }
      await input.store.incrementDailyOutboundCount(tenantId, dayKey);
      return true;
    },
    async remaining(tenantId) {
      const dayKey = utcDayKey(input.now());
      const current = await input.store.getDailyOutboundCount(tenantId, dayKey);
      return Math.max(0, limit - current);
    },
  };
}
