import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  NodeHost,
  compile,
  getAutoDecoratorValue,
  navigateProgram,
  resolveCompilerOptions,
} from "@typespec/compiler";

const dir = dirname(fileURLToPath(import.meta.url));
const entrypoint = resolve(dir, "main.tsp");

const [options, configDiags] = await resolveCompilerOptions(NodeHost, {
  cwd: dir,
  entrypoint,
  overrides: { noEmit: true, warningAsError: true },
});
assert.equal(configDiags.length, 0, `Config diagnostics: ${configDiags.map((d) => d.message).join("; ")}`);

const program = await compile(NodeHost, entrypoint, options);
const errors = program.diagnostics.filter((d) => d.severity === "error");
assert.equal(errors.length, 0, `Compile errors: ${errors.map((e) => `${e.code}: ${e.message}`).join("; ")}`);

// --- Probe A & B2: inspect typeref(SpanRow.traceId) from @@indexColumns ---
let spanRowModel;
const unions = new Map();
navigateProgram(program, {
  model(m) {
    if (m.namespace?.name === "NeonUnions" && m.name === "SpanRow") spanRowModel = m;
  },
  union(u) {
    if (u.namespace?.name === "NeonUnions") unions.set(u.name, u);
  },
});

assert.ok(spanRowModel, "SpanRow model not found");
const indexMeta = getAutoDecoratorValue(program, "NeonUnions.indexColumns", spanRowModel);
if (!indexMeta || !Array.isArray(indexMeta.cols)) {
  assert.fail(`Expected indexMeta.cols array, got keys=${indexMeta ? Object.keys(indexMeta).join(",") : "undefined"}`);
}

const resolvedColumns = indexMeta.cols.map((v) => ({
  valueKind: v.valueKind,
  targetKind: v.target.kind,
  targetName: v.target.name,
  ownerModel: v.target.model?.name ?? null,
}));
assert.deepEqual(resolvedColumns, [
  { valueKind: "TypeRefValue", targetKind: "ModelProperty", targetName: "traceId", ownerModel: "SpanRow" },
  { valueKind: "TypeRefValue", targetKind: "ModelProperty", targetName: "startedAtNs", ownerModel: "SpanRow" },
]);

// Helper for virtual in-memory probes sharing this project's tspconfig.yaml
async function compileVirtual(fileName, content) {
  const virtualPath = resolve(dir, fileName);
  const host = {
    ...NodeHost,
    readFile: async (p) =>
      p === virtualPath
        ? {
            text: content,
            path: p,
            getLineStarts: () => [0],
            getLineAndCharacterOfPosition: () => ({ line: 0, character: 0 }),
          }
        : NodeHost.readFile(p),
    stat: async (p) => (p === virtualPath ? { isFile: () => true, isDirectory: () => false } : NodeHost.stat(p)),
  };
  const [vOpts] = await resolveCompilerOptions(host, {
    cwd: dir,
    entrypoint: virtualPath,
    overrides: { noEmit: true },
  });
  return compile(host, virtualPath, vOpts);
}

// --- Probe B1 (empirical N114 question): does a model's OWN @indexColumns(typeref(Self.prop)) work? ---
const selfProg = await compileVirtual(
  "self-ref-probe.tsp",
  [
    "using TypeSpec.Reflection;",
    "namespace SelfRefProbe;",
    "auto dec indexColumns(target: Model, ...cols: valueof TypeRef[]);",
    "@indexColumns(typeref(SelfRow.id))",
    "model SelfRow { id: string; }",
  ].join("\n"),
);
const selfErrors = selfProg.diagnostics.filter((d) => d.severity === "error");
assert.equal(selfErrors.length, 0, `Expected self-referencing @indexColumns(typeref(SelfRow.id)) to compile with 0 errors, got: ${selfErrors.map((e) => e.message).join("; ")}`);
let selfRowResolved = null;
navigateProgram(selfProg, {
  model(m) {
    if (m.name === "SelfRow") {
      const val = getAutoDecoratorValue(selfProg, "SelfRefProbe.indexColumns", m);
      selfRowResolved = val?.cols?.map((c) => ({
        valueKind: c.valueKind,
        targetKind: c.target?.kind,
        targetName: c.target?.name,
        ownerModel: c.target?.model?.name ?? null,
      }));
    }
  },
});
assert.deepEqual(selfRowResolved, [
  { valueKind: "TypeRefValue", targetKind: "ModelProperty", targetName: "id", ownerModel: "SelfRow" },
]);

// --- Negative probe for `union-extends`: variant NOT assignable to baseType MUST fail with `unassignable` ---
const badUnionProg = await compileVirtual(
  "bad-union-extends.tsp",
  [
    "namespace BadUnionExtends;",
    "model Envelope { tag: string; }",
    "model Good extends Envelope { tag: \"good\"; }",
    "model Rogue { oops: int32; }",
    "union StrictResult extends Envelope { good: Good, rogue: Rogue }",
  ].join("\n"),
);
assert.ok(
  badUnionProg.diagnostics.some((d) => d.code === "unassignable"),
  `Expected unassignable on rogue variant, got: ${badUnionProg.diagnostics.map((d) => d.code).join(", ")}`,
);

// --- Inspect valid `union-extends` baseType + variants ---
const extUnion = unions.get("ExtendedQueryResult");
assert.ok(extUnion, "ExtendedQueryResult union not found");
assert.equal(extUnion.baseType?.name, "QueryEnvelope", "Expected union.baseType to be QueryEnvelope");

const allVariants = [...extUnion.variants.entries()].map(([name, variant]) => ({
  name: String(name),
  type: variant.type,
}));
assert.deepEqual(
  allVariants.map((v) => v.name),
  ["ok", "notFound", "rateLimited"],
);

// --- Emit real C# 15 union + records from TypeSpec AST ---
function toPascal(s) {
  return s[0].toUpperCase() + s.slice(1);
}
function csType(t) {
  if (t.kind === "Scalar") {
    if (t.name === "string") return "string";
    if (t.name === "int32") return "int";
    if (t.name === "int64") return "long";
  }
  if (t.kind === "String") return "string";
  return t.name;
}

const variantModels = allVariants.map((v) => v.type);
const csLines = [
  "// <auto-generated by playground/05-typeref-and-csharp15-unions/run.mjs />",
  "#nullable enable",
  "namespace NeonUnions.Generated;",
  "",
  ...variantModels.map((m) => {
    // Emit concrete payload properties (skip fixed literal discriminator `tag`)
    const ctorParams = [...m.properties.values()]
      .filter((p) => p.name !== "tag")
      .map((p) => `${csType(p.type)} ${toPascal(p.name)}`)
      .join(", ");
    return `public sealed record ${m.name}(${ctorParams});`;
  }),
  "",
  `public readonly union ExtendedQueryResult(${variantModels.map((m) => m.name).join(", ")});`,
  "",
];
await writeFile(resolve(dir, "csharp", "GeneratedUnions.g.cs"), csLines.join("\n"), "utf8");

// --- Emit real TypeScript discriminated union from the same TypeSpec AST ---
function tsType(t) {
  if (t.kind === "Scalar") {
    if (t.name === "string") return "string";
    if (t.name === "int32" || t.name === "int64") return "number";
  }
  if (t.kind === "String") return JSON.stringify(t.value);
  return t.name;
}
const tsDir = resolve(dir, "ts");
await mkdir(tsDir, { recursive: true });
const tsLines = [
  "// <auto-generated by playground/05-typeref-and-csharp15-unions/run.mjs />",
  ...allVariants.map((v) => {
    const fields = [...v.type.properties.values()]
      .map((p) => `  readonly ${p.name}: ${tsType(p.type)};`)
      .join("\n");
    return `export interface ${v.type.name} {\n${fields}\n}`;
  }),
  "",
  `export type ExtendedQueryResult = ${allVariants.map((v) => v.type.name).join(" | ")};`,
  "",
  "export function describeResult(r: ExtendedQueryResult): string {",
  "  switch (r.tag) {",
  '    case "ok": return `ok:${r.rowCount}@${r.elapsedMs}ms`;',
  '    case "notFound": return `notFound:${r.traceId.slice(0, 8)}`;',
  '    case "rateLimited": return `rateLimited:${r.retryAfterSec}s`;',
  "    default: {",
  "      const _exhaustive: never = r;",
  "      throw new Error(`Unhandled variant: ${JSON.stringify(_exhaustive)}`);",
  "    }",
  "  }",
  "}",
  "",
];
const tsOutPath = resolve(tsDir, "generated-unions.ts");
await writeFile(tsOutPath, tsLines.join("\n"), "utf8");

// Import and run generated TS directly in Bun!
const tsMod = await import(`${tsOutPath}?t=${Date.now()}`);
const tsSummary = [
  tsMod.describeResult({ tag: "ok", rowCount: 42, elapsedMs: 7 }),
  tsMod.describeResult({ tag: "notFound", traceId: "0af7651916cd43dd8448eb211c80319c" }),
  tsMod.describeResult({ tag: "rateLimited", retryAfterSec: 15 }),
].join(" | ");
assert.equal(tsSummary, "ok:42@7ms | notFound:0af76519 | rateLimited:15s");

// Compile and run generated C# 15 union on .NET 11!
const csproj = resolve(dir, "csharp", "UnionDemo.csproj");
const hasHeavy = spawnSync("which", ["heavy"], { encoding: "utf8" }).status === 0;
const cmd = hasHeavy ? "heavy" : "dotnet";
const args = hasHeavy ? ["dotnet", "run", "--project", csproj] : ["run", "--project", csproj];
const csRun = spawnSync(cmd, args, { encoding: "utf8" });
assert.equal(csRun.status, 0, `C# 15 union demo failed:\n${csRun.stdout}\n${csRun.stderr}`);
assert.ok(
  csRun.stdout.includes("CSHARP15_UNIONS_OK ok:42@7ms | notFound:0af76519 | rateLimited:15s | unset"),
  `Unexpected C# 15 output: ${csRun.stdout}`,
);

console.log("PASS 05-typeref-and-csharp15-unions:", {
  probeA_typerefModelProperty: resolvedColumns,
  probeB1_selfDecoratorErrors: selfErrors.map((e) => `${e.code}: ${e.message}`),
  probeB1_selfDecoratorResolved: selfRowResolved,
  unionExtends: {
    baseType: extUnion.baseType.name,
    variantNames: allVariants.map((v) => v.name),
    rogueVariantRejectedWithUnassignable: true,
  },
  tsSummary,
  csharp15Line: csRun.stdout.trim(),
});
