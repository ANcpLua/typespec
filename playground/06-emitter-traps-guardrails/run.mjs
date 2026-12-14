import assert from "node:assert/strict";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { NodeHost, compile, navigateProgram } from "@typespec/compiler";

const dir = dirname(fileURLToPath(import.meta.url));
const entrypoint = resolve(dir, "main.tsp");

function toPascal(name) {
  return name.length === 0 ? "" : name[0].toUpperCase() + name.slice(1);
}

/**
 * Reusable contract-emitter guardrail check (ready for nami-lint or C# emitter pre-pass).
 * Catches 4 real traps that TypeSpec compiles cleanly while breaking or degrading C# output.
 */
export function validateContractGuards(program, targetNamespace) {
  const findings = [];
  navigateProgram(program, {
    model(m) {
      if (m.namespace?.name !== targetNamespace || !m.name) return;
      for (const prop of m.properties.values()) {
        // Guard 1: CS0542 member name == enclosing type name
        if (toPascal(prop.name) === m.name) {
          findings.push({
            code: "guard/cs0542-member-name",
            target: `${m.name}.${prop.name}`,
            message: `Property '${prop.name}' PascalCases to '${m.name}', colliding with enclosing C# type (CS0542).`,
          });
        }
        // Guard 2: `never` property
        if (prop.type.kind === "Intrinsic" && prop.type.name === "never") {
          findings.push({
            code: "guard/never-property",
            target: `${m.name}.${prop.name}`,
            message: `Property '${m.name}.${prop.name}' has type 'never' (no valid C# property type).`,
          });
        }
        // Guard 3: inline anonymous model
        if (prop.type.kind === "Model" && prop.type.name === "") {
          findings.push({
            code: "guard/anonymous-inline-model",
            target: `${m.name}.${prop.name}`,
            message: `Property '${m.name}.${prop.name}' uses an anonymous inline model; extract a named model for clean DTO + STJ source-gen.`,
          });
        }
      }
    },
    union(u) {
      if (u.namespace?.name !== targetNamespace || !u.name) return;
      let hasScalar = false;
      let hasModel = false;
      for (const variant of u.variants.values()) {
        if (variant.type.kind === "Scalar" || variant.type.kind === "String" || variant.type.kind === "Number" || variant.type.kind === "Boolean") {
          hasScalar = true;
        } else if (variant.type.kind === "Model") {
          hasModel = true;
        }
      }
      // Guard 4: mixed primitive + model union
      if (hasScalar && hasModel) {
        findings.push({
          code: "guard/mixed-primitive-model-union",
          target: u.name,
          message: `Union '${u.name}' mixes primitive/scalar and model variants (wrap primitives in named records or tag explicitly to avoid C# 'object' fallback).`,
        });
      }
    },
  });
  return findings;
}

const program = await compile(NodeHost, entrypoint, { noEmit: true });
const compilerErrors = program.diagnostics.filter((d) => d.severity === "error");
// All 4 traps are valid TypeSpec — the compiler reports 0 errors on them!
assert.equal(compilerErrors.length, 0, `Unexpected TypeSpec errors: ${compilerErrors.map((e) => e.message).join("; ")}`);

const findings = validateContractGuards(program, "NeonTraps");
const codes = findings.map((f) => `${f.code}@${f.target}`).sort();

assert.deepEqual(codes, [
  "guard/anonymous-inline-model@WithInlineBag.meta",
  "guard/cs0542-member-name@Span.span",
  "guard/mixed-primitive-model-union@MixedPayload",
  "guard/never-property@BrokenNever.impossible",
]);

// Verify CleanSpan produced zero findings
assert.ok(findings.every((f) => !f.target.startsWith("CleanSpan")), "CleanSpan must have 0 findings");

console.log("PASS 06-emitter-traps-guardrails:", {
  typespecCompilerErrorsOnAll4Traps: compilerErrors.length,
  caughtByGuards: codes,
});
