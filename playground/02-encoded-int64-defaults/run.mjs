import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile, rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { NodeHost, compile, resolveCompilerOptions } from "@typespec/compiler";

const dir = dirname(fileURLToPath(import.meta.url));
const entrypoint = resolve(dir, "main.tsp");
const outDir = resolve(dir, "tsp-output");

await rm(outDir, { recursive: true, force: true });

const [options, configDiags] = await resolveCompilerOptions(NodeHost, {
  cwd: dir,
  entrypoint,
});
assert.equal(configDiags.length, 0, `Config diagnostics: ${configDiags.map((d) => d.message).join("; ")}`);

const program = await compile(NodeHost, entrypoint, options);
const errors = program.diagnostics.filter((d) => d.severity === "error");
assert.equal(errors.length, 0, `Compile errors: ${errors.map((e) => e.message).join("; ")}`);

const schemaPath = resolve(outDir, "json-schema", "TelemetryPayload.schema.json");
const schema = JSON.parse(await readFile(schemaPath, "utf8"));
const props = schema.properties;

// 1. Direct property @encode(string) above 2^53 -> TypeSpec 1.19 emits exact string
assert.equal(props.bigId.type, "string");
assert.equal(props.bigId.default, "9007199254740993");
assert.equal(typeof props.bigId.default, "string");

// 2. Own scalar carries @encode(string) -> TypeSpec 1.19 emits exact string
assert.equal(props.ownDuration.default, "42");
assert.equal(typeof props.ownDuration.default, "string");

// 3. Nullable property with direct @encode(string) -> exact string on outer node
assert.equal(props.optLimit.default, "7");
assert.equal(typeof props.optLimit.default, "string");

// 4. EMPIRICAL 1.19.0 BUG: derived scalar inheriting @encode(string) STILL emits JSON number!
assert.equal(
  typeof props.derivedDuration.default,
  "number",
  `Expected TypeSpec 1.19.0 derived-scalar default to still be a JSON number, got: ${JSON.stringify(props.derivedDuration)}`,
);
assert.equal(props.derivedDuration.default, 5);

// 5. Prove why int64 MUST be string-encoded for JS/TS consumers
assert.notEqual(
  String(Number("9007199254740993")),
  "9007199254740993",
  "Unquoted JS Number loses precision above 2^53 - 1",
);

// 6. Execute real .NET 11 AOT-ready C# round-trip demo
const csproj = resolve(dir, "csharp", "EncodedInt64Demo.csproj");
const hasHeavy = spawnSync("which", ["heavy"], { encoding: "utf8" }).status === 0;
const cmd = hasHeavy ? "heavy" : "dotnet";
const args = hasHeavy ? ["dotnet", "run", "--project", csproj] : ["run", "--project", csproj];
const csRun = spawnSync(cmd, args, { encoding: "utf8" });
assert.equal(csRun.status, 0, `C# demo failed:\n${csRun.stdout}\n${csRun.stderr}`);
assert.ok(csRun.stdout.includes("CSHARP_OK"), `Unexpected C# output: ${csRun.stdout}`);

console.log("PASS 02-encoded-int64-defaults:", {
  bigIdDefault: props.bigId.default,
  ownDurationDefault: props.ownDuration.default,
  optLimitDefault: props.optLimit.default,
  derivedScalarBugConfirmed: {
    value: props.derivedDuration.default,
    typeof: typeof props.derivedDuration.default,
  },
  jsPrecisionLostIfUnquoted: String(Number("9007199254740993")),
  csharpLine: csRun.stdout.trim(),
});
