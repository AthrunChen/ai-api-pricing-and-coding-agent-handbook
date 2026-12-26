#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  computeCacheHitMatrix,
  computeContentHash,
  renderMarkdownBenchmarkSection,
  renderMarkdownPricingSection,
  renderSite,
  replaceMarkedSection,
  sanitizeBenchmarkReport,
  sanitizePublicPricing,
} from "./lib.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DATA_PATH = path.join(ROOT, "data", "public-pricing.json");
const BENCH_PATH = path.join(ROOT, "data", "live-benchmarks.json");
const README_PATH = path.join(ROOT, "README.md");
const ZH_PATH = path.join(ROOT, "docs", "zh-handbook.md");
const DIST_DIR = path.join(ROOT, "dist");
const PUBLIC_URL = "https://api.ainestracloud.com/api/v1/pricing/public";

function parseArgs(argv) {
  const args = { fromFile: null, benchmarksFile: BENCH_PATH, outDir: DIST_DIR };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--from-file" && argv[i + 1]) {
      args.fromFile = path.resolve(ROOT, argv[++i]);
    } else if (argv[i] === "--benchmarks-file" && argv[i + 1]) {
      args.benchmarksFile = path.resolve(ROOT, argv[++i]);
    } else if (argv[i] === "--out-dir" && argv[i + 1]) {
      args.outDir = path.resolve(ROOT, argv[++i]);
    }
  }
  return args;
}

async function loadRawPricing(fromFile) {
  if (fromFile) {
    return JSON.parse(fs.readFileSync(fromFile, "utf8"));
  }
  const resp = await fetch(PUBLIC_URL, {
    headers: { "User-Agent": "ai-api-pricing-handbook-refresh/2.0" },
    signal: AbortSignal.timeout(15000),
  });
  if (!resp.ok) {
    throw new Error(`Public pricing fetch failed: HTTP ${resp.status}`);
  }
  return resp.json();
}

function loadBenchmarkReport(benchmarksFile, sanitizedPricing) {
  if (benchmarksFile && fs.existsSync(benchmarksFile)) {
    const raw = JSON.parse(fs.readFileSync(benchmarksFile, "utf8"));
    return sanitizeBenchmarkReport({
      ...raw,
      catalog_updated_at: sanitizedPricing.catalog_updated_at,
      cache_hit_matrix: computeCacheHitMatrix(sanitizedPricing),
    });
  }
  return sanitizeBenchmarkReport({
    schema_version: 2,
    measured_at_utc: sanitizedPricing.catalog_updated_at,
    catalog_updated_at: sanitizedPricing.catalog_updated_at,
    protocol_probes: [],
    cache_hit_matrix: computeCacheHitMatrix(sanitizedPricing),
  });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const prevHash = fs.existsSync(DATA_PATH)
    ? computeContentHash(JSON.parse(fs.readFileSync(DATA_PATH, "utf8")))
    : null;

  const raw = await loadRawPricing(args.fromFile);
  const sanitized = sanitizePublicPricing(raw);
  const nextHash = computeContentHash(sanitized);
  const benchmarks = loadBenchmarkReport(args.benchmarksFile, sanitized);

  fs.mkdirSync(path.dirname(DATA_PATH), { recursive: true });
  fs.writeFileSync(DATA_PATH, `${JSON.stringify(sanitized, null, 2)}\n`);
  if (benchmarks.protocol_probes.length > 0) {
    fs.writeFileSync(BENCH_PATH, `${JSON.stringify(benchmarks, null, 2)}\n`);
  }

  if (fs.existsSync(README_PATH)) {
    let readme = fs.readFileSync(README_PATH, "utf8");
    readme = replaceMarkedSection(
      readme,
      "<!-- LIVE_PRICING_START -->",
      "<!-- LIVE_PRICING_END -->",
      renderMarkdownPricingSection(sanitized, "en")
    );
    if (readme.includes("<!-- LIVE_BENCHMARKS_START -->")) {
      readme = replaceMarkedSection(
        readme,
        "<!-- LIVE_BENCHMARKS_START -->",
        "<!-- LIVE_BENCHMARKS_END -->",
        renderMarkdownBenchmarkSection(benchmarks, "en")
      );
    }
    fs.writeFileSync(README_PATH, readme);
  }

  if (fs.existsSync(ZH_PATH)) {
    let zh = fs.readFileSync(ZH_PATH, "utf8");
    zh = replaceMarkedSection(
      zh,
      "<!-- LIVE_PRICING_START -->",
      "<!-- LIVE_PRICING_END -->",
      renderMarkdownPricingSection(sanitized, "zh")
    );
    if (zh.includes("<!-- LIVE_BENCHMARKS_START -->")) {
      zh = replaceMarkedSection(
        zh,
        "<!-- LIVE_BENCHMARKS_START -->",
        "<!-- LIVE_BENCHMARKS_END -->",
        renderMarkdownBenchmarkSection(benchmarks, "zh")
      );
    }
    fs.writeFileSync(ZH_PATH, zh);
  }

  renderSite(sanitized, args.outDir, benchmarks);

  console.log(
    JSON.stringify({
      ok: true,
      changed: prevHash !== nextHash,
      model_count: sanitized.model_count,
      benchmark_probes: benchmarks.protocol_probes.length,
      catalog_updated_at: sanitized.catalog_updated_at,
      content_hash: nextHash,
      dist_dir: args.outDir,
    })
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
