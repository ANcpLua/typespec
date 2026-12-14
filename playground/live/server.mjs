#!/usr/bin/env bun
/**
 * Instant local browser + HTTP live TypeSpec 1.19 syntax-check playground.
 * Powered by Bun.serve + playground/live/check.mjs (zero external UI dependencies).
 *
 * Usage:
 *   bun run playground/live/server.mjs              # http://127.0.0.1:4190
 *   PORT=4200 bun run playground/live/server.mjs
 *   bun run playground/live/server.mjs --smoke      # start on ephemeral port, POST /api/check, exit 0
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { evaluateTypeSpec } from "./check.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../..");

const PRESET_SPECS = [
  { id: "scratch", label: "Playfield scratch.tsp", path: "playground/live/scratch.tsp", features: [] },
  { id: "02-int64", label: "02: @encode(string) int64 defaults", path: "playground/02-encoded-int64-defaults/main.tsp", features: [] },
  { id: "03-schema", label: "03: JSON Schema 1.19 + OpenAPI 3.2", path: "playground/03-json-schema-nullable-and-filenames/main.tsp", features: [] },
  { id: "04-doc", label: "04: DocData.sourceTarget + @@doc", path: "playground/04-doc-sourcetarget-lint/main.tsp", features: [] },
  { id: "05-unions", label: "05: typeref + union extends (C# 15)", path: "playground/05-typeref-and-csharp15-unions/main.tsp", features: ["auto-decorators", "typeref", "union-extends"] },
  { id: "06-traps", label: "06: Emitter traps & guardrails", path: "playground/06-emitter-traps-guardrails/main.tsp", features: [] },
];

async function loadPresets() {
  const out = [];
  for (const preset of PRESET_SPECS) {
    try {
      const code = await readFile(resolve(repoRoot, preset.path), "utf8");
      out.push({ ...preset, code });
    } catch {
      // Skip preset if not present yet
    }
  }
  return out;
}

const HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>TypeSpec 1.19 Instant Live Syntax-Check Playground</title>
<style>
  :root { color-scheme: dark; --bg: #0d1117; --panel: #161b22; --border: #30363d; --fg: #e6edf3; --muted: #8b949e; --ok: #3fb950; --warn: #d29922; --err: #f85149; --accent: #58a6ff; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; background: var(--bg); color: var(--fg); height: 100vh; display: flex; flex-direction: column; }
  header { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; padding: 10px 14px; border-bottom: 1px solid var(--border); background: var(--panel); }
  header h1 { font-size: 14px; margin: 0; color: var(--accent); }
  select, button, label { font: inherit; font-size: 12px; }
  select, button { background: var(--bg); color: var(--fg); border: 1px solid var(--border); border-radius: 5px; padding: 4px 8px; cursor: pointer; }
  button:hover { border-color: var(--accent); }
  .pill { padding: 3px 8px; border-radius: 999px; font-size: 11px; font-weight: 700; }
  .ok { background: #132d1c; color: var(--ok); border: 1px solid var(--ok); }
  .fail { background: #331417; color: var(--err); border: 1px solid var(--err); }
  .features { display: flex; flex-wrap: wrap; gap: 8px; padding: 6px 14px; border-bottom: 1px solid var(--border); background: #11161d; font-size: 11px; color: var(--muted); }
  .features label { display: inline-flex; align-items: center; gap: 4px; cursor: pointer; }
  main { flex: 1; display: grid; grid-template-columns: 1fr 1fr; min-height: 0; }
  textarea { width: 100%; height: 100%; resize: none; border: 0; border-right: 1px solid var(--border); padding: 14px; background: var(--bg); color: var(--fg); font: 13px/1.5 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; outline: none; tab-size: 2; }
  .right { display: flex; flex-direction: column; min-height: 0; }
  .tabs { display: flex; gap: 2px; padding: 6px 10px 0; border-bottom: 1px solid var(--border); background: var(--panel); overflow-x: auto; }
  .tab { border: 1px solid transparent; border-bottom: 0; border-radius: 5px 5px 0 0; padding: 5px 10px; background: transparent; color: var(--muted); }
  .tab.active { background: var(--bg); color: var(--fg); border-color: var(--border); }
  pre { flex: 1; margin: 0; padding: 14px; overflow: auto; font-size: 12px; line-height: 1.45; white-space: pre-wrap; word-break: break-word; }
  .diag-err { color: var(--err); }
  .diag-warn { color: var(--warn); }
</style>
</head>
<body>
<header>
  <h1>TypeSpec 1.19 Live Playground</h1>
  <select id="preset"></select>
  <select id="emit">
    <option value="both">Emit: JSON Schema + OpenAPI 3.2</option>
    <option value="json-schema">Emit: JSON Schema 1.19</option>
    <option value="openapi3">Emit: OpenAPI 3.2.0</option>
    <option value="none">Emit: none (syntax only)</option>
  </select>
  <label><input type="checkbox" id="strict" /> --strict</label>
  <button id="run">Check now</button>
  <span id="status" class="pill ok">ready</span>
</header>
<div class="features" id="features"></div>
<main>
  <textarea id="editor" spellcheck="false"></textarea>
  <section class="right">
    <nav class="tabs" id="tabs">
      <button class="tab active" data-tab="overview">Diagnostics &amp; Guardrails</button>
      <button class="tab" data-tab="csharp">C# 15</button>
      <button class="tab" data-tab="ts">TypeScript 7.1</button>
      <button class="tab" data-tab="graph">TypeGraph</button>
      <button class="tab" data-tab="emitted">JSON Schema / OpenAPI 3.2</button>
    </nav>
    <pre id="output">Loading presets...</pre>
  </section>
</main>
<script type="module">
const editor = document.getElementById("editor");
const presetSel = document.getElementById("preset");
const emitSel = document.getElementById("emit");
const strictBox = document.getElementById("strict");
const featuresBox = document.getElementById("features");
const statusEl = document.getElementById("status");
const outputEl = document.getElementById("output");
let presets = [];
let lastResult = null;
let activeTab = "overview";
let timer = null;

function selectedFeatures() {
  return [...featuresBox.querySelectorAll("input:checked")].map((el) => el.value);
}

function setFeatures(list) {
  const set = new Set(list);
  for (const el of featuresBox.querySelectorAll("input")) el.checked = set.has(el.value);
}

function render() {
  if (!lastResult) return;
  statusEl.textContent = (lastResult.ok ? "OK" : "FAIL") + " · " + lastResult.elapsedMs + " ms";
  statusEl.className = "pill " + (lastResult.ok ? "ok" : "fail");
  if (activeTab === "overview") {
    const lines = [];
    lines.push("Diagnostics: " + lastResult.errors.length + " error(s), " + lastResult.warnings.length + " warning(s)");
    for (const d of lastResult.diagnostics) lines.push("  [" + d.severity.toUpperCase() + "] " + d.formatted.trim());
    lines.push("");
    lines.push("Emitter Guardrails (" + lastResult.inspected.guardrails.length + "):");
    if (lastResult.inspected.guardrails.length === 0) lines.push("  0 issues — clean for nami C# 15 & TS 7.1 emitters");
    for (const g of lastResult.inspected.guardrails) lines.push("  ! " + g);
    outputEl.textContent = lines.join("\\n");
  } else if (activeTab === "csharp") {
    outputEl.textContent = lastResult.inspected.csharpPreview || "(no C# 15 types emitted)";
  } else if (activeTab === "ts") {
    outputEl.textContent = lastResult.inspected.tsPreview || "(no TypeScript 7.1 types emitted)";
  } else if (activeTab === "graph") {
    const { scalars, models, unions, enums, versions, routes } = lastResult.inspected;
    outputEl.textContent = JSON.stringify({ versions, scalars, unions, models, enums, routes }, null, 2);
  } else if (activeTab === "emitted") {
    const entries = Object.entries(lastResult.emitted).sort(([a], [b]) => a.localeCompare(b));
    outputEl.textContent = entries.length === 0
      ? "(no artifacts emitted)"
      : entries.map(([k, v]) => "=== " + k + " ===\\n" + v.trimEnd()).join("\\n\\n");
  }
}

async function checkNow() {
  statusEl.textContent = "checking...";
  const res = await fetch("/api/check", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      code: editor.value,
      emit: emitSel.value,
      strict: strictBox.checked,
      features: selectedFeatures(),
    }),
  });
  lastResult = await res.json();
  render();
}

function scheduleCheck() {
  clearTimeout(timer);
  timer = setTimeout(checkNow, 120);
}

const init = await (await fetch("/api/presets")).json();
presets = init.presets;
for (const name of init.features) {
  const label = document.createElement("label");
  label.innerHTML = '<input type="checkbox" value="' + name + '" /> ' + name;
  label.querySelector("input").addEventListener("change", checkNow);
  featuresBox.appendChild(label);
}
for (const p of presets) {
  const opt = document.createElement("option");
  opt.value = p.id;
  opt.textContent = p.label;
  presetSel.appendChild(opt);
}
presetSel.addEventListener("change", () => {
  const chosen = presets.find((p) => p.id === presetSel.value);
  if (!chosen) return;
  editor.value = chosen.code;
  setFeatures(chosen.features || []);
  checkNow();
});
editor.addEventListener("input", scheduleCheck);
emitSel.addEventListener("change", checkNow);
strictBox.addEventListener("change", checkNow);
document.getElementById("run").addEventListener("click", checkNow);
for (const btn of document.querySelectorAll(".tab")) {
  btn.addEventListener("click", () => {
    for (const b of document.querySelectorAll(".tab")) b.classList.remove("active");
    btn.classList.add("active");
    activeTab = btn.dataset.tab;
    render();
  });
}

if (presets[0]) {
  editor.value = presets[0].code;
  setFeatures(presets[0].features || []);
  await checkNow();
}
</script>
</body>
</html>`;

const smoke = process.argv.includes("--smoke");
const port = smoke ? 0 : Number(process.env.PORT ?? 4190);
const presets = await loadPresets();
const probeMeta = await evaluateTypeSpec({
  file: null,
  code: "namespace Boot; model Ok { ok: boolean; }",
  stdin: false,
  features: [],
  emit: "none",
  types: false,
  csharp: false,
  ts: false,
  typeInfo: null,
  strict: false,
  bare: true,
});

const server = Bun.serve({
  hostname: "127.0.0.1",
  port,
  async fetch(req) {
    const url = new URL(req.url);
    if (req.method === "GET" && url.pathname === "/") {
      return new Response(HTML, { headers: { "content-type": "text/html; charset=utf-8" } });
    }
    if (req.method === "GET" && url.pathname === "/api/presets") {
      return Response.json({ features: probeMeta.availableFeatures, presets });
    }
    if (req.method === "POST" && url.pathname === "/api/check") {
      try {
        const body = await req.json();
        const result = await evaluateTypeSpec({
          file: null,
          code: typeof body.code === "string" ? body.code : "",
          stdin: false,
          features: Array.isArray(body.features) ? body.features : [],
          emit: ["both", "json-schema", "openapi3", "none"].includes(body.emit) ? body.emit : "both",
          types: true,
          csharp: true,
          ts: true,
          typeInfo: typeof body.typeInfo === "string" && body.typeInfo.length > 0 ? body.typeInfo : null,
          strict: Boolean(body.strict),
          bare: Boolean(body.bare),
        });
        return Response.json(result);
      } catch (err) {
        return Response.json({ ok: false, error: String(err?.message ?? err) }, { status: 400 });
      }
    }
    return new Response("Not Found", { status: 404 });
  },
});

if (smoke) {
  try {
    const base = `http://127.0.0.1:${server.port}`;
    const htmlRes = await fetch(base);
    assert.equal(htmlRes.status, 200);
    const presetsRes = await (await fetch(`${base}/api/presets`)).json();
    assert.ok(presetsRes.features.length === 6);
    assert.ok(presetsRes.presets.length >= 1);

    const checkRes = await (await fetch(`${base}/api/check`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        code: presetsRes.presets[0].code,
        emit: "both",
        features: [],
        strict: true,
      }),
    })).json();
    assert.equal(checkRes.ok, true, JSON.stringify(checkRes.errors));
    assert.ok(checkRes.inspected.csharpPreview.includes("public readonly union EngineEvent"));
    assert.ok(checkRes.inspected.tsPreview.includes("export type EngineEvent ="));
    const oaKey = Object.keys(checkRes.emitted).find((k) => k.endsWith("openapi.json"));
    assert.ok(oaKey, "Expected OpenAPI 3.2.0 artifact");
    const oa = JSON.parse(checkRes.emitted[oaKey]);
    assert.equal(oa.openapi, "3.2.0");

    console.log("PASS playground/live/server:", {
      presetsLoaded: presetsRes.presets.length,
      elapsedMs: checkRes.elapsedMs,
      openapiVersion: oa.openapi,
      emittedFiles: Object.keys(checkRes.emitted).length,
    });
  } finally {
    server.stop(true);
  }
} else {
  console.log(`TypeSpec 1.19 Live Playground listening on http://127.0.0.1:${server.port}`);
}
