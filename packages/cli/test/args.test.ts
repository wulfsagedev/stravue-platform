import { test } from "node:test";
import assert from "node:assert/strict";
import { captureBody, parseArgs } from "../src/args.js";
import { frameFileName, frameLine, slugify } from "../src/util.js";

test("parseArgs: values, =values, aliases and switches", () => {
  const { positionals, flags } = parseArgs([
    "stripe.com",
    "--ask",
    "pricing and plans",
    "--device=mobile",
    "-o",
    "./out",
    "--no-download",
  ]);
  assert.deepEqual(positionals, ["stripe.com"]);
  assert.equal(flags.ask, "pricing and plans");
  assert.equal(flags.device, "mobile");
  assert.equal(flags.out, "./out");
  assert.equal(flags["no-download"], true);
});

test("parseArgs: a value flag with no value is an error", () => {
  assert.throws(() => parseArgs(["--ask"]), /--ask needs a value/);
});

test("captureBody: one bare site + ask → site mode", () => {
  assert.deepEqual(captureBody(["stripe.com"], "pricing"), {
    site: "stripe.com",
    ask: "pricing",
  });
});

test("captureBody: one URL with a path + ask → exact urls mode", () => {
  assert.deepEqual(captureBody(["https://stripe.com/pricing"], "pricing"), {
    urls: ["https://stripe.com/pricing"],
    ask: "pricing",
  });
});

test("captureBody: several positionals are always exact urls", () => {
  assert.deepEqual(captureBody(["https://a.com", "https://b.com"], undefined), {
    urls: ["https://a.com", "https://b.com"],
  });
});

test("slugify bounds and cleans", () => {
  assert.equal(slugify("Pricing & Plans — 2026!"), "pricing-plans-2026");
  assert.equal(slugify(""), "page");
  assert.equal(slugify("a".repeat(100)).length <= 40, true);
});

test("frameFileName uses step, title slug and device", () => {
  assert.equal(
    frameFileName({ step: 3, title: "Pricing & Plans", url: "https://x.com/p" }, "desktop"),
    "step-03-pricing-plans-desktop.jpg"
  );
  // no title → the URL path names the file
  assert.equal(
    frameFileName({ step: 1, title: null, url: "https://x.com/pricing" }, "mobile"),
    "step-01-pricing-mobile.jpg"
  );
});

test("frameLine reports failures honestly", () => {
  const line = frameLine({
    step: 2,
    url: "https://x.com/p",
    title: "P",
    desktop_url: "d",
    mobile_url: null,
    picked_why: "the plans page",
    failure: "challenge",
  });
  assert.match(line, /the plans page/);
  assert.match(line, /challenge: the site demanded a human check/);
});
