import { test } from "node:test";
import assert from "node:assert/strict";
import { frameLine, printable } from "../src/util.js";

/** Terminal escapes in page-derived text (security audit, November 2026). */

const frame = (over: Record<string, unknown>) =>
  ({ step: 1, url: "https://x.example/", title: "Pricing", picked_why: null, failure: null, ...over }) as never;

test("printable removes C0, DEL and C1, and keeps real text", () => {
  assert.equal(printable("a\u001b[2Jb\u0007c\u007fd\u009be"), "a [2Jb c d e");
  assert.equal(printable("Prix \u2014 caf\u00e9"), "Prix \u2014 caf\u00e9");
});

test("frameLine carries no escape from the model's words", () => {
  const line = frameLine(frame({ picked_why: "because\u001b]0;owned\u0007 of price" }));
  assert.ok(!line.includes("\u001b"));
  assert.ok(!line.includes("\u0007"));
  assert.ok(line.includes("because"));
  assert.ok(line.includes("of price"));
});

test("frameLine carries no escape from a page title", () => {
  const line = frameLine(frame({ title: "\u001b[31mPricing\u001b[0m\nforged line" }));
  assert.ok(!/[\u0000-\u001f]/.test(line));
});
