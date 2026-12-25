import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  computeContentHash,
  estimateCodingWorkloadCny,
  renderMarkdownPricingSection,
  renderSite,
  replaceMarkedSection,
  sanitizePublicPricing,
} from "../scripts/lib.mjs";

const FIXTURE_RAW = {
  code: 0,
  message: "success",
  data: {
    currency: "CNY",
    reference_currency: "USD",
    reference_usd_to_cny_exchange_rate: 7.2,
    price_catalog_updated_at: "2026-12-24T16:06:46Z",
    public_anchor_groups: [{ id: 99, name: "internal-group-should-be-stripped" }],
    models: [
      {
        name: "deepseek-v4-pro",
        provider: "DeepSeek",
        platform: "openai",
        anchor_group: { id: 34, name: "must-not-leak" },
        available_groups: [{ id: 34, name: "must-not-leak" }],
        source_usd_per_million: { input: 1.0, output: 4.0, cache_read: 0.1 },
        official_cny_per_million: { input: 7.2, output: 28.8, cache_read: 0.72 },
        gateway_cny_per_million: { input: 1.5, output: 6.0, cache_read: 0.15 },
        savings_percent: 79.166,
      },
      {
        name: "claude-opus-4-8",
        provider: "Anthropic",
        platform: "anthropic",
        anchor_group: { id: 5, name: "must-not-leak-2" },
        source_usd_per_million: { input: 5.0, output: 25.0, cache_read: 0.5 },
        official_cny_per_million: { input: 36.0, output: 180.0, cache_read: 3.6 },
        gateway_cny_per_million: { input: 2.0, output: 10.0, cache_read: 0.2 },
        savings_percent: 94.444,
      },
    ],
  },
};

test("sanitizePublicPricing strictly allowlists fields and strips group metadata", () => {
  const clean = sanitizePublicPricing(FIXTURE_RAW);
  assert.equal(clean.model_count, 2);
  assert.deepEqual(
    clean.models.map((m) => m.name),
    ["claude-opus-4-8", "deepseek-v4-pro"]
  );
  const serialized = JSON.stringify(clean);
  assert.equal(serialized.includes("must-not-leak"), false);
  assert.equal(serialized.includes("internal-group-should-be-stripped"), false);
  assert.equal(serialized.includes("available_groups"), false);
  assert.equal(serialized.includes("anchor_group"), false);
});

test("computeContentHash is deterministic", () => {
  const a = sanitizePublicPricing(FIXTURE_RAW);
  const b = sanitizePublicPricing(FIXTURE_RAW);
  assert.equal(computeContentHash(a), computeContentHash(b));
  assert.equal(computeContentHash(a).length, 16);
});

test("estimateCodingWorkloadCny computes accurate monthly gateway vs official costs", () => {
  const clean = sanitizePublicPricing(FIXTURE_RAW);
  const opus = clean.models[0];
  const est = estimateCodingWorkloadCny(opus, { inputM: 10, outputM: 2, cacheReadM: 40 });
  assert.equal(est.gateway_cny, 48);
  assert.equal(est.official_cny, 864);
  assert.equal(est.saved_cny, 816);
});

test("renderMarkdownPricingSection and replaceMarkedSection generate EN and ZH tables", () => {
  const clean = sanitizePublicPricing(FIXTURE_RAW);
  const en = renderMarkdownPricingSection(clean, "en");
  const zh = renderMarkdownPricingSection(clean, "zh");
  assert.match(en, /`claude-opus-4-8`/);
  assert.match(en, /94\.4%/);
  assert.match(zh, /公开定价接口/);

  const replaced = replaceMarkedSection(
    "head\n<!-- LIVE_PRICING_START -->\nold\n<!-- LIVE_PRICING_END -->\ntail",
    "<!-- LIVE_PRICING_START -->",
    "<!-- LIVE_PRICING_END -->",
    en
  );
  assert.match(replaced, /`deepseek-v4-pro`/);
  assert.equal(replaced.includes("\nold\n"), false);
});

test("renderSite emits complete GitHub Pages mirror with valid JSON-LD and discovery files", () => {
  const clean = sanitizePublicPricing(FIXTURE_RAW);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "handbook-site-"));
  try {
    renderSite(clean, tmpDir);
    const expectedFiles = [
      "index.html",
      "zh/index.html",
      "pricing/index.html",
      "troubleshooting/index.html",
      "sitemap.xml",
      "robots.txt",
      "llms.txt",
      ".nojekyll",
    ];
    for (const rel of expectedFiles) {
      const full = path.join(tmpDir, rel);
      assert.equal(fs.existsSync(full), true, `Missing generated file: ${rel}`);
    }
    const indexHtml = fs.readFileSync(path.join(tmpDir, "index.html"), "utf8");
    const ldMatch = indexHtml.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    assert.ok(ldMatch, "index.html must include JSON-LD");
    const ld = JSON.parse(ldMatch[1]);
    assert.equal(ld["@type"], "FAQPage");
    assert.equal(indexHtml.includes("must-not-leak"), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
