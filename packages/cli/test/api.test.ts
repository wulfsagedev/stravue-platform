import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { StravueApiError, StravueClient } from "../src/api.js";

/** Request/response mapping with a mocked fetch — headers, paths, verbatim
 *  payloads, and the server's own error text on failures. */

type Recorded = { url: string; init?: RequestInit };

const realFetch = globalThis.fetch;
let calls: Recorded[] = [];

function mockFetch(responder: (url: string) => Response) {
  calls = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    return responder(url);
  }) as typeof fetch;
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const client = () =>
  new StravueClient({ apiKey: "sk_stravue_live_test", baseUrl: "http://localhost:3000" });

afterEach(() => {
  globalThis.fetch = realFetch;
});

test("createCapture POSTs urls mode with auth + content-type", async () => {
  mockFetch(() => json(202, { id: "r1", status: "running", share_url: "s" }));
  const created = await client().createCapture({ urls: ["https://example.com"] });
  assert.equal(calls[0].url, "http://localhost:3000/api/v1/captures");
  const headers = calls[0].init?.headers as Record<string, string>;
  assert.equal(headers.authorization, "Bearer sk_stravue_live_test");
  assert.equal(headers["content-type"], "application/json");
  assert.deepEqual(JSON.parse(String(calls[0].init?.body)), {
    urls: ["https://example.com"],
  });
  assert.deepEqual(created, { id: "r1", status: "running", share_url: "s" });
});

test("getCapture returns frames with picked_why and failure verbatim", async () => {
  const payload = {
    id: "r1",
    status: "complete",
    ask: null,
    created_at: "now",
    share_url: null,
    annotating: true,
    frames: [
      {
        step: 2,
        url: "https://example.com/x",
        title: "X",
        desktop_url: "http://localhost:3000/api/v1/captures/r1/frame?step=2&device=desktop",
        mobile_url: null,
        picked_why: "the pricing page",
        failure: "sparse",
      },
    ],
  };
  mockFetch(() => json(200, payload));
  const capture = await client().getCapture("r1");
  assert.deepEqual(capture, payload);
});

test("getFrame downloads by absolute URL with the auth header", async () => {
  const bytes = new Uint8Array([255, 216, 255]);
  mockFetch(() => new Response(bytes, { status: 200 }));
  const buf = await client().getFrame(
    "http://localhost:3000/api/v1/captures/r1/frame?step=1&device=mobile"
  );
  assert.equal(
    calls[0].url,
    "http://localhost:3000/api/v1/captures/r1/frame?step=1&device=mobile"
  );
  const headers = calls[0].init?.headers as Record<string, string>;
  assert.equal(headers.authorization, "Bearer sk_stravue_live_test");
  assert.deepEqual(new Uint8Array(buf), bytes);
});

test("getDeck hits the deck path and returns bytes", async () => {
  mockFetch(() => new Response(new Uint8Array([80, 75]), { status: 200 }));
  const buf = await client().getDeck("r 1");
  assert.equal(calls[0].url, "http://localhost:3000/api/v1/captures/r%201/deck");
  assert.equal(buf.byteLength, 2);
});

test("errors carry the server's own text and status", async () => {
  mockFetch(() => json(402, { error: "You've used your plan's site-maps." }));
  await assert.rejects(
    () => client().createCapture({ urls: ["https://example.com"] }),
    (err: unknown) => {
      assert.ok(err instanceof StravueApiError);
      assert.equal(err.status, 402);
      assert.equal(err.message, "You've used your plan's site-maps.");
      return true;
    }
  );
});

test("a 429 surfaces as-is so the caller can slow down", async () => {
  mockFetch(() => json(429, { error: "Too many requests." }));
  await assert.rejects(
    () => client().getCapture("r1"),
    (err: unknown) => {
      assert.ok(err instanceof StravueApiError && err.status === 429);
      return true;
    }
  );
});
