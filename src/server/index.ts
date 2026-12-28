import { createServer } from "node:http";
import { createPostgresStore } from "../adapters/postgres-store";
import { createApp, createRuntime } from "./app";
import { loadConfig } from "./config";

const config = loadConfig();
const runtime = createRuntime({
  config,
  store:
    config.databaseUrl.length > 0
      ? createPostgresStore(config.databaseUrl)
      : undefined,
});

const server = createServer((req, res) => {
  void createApp(runtime)(req, res);
});

server.listen(config.port, () => {
  process.stdout.write(`DealNota Phase 0 listening on ${config.port}\n`);
});
