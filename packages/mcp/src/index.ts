#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StravueClient } from "./api.js";
import { registerTools } from "./tools.js";

/**
 * stravue-mcp — the Stravue MCP server, stdio transport.
 *
 * Config is env only:
 *   STRAVUE_API_KEY   required. Create one on the stravue.com account page.
 *   STRAVUE_BASE_URL  optional. Defaults to https://stravue.com.
 *
 * stdout belongs to the MCP protocol; every diagnostic goes to stderr.
 */

const apiKey = process.env.STRAVUE_API_KEY;
if (!apiKey) {
  console.error(
    "STRAVUE_API_KEY is not set. Create an API key on your Stravue account " +
      "page (https://stravue.com/account) and set STRAVUE_API_KEY in this " +
      "server's env config."
  );
  process.exit(1);
}

const client = new StravueClient({
  apiKey,
  baseUrl: process.env.STRAVUE_BASE_URL,
});

const server = new McpServer({ name: "stravue", version: "0.2.1" });
registerTools(server, client);

const transport = new StdioServerTransport();
server.connect(transport).catch((err: unknown) => {
  console.error(
    `stravue-mcp failed to start: ${err instanceof Error ? err.message : err}`
  );
  process.exit(1);
});
