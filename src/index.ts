#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadConfig, usage } from "./config.js";
import { NotesRepository } from "./notes.js";
import { createNotesServer, SERVER_NAME, SERVER_VERSION } from "./server.js";

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    process.stderr.write(`${usage()}\n`);
    return;
  }
  if (args.includes("--version") || args.includes("-v")) {
    process.stderr.write(`${SERVER_NAME} ${SERVER_VERSION}\n`);
    return;
  }

  const config = await loadConfig(args);
  const repo = new NotesRepository(config);
  const server: McpServer = createNotesServer(repo);
  const transport = new StdioServerTransport();

  let closing = false;
  const close = async () => {
    if (closing) {
      return;
    }
    closing = true;
    try {
      await server.close();
    } finally {
      process.exit(0);
    }
  };

  process.on("SIGINT", () => void close());
  process.on("SIGTERM", () => void close());

  await server.connect(transport);
  process.stderr.write(
    `${SERVER_NAME} ${SERVER_VERSION} ready (notes: ${config.notesDir})\n`,
  );
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`Fatal error: ${message}\n`);
  process.exit(1);
});
