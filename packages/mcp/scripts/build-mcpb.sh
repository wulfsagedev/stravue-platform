#!/usr/bin/env bash
# Build stravue-<version>.mcpb: the same server as the npm package, as an MCP
# Bundle (https://github.com/modelcontextprotocol/mcpb).
#
# Why a bundle as well as npm (2026-09-14): Smithery lists a local server only
# as an .mcpb file, never as an npm name, and the same file installs in Claude
# Desktop with a double-click and a form for the API key (manifest user_config),
# no config file to edit.
#
# The bundle carries its own production node_modules, installed from the same
# package-lock.json the npm package resolves, so both doors run the same code.
set -euo pipefail

cd "$(dirname "$0")/.."
MCPB="@anthropic-ai/mcpb@2.1.2"

pkg_version=$(node -p 'require("./package.json").version')
manifest_version=$(node -p 'require("./mcpb/manifest.json").version')
server_version=$(sed -nE 's/.*new McpServer\(\{ name: "stravue", version: "([^"]+)".*/\1/p' src/index.ts)
if [ "$pkg_version" != "$manifest_version" ] || [ "$pkg_version" != "$server_version" ]; then
  echo "Version mismatch: package.json $pkg_version, mcpb/manifest.json $manifest_version, src/index.ts $server_version" >&2
  exit 1
fi

npm run build >/dev/null

stage=$(mktemp -d)/stravue
mkdir -p "$stage/server"
cp dist/*.js "$stage/server/"
cp package.json package-lock.json LICENSE README.md "$stage/"
cp mcpb/manifest.json mcpb/icon.png "$stage/"
(cd "$stage" && npm ci --omit=dev --ignore-scripts --no-audit --no-fund >/dev/null)

npx -y "$MCPB" validate "$stage/manifest.json"
out="$PWD/stravue-$pkg_version.mcpb"
rm -f "$out"
npx -y "$MCPB" pack "$stage" "$out"
echo "Built $out"
