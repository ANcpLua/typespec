import assert from "node:assert/strict";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  NodeHost,
  compile,
  navigateProgram,
  resolveCompilerOptions,
  resolveEncodedName,
} from "@typespec/compiler";
import { unsafe_mutateSubgraphWithNamespace } from "@typespec/compiler/experimental";
import { getVersioningMutators } from "@typespec/versioning";

const dir = dirname(fileURLToPath(import.meta.url));
const entrypoint = resolve(dir, "main.tsp");

// 1. Without resolveCompilerOptions / features, experimental constructs fail or warn
const rawProgram = await compile(NodeHost, entrypoint, { noEmit: true });
assert.ok(
  rawProgram.diagnostics.some((d) => d.code === "experimental-feature" || d.code.includes("disabled")),
  `Expected experimental feature diagnostic without tspconfig.yaml, got: ${rawProgram.diagnostics.map((d) => d.code).join(", ")}`,
);

// 2. With tspconfig.yaml (kind: project + all 3 feature flags) + warningAsError: 0 diagnostics
const [options, configDiags] = await resolveCompilerOptions(NodeHost, {
  cwd: dir,
  entrypoint,
  overrides: { noEmit: true, warningAsError: true },
});
assert.equal(configDiags.length, 0, `Config diagnostics: ${configDiags.map((d) => d.message).join("; ")}`);

const program = await compile(NodeHost, entrypoint, options);
assert.equal(
  program.diagnostics.length,
  0,
  `Expected 0 diagnostics, got:\n${program.diagnostics.map((d) => `${d.severity} ${d.code}: ${d.message}`).join("\n")}`,
);

// 3. Verify `type-info-provider` ($provideTypeInfo queried on demand via program.getTypeInfo)
let targetNs = null;
let recordCountProp = null;
let maxBatchProp = null;
let inlineDetailInNavigate = false;
let inlineDetailInNamespaceModels = false;
let inlineDetailExpressionFlag = false;
let inlineEnumMembers = [];

navigateProgram(program, {
  namespace(ns) {
    if (ns.name === "NeonAdvanced") {
      targetNs = ns;
      inlineDetailInNamespaceModels = ns.models.has("InlineDetail");
    }
  },
  model(m) {
    if (m.name === "QueryStats") {
      recordCountProp = m.properties.get("recordCount") ?? null;
      maxBatchProp = m.properties.get("maxBatchBytes") ?? null;
    }
    if (m.name === "InlineDetail") {
      inlineDetailInNavigate = true;
      inlineDetailExpressionFlag = Boolean(m.expression);
    }
    if (m.name === "DiagnosticEnvelope") {
      const sev = m.properties.get("severity")?.type;
      if (sev?.kind === "Enum") {
        inlineEnumMembers = [...sev.members.keys()];
      }
    }
  },
});

assert.ok(targetNs, "Namespace NeonAdvanced must exist");
assert.ok(recordCountProp, "QueryStats.recordCount must exist");
assert.ok(maxBatchProp, "QueryStats.maxBatchBytes must exist");

const typeInfo = program.getTypeInfo(recordCountProp);
assert.ok(typeInfo?.content.includes("NeonAdvanced contract: QueryStats.recordCount"), `Unexpected typeInfo: ${typeInfo?.content}`);
assert.ok(typeInfo?.content.includes("`record_count`"), `Expected wire key in typeInfo: ${typeInfo?.content}`);
assert.ok(typeInfo?.content.includes("Required: true"), `Expected Required: true in typeInfo: ${typeInfo?.content}`);

// 4. Verify `function-declarations` compile-time evaluation flowed through @encodedName
const computedWireKey = resolveEncodedName(program, maxBatchProp, "application/json");
assert.equal(computedWireKey, "max_batch_bytes");

// 5. Verify `declaration-expressions` N111 linter walk trap
assert.equal(inlineDetailInNavigate, true, "navigateProgram must visit inline named model");
assert.equal(inlineDetailInNamespaceModels, false, "namespace.models must NOT contain inline declaration expression (N111 trap)");
assert.equal(inlineDetailExpressionFlag, true, "InlineDetail.expression must be true");
assert.deepEqual(inlineEnumMembers, ["info", "warn", "error"]);

// 6. Verify `@typespec/versioning` concrete v1 vs v2 snapshots via getVersioningMutators
const mutators = getVersioningMutators(program, targetNs);
assert.equal(mutators?.kind, "versioned", "Expected versioned mutators");
const versionSnapshots = {};
for (const snap of mutators.snapshots) {
  const { type: projectedNs } = unsafe_mutateSubgraphWithNamespace(program, [snap.mutator], targetNs);
  const queryStats = projectedNs.models.get("QueryStats");
  assert.ok(queryStats, `QueryStats missing in ${snap.version.name}`);
  versionSnapshots[snap.version.name] = [...queryStats.properties.values()].map((p) => ({
    name: p.name,
    optional: p.optional,
    type: p.type.name ?? p.type.kind,
  }));
}

assert.deepEqual(
  versionSnapshots.v1.map((p) => p.name),
  ["spanCount", "legacyFlag", "maxBatchBytes"],
  `v1 mismatch: ${JSON.stringify(versionSnapshots.v1)}`,
);
assert.deepEqual(
  versionSnapshots.v2.map((p) => p.name),
  ["recordCount", "traceRatio", "maxBatchBytes"],
  `v2 mismatch: ${JSON.stringify(versionSnapshots.v2)}`,
);

console.log("PASS 07-advanced-119-features:", {
  flagGateEnforced: true,
  typeInfoProvider: typeInfo.content.replace(/\n+/g, " | "),
  externFnResult: computedWireKey,
  declarationExpressionTrap: {
    navigateProgramSeesInlineDetail: inlineDetailInNavigate,
    namespaceModelsHasInlineDetail: inlineDetailInNamespaceModels,
    expressionFlag: inlineDetailExpressionFlag,
    inlineEnumMembers,
  },
  versioningProjections: versionSnapshots,
});
