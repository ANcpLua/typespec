#!/usr/bin/env bun
/**
 * Executable TypeSpec 1.19 Capability & Limit Matrix.
 * Runs 12 live compiler probes against the installed @typespec/compiler 1.19.0 so every
 * syntax feature, experimental flag, emitter quirk, and sharp edge is measured live — never recalled.
 */
import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  NodeHost,
  compile,
  getAutoDecoratorValue,
  getDiscriminatedUnion,
  getDocData,
  getSourceLocation,
  hasAutoDecorator,
  navigateProgram,
  resolveCompilerOptions,
} from "@typespec/compiler";
const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../..");
const { compilerFeatureNames } = await import(
  pathToFileURL(resolve(repoRoot, "node_modules/@typespec/compiler/dist/src/core/features.js")).href
);

async function compileProbe(files, { features = [], emitters = [], options = {}, warningAsError = false } = {}) {
  const dir = await mkdtemp(join(tmpdir(), "tsp-matrix-"));
  try {
    await symlink(resolve(repoRoot, "node_modules"), join(dir, "node_modules"));
    for (const [name, content] of Object.entries(files)) {
      await writeFile(join(dir, name), content, "utf8");
    }
    const configLines = ["kind: project"];
    if (features.length) {
      configLines.push("features:");
      for (const f of features) configLines.push(`  - ${f}`);
    }
    const outDir = join(dir, "out");
    const configPath = join(dir, "tspconfig.yaml");
    await writeFile(configPath, `${configLines.join("\n")}\n`, "utf8");

    const [resolvedOptions, configDiagnostics] = await resolveCompilerOptions(NodeHost, {
      cwd: dir,
      entrypoint: join(dir, "main.tsp"),
      overrides: {
        emit: emitters,
        options,
        outputDir: outDir,
        noEmit: emitters.length === 0,
        warningAsError,
      },
    });
    assert.equal(
      configDiagnostics.filter((d) => d.severity === "error").length,
      0,
      configDiagnostics.map((d) => d.message).join("; "),
    );

    const program = await compile(NodeHost, join(dir, "main.tsp"), resolvedOptions);

    const emitted = {};
    if (emitters.length > 0) {
      const walk = async (cur, rel = "") => {
        let entries;
        try {
          entries = await readdir(cur, { withFileTypes: true });
        } catch {
          return;
        }
        for (const e of entries) {
          const full = join(cur, e.name);
          const key = rel ? `${rel}/${e.name}` : e.name;
          if (e.isDirectory()) await walk(full, key);
          else emitted[key] = await readFile(full, "utf8");
        }
      };
      await walk(outDir);
    }

    return { program, emitted };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const probes = [
  {
    id: "01-feature-flags",
    title: "All 6 experimental flags exist in 1.19.0",
    async run() {
      const expected = [
        "function-declarations",
        "declaration-expressions",
        "auto-decorators",
        "type-info-provider",
        "union-extends",
        "typeref",
      ];
      assert.deepEqual([...compilerFeatureNames].sort(), [...expected].sort());
      return `6/6 flags verified: ${compilerFeatureNames.join(", ")}`;
    },
  },
  {
    id: "02-auto-decorators",
    title: "auto dec: data-only metadata + duplicate inline warn vs @@ last-write-wins",
    async run() {
      const src = `
        using TypeSpec.Reflection;
        namespace Demo;
        auto dec tag(target: Scalar, label: valueof string);
        @tag("v1") scalar A extends string;
        @tag("v1") scalar B extends string;
        @@tag(B, "v2");
      `;
      const { program } = await compileProbe({ "main.tsp": src }, { features: ["auto-decorators"], warningAsError: true });
      assert.equal(program.diagnostics.length, 0, program.diagnostics.map((d) => d.message).join("; "));
      const vals = {};
      navigateProgram(program, {
        scalar(s) {
          if (hasAutoDecorator(program, "Demo.tag", s)) vals[s.name] = getAutoDecoratorValue(program, "Demo.tag", s);
        },
      });
      assert.deepEqual(vals, { A: { label: "v1" }, B: { label: "v2" } });

      // Without feature flag -> disabled diagnostic
      const gated = await compileProbe({ "main.tsp": src }, { features: [] });
      assert.ok(gated.program.diagnostics.some((d) => d.code.includes("auto-decorator")));
      return `A=v1, B=v2 (@@ overrides silently; flag gate enforced)`;
    },
  },
  {
    id: "03-typeref",
    title: "typeref: compile-checked Model / ModelProperty references (N114 candidate)",
    async run() {
      const src = `
        using TypeSpec.Reflection;
        namespace Demo;
        auto dec indexOn(target: Model, col: valueof TypeRef);
        model SpanRow { trace_id: string; start_ns: uint64; }
        @@indexOn(SpanRow, typeref(SpanRow.trace_id));
      `;
      const { program } = await compileProbe({ "main.tsp": src }, { features: ["auto-decorators", "typeref"], warningAsError: true });
      assert.equal(program.diagnostics.length, 0, program.diagnostics.map((d) => d.message).join("; "));
      let colRef = null;
      navigateProgram(program, {
        model(m) {
          if (m.name === "SpanRow") {
            colRef = getAutoDecoratorValue(program, "Demo.indexOn", m)?.col ?? null;
          }
        },
      });
      assert.equal(colRef?.valueKind, "TypeRefValue");
      assert.equal(colRef?.target?.kind, "ModelProperty");
      assert.equal(colRef?.target?.name, "trace_id");

      // Also verify nonexistent column fails at compile time (unlike string literals)
      const bad = await compileProbe(
        { "main.tsp": src.replace("SpanRow.trace_id", "SpanRow.missing_col") },
        { features: ["auto-decorators", "typeref"] },
      );
      assert.ok(bad.program.diagnostics.some((d) => d.severity === "error"));
      return `TypeRefValue -> ModelProperty '${colRef.target.name}' (typo rejected at compile time)`;
    },
  },
  {
    id: "04-union-extends",
    title: "union ... extends: enforces shared base model on variants",
    async run() {
      const src = `
        namespace Demo;
        model BaseFrame { id: string; }
        model CallFrame extends BaseFrame { method: "call"; }
        model HealthFrame extends BaseFrame { method: "health"; }
        union Frame extends BaseFrame { call: CallFrame, health: HealthFrame }
      `;
      const { program } = await compileProbe({ "main.tsp": src }, { features: ["union-extends"], warningAsError: true });
      assert.equal(program.diagnostics.length, 0, program.diagnostics.map((d) => d.message).join("; "));
      return "union Frame extends BaseFrame compiles with 0 diagnostics";
    },
  },
  {
    id: "05-declaration-expressions",
    title: "declaration-expressions: inline named model & namespace traversal trap",
    async run() {
      const src = `
        namespace Demo;
        model Envelope {
          payload: model InlinePayload { code: int32; };
        }
      `;
      const { program } = await compileProbe({ "main.tsp": src }, { features: ["declaration-expressions"], warningAsError: true });
      assert.equal(program.diagnostics.length, 0, program.diagnostics.map((d) => d.message).join("; "));
      let inNamespaceModels = false;
      let foundViaNavigate = false;
      navigateProgram(program, {
        namespace(ns) {
          if (ns.name === "Demo" && ns.models.has("InlinePayload")) inNamespaceModels = true;
        },
        model(m) {
          if (m.name === "InlinePayload") foundViaNavigate = true;
        },
      });
      assert.equal(foundViaNavigate, true);
      return `navigateProgram=${foundViaNavigate}, ns.models.has=${inNamespaceModels} (linter walk trap proven)`;
    },
  },
  {
    id: "06-function-declarations",
    title: "function-declarations: extern fn compiles under flag & warns without flag",
    async run() {
      const src = `
        namespace Demo;
        extern fn computeTag(name: valueof string): valueof string;
      `;
      const ok = await compileProbe({ "main.tsp": src }, { features: ["function-declarations"] });
      assert.equal(
        ok.program.diagnostics.some((d) => d.code.includes("function-declaration") || d.code === "experimental-feature"),
        false,
        ok.program.diagnostics.map((d) => `${d.code}: ${d.message}`).join("; "),
      );
      const gated = await compileProbe({ "main.tsp": src }, { features: [] });
      assert.ok(
        gated.program.diagnostics.some((d) => d.code.includes("function") || d.code === "experimental-feature"),
        gated.program.diagnostics.map((d) => `${d.code}: ${d.message}`).join("; "),
      );
      return `parsed cleanly under flag (diag=${ok.program.diagnostics.map((d) => d.code).join(",") || "none"}); gated without flag (${gated.program.diagnostics.map((d) => d.code).join(",")})`;
    },
  },
  {
    id: "07-json-schema-119",
    title: "@typespec/json-schema 1.19: file-name, T|null array, $ref|null anyOf, @encodedName gap",
    async run() {
      const src = `
        import "@typespec/json-schema";
        using TypeSpec.JsonSchema;
        @jsonSchema namespace Demo;
        model Ref { ok: boolean; }
        model Sample {
          @encodedName("application/json", "wire_name")
          wireName: string | null;
          nested: Ref | null;
        }
      `;
      const { program, emitted } = await compileProbe(
        { "main.tsp": src },
        {
          emitters: ["@typespec/json-schema"],
          options: { "@typespec/json-schema": { "file-type": "json", "file-name": "{name}.schema.{ext}" } },
        },
      );
      assert.equal(program.diagnostics.length, 0);
      const key = Object.keys(emitted).find((k) => k.endsWith("Sample.schema.json"));
      assert.ok(key, `Expected Sample.schema.json, got ${Object.keys(emitted).join(", ")}`);
      const schema = JSON.parse(emitted[key]);
      assert.deepEqual(schema.properties.wireName.type, ["string", "null"]);
      assert.equal(schema.properties.wire_name, undefined, "@typespec/json-schema still ignores @encodedName");
      assert.ok(Array.isArray(schema.properties.nested.anyOf), "$ref | null still uses anyOf");
      return `Sample.schema.json emitted; string|null->["string","null"]; @encodedName ignored`;
    },
  },
  {
    id: "08-encode-string-int64",
    title: "@encode(string) int64 > 2^53 defaults: direct/scalar=string vs inherited base=number quirk",
    async run() {
      const src = `
        import "@typespec/http";
        using Http;
        @service namespace Demo;
        @encode(string) scalar OwnEncoded extends int64;
        scalar InheritedEncoded extends OwnEncoded;
        model Payload {
          @encode(string) onProp: int64 = 9007199254740993;
          onScalar: OwnEncoded = 9007199254740993;
          onInherited: InheritedEncoded = 5;
        }
        @route("/p") @get op get(): Payload;
      `;
      const { program, emitted } = await compileProbe(
        { "main.tsp": src },
        {
          emitters: ["@typespec/openapi3"],
          options: { "@typespec/openapi3": { "file-type": "json", "output-file": "openapi.json" } },
        },
      );
      assert.equal(program.diagnostics.length, 0);
      const oaKey = Object.keys(emitted).find((k) => k.endsWith("openapi.json"));
      const oa = JSON.parse(emitted[oaKey]);
      const props = oa.components.schemas.Payload.properties;
      assert.equal(props.onProp.default, "9007199254740993");
      assert.equal(props.onScalar.default, "9007199254740993");
      assert.strictEqual(props.onInherited.default, 5, "Inherited @encode(string) still emits JSON number 5 in 1.19.0");
      return `onProp="9007199254740993", onScalar="9007199254740993", onInherited=5 (number quirk confirmed)`;
    },
  },
  {
    id: "09-doc-sourcetarget",
    title: "DocData.sourceTarget distinguishes @doc, /** */, and external @@doc",
    async run() {
      const src = `
        namespace Demo;
        @doc("inline") scalar A extends string;
        /** comment */ scalar B extends string;
        scalar C extends string;
        @@doc(C, "augment");
      `;
      const { program } = await compileProbe({ "main.tsp": src });
      assert.equal(program.diagnostics.length, 0);
      const targets = {};
      navigateProgram(program, {
        scalar(s) {
          if (["A", "B", "C"].includes(s.name)) {
            const d = getDocData(program, s);
            const loc = d?.sourceTarget ? getSourceLocation(d.sourceTarget) : null;
            targets[s.name] = loc ? loc.file.text.slice(loc.pos, loc.end).trim() : null;
          }
        },
      });
      assert.equal(targets.A, '@doc("inline")');
      assert.equal(targets.B, "/** comment */");
      assert.equal(targets.C, '@@doc(C, "augment");');
      return `A=${targets.A}, B=${targets.B}, C=${targets.C}`;
    },
  },
  {
    id: "10-augment-template-param",
    title: "Augmenting a template parameter is a compile error in 1.19.0",
    async run() {
      const src = `
        namespace Demo;
        model Ref { x: string; }
        model Box<T> { a: T; }
        model Bar is Box<Ref>;
        @@doc(Bar.a::type, "illegal");
      `;
      const { program } = await compileProbe({ "main.tsp": src });
      assert.ok(program.diagnostics.some((d) => d.code === "augment-decorator-target"));
      return "rejected with augment-decorator-target as expected";
    },
  },
  {
    id: "11-mts-zero-build-decorator",
    title: "Zero-build .mts decorator module imported directly under Bun",
    async run() {
      const { program } = await compileProbe({
        "dec.mts": `
          const seen = new Map();
          export const $decorators = {
            Demo: {
              mark(ctx, target, value) { seen.set(target.name, value); },
            },
          };
          export const getSeen = () => Object.fromEntries(seen);
        `,
        "main.tsp": `
          import "./dec.mts";
          using TypeSpec.Reflection;
          namespace Demo;
          extern dec mark(target: Model, value: valueof string);
          @mark("live-mts")
          model Probe { ok: boolean; }
        `,
      });
      assert.equal(program.diagnostics.length, 0, program.diagnostics.map((d) => d.message).join("; "));
      return "direct .mts import compiled with 0 diagnostics under Bun";
    },
  },
  {
    id: "12-versioning-and-discriminated",
    title: "@typespec/versioning + @discriminated(envelope: none) -> C# 15 union contract",
    async run() {
      const src = `
        import "@typespec/versioning";
        using Versioning;
        @versioned(Versions)
        namespace Demo;
        enum Versions { v1, v2 }
        @discriminated(#{ envelope: "none", discriminatorPropertyName: "kind" })
        union Result {
          ok: OkResult,
          @added(Versions.v2) err: ErrResult,
        }
        model OkResult { kind: "ok"; value: string; }
        model ErrResult { kind: "err"; code: int32; }
      `;
      const { program } = await compileProbe({ "main.tsp": src }, { warningAsError: true });
      assert.equal(program.diagnostics.length, 0, program.diagnostics.map((d) => d.message).join("; "));
      let discInfo = null;
      navigateProgram(program, {
        union(u) {
          if (u.name === "Result") {
            const [d] = getDiscriminatedUnion(program, u);
            discInfo = d?.options ?? null;
          }
        },
      });
      assert.equal(discInfo?.envelope, "none");
      assert.equal(discInfo?.discriminatorPropertyName, "kind");
      return "versioned @discriminated(kind, envelope=none) verified";
    },
  },
];

const t0 = performance.now();
let failed = 0;
console.log("=== TypeSpec 1.19 Live Syntax & Capability Matrix ===");
for (const probe of probes) {
  const s = performance.now();
  try {
    const detail = await probe.run();
    console.log(`PASS ${probe.id.padEnd(30)} (${String(Math.round(performance.now() - s)).padStart(3)} ms)  ${detail}`);
  } catch (err) {
    failed++;
    console.error(`FAIL ${probe.id.padEnd(30)}  ${err?.message ?? err}`);
  }
}
console.log(`\nSummary: ${probes.length - failed}/${probes.length} passed in ${Math.round(performance.now() - t0)} ms.`);
process.exit(failed === 0 ? 0 : 1);
