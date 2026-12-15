import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StravueClient } from "../src/api.js";
import { PAUSED, PAUSED_INSTRUCTIONS } from "../src/paused.js";
import { registerTools } from "../src/tools.js";

/**
 * While the capture API is off, every place that lists this server says it is
 * paused and sells nothing (15 Dec 2026). npm, the MCP registry, Smithery and
 * the public repository all build their pages from these files.
 */

const read = (path: string) => readFileSync(path, "utf8");
const SELLS = /[£$]\d|\bfree\b|stravue\.com\/pricing|60-second|\bPro\b|account page/i;

test("every tool says it is paused before it says what it does", () => {
  const seen: [string, string][] = [];
  const server = {
    registerTool: (name: string, config: { description: string }) => {
      seen.push([name, config.description]);
    },
  } as unknown as McpServer;
  registerTools(server, new StravueClient({ apiKey: "sk_stravue_live_test" }));
  assert.equal(seen.length, 9);
  for (const [name, description] of seen) {
    assert.ok(description.startsWith(PAUSED), name);
    assert.doesNotMatch(description, SELLS, name);
  }
});

test("the listing files say paused first, sell nothing and agree on the version", () => {
  const pkg = JSON.parse(read("package.json"));
  const server = JSON.parse(read("server.json"));
  const manifest = JSON.parse(read("mcpb/manifest.json"));
  for (const d of [pkg.description, server.description, manifest.description]) {
    assert.match(d, /^Paused for now/);
  }
  // the MCP registry refuses a longer one
  assert.ok(server.description.length <= 100);
  for (const t of manifest.tools) assert.match(t.description, /^Paused\. /);
  for (const f of ["README.md", "package.json", "server.json", "mcpb/manifest.json", "../cli/README.md", "../cli/package.json"]) {
    assert.doesNotMatch(read(f), SELLS, f);
  }
  assert.match(read("README.md"), /^# @stravue\/mcp\n\n\*\*Paused for now\.\*\*/);
  assert.match(read("../cli/README.md"), /^# stravue\n\n\*\*Paused for now\.\*\*/);
  assert.doesNotMatch(PAUSED_INSTRUCTIONS, SELLS);
  for (const v of [server.version, server.packages[0].version, manifest.version]) {
    assert.equal(v, pkg.version);
  }
});
