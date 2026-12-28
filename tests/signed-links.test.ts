import { describe, expect, it } from "vitest";
import {
  createMemorySignedLinkStore,
  createSignedToken,
  verifySignedToken,
} from "../src/domain/signed-links";

describe("signed links", () => {
  it("rejects expired, reused, version-mismatched, and cross-tenant tokens", () => {
    const store = createMemorySignedLinkStore();
    const token = createSignedToken(
      { tenantId: "tenant-a", orderId: "order-1", orderVersion: 2 },
      "secret",
      1_000,
      30_000,
    );

    expect(() =>
      verifySignedToken({
        token,
        secret: "secret",
        now: 40_000,
        expectedTenantId: "tenant-a",
        currentOrderVersion: 2,
        store,
      }),
    ).toThrow(/expired/);

    expect(() =>
      verifySignedToken({
        token,
        secret: "secret",
        now: 2_000,
        expectedTenantId: "tenant-b",
        currentOrderVersion: 2,
        store,
      }),
    ).toThrow(/tenant/);

    expect(() =>
      verifySignedToken({
        token,
        secret: "secret",
        now: 2_000,
        expectedTenantId: "tenant-a",
        currentOrderVersion: 3,
        store,
      }),
    ).toThrow(/version/);

    verifySignedToken({
      token,
      secret: "secret",
      now: 2_000,
      expectedTenantId: "tenant-a",
      currentOrderVersion: 2,
      store,
      consume: true,
    });

    expect(() =>
      verifySignedToken({
        token,
        secret: "secret",
        now: 2_000,
        expectedTenantId: "tenant-a",
        currentOrderVersion: 2,
        store,
      }),
    ).toThrow(/already been used/);
  });
});
