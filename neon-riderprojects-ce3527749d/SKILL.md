---
name: nami-typespec
description: "Use when writing, editing, linting, compiling, reviewing or upgrading TypeSpec 1.19+ contracts, emitters, decorators, or nami-lint rules in nami (contracts/, emit-config.tsp, tspconfig.yaml, emitters/csharp, emitters/ts-types, emitters/nami-lint, agent-control, emit-schemas.mjs): auto dec, typeref, union extends, internal model, DocData.sourceTarget, @encode(string) 64-bit integers, @encodedName, OpenAPI 3.2 vs JSON Schema 2020-12, programmatic compile with resolveCompilerOptions, zero-build .mts probes under Bun, or fixing TypeSpec compiler/linter diagnostics (auto-decorator-disabled, config-project-only-option, config-project-not-as-cli-config, augment-decorator-target, extend-union, invalid-ref, wire-name-snake-case). For C# 15 union syntax or .NET 11 language rules use csharp-15 and csharp-union-types; for editing agent instruction files use editing-instructions."
---

# Modern TypeSpec 1.19+ for nami

Verified snapshot (`2026-12-14`) against `nami` `main` (`contracts/`) and TypeSpec `1.19.0` compiler source:

- **Pinned toolchain (`contracts/package.json`):** `@typespec/{compiler,http,json-schema,openapi,openapi3}` `1.19.0`, `@typespec/versioning` `0.89.0`, TypeScript `7.1.0-beta`, Bun `>= 1.4`, targeting `.NET 11` (C# 15) and Bun.
- **Verify rather than recall:** model training predates TypeSpec `1.13`. Check unfamiliar APIs in `contracts/node_modules/@typespec/compiler/dist/**/*.d.ts` and `contracts/typespec-api-reference.json`.
- **Bun runtime (`2026-12-14`):** `node` is absent from local Mac agent shells. Run `bun run ...` scripts inside `contracts/`, or invoke `tsp` via `bunx --bun tsp ...` / `bun --bun node_modules/@typespec/compiler/cmd/tsp.js ...`.

Relative paths below are under `nami/contracts/` unless prefixed with `eng/`, `internal/`, `src/`, or `typespec/` (`ANcpLua/typespec`).

## Commands and daily loop

| Goal | Command | Notes |
| --- | --- | --- |
| Build, test, lint, regenerate | `cd contracts && bun run compile` | `tsc -b` → `bun test` (`scripts/lib/`, `nami-lint/test/`) → `check-suppressions.mjs` → `clean-generated.mjs` → `tsp compile main.tsp --warn-as-error` → `emit-schemas.mjs` → `emit-contract-revision.mjs` |
| Lint without emitting | `cd contracts && bun run lint` | Full ruleset + `--warn-as-error` + suppression audit (`0` suppressions on `main`, `2026-12-14`) |
| Focused ruleset check | `cd contracts && bunx --bun tsp compile main.tsp --no-emit --linter-ruleset @ancplua/typespec-nami-lint/storage` | Narrower sets: `wire`, `storage`, `all` (`emitters/nami-lint/src/index.ts`) |
| Unreachable-type audit | `cd contracts && bunx --bun tsp compile main.tsp --no-emit --linter-rule '@ancplua/typespec-nami-lint/unreachable-declaration={"generatedTypes":"report"}'` | Lists generated types unreached in TypeSpec; check hand-written C#/TS callers before deleting |
| Format `.tsp` files | `cd contracts && bun run format` | `tsp format **/*.tsp` (1.19 fixed comments in imports and empty `#{}` / `#[]`) |
| List / prune suppressions | `bun run lint:suppressions` / `bun scripts/check-suppressions.mjs --fix` | Gate rejects unused suppressions, missing reasons, and suppressions of `suppression-reason` |
| Inspect a contract type | `mise agent -- type-info Nami.Api.Contracts.Common.ToolReadInput.maxBytes` | Run `mise agent -- prepare` once from repo root if `agent-control` is unbuilt |
| Inspect / plan code fixes | `mise agent -- codefixes` / `mise agent -- tsp-plan <ENTRY> <CODE> <FIX_ID>` | Built-in fix IDs: `nami-add-wire-name`, `nami-renumber-column-orders` |
| Check / apply upgrades | `../eng/typespec.sh --check` / `--apply` (`mise run typespec:check` / `typespec:update`) | `--tag next` checks dev channel; `--check --offline` uses cached metadata. Policy in `typespec-packages.json`; `typespec-api-reference.json` is generated |

Generated files (`../internal/nami.contracts/`, `../src/nami.mcp/src/contracts/generated/`, `json-schema/`, `openapi/nami.openapi.json`) come from `bun run compile` rather than manual edits; re-running without edits stays byte-identical, and doc-only changes keep the revision hash unchanged.

## Change recipes in `nami`

| Task | Files to update | Verification |
| --- | --- | --- |
| Add / edit MCP tool | `models/tools.tsp` (`@jsonSchema` on Input/Result, literal `snake_case` `@encodedName`), `emit-config.tsp` (`@@tool(...)`), `common/types.tsp` for shared scalars | `cd contracts && bun run compile` |
| Add / edit DuckDB table | `models/storage-rows.tsp` (`@duckDbTable`, `@duckDbColumn` sequential `order: 0..n-1`, single-column non-unique indexes, at most `STORAGE_INDEX_BUDGET = 4` secondary indexes in `nami-lint/src/policy.ts`) | `bunx --bun tsp compile main.tsp --no-emit --linter-ruleset @ancplua/typespec-nami-lint/storage`, then `bun run compile` |
| Add C# emitter decorator | `emitters/csharp/lib/main.tsp` (`auto dec`, `internal model` option bag if structured), `emitters/csharp/src/decorators.ts` (`DecoratorArguments` matching `.tsp` parameter names) | `cd contracts && bun run compile` |
| Add `nami-lint` rule | `emitters/nami-lint/src/rules/<rule>.ts` (use `navigateProgram`, guard `sourceTarget` with `writtenOn`), register in `src/index.ts`, add test in `test/` | `cd contracts && bun run test:lint && bun run lint` |
| Upgrade TypeSpec | `typespec-packages.json` (if adding a package), `../eng/typespec.sh --check` → `--apply`; re-test the 2 dated `1.19.0` workarounds below | `cd contracts && bun run compile` + `heavy ./eng/build.sh Check --Configuration Release` |

## Stable 1.19 capabilities vs. experimental flags

Keep shipped `1.19.0` features distinct from opt-in experimental flags (`typespec/packages/compiler/src/core/features.ts:9-32`, `2026-12-14`):

| Capability | Status (1.19.0) | In `nami` (`2026-12-14`) | Notes |
| --- | --- | --- | --- |
| `@typespec/json-schema` `file-name` & compact `T \| null` | Stable | Active (`json-schema/raw/<Type>.schema.json`) | Plain nullable primitives emit `{"type": ["string", "null"]}`; `$ref \| null` keeps `anyOf` |
| `@encode(string)` string defaults | Stable (quirk) | Active (`exact-schema.ts` + `emit-schemas.mjs`) | Exact string on property / own scalar / nullable; derived base scalar still emits a JSON number |
| `DocData.sourceTarget` | Stable | Active (`confusable-identity-documented.ts`) | Guard with `writtenOn` so external `@@doc` preserves `#suppress` |
| Template-parameter augment error | Stable | Active (67 augments pass) | `@@doc(Bar.a::type, ...)` fails (`augment-decorator-target`) |
| HTTP `[value, diagnostics]` returns | Stable | Active (`emitters/csharp/src/emitter.ts`) | Return tuples in new accessors so one caller reports diagnostics |
| Zero-build `.mts` modules (Bun) | Stable | Scratch probes / `playground/neon` | Keep `tsc -b` in `nami` emitters so TypeScript type-checks them |
| `internal model` | Stable | Active (`emitters/csharp/lib/main.tsp`) | Blocks cross-package refs (`invalid-ref`) for `#{...}` option bags |
| `--linter-ruleset` / `--linter-rule` | Stable (1.18+) | Ad-hoc CLI runs | Push gate runs `all` |
| `auto dec` (`auto-decorators`) | Experimental flag | Active (`emitters/csharp`, `emitters/ts-types`) | Default for metadata-only decorators (23/24 C# + `tsBrand`) |
| `$provideTypeInfo` (`type-info-provider`) | Experimental flag | Active (`agent-control`) | Powers `mise agent -- type-info` and IDE hover |
| `typeref(Model.prop)` (`typeref`) | Experimental flag | Candidate (`N114`) | Compile-checked replacement for string `TableOptions.indexes` / `uniqueIndexes` |
| `union ... extends` (`union-extends`) | Experimental flag | Unused | Structural variant bound; mismatches `nami`'s alias-spread C# 15 unions |
| Inline `model`/`enum` (`declaration-expressions`) | Experimental flag | Unused (off until `N111`) | Skipped by `namespace.models`; whole-program lint rules miss them |
| `extern fn` (`function-declarations`) | Experimental flag | Unused | Suitable for computed constants; avoid for `@encodedName` wire casing |
| `unsafe_mutateSubgraphWithNamespace` | `@typespec/compiler/experimental` | Unused | Required for programmatic multi-version emitter snapshots |

### `tspconfig.yaml` and programmatic compilation

Verified in `typespec/packages/compiler/src/config/config-to-options.ts:71-79` and `core/features.ts:44-67` (`2026-12-14`):

1. **`features:` requires `kind: project`** (omitting it fails with `config-project-only-option`).
2. **Feature opt-in is package-scoped (`getLocationContext`).** A library's `tspconfig.yaml` loads on package import (`import "./emitters/csharp"`), not direct file import (`import "./emitters/csharp/lib/main.tsp"`). Any diagnostic in `tspconfig.yaml` silently drops its `features:` list.
3. **Programmatic `compile()` ignores `tspconfig.yaml`.** Resolve options via `resolveCompilerOptions` first, leaving `configPath` unset for `kind: project` files (passing one via `--config` / `configPath` fails with `config-project-not-as-cli-config`):

```js
import { NodeHost, compile, resolveCompilerOptions } from "@typespec/compiler";

const [options, configDiags] = await resolveCompilerOptions(NodeHost, {
  cwd: projectDir,
  entrypoint: mainTspPath,
});
const program = await compile(NodeHost, mainTspPath, options);
```

## Authoring contracts for `nami`

- **Layer separation:** wire models live in `common/`, `models/`, `otel/`, `api/`; build-only C# augments (`@@csharpNamespace`, `@@csharpOutput`, `@@tool`, `@@wireRoot`, `@@*Projection`) stay in `emit-config.tsp`. Wire lint rules scope to `PRODUCT_NAMESPACE` (`Nami.Api.Contracts`) with overrides in `WIRE_NAME_EXCEPTIONS` (`emitters/nami-lint/src/policy.ts`).
- **Wire naming:** write literal `snake_case` `@encodedName("application/json", "max_bytes")` — greppable, zero experimental flags, auto-fixed (`nami-add-wire-name`) by `wire-name-snake-case`. Avoid experimental `extern fn` helpers like `snakeWireKey("maxBytes")`, which duplicate the field name as a string literal and drift silently on renames.

### Discriminated unions vs. `union ... extends`

The `nami` idiom (`models/engine.tsp`, `models/tools.tsp`) spreads an anonymous model alias and uses `@discriminated`:

```typespec
alias EngineEnvelope = { id: string; revision: string; };
model EngineCall { ...EngineEnvelope; method: "call"; name: string; }
model EngineHealth { ...EngineEnvelope; method: "health"; }

@discriminated(#{ envelope: "none", discriminatorPropertyName: "method" })
union EngineCommand { call: EngineCall, health: EngineHealth }
```

This emits native C# 15 `union` types (and `closed class` for mixed primitive/object attributes) without emitting a dummy base class.

Compiler semantics of `union ... extends` (`typespec/packages/compiler/src/core/checker.ts:8106-8212`, `2026-12-14`):
- It does **not** inherit variants; it checks every variant with `checkTypeAssignable` (**structural** assignability, so variants need matching properties rather than nominal `extends Base`).
- `isUnionBaseType` accepts named `Model`, `Scalar`, `Enum`, and `Union` (including anonymous union expressions like `union U extends { tag: "a" } | { tag: "b" }`), while explicitly rejecting `SyntaxKind.ModelExpression` (`extend-union` / `modelExpression`), including `alias Env = { ... }`.

### 64-bit integers and `@encode(string)`

JS `Number` rounds integers past `2^53 - 1` (`9007199254740993` → `9007199254740992`). Put `@encode(string)` on 64-bit wire scalars (`UnixNanos`, `DurationNs`) or use `Common.JsonInteger` with safe-integer bounds (`scripts/emit-schemas.mjs:155-158` rejects unbounded numeric `int64`/`uint64`).

**Observed `1.19.0` quirk (`2026-12-14`; re-check on upgrades before removing `exact-schema.ts` default rewrites):**

| `@encode(string)` placement | TypeSpec `1.19.0` JSON Schema output | `nami` handling (`exact-schema.ts` + `emit-schemas.mjs`) |
| --- | --- | --- |
| Property (`@encode(string) big: int64 = 9007199254740993`) or own scalar (`DurationNs`) | Exact string `"9007199254740993"` | Unchanged |
| Nullable property (`int64 \| null = 7`) | String on outer union node | `applyExact` rewrites outer union node (no inner duplicate so `compactNullable` keeps it) |
| Derived scalar (`scalar Derived extends DurationNs; x?: Derived = 5`) | **JSON number `5`** beside `"type": "string"` | `exact-schema.ts` walks base scalars and supplies `"5"` |

### Valid TypeSpec constructs that break `nami`'s emitters

All nine compile with `0` TypeSpec diagnostics (`docs/typespec.md:194-204`, `2026-12-14`); avoid them in `nami`:

| Valid TypeSpec | Effect in `nami` C# / TS output | Safe alternative |
| --- | --- | --- |
| `model Span { span: string; }` | C# `CS0542` (property PascalCases to model name) | Rename property (keep wire spelling via `@encodedName`) |
| `removed: never;` | C# `public required void Removed` | Omit the property |
| `detail: { code: string; };` | Empty C# type name; broken TS `"detail": ;` | Extract a named `model` |
| `union U { text: string, num: float64, obj: M }` | Silent C# fallback to `object` (no diagnostic) | Wrap primitives in named records or use `@discriminated` |
| Model without namespace / `@@csharpNamespace` | No declaration emitted; references dangle | Map namespace in `emit-config.tsp` |
| `@encode(...)` on date, `bytes`, or 32-bit int | C# emitter throws (missing converter) | Reserve `@encode(string)` for `int64`/`uint64` |
| Bare `total: int64;` without `@encode(string)` | JS precision loss > `2^53 - 1`; rejected by `emit-schemas.mjs` | Use `@encode(string)` or `Common.JsonInteger` |
| `model Tags is string[];` | Empty C# `class Tags {}` beside `IReadOnlyList<string>` | Use `string[]` directly or wrap in a property |
| Non-identifier names (`` `content-type` ``, `$schema`, `` `2fa` ``) | Invalid C# identifiers | Use camelCase identifier + `@encodedName` |

## Writing decorators, emitters, and `nami-lint` rules

### `auto dec` vs. `extern dec`

Default to `auto dec` for metadata-only decorators (23/24 in `emitters/csharp/lib/main.tsp` + `tsBrand` in `emitters/ts-types/lib/main.tsp`); keep `extern dec` when JS validates arguments (`catalogValue`). Read metadata through `hasAutoDecorator`, `getAutoDecoratorValue`, and `getAutoDecoratorTargets` (`emitters/csharp/src/decorators.ts`).

Four compiler mechanics (`typespec/packages/compiler/src/core/auto-decorator.ts:15-124`, `library.ts:78-80`, `2026-12-14`):

1. **State symbol on `auto dec` → `extern dec` migration:** `auto dec` stores `{ paramName: value }` (`...rest` as array; `{}` for no-arg) under `Symbol.for("dec:" + decoratorFqn)`. Standard `extern dec` calling `lib.createStateSymbol(name)` writes to `Symbol.for(lib.name + "." + name)` — a different key. Keep `getAutoDecoratorValue` readers working after migration by calling `setAutoDecorator(program, fqn, target, { ... })`.
2. **Parameter-name coupling:** `.tsp` parameter names become object keys in `DecoratorArguments` (`decorators.ts`); update both together on renames.
3. **Duplicate applications:** two inline `@dec` calls warn (failing under `--warn-as-error`); a second `@@dec` augment overwrites silently (last-write-wins).
4. **Reflection & maps:** target types (`Model`, `Scalar`, `ModelProperty`, `TypeRef`) require `using TypeSpec.Reflection;`. `getAutoDecoratorTargets` returns a `Map<Type, unknown>`, not a `Set`.

### `internal model` for decorator option bags

`OutputOptions`, `TableOptions`, and `ColumnOptions` (`emitters/csharp/lib/main.tsp:20-36`) use `internal model`:
- Contracts pass `#{ ... }` object values matching the decorator signature, while naming the type across packages fails with `invalid-ref` (`messageId: "internal"`, `checker.ts:4425-4467`).
- **Compiler subtlety:** `SymbolFlags.Internal` is checked in symbol access and LSP completions (`completion.ts:508`), while the compiler still registers the model in `namespace.models` (`checker.ts:5287-5289`) and exposes no `internal` flag on `Model`. Option bags stay out of emitted code because `Nami.Api.Schema.Emit.CSharp` is not mapped as an output namespace.

### Stdlib integer hierarchy trap (`int32 extends int64`)

In `typespec/packages/compiler/lib/intrinsics.tsp:31-71`: `int8 → int16 → int32 → int64 → integer`, `uint8 → uint16 → uint32 → uint64 → integer`, and `safeint → int64 → integer`.

Stop at the **nearest built-in `TypeSpec` scalar** when testing for 64-bit integers:

```ts
function nearestBuiltinScalar(scalar: Scalar): Scalar | undefined {
  for (let cur: Scalar | undefined = scalar; cur; cur = cur.baseScalar) {
    if (cur.namespace?.name === "TypeSpec") return cur;
  }
  return undefined;
}
```

Walking `baseScalar` without stopping misclassifies `int32`/`int16`/`int8`/`safeint` as `int64` (and `uint32`/`uint16`/`uint8` as `uint64`). As of `2026-12-14`, `emitters/csharp/src/exact-schema.ts:4-9` has this latent walk — fix it when touching `exact-schema.ts` or enabling `@encode(string)` on narrower integers.

### `DocData.sourceTarget` and preserving `#suppress`

`getDocData`, `getReturnsDocData`, and `getErrorsDocData` return optional `sourceTarget` (`@doc(...)` or `/** ... */`). When docs come from external `@@doc(Target, "...")`, reporting directly on `sourceTarget` bypasses `#suppress` on `Target`. Guard with AST ancestry (`emitters/nami-lint/src/rules/confusable-identity-documented.ts:23-60`):

```ts
function writtenOn(decl: { node?: unknown }, target: DiagnosticTarget): boolean {
  if (!decl.node) return false;
  let cur = target as { parent?: unknown } | undefined;
  while (cur && typeof cur === "object") {
    if (cur === decl.node) return true;
    cur = cur.parent as { parent?: unknown } | undefined;
  }
  return false;
}
const target = docData?.sourceTarget && writtenOn(scalar, docData.sourceTarget) ? docData.sourceTarget : scalar;
```

### Traversal (`declaration-expressions`) and `typeref`

- **`declaration-expressions` (`N111`):** inline named models (`detail: model Inline { ... }`, `type.expression === true`) are visited by `navigateProgram` and skipped by `namespace.models` (`checker.ts:5287-5289`). Write new whole-program rules with `navigateProgram` (deduplicating visited nodes).
- **`typeref(Model.prop)` (`N114` candidate):** stdlib declares `extern fn typeref(target: unknown): valueof TypeRef;`. Accept `valueof TypeRef` (or `valueof TypeRef[]`) with `using TypeSpec.Reflection;`. Resolves both `Model` and `ModelProperty`, including self-references (`@index(typeref(SpanRow.traceId))` on `SpanRow`) without cycles. Read `TypeRefValue.target` (`{ entityKind: "Value", valueKind: "TypeRefValue", target: Type }`) and project `.name`/`.kind` instead of calling raw `JSON.stringify` (cyclic AST node).

## Schema normalization, OpenAPI 3.2.0, and versioning

`tspconfig.yaml` emits `./emitters/csharp`, `./emitters/ts-types`, `@typespec/openapi3` (`openapi-versions: ["3.2.0"]`), and `@typespec/json-schema` (`file-name: "{name}.schema.{ext}"`).

- **Why both emitters run (`2026-12-14`):** `@typespec/json-schema@1.19.0` writes per-type files (`json-schema/raw/<Type>.schema.json`) that `scripts/emit-schemas.mjs` checks to confirm all 12 tool declarations exist, **but ignores `@encodedName("application/json", ...)` and wire integer encodings**. `emit-schemas.mjs` therefore normalizes `openapi/nami.openapi.json` into `json-schema/<tool>.{input,result}.json` and the C# validator bundle (`compactNullable`, recursive `$defs`, sealed `additionalProperties`, RFC 4648 base64 pattern, closed keyword allowlist). Re-test `@typespec/json-schema` on future upgrades before collapsing this split.
- **Versioning (`@typespec/versioning` `0.89.0`):** `nami` publishes one unversioned view with a content-derived revision hash (`scripts/emit-contract-revision.mjs`). `@versioned` alone leaves `@typespec/json-schema` unprojected; versioned views require applying `getVersioningMutators` (`unsafe_mutateSubgraphWithNamespace` programmatically) across every emitter.

## Linting, suppressions, and `agent-control`

`tspconfig.yaml` enables `@typespec/http/all`, `@ancplua/typespec-nami-lint/all` (15 rules across `wire`, `storage`, `hygiene`), plus `@typespec/compiler/unused-using` and `@typespec/compiler/unused-template-parameter`.

- Carrying an exception: place `#suppress "<rule>" "<cleanup-ledger id or reason>"` on the declaration. `scripts/check-suppressions.mjs` compiles with the full ruleset (discarding emitter writes) and fails on unused suppressions, missing reasons, or suppressing `suppression-reason`.
- `contracts/agent-control/` (`features: [type-info-provider]`) exports `$provideTypeInfo` and powers `mise agent -- type-info`, `codefixes`, and `tsp-plan`.

## Troubleshooting by diagnostic or symptom

| Diagnostic or symptom | Root cause | Fix |
| --- | --- | --- |
| `auto-decorator-disabled` / `typeref-disabled` / `union-extends-disabled` | Flag not loaded (missing `features:`, file-path import, config diagnostic, or `compile()` without `resolveCompilerOptions`) | Add `kind: project` + `features:`, import as package, fix config diagnostics, or call `resolveCompilerOptions` |
| `config-project-only-option` | `features:` without `kind: project` | Add `kind: project` to `tspconfig.yaml` |
| `config-project-not-as-cli-config` | `kind: project` file passed via `--config` / `configPath` | Omit `configPath` / `--config` and rely on `cwd` discovery |
| `augment-decorator-target` | `@@dec(Model.prop::type, ...)` targets a template parameter (1.19 error) | Augment `Model.prop` or the concrete target type |
| `extend-union` (`modelExpression`) | `union U extends { ... }` or `alias A = { ... }` used a `ModelExpression` | Use a named `Model`, `Scalar`, `Enum`, `Union` / union expression, or alias spread + `@discriminated` |
| `unassignable` on `union ... extends` | Variant fails structural `checkTypeAssignable` against `union.baseType` | Add the missing properties/types to the variant |
| `invalid-ref` (`internal`) | Contract names an `internal model` from an emitter library | Pass a `#{ ... }` object literal to the decorator |
| `CS0542`, `void`, empty type name, or `object` in C# | One of the valid-TypeSpec emitter traps above | Rename colliding property, drop `never`, name inline model, or tag union with `@discriminated` |
| `numeric 64-bit values need explicit safe-integer bounds` | Bare `int64`/`uint64` in wire schema without safe bounds | Add `@encode(string)` or use `Common.JsonInteger` |
| `C# contract validator does not implement '<key>'` | Schema emitted a keyword outside `emit-schemas.mjs`'s allowlist | Use portable TypeSpec decorators or extend both the C# validator and `emit-schemas.mjs` |
| `@encodedName` missing in `json-schema/raw/*.schema.json` | `@typespec/json-schema@1.19.0` ignores `@encodedName` | Read wire schemas from `json-schema/<tool>.{input,result}.json` |
| `#suppress` ignored when custom lint rule fires | Rule reported on `docData.sourceTarget` from external `@@doc` | Gate `sourceTarget` with `writtenOn(decl, sourceTarget)` |
| `check-suppressions.mjs` fails | Suppression is unused or lacks a reason | Run `bun scripts/check-suppressions.mjs --fix` or add a reason |

## Verifying unfamiliar TypeSpec behavior live

1. **Installed typings:** `grep -rn "export declare function getDocData" contracts/node_modules/@typespec/compiler/dist --include='*.d.ts'` and `contracts/typespec-api-reference.json`.
2. **Scratch probe (~60 ms under Bun):** temp folder outside the repo with `main.tsp`, `tspconfig.yaml` (`kind: project`), optional zero-build `probe.mts`, and symlink `node_modules -> ~/RiderProjects/nami/contracts/node_modules`; run `bun --bun node_modules/@typespec/compiler/cmd/tsp.js compile main.tsp`.
3. **Living 1.19 playground:** `~/RiderProjects/typespec` (`playground/neon`, `BIS.md`) runs `bun run check`, `bun run matrix`, and `bun run verify` across `auto dec`, `.mts`, `@encode(string)`, JSON Schema vs OpenAPI 3.2, `DocData.sourceTarget`, `typeref`, `union-extends`, emitter guardrails, `type-info-provider`, `extern fn`, and `@typespec/versioning`.
