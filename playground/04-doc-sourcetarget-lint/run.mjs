import assert from "node:assert/strict";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  NodeHost,
  compile,
  getDocData,
  navigateProgram,
} from "@typespec/compiler";

const dir = dirname(fileURLToPath(import.meta.url));
const entrypoint = resolve(dir, "main.tsp");

function writtenOn(scalar, sourceTarget) {
  if (!sourceTarget) return false;
  if (sourceTarget === scalar) return true;
  if ("node" in scalar && scalar.node && sourceTarget === scalar.node) return true;
  // Walk AST parent chain to check if sourceTarget sits inside scalar's declaration node
  let node = "kind" in sourceTarget ? sourceTarget : sourceTarget.node;
  while (node) {
    if (scalar.node && node === scalar.node) return true;
    node = node.parent;
  }
  return false;
}

function runProbe(useWrittenOnGuard) {
  return compile(NodeHost, entrypoint, { noEmit: true }).then((program) => {
    const observations = {};
    navigateProgram(program, {
      scalar(s) {
        if (s.namespace?.name !== "NeonDocs") return;
        const docData = getDocData(program, s);
        const onDecl = writtenOn(s, docData?.sourceTarget);
        observations[s.name] = {
          text: docData?.value,
          sourceTargetKind: docData?.sourceTarget?.kind ?? docData?.sourceTarget?.entityKind ?? "none",
          writtenOnDeclaration: onDecl,
        };
        if (s.name === "AugmentedDocId") {
          const target = useWrittenOnGuard ? (onDecl ? docData.sourceTarget : s) : docData.sourceTarget;
          program.reportDiagnostic({
            code: "neon-lint/vague-doc",
            severity: "warning",
            message: `Vague doc on ${s.name}`,
            target,
          });
        }
      },
    });
    return { program, observations };
  });
}

// 1. Naive target = docData.sourceTarget: #suppress on `scalar AugmentedDocId` FAILS to suppress!
const naive = await runProbe(false);
const naiveLeaked = naive.program.diagnostics.filter((d) => d.code === "neon-lint/vague-doc");
assert.equal(
  naiveLeaked.length,
  1,
  `Expected naive docData.sourceTarget to bypass #suppress on scalar declaration, got ${naiveLeaked.length}`,
);

// 2. Guarded target = writtenOn(s, docData.sourceTarget) ? docData.sourceTarget : s: #suppress WORKS!
const guarded = await runProbe(true);
const guardedLeaked = guarded.program.diagnostics.filter((d) => d.code === "neon-lint/vague-doc");
assert.equal(
  guardedLeaked.length,
  0,
  `Expected writtenOn guard to honor #suppress on scalar declaration, got ${guardedLeaked.length}`,
);

// Verify sourceTarget classification across all 3 doc forms
assert.equal(guarded.observations.DirectJsDocId.writtenOnDeclaration, true);
assert.equal(guarded.observations.DirectAtDocId.writtenOnDeclaration, true);
assert.equal(guarded.observations.AugmentedDocId.writtenOnDeclaration, false);

console.log("PASS 04-doc-sourcetarget-lint:", {
  observations: guarded.observations,
  naiveLeakedWarningsBypassingSuppress: naiveLeaked.length,
  guardedLeakedWarnings: guardedLeaked.length,
});
