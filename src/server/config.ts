import { loadEnvFile } from "./load-env";

export type AppConfig = {
  port: number;
  publicBaseUrl: string;
  signedLinkSecret: string;
  signedLinkTtlMs: number;
  debounceMs: number;
  whatsappVerifyToken: string;
  whatsappAppSecret: string;
  whatsappToken: string;
  whatsappPhoneNumberId: string;
  paymentWebhookSecret: string;
  adminWaNumbers: string[];
  llmApiKey: string;
  llmBaseUrl: string;
  databaseUrl: string;
  defaultTenantId: string;
  defaultTenantPhone: string;
  tenantDailyMsgLimit: number;
};

function read(name: string, fallback = ""): string {
  return process.env[name] ?? fallback;
}

export function loadConfig(): AppConfig {
  loadEnvFile();
  const dailyLimit = Number(read("TENANT_DAILY_MSG_LIMIT", "100"));
  return {
    port: Number(read("PORT", "3000")),
    publicBaseUrl: read("PUBLIC_BASE_URL", "http://127.0.0.1:3000"),
    signedLinkSecret: read("SIGNED_LINK_SECRET", "phase0-dev-secret"),
    signedLinkTtlMs: Number(read("SIGNED_LINK_TTL_MS", String(30 * 60 * 1000))),
    debounceMs: Number(read("DEBOUNCE_MS", "10000")),
    whatsappVerifyToken: read("WHATSAPP_VERIFY_TOKEN", "phase0-verify"),
    whatsappAppSecret: read("WHATSAPP_APP_SECRET", "phase0-app-secret"),
    whatsappToken: read("WHATSAPP_TOKEN"),
    whatsappPhoneNumberId: read("WHATSAPP_PHONE_NUMBER_ID"),
    paymentWebhookSecret: read("PAYMENT_WEBHOOK_SECRET", "phase0-qris-secret"),
    adminWaNumbers: read("ADMIN_WA_NUMBERS")
      .split(",")
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0),
    llmApiKey: read("LLM_API_KEY"),
    llmBaseUrl: read("LLM_BASE_URL", "https://api.openai.com/v1"),
    databaseUrl: read("DATABASE_URL"),
    defaultTenantId: read("DEFAULT_TENANT_ID", "tenant-pilot"),
    defaultTenantPhone: read("DEFAULT_TENANT_PHONE", "628111000000"),
    tenantDailyMsgLimit:
      Number.isInteger(dailyLimit) && dailyLimit > 0 ? dailyLimit : 100,
  };
}
