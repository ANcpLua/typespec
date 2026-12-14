import assert from "node:assert/strict";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  NodeHost,
  compile,
  getAutoDecoratorTargets,
  getAutoDecoratorValue,
  hasAutoDecorator,
  navigateProgram,
  resolveCompilerOptions,
} from "@typespec/compiler";
import { getValidatedTag } from "./probe.mts";

const dir = dirname(fileURLToPath(import.meta.url));
const entrypoint = resolve(dir, "main.tsp");

// 1. Programmatic compile() alone ignores tspconfig.yaml unless resolveCompilerOptions is called!
const rawProgram = await compile(NodeHost, entrypoint, { noEmit: true });
assert.ok(
  rawProgram.diagnostics.some((d) => d.code === "auto-decorator-disabled"),
  `Expected auto-decorator-disabled, got: ${rawProgram.diagnostics.map((d) => d.code).join(", ")}`,
);

// 2. Loading tspconfig.yaml via resolveCompilerOptions enables features: [auto-decorators]
const [options, configDiags] = await resolveCompilerOptions(NodeHost, {
  cwd: dir,
  entrypoint,
  overrides: { noEmit: true, warningAsError: true },
});
assert.equal(configDiags.length, 0, `Config diagnostics: ${configDiags.map((d) => d.message).join("; ")}`);

const program = await compile(NodeHost, entrypoint, options);
const errors = program.diagnostics.filter((d) => d.severity === "error");
assert.equal(errors.length, 0, `Expected 0 errors, got: ${errors.map((e) => e.message).join("; ")}`);

const brands = new Map();
const tags = new Map();
navigateProgram(program, {
  scalar(s) {
    if (hasAutoDecorator(program, "NeonAutoDec.brand", s)) {
      brands.set(s.name, getAutoDecoratorValue(program, "NeonAutoDec.brand", s));
    }
    const tag = getValidatedTag(s);
    if (tag) tags.set(s.name, tag);
  },
});

assert.deepEqual(brands.get("TraceId"), { label: "trace-id", tags: ["otel", "hex32"] });
assert.deepEqual(brands.get("OverriddenId"), { label: "augmented-last-write-wins", tags: ["override"] });
assert.equal(tags.get("TraceId"), "trace.id");

const targets = [...getAutoDecoratorTargets(program, "NeonAutoDec.brand").keys()].map((t) => t.name).sort();
assert.deepEqual(targets, ["OverriddenId", "TraceId"]);

// 3. Verify single-file .mts decorator rejects invalid tag at compile time (zero tsc build step)
const badPath = resolve(dir, "bad.tsp");
const badContent = [
  'import "./probe.mts";',
  "using TypeSpec.Reflection;",
  "namespace NeonAutoDec;",
  "extern dec validatedTag(target: Scalar, tag: valueof string);",
  '@validatedTag("BAD TAG!")',
  "scalar Bad extends string;",
].join("\n");

const badHost = {
  ...NodeHost,
  readFile: async (path) =>
    path === badPath
      ? {
          text: badContent,
          path,
          getLineStarts: () => [0],
          getLineAndCharacterOfPosition: () => ({ line: 0, character: 0 }),
        }
      : NodeHost.readFile(path),
  stat: async (path) =>
    path === badPath ? { isFile: () => true, isDirectory: () => false } : NodeHost.stat(path),
};
const badProgram = await compile(badHost, badPath, { noEmit: true });
assert.ok(
  badProgram.diagnostics.some((d) => d.code === "invalid-tag"),
  `Expected invalid-tag error from .mts decorator, got: ${badProgram.diagnostics.map((d) => `${d.code}: ${d.message}`).join("; ")}`,
);

console.log("PASS 01-auto-dec-and-mts:", {
  rawCompileRequiresResolveCompilerOptions: true,
  autoDecBrands: Object.fromEntries(brands),
  mtsValidatedTags: Object.fromEntries(tags),
  targets,
  badTagDiagnosticCaught: true,
});
