import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  computeCacheHitMatrix,
  computeContentHash,
  estimateCodingWorkloadCny,
  renderMarkdownBenchmarkSection,
  renderMarkdownPricingSection,
  renderSite,
  replaceMarkedSection,
  sanitizeBenchmarkReport,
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

const FIXTURE_BENCHMARKS = {
  schema_version: 2,
  measured_at_utc: "2026-12-26T08:40:00.000Z",
  catalog_updated_at: "2026-12-24T16:06:46Z",
  protocol_probes: [
    {
      id: "gateway_health",
      protocol: "Edge TLS Health",
      method: "GET",
      endpoint: "/health",
      expected_status: 200,
      observed_status: 200,
      pass: true,
      median_ms: 120,
      note: "ok",
    },
    {
      id: "anthropic_messages",
      protocol: "Anthropic Native Messages",
      method: "POST",
      endpoint: "/v1/messages",
      expected_status: 401,
      observed_status: 401,
      pass: true,
      median_ms: 145,
      note: "auth gate verified",
    },
  ],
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

test("computeCacheHitMatrix yields monotonic cost reduction from 0% to 90% cache hit", () => {
  const clean = sanitizePublicPricing(FIXTURE_RAW);
  const matrix = computeCacheHitMatrix(clean, { totalInputM: 50, outputM: 2 });
  assert.equal(matrix.length, 2);
  const opus = matrix[0];
  assert.equal(opus.name, "claude-opus-4-8");
  assert.ok(opus.hit_0.gateway_cny > opus.hit_50.gateway_cny);
  assert.ok(opus.hit_50.gateway_cny > opus.hit_80.gateway_cny);
  assert.ok(opus.hit_80.gateway_cny > opus.hit_90.gateway_cny);
  assert.equal(opus.hit_0.gateway_cny, 120);
  assert.equal(opus.hit_90.gateway_cny, 39);
  assert.equal(opus.cache_90_vs_0_reduction_pct, 67.5);
});

test("renderMarkdownPricingSection and renderMarkdownBenchmarkSection render EN & ZH", () => {
  const clean = sanitizePublicPricing(FIXTURE_RAW);
  const en = renderMarkdownPricingSection(clean, "en");
  const zh = renderMarkdownPricingSection(clean, "zh");
  assert.match(en, /`claude-opus-4-8`/);
  assert.match(en, /Anthropic \/v1\/messages/);
  assert.equal(en.includes("Anthropic / OpenAI"), false);
  assert.match(en, /94\.4%/);
  assert.match(zh, /公开定价接口/);

  const bench = sanitizeBenchmarkReport({
    ...FIXTURE_BENCHMARKS,
    cache_hit_matrix: computeCacheHitMatrix(clean),
  });
  const benchEn = renderMarkdownBenchmarkSection(bench, "en");
  const benchZh = renderMarkdownBenchmarkSection(bench, "zh");
  assert.match(benchEn, /2\/2 PASS/);
  assert.match(benchEn, /`POST \/v1\/messages`/);
  assert.match(benchZh, /Prompt Cache 命中率成本曲线/);

  const replaced = replaceMarkedSection(
    "head\n<!-- LIVE_PRICING_START -->\nold\n<!-- LIVE_PRICING_END -->\ntail",
    "<!-- LIVE_PRICING_START -->",
    "<!-- LIVE_PRICING_END -->",
    en
  );
  assert.match(replaced, /`deepseek-v4-pro`/);
  assert.equal(replaced.includes("\nold\n"), false);
});

test("renderSite emits complete GitHub Pages benchmark mirror with Dataset JSON-LD and discovery files", () => {
  const clean = sanitizePublicPricing(FIXTURE_RAW);
  const bench = sanitizeBenchmarkReport({
    ...FIXTURE_BENCHMARKS,
    cache_hit_matrix: computeCacheHitMatrix(clean),
  });
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "handbook-site-"));
  try {
    renderSite(clean, tmpDir, bench);
    const expectedFiles = [
      "index.html",
      "zh/index.html",
      "benchmarks/index.html",
      "pricing/index.html",
      "troubleshooting/index.html",
      "data/public-pricing.json",
      "data/live-benchmarks.json",
      "sitemap.xml",
      "robots.txt",
      "llms.txt",
      ".nojekyll",
    ];
    for (const rel of expectedFiles) {
      const full = path.join(tmpDir, rel);
      assert.equal(fs.existsSync(full), true, `Missing generated file: ${rel}`);
    }
    const benchHtml = fs.readFileSync(path.join(tmpDir, "benchmarks/index.html"), "utf8");
    const ldMatch = benchHtml.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    assert.ok(ldMatch, "benchmarks/index.html must include Dataset JSON-LD");
    const ld = JSON.parse(ldMatch[1]);
    assert.equal(ld["@type"], "Dataset");
    assert.equal(benchHtml.includes("must-not-leak"), false);
    const sitemap = fs.readFileSync(path.join(tmpDir, "sitemap.xml"), "utf8");
    assert.match(sitemap, /\/benchmarks\//);
    const llms = fs.readFileSync(path.join(tmpDir, "llms.txt"), "utf8");
    assert.match(llms, /live-benchmarks\.json/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
