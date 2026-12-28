import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

export type EnvMap = Record<string, string | undefined>;

function stripOptionalQuotes(value: string): string {
  if (value.length < 2) {
    return value;
  }
  const first = value[0];
  const last = value[value.length - 1];
  if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
    return value.slice(1, -1);
  }
  return value;
}

export function parseEnvFile(contents: string): Record<string, string> {
  const parsed: Record<string, string> = {};

  for (const rawLine of contents.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.length === 0 || line.startsWith("#")) {
      continue;
    }

    const separator = line.indexOf("=");
    if (separator <= 0) {
      continue;
    }

    const key = line.slice(0, separator).trim();
    if (key.length === 0) {
      continue;
    }

    const rawValue = line.slice(separator + 1).trim();
    parsed[key] = stripOptionalQuotes(rawValue);
  }

  return parsed;
}

export function loadEnvFile(input?: {
  cwd?: string;
  filename?: string;
  env?: EnvMap;
}): void {
  const cwd = input?.cwd ?? process.cwd();
  const filename = input?.filename ?? ".env";
  const env = input?.env ?? process.env;
  const filePath = resolve(cwd, filename);

  if (!existsSync(filePath)) {
    return;
  }

  const parsed = parseEnvFile(readFileSync(filePath, "utf8"));
  for (const [key, value] of Object.entries(parsed)) {
    if (env[key] === undefined) {
      env[key] = value;
    }
  }
}
