import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const SITE_URL =
  "https://athrunchen.github.io/ai-api-pricing-and-coding-agent-handbook";
export const REPO_URL =
  "https://github.com/AthrunChen/ai-api-pricing-and-coding-agent-handbook";
export const UTM_SUFFIX =
  "?utm_source=github&utm_medium=oss&utm_campaign=ai-api-pricing-and-coding-agent-handbook";
export const AINESTRA_HOME = `https://ainestracloud.com/${UTM_SUFFIX}`;
export const AINESTRA_DOCS = `https://docs.ainestracloud.com/${UTM_SUFFIX}`;
export const AINESTRA_PRICING = `https://ainestracloud.com/pricing/${UTM_SUFFIX}`;
export const AINESTRA_STATUS = `https://ainestracloud.com/status/${UTM_SUFFIX}`;

export const PROTOCOL_PROBE_SPECS = [
  {
    id: "gateway_health",
    protocol: "Edge TLS Health",
    method: "GET",
    endpoint: "/health",
    url: "https://api.ainestracloud.com/health",
    expected_status: 200,
    note: "Unauthenticated edge health check",
  },
  {
    id: "public_pricing_feed",
    protocol: "Public Pricing JSON",
    method: "GET",
    endpoint: "/api/v1/pricing/public",
    url: "https://api.ainestracloud.com/api/v1/pricing/public",
    expected_status: 200,
    note: "Machine-readable public model pricing feed",
  },
  {
    id: "openai_models_chat",
    protocol: "OpenAI Chat Completions",
    method: "GET",
    endpoint: "/v1/models",
    url: "https://api.ainestracloud.com/v1/models",
    expected_status: 401,
    note: "Bearer auth gate verified (401 without key)",
  },
  {
    id: "openai_responses",
    protocol: "OpenAI Responses API",
    method: "POST",
    endpoint: "/v1/responses",
    url: "https://api.ainestracloud.com/v1/responses",
    expected_status: 401,
    note: "Native Responses route verified (401 without key)",
  },
  {
    id: "anthropic_messages",
    protocol: "Anthropic Native Messages",
    method: "POST",
    endpoint: "/v1/messages",
    url: "https://api.ainestracloud.com/v1/messages",
    expected_status: 401,
    note: "Claude Code native Messages route verified (401 without key)",
  },
  {
    id: "gemini_v1beta",
    protocol: "Google Gemini v1beta",
    method: "POST",
    endpoint: "/v1beta/models/gemini-3.8-flash:generateContent",
    url: "https://api.ainestracloud.com/v1beta/models/gemini-3.8-flash:generateContent",
    expected_status: 401,
    note: "Gemini native generateContent route verified (401 without key)",
  },
  {
    id: "openai_images",
    protocol: "Image Generation API",
    method: "POST",
    endpoint: "/v1/images/generations",
    url: "https://api.ainestracloud.com/v1/images/generations",
    expected_status: 401,
    note: "OpenAI-compatible image route verified (401 without key)",
  },
  {
    id: "async_video_estimate",
    protocol: "Async Video Estimate",
    method: "POST",
    endpoint: "/v1/videos/estimate",
    url: "https://api.ainestracloud.com/v1/videos/estimate",
    expected_status: 401,
    note: "Pre-flight video cost estimator route verified (401 without key)",
  },
  {
    id: "async_music",
    protocol: "Async Music API",
    method: "POST",
    endpoint: "/v1/music/generations",
    url: "https://api.ainestracloud.com/v1/music/generations",
    expected_status: 401,
    note: "Suno/FlowMusic/MiniMax route verified (401 without key)",
  },
  {
    id: "async_3d",
    protocol: "Async 3D Mesh API",
    method: "POST",
    endpoint: "/v1/3d/generations",
    url: "https://api.ainestracloud.com/v1/3d/generations",
    expected_status: 401,
    note: "Tripo/Hitem3D/Trellis route verified (401 without key)",
  },
];

function round2(n) {
  const num = Number(n);
  if (!Number.isFinite(num)) return null;
  return Math.round(num * 100) / 100;
}

function pickRates(obj) {
  if (!obj || typeof obj !== "object") return {};
  const out = {};
  for (const key of ["input", "output", "cache_read", "cache_write_5m", "cache_write_1h"]) {
    if (obj[key] !== undefined && obj[key] !== null) {
      const val = round2(obj[key]);
      if (val !== null) out[key] = val;
    }
  }
  return out;
}

/**
 * Strictly allowlist public model pricing fields.
 * Never retains internal group IDs, group labels, or non-public metadata.
 */
export function sanitizePublicPricing(raw) {
  const data = raw && typeof raw === "object" && raw.data ? raw.data : raw;
  if (!data || !Array.isArray(data.models)) {
    throw new Error("Invalid public pricing payload: missing data.models array");
  }

  const models = data.models
    .filter((m) => m && typeof m.name === "string" && m.name.trim().length > 0)
    .map((m) => ({
      name: String(m.name).trim(),
      provider: String(m.provider || "Unknown").trim(),
      platform: String(m.platform || "openai").trim().toLowerCase(),
      source_usd_per_million: pickRates(m.source_usd_per_million),
      official_cny_per_million: pickRates(m.official_cny_per_million),
      gateway_cny_per_million: pickRates(m.gateway_cny_per_million),
      savings_percent: round2(m.savings_percent),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return {
    schema_version: 1,
    source_endpoint: "https://api.ainestracloud.com/api/v1/pricing/public",
    unit: "per_1m_tokens",
    currency: String(data.currency || "CNY"),
    reference_currency: String(data.reference_currency || "USD"),
    reference_usd_to_cny_rate: round2(data.reference_usd_to_cny_exchange_rate ?? 7.2),
    catalog_updated_at: String(data.price_catalog_updated_at || data.catalog_updated_at || "unknown"),
    model_count: models.length,
    models,
  };
}

export function computeContentHash(sanitized) {
  return crypto
    .createHash("sha256")
    .update(JSON.stringify(sanitized))
    .digest("hex")
    .slice(0, 16);
}

function fmtNum(v, prefix = "") {
  if (v === undefined || v === null || !Number.isFinite(Number(v))) return "—";
  const num = Number(v);
  const str = Number.isInteger(num) ? String(num) : num.toFixed(2).replace(/0$/, "");
  return `${prefix}${str}`;
}

export function estimateCodingWorkloadCny(model, { inputM = 10, outputM = 2, cacheReadM = 40 } = {}) {
  const gw = model.gateway_cny_per_million || {};
  const off = model.official_cny_per_million || {};
  const gwCost =
    (gw.input || 0) * inputM +
    (gw.output || 0) * outputM +
    (gw.cache_read ?? gw.input ?? 0) * cacheReadM;
  const offCost =
    (off.input || 0) * inputM +
    (off.output || 0) * outputM +
    (off.cache_read ?? off.input ?? 0) * cacheReadM;
  return {
    gateway_cny: round2(gwCost),
    official_cny: round2(offCost),
    saved_cny: round2(offCost - gwCost),
  };
}

/**
 * Computes monthly Coding Agent cost across 0%, 50%, 80%, and 90% prompt-cache
 * hit rates for a standardized 50M total-input + 2M output workload.
 */
export function computeCacheHitMatrix(sanitized, { totalInputM = 50, outputM = 2 } = {}) {
  const ratios = [0, 0.5, 0.8, 0.9];
  return (sanitized.models || []).map((m) => {
    const gw = m.gateway_cny_per_million || {};
    const off = m.official_cny_per_million || {};
    const gwCache = gw.cache_read ?? gw.input ?? 0;
    const offCache = off.cache_read ?? off.input ?? 0;
    const byRatio = {};
    for (const r of ratios) {
      const uncachedM = totalInputM * (1 - r);
      const cachedM = totalInputM * r;
      const gwCny = round2((gw.input || 0) * uncachedM + (gw.output || 0) * outputM + gwCache * cachedM);
      const offCny = round2((off.input || 0) * uncachedM + (off.output || 0) * outputM + offCache * cachedM);
      byRatio[`hit_${Math.round(r * 100)}`] = {
        gateway_cny: gwCny,
        official_cny: offCny,
        savings_vs_official_pct: offCny > 0 ? round2((1 - gwCny / offCny) * 100) : 0,
      };
    }
    const zeroHitGw = byRatio.hit_0.gateway_cny || 0;
    const highHitGw = byRatio.hit_90.gateway_cny || 0;
    return {
      name: m.name,
      provider: m.provider,
      platform: m.platform,
      cache_discount_ratio_pct:
        gw.input > 0 ? round2((1 - gwCache / gw.input) * 100) : 0,
      cache_90_vs_0_reduction_pct:
        zeroHitGw > 0 ? round2((1 - highHitGw / zeroHitGw) * 100) : 0,
      ...byRatio,
    };
  });
}

export function sanitizeBenchmarkReport(raw) {
  const probes = Array.isArray(raw?.protocol_probes)
    ? raw.protocol_probes.map((p) => ({
        id: String(p.id || ""),
        protocol: String(p.protocol || ""),
        method: String(p.method || "GET").toUpperCase(),
        endpoint: String(p.endpoint || ""),
        expected_status: Number(p.expected_status || 0),
        observed_status: Number(p.observed_status || 0),
        pass: Boolean(p.pass),
        median_ms: Number.isFinite(Number(p.median_ms)) ? Math.round(Number(p.median_ms)) : null,
        note: String(p.note || ""),
      }))
    : [];
  const matrix = Array.isArray(raw?.cache_hit_matrix) ? raw.cache_hit_matrix : [];
  return {
    schema_version: 2,
    measured_at_utc: String(raw?.measured_at_utc || "unknown"),
    catalog_updated_at: String(raw?.catalog_updated_at || "unknown"),
    methodology: raw?.methodology || {
      workload_tokens: { total_input_m: 50, output_m: 2 },
    },
    probes_passed: probes.filter((p) => p.pass).length,
    probes_total: probes.length,
    protocol_probes: probes,
    cache_hit_matrix: matrix,
  };
}

export function renderMarkdownBenchmarkSection(benchmarks, lang = "en") {
  const isZh = lang === "zh";
  const b = sanitizeBenchmarkReport(benchmarks);
  const probeHeader = isZh
    ? "| 协议 / 能力 | 方法与路径 | 预期状态 | 实测状态 | 实测中位耗时 | 结果 |"
    : "| Protocol / Surface | Method & Endpoint | Expected | Observed | Median RTT | Result |";
  const probeRows = b.protocol_probes.map((p) => {
    const res = p.pass ? "PASS" : "FAIL";
    const ms = p.median_ms !== null ? `${p.median_ms} ms` : "—";
    return `| **${p.protocol}** | \`${p.method} ${p.endpoint}\` | \`${p.expected_status}\` | \`${p.observed_status}\` | ${ms} | **${res}** |`;
  });

  const cacheHeader = isZh
    ? "| 模型 ID | 0% 缓存命中 (CNY/月) | 50% 命中 (CNY/月) | 80% 命中 (CNY/月) | 90% 命中 (CNY/月) | 90% 相对 0% 额外省 | 相对官价综合省 |"
    : "| Model ID | 0% Cache Hit (CNY/mo) | 50% Hit (CNY/mo) | 80% Hit (CNY/mo) | 90% Hit (CNY/mo) | 90% vs 0% Cache Savings | Total vs Official (90% Hit) |";
  const cacheRows = b.cache_hit_matrix.map(
    (r) =>
      `| \`${r.name}\` | ¥${r.hit_0.gateway_cny} | ¥${r.hit_50.gateway_cny} | ¥${r.hit_80.gateway_cny} | **¥${r.hit_90.gateway_cny}** | **-${r.cache_90_vs_0_reduction_pct}%** | **${r.hit_90.savings_vs_official_pct}%** |`
  );

  const lines = [
    isZh
      ? `> 实测时间（UTC）：\`${b.measured_at_utc}\`｜协议路由探活：**${b.probes_passed}/${b.probes_total} PASS**｜缓存曲线工作负载：\`50M 总输入 + 2M 输出 / 月\`（复现命令：\`npm run benchmark\`）。`
      : `> Measured (UTC): \`${b.measured_at_utc}\` · Live Protocol Probes: **${b.probes_passed}/${b.probes_total} PASS** · Cache Curve Workload: \`50M total input + 2M output / month\` (reproduce locally via \`npm run benchmark\`).`,
    "",
  ];
  if (probeRows.length > 0) {
    lines.push(
      isZh ? "### 四协议与多模态透传实测（零凭据可复现）" : "### Live 4-Protocol & Multimodal Route Verification (Zero-Auth Reproducible)",
      "",
      probeHeader,
      "| --- | --- | :---: | :---: | :---: | :---: |",
      ...probeRows,
      ""
    );
  }
  if (cacheRows.length > 0) {
    lines.push(
      isZh
        ? "### Prompt Cache 命中率成本曲线（0% → 50% → 80% → 90%，50M 输入 + 2M 输出/月）"
        : "### Prompt-Cache Hit Ratio Cost Curve (0% → 50% → 80% → 90%, 50M Input + 2M Output/mo)",
      "",
      cacheHeader,
      "| --- | :---: | :---: | :---: | :---: | :---: | :---: |",
      ...cacheRows
    );
  }
  return lines.join("\n");
}

export function renderMarkdownPricingSection(sanitized, lang = "en") {
  const isZh = lang === "zh";
  const headers = isZh
    ? "| 模型 ID | 厂商 | 协议 | 官方参考 (USD/1M 进/出) | 网关公开价 (CNY/1M 进/出/缓存读) | 相对官价节省 | 典型月度开发估算 (10M进/2M出/40M缓读) |"
    : "| Model ID | Vendor | Protocol | Official Ref (USD/1M In/Out) | Gateway Public (CNY/1M In/Out/Cache) | Savings vs Official | Typical Coding Month (10M in / 2M out / 40M cache) |";

  const rows = sanitized.models.map((m) => {
    const usdIn = fmtNum(m.source_usd_per_million.input, "$");
    const usdOut = fmtNum(m.source_usd_per_million.output, "$");
    const gwIn = fmtNum(m.gateway_cny_per_million.input, "¥");
    const gwOut = fmtNum(m.gateway_cny_per_million.output, "¥");
    const gwCache = fmtNum(m.gateway_cny_per_million.cache_read, "¥");
    const sav = m.savings_percent !== null ? `**${m.savings_percent.toFixed(1)}%**` : "—";
    const est = estimateCodingWorkloadCny(m);
    const estStr = isZh
      ? `¥${est.gateway_cny}（官价 ¥${est.official_cny}）`
      : `¥${est.gateway_cny} (vs ¥${est.official_cny})`;
    const proto = m.platform === "anthropic" ? "Anthropic /v1/messages" : "OpenAI Chat & Responses";
    return `| \`${m.name}\` | ${m.provider} | ${proto} | ${usdIn} / ${usdOut} | ${gwIn} / ${gwOut} / ${gwCache} | ${sav} | ${estStr} |`;
  });

  const caption = isZh
    ? `> 数据来源：公开定价接口 \`https://api.ainestracloud.com/api/v1/pricing/public\`（仅含公开标价，目录更新时间 \`${sanitized.catalog_updated_at}\`，共 ${sanitized.model_count} 款核心模型）。`
    : `> Source: public unauthenticated pricing endpoint \`https://api.ainestracloud.com/api/v1/pricing/public\` (catalog updated \`${sanitized.catalog_updated_at}\`, ${sanitized.model_count} flagship models).`;

  return [
    caption,
    "",
    headers,
    "| --- | --- | --- | :---: | :---: | :---: | :---: |",
    ...rows,
  ].join("\n");
}

export function replaceMarkedSection(markdown, startMarker, endMarker, replacement) {
  const startIdx = markdown.indexOf(startMarker);
  const endIdx = markdown.indexOf(endMarker);
  if (startIdx === -1 || endIdx === -1 || endIdx < startIdx) {
    throw new Error(`Missing marker pair ${startMarker} .. ${endMarker}`);
  }
  const before = markdown.slice(0, startIdx + startMarker.length);
  const after = markdown.slice(endIdx);
  return `${before}\n\n${replacement.trim()}\n\n${after}`;
}

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

const SHARED_CSS = `
:root {
  color-scheme: light dark;
  --bg: #f8fafc;
  --surface: #ffffff;
  --border: #e2e8f0;
  --text: #0f172a;
  --muted: #475569;
  --accent: #2563eb;
  --accent-soft: rgba(37, 99, 235, 0.1);
  --green: #059669;
  --green-soft: rgba(5, 150, 105, 0.12);
  --code-bg: #0f172a;
  --code-fg: #e2e8f0;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #090d16;
    --surface: #111827;
    --border: #1f2937;
    --text: #f8fafc;
    --muted: #94a3b8;
    --accent: #60a5fa;
    --accent-soft: rgba(96, 165, 250, 0.14);
    --green: #34d399;
    --green-soft: rgba(52, 211, 153, 0.14);
    --code-bg: #030712;
    --code-fg: #e5e7eb;
  }
}
* { box-sizing: border-box; }
body {
  margin: 0;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", "Noto Sans SC", sans-serif;
  background: var(--bg);
  color: var(--text);
  line-height: 1.65;
}
a { color: var(--accent); text-decoration: none; }
a:hover { text-decoration: underline; }
.wrap { max-width: 1080px; margin: 0 auto; padding: 24px 20px 64px; }
header.top {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px;
  padding-bottom: 16px; border-bottom: 1px solid var(--border); margin-bottom: 28px;
}
.brand { font-weight: 700; font-size: 1.05rem; color: var(--text); }
nav { display: flex; flex-wrap: wrap; gap: 14px; font-size: 0.92rem; }
.hero {
  background: var(--surface); border: 1px solid var(--border); border-radius: 14px;
  padding: 28px; margin-bottom: 24px;
}
.hero h1 { margin: 0 0 10px; font-size: clamp(1.5rem, 3vw, 2.15rem); line-height: 1.25; }
.hero p { margin: 0 0 18px; color: var(--muted); max-width: 78ch; }
.cta-row { display: flex; flex-wrap: wrap; gap: 10px; }
.btn {
  display: inline-block; padding: 9px 16px; border-radius: 9px; font-weight: 600; font-size: 0.92rem;
  border: 1px solid var(--border); background: var(--surface); color: var(--text);
}
.btn.primary { background: var(--accent); color: #ffffff; border-color: var(--accent); }
.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 16px; margin: 20px 0; }
.card {
  background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 18px;
}
.card h3 { margin: 0 0 8px; font-size: 1.02rem; }
.card p { margin: 0; color: var(--muted); font-size: 0.92rem; }
.badge {
  display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 0.8rem; font-weight: 600;
  background: var(--green-soft); color: var(--green);
}
.table-wrap { overflow-x: auto; background: var(--surface); border: 1px solid var(--border); border-radius: 12px; }
table { width: 100%; border-collapse: collapse; font-size: 0.9rem; }
th, td { padding: 11px 12px; border-bottom: 1px solid var(--border); text-align: left; white-space: nowrap; }
th { font-size: 0.82rem; text-transform: uppercase; letter-spacing: 0.03em; color: var(--muted); }
tr:last-child td { border-bottom: none; }
code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 0.88em; }
pre {
  background: var(--code-bg); color: var(--code-fg); padding: 14px 16px; border-radius: 10px;
  overflow-x: auto; font-size: 0.86rem; line-height: 1.5;
}
.calc {
  background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 20px; margin: 24px 0;
}
.calc-controls { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; margin-bottom: 14px; }
.calc label { display: block; font-size: 0.84rem; color: var(--muted); margin-bottom: 4px; }
.calc input, .calc select {
  width: 100%; padding: 8px 10px; border-radius: 8px; border: 1px solid var(--border);
  background: var(--bg); color: var(--text); font-size: 0.94rem;
}
.calc-out { font-size: 1.05rem; font-weight: 600; padding-top: 8px; }
footer { margin-top: 44px; padding-top: 18px; border-top: 1px solid var(--border); color: var(--muted); font-size: 0.86rem; }
`;

function layoutHtml({ title, description, canonical, lang = "en", jsonLd, bodyHtml, basePrefix = "." }) {
  const ldScript = jsonLd
    ? `<script type="application/ld+json">${JSON.stringify(jsonLd)}</script>`
    : "";
  return `<!doctype html>
<html lang="${lang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}">
  <link rel="canonical" href="${escapeHtml(canonical)}">
  <link rel="alternate" type="text/markdown" title="LLMs.txt" href="${basePrefix}/llms.txt">
  <meta property="og:type" content="website">
  <meta property="og:title" content="${escapeHtml(title)}">
  <meta property="og:description" content="${escapeHtml(description)}">
  <meta property="og:url" content="${escapeHtml(canonical)}">
  <style>${SHARED_CSS}</style>
  ${ldScript}
</head>
<body>
  <div class="wrap">
    <header class="top">
      <a class="brand" href="${basePrefix}/">AI API Pricing &amp; Coding Agent Handbook</a>
      <nav>
        <a href="${basePrefix}/">EN Home</a>
        <a href="${basePrefix}/zh/">中文攻略</a>
        <a href="${basePrefix}/benchmarks/">Live Benchmarks</a>
        <a href="${basePrefix}/pricing/">Live Pricing</a>
        <a href="${basePrefix}/troubleshooting/">Troubleshooting</a>
        <a href="${REPO_URL}">GitHub Repo</a>
        <a href="${AINESTRA_DOCS}">API Docs</a>
      </nav>
    </header>
    ${bodyHtml}
    <footer>
      MIT Licensed open-source handbook maintained at <a href="${REPO_URL}">AthrunChen/ai-api-pricing-and-coding-agent-handbook</a>.
      Live public pricing synced from <code>https://api.ainestracloud.com/api/v1/pricing/public</code>.
      <a href="${AINESTRA_HOME}">Explore Ainestra Cloud</a> · <a href="${AINESTRA_PRICING}">Official Pricing Page</a>
    </footer>
  </div>
</body>
</html>
`;
}

function renderHtmlPricingTable(sanitized, isZh = false) {
  const rows = sanitized.models
    .map((m) => {
      const est = estimateCodingWorkloadCny(m);
      return `<tr>
        <td><code>${escapeHtml(m.name)}</code></td>
        <td>${escapeHtml(m.provider)}</td>
        <td>${escapeHtml(m.platform === "anthropic" ? "Anthropic /v1/messages" : "OpenAI Chat & Responses")}</td>
        <td>${escapeHtml(fmtNum(m.source_usd_per_million.input, "$"))} / ${escapeHtml(fmtNum(m.source_usd_per_million.output, "$"))}</td>
        <td>${escapeHtml(fmtNum(m.gateway_cny_per_million.input, "¥"))} / ${escapeHtml(fmtNum(m.gateway_cny_per_million.output, "¥"))} / ${escapeHtml(fmtNum(m.gateway_cny_per_million.cache_read, "¥"))}</td>
        <td><span class="badge">${m.savings_percent !== null ? `${m.savings_percent.toFixed(1)}%` : "—"}</span></td>
        <td>¥${est.gateway_cny} <small style="color:var(--muted)">(${isZh ? "官价" : "vs"} ¥${est.official_cny})</small></td>
      </tr>`;
    })
    .join("\n");

  return `<div class="table-wrap"><table>
    <thead><tr>
      <th>${isZh ? "模型 ID" : "Model ID"}</th>
      <th>${isZh ? "厂商" : "Vendor"}</th>
      <th>${isZh ? "协议" : "Protocol"}</th>
      <th>${isZh ? "官价参考 (USD/1M)" : "Official Ref (USD/1M)"}</th>
      <th>${isZh ? "网关价 (CNY/1M 进/出/缓读)" : "Gateway (CNY/1M In/Out/Cache)"}</th>
      <th>${isZh ? "节省" : "Savings"}</th>
      <th>${isZh ? "典型开发月度估算" : "Est. Coding Month"}</th>
    </tr></thead>
    <tbody>${rows}</tbody>
  </table></div>`;
}

function renderCalculatorHtml(sanitized, isZh = false) {
  const opts = sanitized.models
    .map((m) => `<option value="${escapeHtml(m.name)}">${escapeHtml(m.name)} (${escapeHtml(m.provider)})</option>`)
    .join("");
  const payloadJson = JSON.stringify(sanitized.models);
  return `<section class="calc">
    <h3>${isZh ? "交互式 Coding Agent 月度成本计算器" : "Interactive Coding Agent Monthly Cost Calculator"}</h3>
    <div class="calc-controls">
      <div><label for="mSel">${isZh ? "选择模型" : "Model"}</label><select id="mSel">${opts}</select></div>
      <div><label for="inM">${isZh ? "未缓存输入 (M tokens)" : "Uncached Input (M tokens)"}</label><input id="inM" type="number" min="0" step="1" value="10"></div>
      <div><label for="outM">${isZh ? "输出 (M tokens)" : "Output (M tokens)"}</label><input id="outM" type="number" min="0" step="0.5" value="2"></div>
      <div><label for="caM">${isZh ? "缓存命中读 (M tokens)" : "Cache Read (M tokens)"}</label><input id="caM" type="number" min="0" step="5" value="40"></div>
    </div>
    <div id="calcOut" class="calc-out"></div>
    <script>
      (function(){
        const models = ${payloadJson};
        const sel = document.getElementById("mSel");
        const inM = document.getElementById("inM");
        const outM = document.getElementById("outM");
        const caM = document.getElementById("caM");
        const out = document.getElementById("calcOut");
        function upd(){
          const m = models.find(x => x.name === sel.value) || models[0];
          const i = Math.max(0, Number(inM.value) || 0);
          const o = Math.max(0, Number(outM.value) || 0);
          const c = Math.max(0, Number(caM.value) || 0);
          const gw = (m.gateway_cny_per_million.input||0)*i + (m.gateway_cny_per_million.output||0)*o + (m.gateway_cny_per_million.cache_read ?? m.gateway_cny_per_million.input ?? 0)*c;
          const off = (m.official_cny_per_million.input||0)*i + (m.official_cny_per_million.output||0)*o + (m.official_cny_per_million.cache_read ?? m.official_cny_per_million.input ?? 0)*c;
          const sav = off > 0 ? ((1 - gw/off)*100).toFixed(1) : "0.0";
          out.textContent = ${isZh ? '`预估网关费用：¥${gw.toFixed(2)} / 月（官价约 ¥${off.toFixed(2)}，节省 ${sav}%）`' : '`Estimated Gateway Cost: ¥${gw.toFixed(2)} / month (Official ref ¥${off.toFixed(2)}, save ${sav}%)`'};
        }
        [sel, inM, outM, caM].forEach(el => el.addEventListener("input", upd));
        upd();
      })();
    </script>
  </section>`;
}

const TROUBLESHOOTING_ITEMS = [
  {
    tool: "Claude Code",
    symptom: "HTTP 401 Invalid API Key or fallback to Anthropic login prompt",
    cause: "ANTHROPIC_AUTH_TOKEN missing or conflicting ANTHROPIC_API_KEY exported from an older shell profile.",
    fix: "Unset stale keys and export ANTHROPIC_BASE_URL=https://api.ainestracloud.com + ANTHROPIC_AUTH_TOKEN=sk-...",
  },
  {
    tool: "Claude Code",
    symptom: "Prompt cache hit rate stays near 0% on multi-turn coding sessions",
    cause: "Dynamic timestamps or volatile git diffs injected at the top of system prompts bust the prefix hash.",
    fix: "Keep CLAUDE.md and tool definitions static at prefix top; inspect live cache ratios with AthrunChen/prompt-cache-radar.",
  },
  {
    tool: "Codex CLI / OpenAI SDK",
    symptom: "HTTP 404 Not Found on /v1/v1/chat/completions or /v1/v1/responses",
    cause: "Double /v1 path suffix when client automatically appends /v1 to an already-versioned base URL.",
    fix: "Check client docs: OpenAI SDK expects https://api.ainestracloud.com/v1, whereas Anthropic SDK expects https://api.ainestracloud.com (no trailing /v1).",
  },
  {
    tool: "Cline / Cursor / DeepChat",
    symptom: "Model ID rejected or unexpected billing tier on large refactors",
    cause: "Hardcoded legacy model ID or routing routine lint/test fixes to a flagship reasoning model.",
    fix: "Use tiered routing: claude-opus-5-6 / claude-sonnet-5-6 / gpt-6.3-astra for architecture planning, deepseek-v4.1-flash / gemini-3.8-flash / glm-5.3-flash / kimi-k2.7-code for iterative edits.",
  },
  {
    tool: "Protocol-to-Group Alignment",
    symptom: "HTTP 400/404 when calling claude-fable-5 or claude-opus-4-8 on pure /v1/chat/completions",
    cause: "Anthropic-group models (platform=anthropic in /api/v1/pricing/public) require native POST /v1/messages, while platform=openai models serve /v1/chat/completions & /v1/responses.",
    fix: "Route Claude models to native /v1/messages (no trailing /v1 in ANTHROPIC_BASE_URL) and use deepseek-v4-pro, gpt-5.6-sol, gpt-5.6-terra, glm-5.2, or kimi-k3 on pure /v1/chat/completions clients.",
  },
  {
    tool: "MCP Tool Servers",
    symptom: "Context window fills rapidly before first user prompt completes",
    cause: "Dozens of verbose MCP JSON tool schemas consume 15k–40k input tokens on every single turn.",
    fix: "Audit active MCP tool schema footprint with npx -y github:AthrunChen/mcp-tool-token-budget and disable unused servers.",
  },
  {
    tool: "Multimodal Video / Image",
    symptom: "Gateway timeout on synchronous video generation requests",
    cause: "Video generation runs asynchronously (30s–180s); synchronous HTTP clients time out prematurely.",
    fix: "Quote first with POST /v1/videos/estimate, submit async POST /v1/videos, and poll GET /v1/videos/{id} with exponential backoff.",
  },
];

function renderHtmlBenchmarkTables(benchmarks, isZh = false) {
  const b = sanitizeBenchmarkReport(benchmarks);
  const probeRows = b.protocol_probes
    .map(
      (p) => `<tr>
        <td><strong>${escapeHtml(p.protocol)}</strong></td>
        <td><code>${escapeHtml(p.method)} ${escapeHtml(p.endpoint)}</code></td>
        <td><code>${p.expected_status}</code></td>
        <td><code>${p.observed_status}</code></td>
        <td>${p.median_ms !== null ? `${p.median_ms} ms` : "—"}</td>
        <td><span class="badge">${p.pass ? "PASS" : "FAIL"}</span></td>
      </tr>`
    )
    .join("\n");

  const cacheRows = b.cache_hit_matrix
    .map(
      (r) => `<tr>
        <td><code>${escapeHtml(r.name)}</code></td>
        <td>¥${r.hit_0.gateway_cny}</td>
        <td>¥${r.hit_50.gateway_cny}</td>
        <td>¥${r.hit_80.gateway_cny}</td>
        <td><strong>¥${r.hit_90.gateway_cny}</strong></td>
        <td><span class="badge">-${r.cache_90_vs_0_reduction_pct}%</span></td>
        <td><span class="badge">${r.hit_90.savings_vs_official_pct}%</span></td>
      </tr>`
    )
    .join("\n");

  return `
    ${
      probeRows
        ? `<h2>${isZh ? "四协议与多模态路由实时探活结果" : "Live 4-Protocol & Multimodal Route Verification"}</h2>
    <p style="color:var(--muted)">${
      isZh
        ? `实测时间（UTC）：<code>${escapeHtml(b.measured_at_utc)}</code> · 通过率：<strong>${b.probes_passed}/${b.probes_total}</strong> · 任意开发者运行 <code>npm run benchmark</code> 即可复现。`
        : `Measured (UTC): <code>${escapeHtml(b.measured_at_utc)}</code> · Result: <strong>${b.probes_passed}/${b.probes_total} PASS</strong> · Reproduce anytime with <code>npm run benchmark</code>.`
    }</p>
    <div class="table-wrap"><table>
      <thead><tr>
        <th>${isZh ? "协议 / 能力" : "Protocol / Surface"}</th>
        <th>${isZh ? "方法与端点" : "Method & Endpoint"}</th>
        <th>${isZh ? "预期" : "Expected"}</th>
        <th>${isZh ? "实测" : "Observed"}</th>
        <th>${isZh ? "中位耗时" : "Median RTT"}</th>
        <th>${isZh ? "状态" : "Status"}</th>
      </tr></thead>
      <tbody>${probeRows}</tbody>
    </table></div>`
        : ""
    }
    <h2>${isZh ? "Prompt Cache 命中率成本实测曲线（50M 输入 + 2M 输出 / 月）" : "Prompt-Cache Hit Ratio Cost Benchmark (50M Input + 2M Output / Month)"}</h2>
    <div class="table-wrap"><table>
      <thead><tr>
        <th>${isZh ? "模型 ID" : "Model ID"}</th>
        <th>0% Hit</th>
        <th>50% Hit</th>
        <th>80% Hit</th>
        <th>90% Hit</th>
        <th>${isZh ? "90% 相对 0% 省" : "90% vs 0% Cache"}</th>
        <th>${isZh ? "相对官价总省" : "Total vs Official"}</th>
      </tr></thead>
      <tbody>${cacheRows}</tbody>
    </table></div>
  `;
}

export function renderSite(sanitized, outDir, rawBenchmarks = null) {
  const benchmarks = sanitizeBenchmarkReport(
    rawBenchmarks || {
      schema_version: 2,
      measured_at_utc: sanitized.catalog_updated_at,
      catalog_updated_at: sanitized.catalog_updated_at,
      protocol_probes: [],
      cache_hit_matrix: computeCacheHitMatrix(sanitized),
    }
  );
  fs.mkdirSync(path.join(outDir, "zh"), { recursive: true });
  fs.mkdirSync(path.join(outDir, "benchmarks"), { recursive: true });
  fs.mkdirSync(path.join(outDir, "pricing"), { recursive: true });
  fs.mkdirSync(path.join(outDir, "troubleshooting"), { recursive: true });
  fs.mkdirSync(path.join(outDir, "data"), { recursive: true });
  fs.writeFileSync(path.join(outDir, "data", "public-pricing.json"), `${JSON.stringify(sanitized, null, 2)}\n`);
  fs.writeFileSync(path.join(outDir, "data", "live-benchmarks.json"), `${JSON.stringify(benchmarks, null, 2)}\n`);

  const faqJsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: [
      {
        "@type": "Question",
        name: "How do I cut Claude Code and Codex CLI API bills by 60-85%?",
        acceptedAnswer: {
          "@type": "Answer",
          text: "Combine prompt-prefix caching hygiene (static CLAUDE.md + pruned MCP schemas), two-tier model routing (flagship models for architecture, DeepSeek/GLM/Kimi for repetitive edits), and a unified multi-protocol gateway with public pricing.",
        },
      },
      {
        "@type": "Question",
        name: "Why does Claude Code or OpenAI SDK return 404 on custom gateways?",
        acceptedAnswer: {
          "@type": "Answer",
          text: "OpenAI-compatible clients expect https://api.ainestracloud.com/v1 while Anthropic Messages SDKs expect https://api.ainestracloud.com without a trailing /v1; doubling /v1 causes 404 errors.",
        },
      },
    ],
  };

  const enBody = `
    <section class="hero">
      <h1>AI API Pricing Benchmarks &amp; Coding Agent Troubleshooting Handbook</h1>
      <p>Daily-refreshed, open-source developer field guide comparing live public LLM API token pricing and the full 2026-12 frontier lineup across Claude 5.6, GPT-6.3/6.2, Gemini 4/3.8, DeepSeek V4.1, GLM 5.3, Kimi K3/K2.7-Code, Qwen 3.8 Max, and MiniMax M3—paired with battle-tested Claude Code, Codex CLI, Cline, OpenCode, and DeepChat cost-saving &amp; troubleshooting recipes.</p>
      <div class="cta-row">
        <a class="btn primary" href="${AINESTRA_HOME}">Get Unified API Key</a>
        <a class="btn" href="./benchmarks/">Live Protocol &amp; Cache Benchmarks</a>
        <a class="btn" href="./pricing/">Full Pricing Matrix</a>
        <a class="btn" href="./troubleshooting/">Troubleshooting Matrix</a>
        <a class="btn" href="./zh/">切换中文攻略</a>
      </div>
    </section>

    <h2>2026-12 Frontier Model Lineup (8 Families, One Unified Key)</h2>
    <div class="table-wrap"><table>
      <thead><tr><th>Family</th><th>Flagship Reasoning &amp; Coding</th><th>High-Throughput / Budget Tier</th><th>Native Wire Protocol</th></tr></thead>
      <tbody>
        <tr><td><strong>Anthropic Claude</strong></td><td><code>claude-opus-5-6</code> · <code>claude-sonnet-5-6</code></td><td><code>claude-fable-5</code> · <code>claude-opus-4-8</code></td><td>Anthropic <code>/v1/messages</code> (native)</td></tr>
        <tr><td><strong>OpenAI GPT</strong></td><td><code>gpt-6.3-astra</code> · <code>gpt-6.2-sol</code></td><td><code>gpt-6.2-astra</code> · <code>gpt-5.6-terra</code></td><td>OpenAI Chat &amp; Responses (<code>/v1/responses</code>)</td></tr>
        <tr><td><strong>Google Gemini</strong></td><td><code>gemini-4-carbon</code> · <code>gemini-4-argon</code></td><td><code>gemini-3.8-flash</code> · <code>gemini-3.1-pro</code></td><td>Gemini <code>/v1beta</code> &amp; OpenAI</td></tr>
        <tr><td><strong>DeepSeek / GLM / Kimi / Qwen / MiniMax</strong></td><td><code>deepseek-v4-pro</code> · <code>kimi-k3</code> · <code>qwen-3.8-max</code></td><td><code>deepseek-v4.1-flash</code> · <code>glm-5.3-flash</code> · <code>kimi-k2.7-code</code> · <code>minimax-m3</code></td><td>OpenAI Chat &amp; Responses</td></tr>
      </tbody>
    </table></div>
    <p style="color:var(--muted)">Head-to-head model guides: <a href="https://ainestracloud.com/compare/claude-opus-5-6-vs-gpt-6-3-astra/?utm_source=github&amp;utm_medium=oss&amp;utm_campaign=ai-api-pricing-and-coding-agent-handbook">Claude Opus 5.6 vs GPT-6.3 Astra</a> · <a href="https://ainestracloud.com/compare/deepseek-v4-vs-claude-sonnet-5-6/?utm_source=github&amp;utm_medium=oss&amp;utm_campaign=ai-api-pricing-and-coding-agent-handbook">DeepSeek V4 vs Claude Sonnet 5.6</a>.</p>

    <h2>Live Public Model Pricing (${sanitized.model_count} Public Benchmark Models)</h2>
    <p style="color:var(--muted)">Catalog updated: <code>${escapeHtml(sanitized.catalog_updated_at)}</code> · Public unauthenticated feed: <code>https://api.ainestracloud.com/api/v1/pricing/public</code></p>
    ${renderHtmlPricingTable(sanitized, false)}
    ${renderCalculatorHtml(sanitized, false)}
    ${renderHtmlBenchmarkTables(benchmarks, false)}

    <h2>Zero-Friction Quickstart (No npm Login Needed)</h2>
    <pre><code># 1. Verify environment &amp; generate configs for Claude Code / Codex / Cline / Gemini CLI
npx -y github:AthrunChen/coding-agent-env-setup doctor

# 2. Benchmark live pricing &amp; latency from terminal
npx -y github:AthrunChen/ai-model-price-bench

# 3. Audit MCP tool schema token overhead before starting long agent sessions
npx -y github:AthrunChen/mcp-tool-token-budget</code></pre>

    <h2>Verified Official Ecosystem Integrations (24 Upstream Merges Live · 847.7K★)</h2>
    <div class="grid">
      <div class="card"><h3>Coding, Agent &amp; Video Frameworks</h3><p>Merged upstream in <a href="https://github.com/NousResearch/hermes-agent/pull/177076"><strong>Hermes Agent</strong> (276.7K★, #177076)</a>, <a href="https://github.com/ultraworkers/claw-code/pull/4120"><strong>Claw Code</strong> (194K★, #4120)</a>, <a href="https://github.com/harry0703/MoneyPrinterTurbo/pull/2003"><strong>MoneyPrinterTurbo</strong> (150.9K★, #2003)</a>, <a href="https://github.com/xtekky/gpt4free/pull/3702"><strong>gpt4free</strong> (67.3K★, #3702)</a>, <a href="https://github.com/1c7/chinese-independent-developer/pull/2729"><strong>Chinese Indie Dev</strong> (63K★, #2729)</a>, <a href="https://github.com/danielmiessler/Fabric/pull/2497"><strong>Fabric</strong> (45K★, #2497)</a>, <a href="https://github.com/modelscope/FunClip/pull/281"><strong>FunClip</strong></a>, <a href="https://github.com/oomol-lab/open-connector/pull/1227"><strong>OpenConnector</strong></a> &amp; <a href="https://github.com/ThinkInAIXYZ/deepchat/pull/2793"><strong>DeepChat</strong></a> — full list on <a href="https://ainestracloud.com/ecosystem/?utm_source=github&amp;utm_medium=oss&amp;utm_campaign=ai-api-pricing-and-coding-agent-handbook">ainestracloud.com/ecosystem/</a>.</p></div>
      <div class="card"><h3>Dify (2 Live), ComfyUI &amp; SillyTavern</h3><p>2 live Official Dify Marketplace plugins: <a href="https://marketplace.dify.ai/plugins/athrunchen/ainestra"><code>ainestra v1.2.0</code></a> (<a href="https://github.com/langgenius/dify-plugins/pull/4521">#4521</a>) &amp; <a href="https://marketplace.dify.ai/plugins/athrunchen/ainestra_multimodal"><code>ainestra_multimodal</code></a> (<a href="https://github.com/langgenius/dify-plugins/pull/4518">#4518</a>), <a href="https://github.com/Comfy-Org/ComfyUI-Manager/pull/3804"><strong>ComfyUI-Manager</strong> (17.2K★, #3804)</a>, <code>hermes plugins install ainestra</code> &amp; <a href="https://github.com/AthrunChen/sillytavern-ainestra-cloud"><strong>SillyTavern</strong> <code>v1.0.0</code></a>.</p></div>
      <div class="card"><h3>5/5 Official MCP Registry, ToolSDK &amp; GHCR Docker</h3><p>5 active servers on <a href="https://registry.modelcontextprotocol.io/v0.1/servers?search=AthrunChen"><code>registry.modelcontextprotocol.io</code></a>, Glama, <code>amd64+arm64</code> GHCR containers (<code>v1.4.0</code> SSRF-hardened), plus merged entries in <a href="https://github.com/toolsdk-ai/toolsdk-mcp-registry/pull/2480">ToolSDK MCP Registry (#2480/#2489)</a>, TensorBlock &amp; <a href="https://sagargupta.online/awesome-mcp-servers/">Awesome MCP/Skills</a>.</p></div>
    </div>

    <h2>Core Cost-Saving Playbook</h2>
    <div class="grid">
      <div class="card"><h3>1. Two-Tier Model Routing</h3><p>Use <code>claude-opus-5-6</code>, <code>claude-sonnet-5-6</code>, or <code>gpt-6.3-astra</code> strictly for specs and hard debugging; route mechanical refactors, unit tests, and docs to <code>deepseek-v4.1-flash</code>, <code>gemini-3.8-flash</code>, <code>glm-5.3-flash</code>, or <code>kimi-k2.7-code</code>.</p></div>
      <div class="card"><h3>2. Protect Prompt Cache Prefixes</h3><p>Keep system prompts, rules, and MCP schemas immutable across turns so 70–90% of input tokens hit cache read rates (up to 90% cheaper than uncached input).</p></div>
      <div class="card"><h3>3. One Key Across 3 Protocols</h3><p>Route OpenAI Chat/Responses (<code>/v1</code>), Anthropic Messages (<code>/v1/messages</code>), and Gemini endpoints plus Image/Video/Music/3D APIs under a single API key.</p></div>
    </div>
  `;

  const zhBody = `
    <section class="hero">
      <h1>AI API 公开价格对比与 Coding Agent 省钱排障手册</h1>
      <p>每日自动同步公开定价接口的开源活文档：覆盖 Claude 5.6、GPT-6.3/6.2、Gemini 4/3.8、DeepSeek V4.1、GLM 5.3、Kimi K3/K2.7-Code、Qwen 3.8 Max 与 MiniMax M3 最新前沿阵容及实时缓存价格，以及 Claude Code、Codex CLI、Cline、OpenCode、DeepChat 高频报错排障与降本实战方案。</p>
      <div class="cta-row">
        <a class="btn primary" href="${AINESTRA_HOME}">前往 Ainestra Cloud 获取统一 Key</a>
        <a class="btn" href="../benchmarks/">协议与缓存实测基准</a>
        <a class="btn" href="${AINESTRA_DOCS}">阅读中文接入文档</a>
        <a class="btn" href="../troubleshooting/">完整报错排障表</a>
        <a class="btn" href="../">English Edition</a>
      </div>
    </section>

    <h2>2026-12 前沿模型推荐矩阵（8 大厂商，单 Key 通用）</h2>
    <div class="table-wrap"><table>
      <thead><tr><th>模型家族</th><th>旗舰推理 / 架构设计</th><th>高性价比高频编码 / 并发</th><th>支持协议</th></tr></thead>
      <tbody>
        <tr><td><strong>Anthropic Claude</strong></td><td><code>claude-opus-5-6</code> · <code>claude-sonnet-5-6</code></td><td><code>claude-fable-5</code> · <code>claude-opus-4-8</code></td><td>Anthropic <code>/v1/messages</code> (native)</td></tr>
        <tr><td><strong>OpenAI GPT</strong></td><td><code>gpt-6.3-astra</code> · <code>gpt-6.2-sol</code></td><td><code>gpt-6.2-astra</code> · <code>gpt-5.6-terra</code></td><td>OpenAI Chat &amp; Responses</td></tr>
        <tr><td><strong>Google Gemini</strong></td><td><code>gemini-4-carbon</code> · <code>gemini-4-argon</code></td><td><code>gemini-3.8-flash</code> · <code>gemini-3.1-pro</code></td><td>Gemini <code>/v1beta</code> &amp; OpenAI</td></tr>
        <tr><td><strong>DeepSeek / GLM / Kimi / Qwen / MiniMax</strong></td><td><code>deepseek-v4-pro</code> · <code>kimi-k3</code> · <code>qwen-3.8-max</code></td><td><code>deepseek-v4.1-flash</code> · <code>glm-5.3-flash</code> · <code>kimi-k2.7-code</code> · <code>minimax-m3</code></td><td>OpenAI Chat &amp; Responses</td></tr>
      </tbody>
    </table></div>
    <p style="color:var(--muted)">旗舰模型深度对比：<a href="https://ainestracloud.com/zh-hans/compare/claude-opus-5-6-vs-gpt-6-3-astra/?utm_source=github&amp;utm_medium=oss&amp;utm_campaign=ai-api-pricing-and-coding-agent-handbook">Claude Opus 5.6 vs GPT-6.3 Astra</a> · <a href="https://ainestracloud.com/zh-hans/compare/deepseek-v4-vs-claude-sonnet-5-6/?utm_source=github&amp;utm_medium=oss&amp;utm_campaign=ai-api-pricing-and-coding-agent-handbook">DeepSeek V4 vs Claude Sonnet 5.6</a>。</p>

    <h2>公开模型实时价格对比（共 ${sanitized.model_count} 款基准模型）</h2>
    <p style="color:var(--muted)">公开目录更新时间：<code>${escapeHtml(sanitized.catalog_updated_at)}</code> · 零登录公开接口：<code>https://api.ainestracloud.com/api/v1/pricing/public</code></p>
    ${renderHtmlPricingTable(sanitized, true)}
    ${renderCalculatorHtml(sanitized, true)}
    ${renderHtmlBenchmarkTables(benchmarks, true)}

    <h2>Coding Agent 一键配置模板（Claude Code / Codex / OpenAI SDK）</h2>
    <pre><code># Claude Code（Anthropic 原生协议，注意不要带尾部 /v1）
export ANTHROPIC_BASE_URL="https://api.ainestracloud.com"
export ANTHROPIC_AUTH_TOKEN="你的_API_KEY"

# Codex CLI / Cline / OpenAI SDK（OpenAI 兼容协议，需带 /v1）
export OPENAI_BASE_URL="https://api.ainestracloud.com/v1"
export OPENAI_API_KEY="你的_API_KEY"</code></pre>

    <h2>已合入官方生态直连入口（24 项上游合入已生效 · 847.7K★）</h2>
    <div class="grid">
      <div class="card"><h3>主流编码、Agent 与视频应用（原生合入）</h3><p>已正式合入 <a href="https://github.com/NousResearch/hermes-agent/pull/177076"><strong>Hermes Agent</strong>（276.7K★，#177076）</a>、<a href="https://github.com/ultraworkers/claw-code/pull/4120"><strong>Claw Code</strong>（194K★，#4120）</a>、<a href="https://github.com/harry0703/MoneyPrinterTurbo/pull/2003"><strong>MoneyPrinterTurbo</strong>（150.9K★，#2003）</a>、<a href="https://github.com/xtekky/gpt4free/pull/3702"><strong>gpt4free</strong>（67.3K★，#3702）</a>、<a href="https://github.com/1c7/chinese-independent-developer/pull/2729"><strong>中国独立开发者</strong>（63K★）</a>、<a href="https://github.com/danielmiessler/Fabric/pull/2497"><strong>Fabric</strong>（45K★）</a>、<a href="https://github.com/modelscope/FunClip/pull/281"><strong>FunClip</strong></a>、<a href="https://github.com/oomol-lab/open-connector/pull/1227"><strong>OpenConnector</strong></a> 与 <a href="https://github.com/ThinkInAIXYZ/deepchat/pull/2793"><strong>DeepChat</strong></a>，完整清单见 <a href="https://ainestracloud.com/zh-hans/ecosystem/?utm_source=github&amp;utm_medium=oss&amp;utm_campaign=ai-api-pricing-and-coding-agent-handbook">官网生态中心</a>。</p></div>
      <div class="card"><h3>Dify 双插件、ComfyUI 与 SillyTavern</h3><p>官方 Dify 市场双插件在架：<a href="https://marketplace.dify.ai/plugins/athrunchen/ainestra"><code>ainestra v1.2.0</code></a>（<a href="https://github.com/langgenius/dify-plugins/pull/4521">#4521</a>）与 <a href="https://marketplace.dify.ai/plugins/athrunchen/ainestra_multimodal"><code>ainestra_multimodal</code></a>（<a href="https://github.com/langgenius/dify-plugins/pull/4518">#4518</a>），合入 <a href="https://github.com/Comfy-Org/ComfyUI-Manager/pull/3804"><strong>ComfyUI-Manager</strong>（17.2K★，#3804）</a>，支持 <code>hermes plugins install ainestra</code> 与 <a href="https://github.com/AthrunChen/sillytavern-ainestra-cloud"><strong>SillyTavern 1.20+ 扩展</strong> <code>v1.0.0</code></a>。</p></div>
      <div class="card"><h3>全球官方 MCP（5 项）、ToolSDK 与多架构 GHCR</h3><p>全线 5 仓覆盖 <a href="https://registry.modelcontextprotocol.io/v0.1/servers?search=AthrunChen">官方 MCP Registry</a>、Glama 及多架构 <code>ghcr.io</code> 镜像（<code>v1.4.0</code> 安全加固），并已合入 <a href="https://github.com/toolsdk-ai/toolsdk-mcp-registry/pull/2480">ToolSDK MCP Registry（#2480/#2489）</a>、TensorBlock 与 Awesome MCP/Skills。</p></div>
    </div>

    <h2>四大核心省钱策略</h2>
    <div class="grid">
      <div class="card"><h3>1. 分层路由架构</h3><p>架构设计与疑难排障用 <code>claude-opus-5-6</code> / <code>claude-sonnet-5-6</code> / <code>gpt-6.3-astra</code>；日常改代码、补单测、写文档切换 <code>deepseek-v4.1-flash</code> / <code>gemini-3.8-flash</code> / <code>glm-5.3-flash</code> / <code>kimi-k2.7-code</code>，整体月账单立省 60%–85%。</p></div>
      <div class="card"><h3>2. 稳住 Prompt Cache 前缀</h3><p>避免在 System Prompt 顶部注入动态时间戳或每次变化的摘要；配合 <code>prompt-cache-radar</code> 实时观测缓存命中率。</p></div>
      <div class="card"><h3>3. 清理冗余 MCP 工具定义</h3><p>开启过多 MCP Server 会导致每轮对话白烧 2–4 万 Token；用 <code>mcp-tool-token-budget</code> 审计并按需开启。</p></div>
      <div class="card"><h3>4. 多模态异步任务先估价再提交</h3><p>视频生成先调 <code>POST /v1/videos/estimate</code> 确认预估费用，再异步提交轮询，避免超时重试造成重复计费。</p></div>
    </div>
  `;

  const pricingBody = `
    <section class="hero">
      <h1>Live Multimodal &amp; LLM API Pricing Matrix</h1>
      <p>Automatically rebuilt from Ainestra Cloud's public unauthenticated pricing catalog (<code>${escapeHtml(sanitized.catalog_updated_at)}</code>). Covers text, prompt caching, and unified protocol notes across OpenAI, Anthropic, and Gemini wire formats.</p>
      <div class="cta-row">
        <a class="btn primary" href="${AINESTRA_PRICING}">Official Live Pricing Page</a>
        <a class="btn" href="${AINESTRA_DOCS}">Protocol Reference</a>
      </div>
    </section>
    ${renderHtmlPricingTable(sanitized, false)}
    ${renderCalculatorHtml(sanitized, false)}
    ${renderHtmlBenchmarkTables(benchmarks, false)}
    <h2>Protocol &amp; Endpoint Quick Reference</h2>
    <div class="table-wrap"><table>
      <thead><tr><th>Capability</th><th>Base URL / Endpoint</th><th>Compatible SDKs &amp; Clients</th></tr></thead>
      <tbody>
        <tr><td>OpenAI Chat &amp; Responses</td><td><code>https://api.ainestracloud.com/v1</code></td><td>OpenAI SDK, Codex CLI, Cline, DeepChat, LangChain, Promptfoo</td></tr>
        <tr><td>Anthropic Messages</td><td><code>https://api.ainestracloud.com</code></td><td>Anthropic SDK, Claude Code, ChatAnthropic</td></tr>
        <tr><td>Image Generation &amp; Edit</td><td><code>POST /v1/images/generations</code></td><td>OpenAI Images SDK, Promptfoo, Storyboard Asset Kit</td></tr>
        <tr><td>Async Video &amp; Estimate</td><td><code>POST /v1/videos/estimate</code> · <code>/v1/videos</code></td><td>Ainestra CLI, Toonflow Media Bridge, HyperFrames AI Assets</td></tr>
      </tbody>
    </table></div>
  `;

  const troubleRows = TROUBLESHOOTING_ITEMS.map(
    (it) => `<tr>
      <td><strong>${escapeHtml(it.tool)}</strong></td>
      <td>${escapeHtml(it.symptom)}</td>
      <td style="white-space:normal;min-width:220px">${escapeHtml(it.cause)}</td>
      <td style="white-space:normal;min-width:260px">${escapeHtml(it.fix)}</td>
    </tr>`
  ).join("\n");

  const troubleBody = `
    <section class="hero">
      <h1>Coding Agent &amp; API Gateway Troubleshooting Playbook</h1>
      <p>Actionable diagnostics for the most common <code>401</code>, <code>404</code>, cache-miss, context-bloat, and async-timeout issues across Claude Code, Codex CLI, Cline, DeepChat, and MCP tool stacks.</p>
      <div class="cta-row">
        <a class="btn primary" href="https://github.com/AthrunChen/coding-agent-env-setup">Run Automated Env Doctor</a>
        <a class="btn" href="${AINESTRA_DOCS}">Official Client Guides</a>
      </div>
    </section>
    <div class="table-wrap"><table>
      <thead><tr><th>Client / Stack</th><th>Symptom</th><th>Root Cause</th><th>Verified Fix</th></tr></thead>
      <tbody>${troubleRows}</tbody>
    </table></div>
  `;

  fs.writeFileSync(
    path.join(outDir, "index.html"),
    layoutHtml({
      title: "AI API Pricing Benchmarks & Coding Agent Handbook (Live)",
      description:
        "Live public AI API pricing comparison for Claude, GPT, DeepSeek, GLM, and Kimi plus Claude Code, Codex CLI, Cline, and MCP cost-saving troubleshooting guides.",
      canonical: `${SITE_URL}/`,
      lang: "en",
      jsonLd: faqJsonLd,
      bodyHtml: enBody,
      basePrefix: ".",
    })
  );

  fs.writeFileSync(
    path.join(outDir, "zh", "index.html"),
    layoutHtml({
      title: "AI API 公开价格对比与 Coding Agent 省钱排障手册",
      description:
        "每日同步公开定价接口的 AI API 价格对比表与 Claude Code、Codex CLI、Cline、DeepChat 排障省钱指南。",
      canonical: `${SITE_URL}/zh/`,
      lang: "zh-Hans",
      jsonLd: faqJsonLd,
      bodyHtml: zhBody,
      basePrefix: "..",
    })
  );

  fs.writeFileSync(
    path.join(outDir, "pricing", "index.html"),
    layoutHtml({
      title: "Live AI API Token & Cache Pricing Matrix — Handbook",
      description:
        "Compare live public input, output, and prompt-cache token pricing across Anthropic Claude, OpenAI GPT, DeepSeek, GLM, and Kimi.",
      canonical: `${SITE_URL}/pricing/`,
      lang: "en",
      bodyHtml: pricingBody,
      basePrefix: "..",
    })
  );

  fs.writeFileSync(
    path.join(outDir, "troubleshooting", "index.html"),
    layoutHtml({
      title: "Coding Agent Troubleshooting Playbook — Claude Code, Codex, Cline & MCP",
      description:
        "Fix 401/404 base URL errors, prompt-cache misses, MCP tool token bloat, and async multimodal timeouts in minutes.",
      canonical: `${SITE_URL}/troubleshooting/`,
      lang: "en",
      jsonLd: faqJsonLd,
      bodyHtml: troubleBody,
      basePrefix: "..",
    })
  );

  const datasetJsonLd = {
    "@context": "https://schema.org",
    "@type": "Dataset",
    name: "Ainestra Cloud Protocol Passthrough, Prompt-Cache Hit & Public Pricing Benchmark Dataset",
    description:
      "Reproducible open-source benchmark measuring multi-protocol AI gateway routes (OpenAI Chat/Responses, Anthropic Messages, Gemini v1beta, Image/Video/Music/3D) and 0%-90% prompt-cache monthly cost curves.",
    url: `${SITE_URL}/benchmarks/`,
    license: "https://opensource.org/licenses/MIT",
    dateModified: benchmarks.measured_at_utc,
    creator: { "@type": "Organization", name: "Ainestra Cloud Open-Source Benchmarks" },
    distribution: [
      {
        "@type": "DataDownload",
        encodingFormat: "application/json",
        contentUrl: `${SITE_URL}/data/live-benchmarks.json`,
      },
      {
        "@type": "DataDownload",
        encodingFormat: "application/json",
        contentUrl: `${SITE_URL}/data/public-pricing.json`,
      },
    ],
  };

  const benchBody = `
    <section class="hero">
      <h1>Protocol Passthrough, Prompt-Cache Hit &amp; Cost Live Benchmarks</h1>
      <p>Automated, zero-credential verification of 4 native LLM wire protocols plus 4 multimodal endpoints alongside deterministic 0%&ndash;90% prompt-cache cost reduction curves computed directly from the public pricing feed. Every number is backed by machine-readable JSON (<a href="../data/live-benchmarks.json"><code>live-benchmarks.json</code></a>) and reproducible locally.</p>
      <div class="cta-row">
        <a class="btn primary" href="${AINESTRA_HOME}">Get Unified API Key</a>
        <a class="btn" href="${AINESTRA_STATUS}">Official Live Status Page</a>
        <a class="btn" href="../data/live-benchmarks.json">Download Benchmark JSON</a>
      </div>
    </section>
    ${renderHtmlBenchmarkTables(benchmarks, false)}
    <h2>Reproduce These Benchmarks Locally</h2>
    <pre><code>git clone ${REPO_URL}.git
cd ai-api-pricing-and-coding-agent-handbook
npm run benchmark   # Live 10-endpoint protocol probes + public pricing cache-curve refresh
npm test            # Offline deterministic validation suite</code></pre>
  `;

  fs.writeFileSync(
    path.join(outDir, "benchmarks", "index.html"),
    layoutHtml({
      title: "Protocol Passthrough, Prompt-Cache Hit & Cost Live Benchmarks — Handbook",
      description:
        "Reproducible live probes across OpenAI Chat/Responses, Anthropic Messages, Gemini v1beta, and multimodal routes plus 0%-90% prompt-cache monthly cost curves.",
      canonical: `${SITE_URL}/benchmarks/`,
      lang: "en",
      jsonLd: datasetJsonLd,
      bodyHtml: benchBody,
      basePrefix: "..",
    })
  );

  const todayDate = (benchmarks.measured_at_utc || sanitized.catalog_updated_at).slice(0, 10) || "2026-12-26";
  const urls = [
    `${SITE_URL}/`,
    `${SITE_URL}/zh/`,
    `${SITE_URL}/benchmarks/`,
    `${SITE_URL}/pricing/`,
    `${SITE_URL}/troubleshooting/`,
  ];
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${u}</loc><lastmod>${todayDate}</lastmod></url>`).join("\n")}
</urlset>
`;
  fs.writeFileSync(path.join(outDir, "sitemap.xml"), sitemap);
  fs.writeFileSync(
    path.join(outDir, "robots.txt"),
    `User-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n`
  );
  fs.writeFileSync(
    path.join(outDir, "llms.txt"),
    [
      "# AI API Pricing & Coding Agent Handbook",
      "",
      "> Open-source bilingual handbook tracking live public LLM API token pricing, prompt-cache cost recipes, and Coding Agent troubleshooting for Claude Code, Codex CLI, Cursor, Cline, and Gemini CLI.",
      "",
      "## Handbook Pages",
      `- [English Handbook](${SITE_URL}/)`,
      `- [Chinese Handbook](${SITE_URL}/zh/)`,
      `- [Live Protocol & Cache Benchmarks](${SITE_URL}/benchmarks/)`,
      `- [Machine-Readable Benchmark JSON](${SITE_URL}/data/live-benchmarks.json)`,
      `- [Live Pricing Matrix](${SITE_URL}/pricing/)`,
      `- [Troubleshooting Playbook](${SITE_URL}/troubleshooting/)`,
      `- [GitHub Repository](${REPO_URL})`,
      "",
      "## Canonical Ainestra Cloud Discovery Stack",
      `- [Official LLMs.txt](https://ainestracloud.com/llms.txt)`,
      `- [Full 31-Doc Knowledge Base (Single Markdown)](https://docs.ainestracloud.com/llms-full.txt)`,
      `- [Autonomous Agent Setup Guide](https://ainestracloud.com/agents.md)`,
      `- [MCP Server Discovery Manifest (JSON)](https://ainestracloud.com/.well-known/mcp.json) — \`npx -y github:AthrunChen/ainestra-multimodal-mcp\``,
      `- [Agent Card (JSON)](https://ainestracloud.com/.well-known/agent-card.json)`,
      `- [Ainestra Cloud API Docs](${AINESTRA_DOCS})`,
      `- [Get API Key](https://api.ainestracloud.com/home?utm_source=github&utm_medium=oss&utm_campaign=ai-api-pricing-handbook-llms)`,
      "",
      "## Sibling Playbooks",
      "- [Multimodal AI Workflow Playbook](https://athrunchen.github.io/multimodal-ai-workflow-playbook/)",
      "- [MCP & Agent Gateway Field Guide](https://athrunchen.github.io/mcp-and-agent-gateway-field-guide/)",
      "",
    ].join("\n")
  );
  fs.writeFileSync(path.join(outDir, ".nojekyll"), "");
}
