import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const steps = [
  { name: "solution lists every playground file", cmd: ["bun", "run", "playground/solution-check.mjs"] },
  { name: "01-auto-dec-and-mts", cmd: ["bun", "run", "playground/01-auto-dec-and-mts/run.mjs"] },
  { name: "02-encoded-int64-defaults (+ .NET 11 C#)", cmd: ["bun", "run", "playground/02-encoded-int64-defaults/run.mjs"] },
  { name: "03-json-schema-nullable-and-filenames", cmd: ["bun", "run", "playground/03-json-schema-nullable-and-filenames/run.mjs"] },
  { name: "04-doc-sourcetarget-lint", cmd: ["bun", "run", "playground/04-doc-sourcetarget-lint/run.mjs"] },
  { name: "05-typeref-and-csharp15-unions (+ .NET 11 C# 15 + TS)", cmd: ["bun", "run", "playground/05-typeref-and-csharp15-unions/run.mjs"] },
  { name: "06-emitter-traps-guardrails", cmd: ["bun", "run", "playground/06-emitter-traps-guardrails/run.mjs"] },
  { name: "07-advanced-119-features", cmd: ["bun", "run", "playground/07-advanced-119-features/run.mjs"] },
  { name: "live/syntax-matrix (12 probes)", cmd: ["bun", "run", "playground/live/syntax-matrix.mjs"] },
  { name: "live/check --strict --emit both", cmd: ["bun", "run", "playground/live/check.mjs", "--strict", "--emit", "both"] },
  { name: "live/server --smoke (Bun.serve HTTP workbench)", cmd: ["bun", "run", "playground/live/server.mjs", "--smoke"] },
];

const started = performance.now();
let failed = 0;

console.log(`=== Running ${steps.length} TypeSpec 1.19 Playground Verifications ===`);
for (const step of steps) {
  const t0 = performance.now();
  const res = spawnSync(step.cmd[0], step.cmd.slice(1), {
    cwd: root,
    stdio: "inherit",
  });
  const ms = Math.round(performance.now() - t0);
  if (res.status !== 0) {
    console.error(`FAIL ${step.name} (${ms} ms, exit ${res.status})`);
    failed++;
  } else {
    console.log(`OK   ${step.name} (${ms} ms)`);
  }
}

const totalMs = Math.round(performance.now() - started);
if (failed > 0) {
  console.error(`\nFAILED: ${failed}/${steps.length} verification steps failed (${totalMs} ms).`);
  process.exit(1);
}
console.log(`\nALL ${steps.length}/${steps.length} PLAYGROUND VERIFICATIONS PASSED (${totalMs} ms).`);
