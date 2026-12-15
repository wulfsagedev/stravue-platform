#!/usr/bin/env node
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  StravueApiError,
  StravueClient,
  type Capture,
  type Frame,
} from "./api.js";
import { captureBody, parseArgs } from "./args.js";
import { frameFileName, frameLine, printable } from "./util.js";

/**
 * stravue — the Stravue CLI. Three commands over the public API v1:
 *
 *   stravue capture <site-or-urls...> --ask "..."   start, poll, download
 *   stravue status <id>                             one status snapshot
 *   stravue deck <id> -o file.pptx                  download the .pptx
 *
 * Config: STRAVUE_API_KEY (or --api-key), STRAVUE_BASE_URL (or --base-url,
 * default https://stravue.com).
 */

const POLL_MS = 5_000;
const MAX_WAIT_MS = 30 * 60_000;
/** The ask cap shared with the MCP tools, so one ask works everywhere. */
const ASK_MAX = 200;

const HELP = `stravue: paused for now. The capture commands below are switched off at
stravue.com, so each one returns an error. Stravue watches competitors' web
pages and emails you the before and after when one changes: set that up at
https://stravue.com.

Usage:
  stravue capture <site-or-urls...> [options]   start a capture, wait, download the frames
  stravue status <id>                           show a capture's status and frames
  stravue deck <id> [-o file.pptx]              download the presentation-ready deck
  stravue help

Capture modes:
  stravue capture stripe.com --ask "pricing and plans"
      one site + an ask: Stravue maps the site and picks the pages
  stravue capture https://a.com/pricing https://b.com/pricing
      exact page URLs (1-30), captured as given

Options:
  --ask <text>        what you are after, plain words (max ${ASK_MAX} chars)
  --project <id>      file the capture under a Stravue project
  --device <d>        desktop (default) or mobile
  --region <r>        uk | us | eu | asia | aus
  -o, --out <path>    capture: output directory (default ./stravue-<id>)
                      deck: output file (default stravue-deck-<id>.pptx)
  --no-download       capture: skip downloading the frame JPEGs
  --api-key <key>     defaults to $STRAVUE_API_KEY
  --base-url <url>    defaults to $STRAVUE_BASE_URL or https://stravue.com

No new API keys are being made while the capture commands are paused.`;

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function makeClient(flags: Record<string, string | boolean>): StravueClient {
  const apiKey =
    (typeof flags["api-key"] === "string" && flags["api-key"]) ||
    process.env.STRAVUE_API_KEY;
  if (!apiKey) {
    fail(
      "The capture commands are paused: they are switched off at stravue.com for " +
        "now, and no new API keys are being made. If you already have a key, set " +
        "STRAVUE_API_KEY or pass --api-key."
    );
  }
  const baseUrl =
    (typeof flags["base-url"] === "string" && flags["base-url"]) ||
    process.env.STRAVUE_BASE_URL;
  return new StravueClient({ apiKey, baseUrl });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function printFrames(capture: Capture): void {
  if (!capture.frames.length) {
    console.log("No frames. A page that produced nothing is absent, not faked.");
    return;
  }
  console.log(`${capture.frames.length} frame(s):`);
  for (const frame of capture.frames) console.log(frameLine(frame));
}

async function downloadFrames(
  client: StravueClient,
  capture: Capture,
  outDir: string
): Promise<void> {
  await mkdir(outDir, { recursive: true });
  let saved = 0;
  for (const frame of capture.frames) {
    const targets: Array<["desktop" | "mobile", string | null]> = [
      ["desktop", frame.desktop_url],
      ["mobile", frame.mobile_url],
    ];
    for (const [device, url] of targets) {
      if (!url) continue;
      const file = join(outDir, frameFileName(frame, device));
      try {
        const bytes = await client.getFrame(url);
        await writeFile(file, Buffer.from(bytes));
        console.log(`saved ${file}`);
        saved++;
      } catch (err) {
        const why =
          err instanceof StravueApiError
            ? `${err.status}: ${err.message}`
            : String(err instanceof Error ? err.message : err);
        console.error(`could not download step ${frame.step} ${device} (${why})`);
      }
    }
  }
  console.log(`${saved} file(s) in ${resolve(outDir)}`);
}

async function cmdCapture(
  positionals: string[],
  flags: Record<string, string | boolean>
): Promise<void> {
  if (!positionals.length) {
    fail("capture needs a site or page URLs. See: stravue help");
  }
  const ask = typeof flags.ask === "string" ? flags.ask.trim() : undefined;
  if (ask && ask.length > ASK_MAX) {
    fail(`The ask is ${ask.length} characters; the limit is ${ASK_MAX}.`);
  }
  if (positionals.length > 1 && !looksLikeUrls(positionals)) {
    fail(
      "Several arguments must all be page URLs. For a site + ask, pass one " +
        'site: stravue capture stripe.com --ask "pricing"'
    );
  }
  const client = makeClient(flags);
  const device: "desktop" | "mobile" | undefined =
    flags.device === "mobile" || flags.device === "desktop"
      ? flags.device
      : undefined;
  const body = {
    ...captureBody(positionals, ask),
    ...(typeof flags.project === "string" ? { project: flags.project } : {}),
    ...(device ? { device } : {}),
    ...(typeof flags.region === "string"
      ? { region: flags.region as "uk" | "us" | "eu" | "asia" | "aus" }
      : {}),
  };

  const created = await client.createCapture(body);
  console.log(`capture ${created.id} started`);
  console.log(`share link: ${created.share_url}`);

  const startedAt = Date.now();
  let capture = await client.getCapture(created.id);
  while (capture.status === "running") {
    if (Date.now() - startedAt > MAX_WAIT_MS) {
      console.error(
        `Still running after ${Math.round(MAX_WAIT_MS / 60000)} minutes. ` +
          `Check later with: stravue status ${created.id}`
      );
      process.exit(1);
    }
    const secs = Math.round((Date.now() - startedAt) / 1000);
    console.log(
      `still running (${secs}s), ${capture.frames.length} frame(s) so far`
    );
    await sleep(POLL_MS);
    capture = await client.getCapture(created.id);
  }

  console.log(`status: ${capture.status}`);
  printFrames(capture);
  if (capture.status !== "complete") {
    console.error("The capture did not complete; nothing was downloaded.");
    if (capture.share_url) console.log(`share link: ${capture.share_url}`);
    process.exit(1);
  }
  if (capture.annotating) {
    console.log(
      "Notes are still being drafted in the background; the frames are final."
    );
  }

  if (!flags["no-download"]) {
    const outDir =
      typeof flags.out === "string" ? flags.out : `stravue-${capture.id}`;
    await downloadFrames(client, capture, outDir);
  }
  if (capture.share_url) console.log(`share link: ${capture.share_url}`);
}

function looksLikeUrls(candidates: string[]): boolean {
  return candidates.every((c) => {
    try {
      new URL(c.includes("://") ? c : `https://${c}`);
      return true;
    } catch {
      return false;
    }
  });
}

async function cmdStatus(
  positionals: string[],
  flags: Record<string, string | boolean>
): Promise<void> {
  const id = positionals[0];
  if (!id) fail("status needs a capture id.");
  const client = makeClient(flags);
  const capture = await client.getCapture(id);
  console.log(`id:      ${capture.id}`);
  console.log(`status:  ${capture.status}`);
  if (capture.ask) console.log(`ask:     ${printable(capture.ask)}`);
  console.log(`created: ${capture.created_at}`);
  if (capture.annotating) {
    console.log("notes:   still being drafted (annotating)");
  }
  printFrames(capture);
  if (capture.share_url) console.log(`share link: ${capture.share_url}`);
}

async function cmdDeck(
  positionals: string[],
  flags: Record<string, string | boolean>
): Promise<void> {
  const id = positionals[0];
  if (!id) fail("deck needs a capture id.");
  const client = makeClient(flags);
  const bytes = await client.getDeck(id);
  const file =
    typeof flags.out === "string"
      ? flags.out
      : `stravue-deck-${id.replace(/[^\w.-]/g, "_")}.pptx`;
  await writeFile(file, Buffer.from(bytes));
  console.log(`deck saved to ${resolve(file)} (${bytes.byteLength} bytes)`);
  try {
    const capture = await client.getCapture(id);
    if (capture.share_url) console.log(`share link: ${capture.share_url}`);
  } catch {
    /* the deck downloaded; a failed share lookup must not fail the command */
  }
}

async function main(): Promise<void> {
  const [command, ...rest] = process.argv.slice(2);
  if (!command || command === "help" || command === "--help") {
    console.log(HELP);
    return;
  }
  let parsed;
  try {
    parsed = parseArgs(rest);
  } catch (err) {
    fail(err instanceof Error ? err.message : String(err));
  }
  const { positionals, flags } = parsed;
  try {
    if (command === "capture") await cmdCapture(positionals, flags);
    else if (command === "status") await cmdStatus(positionals, flags);
    else if (command === "deck") await cmdDeck(positionals, flags);
    else fail(`Unknown command "${command}". See: stravue help`);
  } catch (err) {
    if (err instanceof StravueApiError) {
      fail(`Stravue API ${err.status}: ${err.message}`);
    }
    fail(err instanceof Error ? err.message : String(err));
  }
}

void main();
