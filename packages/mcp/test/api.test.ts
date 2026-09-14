import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { StravueApiError, StravueClient } from "../src/api.js";

/**
 * Request/response mapping against a mocked fetch: the client must send the
 * bearer header on every call, hit the documented paths, hand back the
 * server's JSON verbatim, and surface the server's OWN error text on every
 * non-2xx — never an invented message.
 */

type Recorded = { url: string; init?: RequestInit };

const realFetch = globalThis.fetch;
let calls: Recorded[];

function mockFetch(responder: (url: string, init?: RequestInit) => Response) {
  calls = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    return responder(url, init);
  }) as typeof fetch;
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const client = () =>
  new StravueClient({ apiKey: "sk_stravue_live_test", baseUrl: "https://api.test/" });

beforeEach(() => {
  calls = [];
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

test("mapSite POSTs the url with the bearer header, base url trailing slash trimmed", async () => {
  mockFetch(() =>
    json(200, { host: "example.com", hadSitemap: true, source: "sitemap", urls: ["https://example.com/"] })
  );
  const map = await client().mapSite("example.com");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.test/api/v1/sitemap");
  assert.equal(calls[0].init?.method, "POST");
  const headers = calls[0].init?.headers as Record<string, string>;
  assert.equal(headers.authorization, "Bearer sk_stravue_live_test");
  assert.deepEqual(JSON.parse(String(calls[0].init?.body)), { url: "example.com" });
  assert.equal(map.host, "example.com");
});

test("mapSite passes blocked/redirectsTo through untouched", async () => {
  mockFetch(() =>
    json(200, { host: "walled.com", hadSitemap: false, source: "render", urls: [], blocked: true, redirectsTo: "https://other.com" })
  );
  const map = await client().mapSite("walled.com");
  assert.equal(map.blocked, true);
  assert.equal(map.redirectsTo, "https://other.com");
});

test("createCapture POSTs the body and returns id/status/share_url", async () => {
  mockFetch(() =>
    json(202, { id: "run-1", status: "running", share_url: "https://api.test/share/tok" })
  );
  const created = await client().createCapture({ site: "stripe.com", ask: "pricing" });
  assert.equal(calls[0].url, "https://api.test/api/v1/captures");
  assert.deepEqual(JSON.parse(String(calls[0].init?.body)), { site: "stripe.com", ask: "pricing" });
  assert.deepEqual(created, { id: "run-1", status: "running", share_url: "https://api.test/share/tok" });
});

test("getCapture GETs the id (encoded) and returns the payload verbatim", async () => {
  const payload = {
    id: "a b",
    status: "complete",
    ask: "pricing",
    created_at: "2026-08-10",
    share_url: "https://api.test/share/tok",
    annotating: false,
    frames: [{ step: 1, url: "https://x.com", title: "X", desktop_url: "d", mobile_url: null, picked_why: null, failure: "challenge" }],
  };
  mockFetch(() => json(200, payload));
  const capture = await client().getCapture("a b");
  assert.equal(calls[0].url, "https://api.test/api/v1/captures/a%20b");
  assert.equal(calls[0].init?.method, undefined); // GET
  assert.deepEqual(capture, payload);
  assert.equal(capture.frames[0].failure, "challenge");
});

test("getDeck returns the raw bytes", async () => {
  const bytes = new Uint8Array([80, 75, 3, 4]);
  mockFetch(() => new Response(bytes, { status: 200 }));
  const buf = await client().getDeck("run-1");
  assert.equal(calls[0].url, "https://api.test/api/v1/captures/run-1/deck");
  assert.deepEqual(new Uint8Array(buf), bytes);
});

test("getMarkdown returns the text body", async () => {
  mockFetch(() => new Response("# Notes", { status: 200 }));
  assert.equal(await client().getMarkdown("run-1"), "# Notes");
  assert.equal(calls[0].url, "https://api.test/api/v1/captures/run-1/markdown");
});

for (const [status, error] of [
  [401, "Invalid or missing API key."],
  [402, "Running captures needs a Stravue plan or a gifted pass."],
  [422, "No pages on that site matched the ask."],
  [429, "Too many requests. Please slow down."],
  [500, "Could not read the site."],
] as const) {
  test(`a ${status} surfaces the server's own error text`, async () => {
    mockFetch(() => json(status, { error }));
    await assert.rejects(
      () => client().getCapture("run-1"),
      (err: unknown) => {
        assert.ok(err instanceof StravueApiError);
        assert.equal(err.status, status);
        assert.equal(err.message, error);
        return true;
      }
    );
  });
}

test("a non-JSON error body is passed through as text", async () => {
  mockFetch(() => new Response("Bad Gateway", { status: 502 }));
  await assert.rejects(
    () => client().mapSite("x.com"),
    (err: unknown) => {
      assert.ok(err instanceof StravueApiError);
      assert.equal(err.status, 502);
      assert.equal(err.message, "Bad Gateway");
      return true;
    }
  );
});

test("an empty error body still names the status honestly", async () => {
  mockFetch(() => new Response(null, { status: 503 }));
  await assert.rejects(
    () => client().mapSite("x.com"),
    (err: unknown) => {
      assert.ok(err instanceof StravueApiError);
      assert.match(err.message, /503/);
      return true;
    }
  );
});

test("createCapture sends the comparison name and passes the free-pages heads-up through", async () => {
  mockFetch(() =>
    json(202, {
      id: "run-1",
      status: "running",
      share_url: "https://api.test/share/abc",
      comparison_id: "api-abcd1234-scheduling",
      free_pages_used: 1,
      free_pages_left: 2,
      note: "This capture uses 1 free page; 2 free pages left on this account.",
    })
  );
  const created = await client().createCapture({
    urls: ["https://calendly.com/pricing"],
    comparison: "scheduling",
  });
  assert.equal(calls[0].url, "https://api.test/api/v1/captures");
  assert.deepEqual(JSON.parse(String(calls[0].init?.body)), {
    urls: ["https://calendly.com/pricing"],
    comparison: "scheduling",
  });
  assert.equal(created.comparison_id, "api-abcd1234-scheduling");
  assert.equal(created.free_pages_left, 2);
  assert.match(created.note ?? "", /free page/);
});

test("getComparison reads the comparison by id, url-encoded", async () => {
  mockFetch(() =>
    json(200, { id: "api-x-y", ask: "pricing", status: "complete", ready: true, competitors: [], comparison_url: "https://api.test/captures/api-x-y" })
  );
  const cmp = await client().getComparison("api-x-y");
  assert.equal(calls[0].url, "https://api.test/api/v1/comparisons/api-x-y");
  assert.equal(cmp.ready, true);
});

test("getComparisonSlide and getComparisonDeck return raw bytes from their own doors", async () => {
  mockFetch((url) => new Response(new Uint8Array(url.endsWith("/slide") ? [0xff, 0xd8] : [0x50, 0x4b, 0x03]), { status: 200 }));
  const slide = await client().getComparisonSlide("api-x-y");
  const deck = await client().getComparisonDeck("api-x-y");
  assert.equal(calls[0].url, "https://api.test/api/v1/comparisons/api-x-y/slide");
  assert.equal(calls[1].url, "https://api.test/api/v1/comparisons/api-x-y/deck");
  assert.equal(slide.byteLength, 2);
  assert.equal(deck.byteLength, 3);
});

test("shareComparison POSTs and returns the public link", async () => {
  mockFetch(() => json(200, { share_url: "https://api.test/share/tok", competitors: 3 }));
  const shared = await client().shareComparison("api-x-y");
  assert.equal(calls[0].url, "https://api.test/api/v1/comparisons/api-x-y/share");
  assert.equal(calls[0].init?.method, "POST");
  assert.equal(shared.competitors, 3);
});

test("a 402 surfaces the server's own paywall words, price and link included", async () => {
  mockFetch(() =>
    json(402, {
      error: "This account's free pages are used. Subscribe at https://stravue.com/billing.",
      upgrade_url: "https://stravue.com/billing",
    })
  );
  await assert.rejects(
    () => client().createCapture({ urls: ["https://x.com"] }),
    (err: unknown) =>
      err instanceof StravueApiError &&
      err.status === 402 &&
      err.message.includes("https://stravue.com/billing")
  );
});
