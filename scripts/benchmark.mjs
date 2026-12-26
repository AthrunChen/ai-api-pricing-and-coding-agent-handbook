#!/usr/bin/env node
/**
 * Live reproducible protocol-passthrough & prompt-cache cost benchmark runner.
 * Zero credentials required; probes only public health, public pricing, and
 * unauthenticated wire-protocol auth gates (expecting HTTP 401 without a key).
 */
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import {
  PROTOCOL_PROBE_SPECS,
  computeCacheHitMatrix,
  sanitizeBenchmarkReport,
  sanitizePublicPricing,
} from "./lib.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const PRICING_PATH = path.join(ROOT, "data", "public-pricing.json");
const BENCH_PATH = path.join(ROOT, "data", "live-benchmarks.json");
const PUBLIC_PRICING_URL = "https://api.ainestracloud.com/api/v1/pricing/public";

async function probeOnce(spec) {
  const init = {
    method: spec.method,
    headers: {
      "User-Agent": "ai-api-pricing-handbook-benchmark/2.0",
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(15000),
  };
  if (spec.method === "POST") {
    init.headers["Content-Type"] = "application/json";
    init.body = "{}";
  }
  const t0 = performance.now();
  const resp = await fetch(spec.url, init);
  await resp.arrayBuffer();
  const elapsedMs = Math.round(performance.now() - t0);
  return { status: resp.status, elapsedMs };
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? Math.round((sorted[mid - 1] + sorted[mid]) / 2) : sorted[mid];
}

async function main() {
  const pricingResp = await fetch(PUBLIC_PRICING_URL, {
    headers: { "User-Agent": "ai-api-pricing-handbook-benchmark/2.0" },
    signal: AbortSignal.timeout(15000),
  });
  if (!pricingResp.ok) {
    throw new Error(`Public pricing fetch failed: HTTP ${pricingResp.status}`);
  }
  const pricing = sanitizePublicPricing(await pricingResp.json());

  const probes = [];
  for (const spec of PROTOCOL_PROBE_SPECS) {
    const samples = [];
    let lastStatus = 0;
    for (let i = 0; i < 2; i += 1) {
      const r = await probeOnce(spec);
      lastStatus = r.status;
      samples.push(r.elapsedMs);
    }
    probes.push({
      id: spec.id,
      protocol: spec.protocol,
      method: spec.method,
      endpoint: spec.endpoint,
      expected_status: spec.expected_status,
      observed_status: lastStatus,
      pass: lastStatus === spec.expected_status,
      median_ms: median(samples),
      samples_ms: samples,
      note: spec.note,
    });
  }

  const report = sanitizeBenchmarkReport({
    schema_version: 2,
    measured_at_utc: new Date().toISOString(),
    methodology: {
      protocol_probes:
        "Zero-credential HTTPS probes (2 samples each) verifying TLS edge reachability (HTTP 200) and native multi-protocol auth gates (HTTP 401 without API key) across OpenAI Chat, OpenAI Responses, Anthropic Messages, Google Gemini v1beta, and async Image/Video/Music/3D routes.",
      cache_hit_simulation:
        "Deterministic monthly cost simulation for a 50M total-input + 2M output Coding Agent workload at 0%, 50%, 80%, and 90% prompt-cache hit ratios using live public rates from /api/v1/pricing/public.",
      workload_tokens: { total_input_m: 50, output_m: 2 },
    },
    catalog_updated_at: pricing.catalog_updated_at,
    protocol_probes: probes,
    cache_hit_matrix: computeCacheHitMatrix(pricing),
  });

  fs.mkdirSync(path.dirname(BENCH_PATH), { recursive: true });
  fs.writeFileSync(PRICING_PATH, `${JSON.stringify(pricing, null, 2)}\n`);
  fs.writeFileSync(BENCH_PATH, `${JSON.stringify(report, null, 2)}\n`);

  const passed = report.protocol_probes.filter((p) => p.pass).length;
  console.log(
    JSON.stringify({
      ok: passed === report.protocol_probes.length,
      measured_at_utc: report.measured_at_utc,
      probes_passed: passed,
      probes_total: report.protocol_probes.length,
      cache_models: report.cache_hit_matrix.length,
    })
  );
  if (passed !== report.protocol_probes.length) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
