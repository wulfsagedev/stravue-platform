#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StravueClient } from "./api.js";
import { PAUSED_INSTRUCTIONS } from "./paused.js";
import { registerTools } from "./tools.js";

/**
 * stravue-mcp — the Stravue MCP server, stdio transport.
 *
 * Config is env only:
 *   STRAVUE_API_KEY   required. No new keys are made while the API is off.
 *   STRAVUE_BASE_URL  optional. Defaults to https://stravue.com.
 *
 * stdout belongs to the MCP protocol; every diagnostic goes to stderr.
 */

const apiKey = process.env.STRAVUE_API_KEY;
if (!apiKey) {
  console.error(
    "This server is paused: Stravue's capture tools are switched off for now, " +
      "and new API keys are not being made. If you already have a key, set " +
      "STRAVUE_API_KEY in this server's env config."
  );
  process.exit(1);
}

const client = new StravueClient({
  apiKey,
  baseUrl: process.env.STRAVUE_BASE_URL,
});

const server = new McpServer({ name: "stravue", version: "0.2.2" }, {
  instructions: PAUSED_INSTRUCTIONS,
});
registerTools(server, client);

const transport = new StdioServerTransport();
server.connect(transport).catch((err: unknown) => {
  console.error(
    `stravue-mcp failed to start: ${err instanceof Error ? err.message : err}`
  );
  process.exit(1);
});
