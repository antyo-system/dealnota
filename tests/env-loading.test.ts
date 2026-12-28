import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadConfig } from "../src/server/config";
import { loadEnvFile, parseEnvFile } from "../src/server/load-env";

const ORIGINAL_CWD = process.cwd();

afterEach(() => {
  process.chdir(ORIGINAL_CWD);
});

describe("deterministic .env loading", () => {
  it("parses KEY=VALUE lines, ignores comments, and strips surrounding quotes", () => {
    const parsed = parseEnvFile(`
# comment
PORT=3000
QUOTED="hello world"
SINGLE='abc'
EMPTY=

SPACED =  value
`);
    expect(parsed.PORT).toBe("3000");
    expect(parsed.QUOTED).toBe("hello world");
    expect(parsed.SINGLE).toBe("abc");
    expect(parsed.EMPTY).toBe("");
    expect(parsed.SPACED).toBe("value");
    expect(parsed["# comment"]).toBeUndefined();
  });

  it("loads .env from cwd without overwriting keys already set", () => {
    const dir = mkdtempSync(join(tmpdir(), "dealnota-env-"));
    writeFileSync(
      join(dir, ".env"),
      "FROM_FILE=loaded\nKEEP_ME=from-file\nQUOTED_FILE=\"quoted\"\n",
    );
    const env: Record<string, string | undefined> = {
      KEEP_ME: "already-set",
    };

    loadEnvFile({ cwd: dir, env });

    expect(env.FROM_FILE).toBe("loaded");
    expect(env.KEEP_ME).toBe("already-set");
    expect(env.QUOTED_FILE).toBe("quoted");
  });

  it("lets loadConfig read .env values that are not already in process.env", () => {
    const dir = mkdtempSync(join(tmpdir(), "dealnota-config-"));
    writeFileSync(join(dir, ".env"), "TENANT_DAILY_MSG_LIMIT=42\n");
    const previous = process.env.TENANT_DAILY_MSG_LIMIT;
    delete process.env.TENANT_DAILY_MSG_LIMIT;
    process.chdir(dir);
    try {
      expect(loadConfig().tenantDailyMsgLimit).toBe(42);
    } finally {
      if (previous === undefined) {
        delete process.env.TENANT_DAILY_MSG_LIMIT;
      } else {
        process.env.TENANT_DAILY_MSG_LIMIT = previous;
      }
    }
  });
});
