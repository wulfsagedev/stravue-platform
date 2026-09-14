#!/usr/bin/env node
// Publish the MCPB bundle to Smithery with the server's real tool list.
//
//   node scripts/smithery-publish.mjs stravue-0.2.0.mcpb stravue/mcp
//
// Why not `smithery mcp publish` (found 2026-09-14): the CLI copies the
// manifest's `tools` straight into Smithery's server card, and the MCPB
// manifest schema only allows {name, description} per tool, while Smithery
// requires each tool's `inputSchema`. So a spec-valid bundle fails with one
// "expected object, received undefined" per tool, and adding the schemas to
// the manifest makes the bundle invalid for Claude Desktop. This sends the
// same bundle and the same payload shape the CLI builds, but takes the tools
// from a live `tools/list` of the server inside the bundle, so the card is
// exactly what a client sees.
//
// Auth: SMITHERY_API_KEY, or the key `smithery auth login` stored. The key is
// never printed.
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";

const [bundleArg, qualifiedName] = process.argv.slice(2);
if (!bundleArg || !qualifiedName) {
  console.error("Usage: node scripts/smithery-publish.mjs <bundle.mcpb> <namespace/name>");
  process.exit(1);
}
const bundlePath = resolve(bundleArg);

function smitheryKey() {
  if (process.env.SMITHERY_API_KEY) return process.env.SMITHERY_API_KEY;
  const dir =
    process.env.SMITHERY_CONFIG_PATH ??
    (process.platform === "darwin"
      ? join(homedir(), "Library", "Application Support", "smithery")
      : join(homedir(), ".config", "smithery"));
  const key = JSON.parse(readFileSync(join(dir, "settings.json"), "utf8")).apiKey;
  if (!key) throw new Error("No Smithery key: run `smithery auth login` first.");
  return key;
}

// The CLI's conversion of MCPB user_config to a JSON Schema (flat keys only,
// which is all this manifest uses).
function configSchemaFrom(userConfig = {}) {
  const schema = { type: "object", properties: {}, required: [] };
  for (const [key, field] of Object.entries(userConfig)) {
    const type = field.type === "directory" || field.type === "file" ? "string" : field.type;
    schema.properties[key] = {
      type,
      ...(field.title ? { title: field.title } : {}),
      ...(field.description ? { description: field.description } : {}),
      ...(field.default !== undefined ? { default: field.default } : {}),
    };
    if (field.required) schema.required.push(key);
  }
  return schema;
}

function listTools(serverJs) {
  return new Promise((done, fail) => {
    const child = spawn(process.execPath, [serverJs], {
      env: { ...process.env, STRAVUE_API_KEY: "sk_stravue_live_tool_listing_only" },
      stdio: ["pipe", "pipe", "inherit"],
    });
    const timer = setTimeout(() => {
      child.kill();
      fail(new Error("The server did not answer tools/list within 20 seconds."));
    }, 20_000);
    let buffer = "";
    child.stdout.on("data", (chunk) => {
      buffer += chunk;
      for (const line of buffer.split("\n")) {
        try {
          const msg = JSON.parse(line);
          if (msg.id === 2) {
            clearTimeout(timer);
            child.kill();
            done(msg.result.tools);
          }
        } catch {
          // partial line
        }
      }
    });
    const send = (msg) => child.stdin.write(JSON.stringify(msg) + "\n");
    send({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "smithery-publish", version: "1" } },
    });
    send({ jsonrpc: "2.0", method: "notifications/initialized" });
    send({ jsonrpc: "2.0", id: 2, method: "tools/list" });
  });
}

const unpacked = mkdtempSync(join(tmpdir(), "stravue-mcpb-"));
try {
  execFileSync("unzip", ["-q", bundlePath, "-d", unpacked]);
  const manifest = JSON.parse(readFileSync(join(unpacked, "manifest.json"), "utf8"));
  const tools = await listTools(join(unpacked, manifest.server.entry_point));

  const declared = manifest.tools.map((t) => t.name).sort().join(",");
  const served = tools.map((t) => t.name).sort().join(",");
  if (declared !== served) {
    throw new Error(`manifest tools (${declared}) differ from the server's (${served})`);
  }

  const payload = {
    type: "stdio",
    runtime: "node",
    serverCard: { serverInfo: { name: manifest.name, version: manifest.version }, tools },
    configSchema: configSchemaFrom(manifest.user_config),
  };

  const key = smitheryKey();
  const server = `https://api.smithery.ai/servers/${encodeURIComponent(qualifiedName)}`;
  const auth = { Authorization: `Bearer ${key}` };

  const release = () => {
    const form = new FormData();
    form.set("payload", JSON.stringify(payload));
    form.set("bundle", new Blob([readFileSync(bundlePath)]), basename(bundlePath));
    return fetch(`${server}/releases`, { method: "PUT", headers: auth, body: form });
  };

  console.log(`Publishing ${qualifiedName} ${manifest.version} (stdio, ${tools.length} tools) to Smithery...`);
  let res = await release();
  if (res.status === 404) {
    // First publish: the CLI creates the server entry, then retries.
    const created = await fetch(server, {
      method: "PUT",
      headers: { ...auth, "Content-Type": "application/json" },
      body: "{}",
    });
    console.log(`Created server entry: HTTP ${created.status}`);
    if (!created.ok) {
      console.log((await created.text()).slice(0, 1000));
      process.exit(1);
    }
    res = await release();
  }
  console.log(`Release: HTTP ${res.status}`);
  console.log((await res.text()).slice(0, 2000));
  if (!res.ok) process.exit(1);

  // The listing's own fields. Without these the page shows only the qualified
  // name. The icon is the live logo on stravue.com, the same file as the
  // bundle's icon.png.
  const meta = await fetch(server, {
    method: "PATCH",
    headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify({
      displayName: manifest.display_name ?? manifest.name,
      description: manifest.description,
      homepage: manifest.homepage ?? null,
      repositoryUrl: manifest.repository?.url ?? null,
      license: manifest.license ?? null,
      iconUrl: "https://stravue.com/brand/coin/app-icon-512.png",
    }),
  });
  console.log(`Listing details: HTTP ${meta.status}`);
  if (!meta.ok) console.log((await meta.text()).slice(0, 1000));
  console.log(`Releases: https://smithery.ai/servers/${qualifiedName}/releases`);
} finally {
  rmSync(unpacked, { recursive: true, force: true });
}
