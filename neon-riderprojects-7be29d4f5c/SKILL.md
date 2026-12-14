---
name: nami-typespec
description: "Use when editing, linting, generating, reviewing, or upgrading TypeSpec contracts in nami (contracts/, .tsp, tspconfig.yaml, emit-config.tsp, emitters/csharp, emitters/ts-types, emitters/nami-lint, agent-control, scripts/emit-schemas.mjs, exact-schema.json) or working with TypeSpec 1.13-1.19 features and sharp edges: auto dec, typeref, union extends, internal model, declaration-expressions, type-info-provider, DocData.sourceTarget, @encode(string) 64-bit defaults, @encodedName divergence between JSON Schema and OpenAPI 3.2, @discriminated C# 15 unions, @slotValue, @duckDbTable/@duckDbColumn, mise agent type-info, check-suppressions, and typespec.sh upgrades. For hand-written C# 15 union or closed-class consumption and Roslyn APIs use csharp-15 or csharp-union-types; for .NET build or warning debugging use debug-trace; for editing agent docs or skills use editing-instructions."
---

# TypeSpec 1.19 in nami

Verified **2026-12-14** against `ANcpLua/nami` (`71ed3d9`), `@typespec/compiler`, `http`, `json-schema`, `openapi`, `openapi3` **1.19.0**, `@typespec/versioning` **0.89.0**, Bun **1.4.5**, TypeScript **7.1.0-beta**, and .NET SDK **11.0.101** (`net11.0`, C# 15). Model training predates TypeSpec 1.13; use the checked behavior below and verify new questions against the installed packages rather than memory.

Paths without a leading `internal/`, `src/`, `docs/`, `eng/`, or `@typespec/` prefix are relative to `contracts/`.

## Commands and runtime

Use `bun` for contract commands: local agent shells on this Mac have no `node` on `PATH` (checked 2026-12-14). Inside `contracts/`, `bun run tsp ...` runs the local pinned compiler offline; outside a package (e.g. a scratch folder), call `bun --bun node_modules/@typespec/compiler/cmd/tsp.js ...`.

| Goal | Command |
| --- | --- |
| Fast lint gate (`--no-emit --warn-as-error` + suppressions) | `cd contracts && bun run lint` (`mise run lint:tsp`) |
| Full build (`tsc -b`, lint tests, suppressions, codegen, schemas) | `cd contracts && bun run compile` (alias `build`) |
| `nami-lint` tests / `.tsp` format | `cd contracts && bun run test:lint` / `bun run format` |
| List `#suppress` / delete unused ones | `cd contracts && bun run lint:suppressions` / `bun scripts/check-suppressions.mjs --fix` |
| Focused lint (gate runs `all`) | `cd contracts && bun run tsp compile main.tsp --no-emit --linter-ruleset @ancplua/typespec-nami-lint/storage` (or `wire`) |
| Audit types kept reachable via `@csharpNamespace` alone | `cd contracts && bun run tsp compile main.tsp --no-emit --linter-rule '@ancplua/typespec-nami-lint/unreachable-declaration={"generatedTypes":"report"}'` |
| Inspect a type via `$provideTypeInfo` (`prepare` once) | `mise agent -- prepare` then `mise agent -- type-info Nami.Api.Contracts.Common.ToolReadInput.maxBytes` |
| Offered TypeSpec code fixes | `mise agent -- codefixes` |
| Contract parity / status | `mise run contracts:verify` / `mise run contracts:status` |
| Check or apply TypeSpec pins | `mise run typespec:check` / `mise run typespec:update` (`eng/typespec.sh`) |
| Sub-100 ms scratch probe outside `nami` | In `ANcpLua/typespec` (`playground/neon`): `bun run check --all-features --code '...'` or `bun run matrix` |

## Source of truth and generated layout

Edit `.tsp` models under `contracts/` and build-only wiring in `emit-config.tsp`, then run `cd contracts && bun run compile` rather than hand-editing generated files. Re-running `bun run compile` with no source change keeps every output byte-identical, and the wire revision hashes wire schemas so doc-only edits leave it unchanged.

| Path | Owns | Emitted / consumer outputs |
| --- | --- | --- |
| `common/` | Identity (`TraceId`, `SpanId`, `SessionId`, `UserId`) & temporal (`Timestamp`, `UnixNanos`, `DurationNs`, `IsoDuration`) scalars, `ToolError`, `ToolReadInput`/`ToolResult` | C# + TS contracts, OpenAPI, JSON Schema |
| `models/tools.tsp` | 6 read-only MCP tool pairs (`@jsonSchema`), `SignalStatus` | `json-schema/<tool>.{input,result}.json`, `json-schema/raw/<Type>.schema.json` |
| `models/engine.tsp` | Private engine protocol (`EngineCommand`, `EngineResponse`, `EngineLimits`) | `internal/nami.contracts/Nami/`, `src/nami.mcp/src/contracts/generated/` |
| `models/storage-*.tsp`, `ingestion*.tsp`, `configuration*.tsp` | DuckDB rows, ingestion records, projections, options | Per-namespace `*.g.cs` via `@@csharpOutput` in `emit-config.tsp` |
| `api/routes.tsp` | `/health` (the sole HTTP route) | `openapi/nami.openapi.json` (OpenAPI `3.2.0`) |
| `emit-config.tsp` | Build-only `@@csharpNamespace`, `@@csharpOutput`, `@@tool`, `@@wireRoot`, `@@*Projection` | Keeps `.tsp` wire models free of language imports |
| `emitters/csharp/` | C# 15 emitter, `exact-schema.ts`, `lib/main.tsp` (`23` `auto dec`, `1` `extern dec` `catalogValue`) | `internal/nami.contracts/`, `src/**/Generated/*.g.cs`, `generated/exact-schema.json` |
| `emitters/ts-types/` | TS 7.1 emitter (`api.ts`, `json.ts`, `serialization.ts`), `auto dec tsBrand` | `src/nami.mcp/src/contracts/generated/` |
| `emitters/nami-lint/` | 15 deterministic rules + `src/policy.ts` | Loaded via `tspconfig.yaml` (`linter.extends`); no emitter imports |
| `agent-control/` | `$provideTypeInfo` (`type-info-provider`) + `mise agent` CLI | Read-only inspection and guarded edits |

## Modeling contracts in nami

### Wire naming and identities

- **Single wire casing:** JSON body properties and HTTP `@query`/`@path` params under `Nami.Api.Contracts` ship `snake_case`. Keep `.tsp`/TS properties `camelCase`, let C# emit `PascalCase`, and write literal `@encodedName("application/json", "snake_case")` when spellings differ.
- **Exceptions and code fixes:** Register semantic exceptions in `emitters/nami-lint/src/policy.ts` (`WIRE_NAME_EXCEPTIONS`, e.g. `InstrumentationScope.scopeName` -> `"name"`, `SessionStats.sessionsWithGenAi` -> `"sessions_with_genai"`) rather than suppressing `wire-name-snake-case`. Prefer literal wire keys over experimental `extern fn` casing (still duplicates the field name as a string literal and hurts grep); `wire-name-snake-case` offers code fix `nami-add-wire-name`.
- **Identities (`policy.ts` `IDENTITIES`):** `TraceId`, `SpanId`, `SessionId`, and `UserId` bind a `Nami.Api.Contracts.Common` scalar to singular/plural names and a closed `edges` map (`parentSpanId`, `exampleTraceId`, `ciRunId`). Reserved names use that scalar instead of bare `string`; new edge fields add an `edges` entry plus a declared scalar (`identity-edge-typed`). Scalars outside `Common` ending in a shared identity (e.g. `RunnerSessionId`) state their relation to `Nami.Api.Contracts.Common.<Identity>` in their own doc comment (`confusable-identity-documented`).

### Unions and polymorphism (C# 15 + TypeScript 7.1)

Verified in `emitters/csharp/src/emitter.ts`, `slots.ts`, `mixed-union.ts`, and `type-map.ts`:

| TypeSpec pattern | Emitted C# 15 | JSON / TS | Use for |
| --- | --- | --- | --- |
| `@discriminated(#{ envelope: "none", discriminatorPropertyName: "kind" }) union U { ... }` | `public readonly union U(...)` + `JsonConverter<U>` (rejects empty `default`) | Flat discriminator (`kind` / `method`), TS union | Tagged wire unions (`SignalStatus`, `EngineCommand`, `MetricPointData`) |
| `alias Shared = { ... };` spread (`...Shared;`) | No base type emitted; each variant owns the fields | Flat fields on variants | Shared envelopes (`EngineEnvelope`, `SignalStatusFields`); C# 15 unions need no base class |
| `@slotValue union OtlpAttributeValue { ... }` (`@@csharpOutput`) | `[Union] internal readonly partial struct` + `[ExtendedLayout(ExtendedLayoutKind.CUnion)] ScalarSlot` | Internal ingestion value (`ThrowIfNull` on ref ctors) | Zero-boxing ingestion attribute slots |
| Named union of primitives + array + one `@discriminated` object (`AttributeValue`, `StoredAttributeValue`) | `public closed class` + nested `sealed class` leaves + exhaustive STJ writer | Native JSON primitive/array/tagged-object | Heterogeneous JSON values |
| Homogeneous literal union (`"traces" \| "metrics" \| "logs"`) | `string` (`bool`/`double` for boolean/number literals) | Literal union in TS | Closed literal sets without payloads |
| Untagged mixed union (`string \| float64 \| SomeModel`) | Silently emits `object` (`type-map.ts:80`) | `string \| number \| SomeModel` | Avoid; tag with `@discriminated` or supported mixed union |

Canonical `nami` tagged union with alias-spread envelope (`models/tools.tsp`):

```typespec
alias SignalStatusFields = { signal: "traces" | "metrics" | "logs"; };
model ActiveSignalStatus {
  ...SignalStatusFields;
  kind: "active";
  @encodedName("application/json", "last_seen") lastSeen: Timestamp;
}
model SilentSignalStatus {
  ...SignalStatusFields;
  kind: "silent";
  @encodedName("application/json", "last_seen") lastSeen?: Timestamp;
  @encodedName("application/json", "silent_for") silentFor: IsoDuration;
}
@discriminated(#{ envelope: "none", discriminatorPropertyName: "kind" })
union SignalStatus { active: ActiveSignalStatus, silent: SilentSignalStatus }
```

### 64-bit integers, `@encode(string)`, and the stdlib scalar hierarchy

JS `Number` loses precision past `2^53 - 1` (`9007199254740993` -> `9007199254740992`). Wire `int64`/`uint64` fields use `@encode(string)` (`Int64StringConverter`, `UInt64StringConverter`, `IntegerStringListConverter<T>` in `emitter.ts:434-438`; unencoded integers get `ExactIntegerConverter<T>`).

- **1.19.0 default matrix (measured 2026-12-14):** `@encode(string)` on a property, its own scalar (`DurationNs`), or a nullable property (`int64 | null = 7`) emits exact string defaults natively. When inherited from a base scalar (`scalar Derived extends DurationNs; x?: Derived = 5`), 1.19.0 still writes numeric `"default": 5` beside `"type": "string"`. `exact-schema.ts` + `emit-schemas.mjs` remain to patch those defaults (rewriting nullable defaults on the outer union node so `compactNullable` does not overwrite them); re-test inherited-scalar defaults before removing this step on a future upgrade.
- **Stdlib hierarchy trap (`@typespec/compiler` `lib/intrinsics.tsp:31-71`):** `int8 -> int16 -> int32 -> int64 -> integer`, `uint8 -> uint16 -> uint32 -> uint64 -> integer`, and `safeint extends int64`. Stop at the nearest built-in scalar rather than walking all ancestors for `int64`/`uint64` (live-verified on 1.19.0):

```ts
function nearestBuiltinScalar(program: Program, scalar: Scalar): string | undefined {
  for (let cur: Scalar | undefined = scalar; cur; cur = cur.baseScalar) {
    if (program.checker.isStdType(cur)) return cur.name;
  }
  return undefined;
}
```

  *Latent bug (verified 2026-12-14):* `kind()` in `emitters/csharp/src/exact-schema.ts:4-9` walks `baseScalar` without stopping at `int32`/`uint32`/`safeint` (currently masked because `emitter.ts:438` throws on `@encode(string)` for 32-bit ints); fix `kind()` if 32-bit string encoding is ever added.

### DuckDB storage rows

- Row models in `models/storage-rows.tsp` use `@duckDbTable(#{ name: "...", ... })` and `@duckDbColumn(#{ order: N, ... })`.
- Keep `order` contiguous `0..n-1` (`storage-column-order`, fix `nami-renumber-column-orders`); avoid renumbering existing tables outside a schema migration (`DuckDbInsertGenerator` derives column sequence and schema hashes from property order).
- DuckDB 2.0 (`DuckDB.NET 2.0.1`, checked 2026-12-14) provides free per-row-group min/max zone maps and restricts ART index scans to single columns without expressions; `nami-lint` enforces `storage-index-composite`, `storage-index-redundant`, and `storage-index-budget` (`STORAGE_INDEX_BUDGET = 4`).
- `TableOptions.indexes`/`uniqueIndexes` (`emitters/csharp/lib/main.tsp:27-30`) hold strings today; `typeref(Model.prop)` is the verified compile-checked upgrade path (N114).

## TypeSpec 1.13-1.19 compiler facts and sharp edges

Verified against `@typespec/compiler@1.19.0` source or live runs on **2026-12-14**.

### Experimental flags, `tspconfig.yaml`, and programmatic `compile()`

`@typespec/compiler` `src/core/features.ts:9-67` defines six experimental flags in 1.19.0:

| Flag | Purpose | Status in `nami` (2026-12-14) |
| --- | --- | --- |
| `auto-decorators` | `auto dec` declarations | Active in `emitters/csharp` and `emitters/ts-types` |
| `type-info-provider` | `$provideTypeInfo` + `program.getTypeInfo` | Active in `agent-control` |
| `typeref` | `typeref(Model.prop)` compile-checked `TypeRefValue` | Verified candidate for `TableOptions` indexes (N114) |
| `union-extends` | `union U extends Base` structural upper-bound constraint | Off; `nami` uses alias spreads + `@discriminated` |
| `declaration-expressions` | Named inline `model`/`enum`/`union` expressions | Off until N111 moves `nami-lint` off `namespace.models` |
| `function-declarations` | Compile-time `extern fn` + `$functions` | Off; not used for wire-key casing |

- **`kind: project` and `--config`:** `features:` without `kind: project` fails (`config-project-only-option`); passing a `kind: project` file via `--config`/`configPath` fails with `config-project-not-as-cli-config` (`src/config/config-to-options.ts:71-79`) — let it resolve from `entrypoint`.
- **Library-scoped opt-in (`src/core/features.ts:54-63`):** Features resolve from the package owning the source file. A library's `tspconfig.yaml` applies on package imports (`import "../emitters/csharp"`), not raw file-path imports of `lib/main.tsp`, and any diagnostic in that config silently drops its `features`.
- **Programmatic `compile()` ignores `tspconfig.yaml`:** Resolve options with absolute paths first (as in `agent-control/src/query.ts` and `scripts/check-suppressions.mjs`):

```ts
import { dirname, resolve } from "node:path";
import { NodeHost, compile, resolveCompilerOptions } from "@typespec/compiler";

const entrypoint = resolve("contracts/main.tsp");
const [options, configDiags] = await resolveCompilerOptions(NodeHost, { cwd: dirname(entrypoint), entrypoint });
const program = await compile(NodeHost, entrypoint, { ...options, noEmit: true });
```

### `auto dec`, `extern dec`, and `internal model`

- **`auto dec` (`emitters/csharp/lib/main.tsp` 23/24, `tsBrand` in `ts-types`):** `catalogValue` stays `extern dec` for JS validation. Stored values are `{ paramName: value }` (`...rest` -> array; no-arg -> `{}`), coupling `.tsp` parameter names to `decorators.ts`. Duplicate inline `@dec` warns (fails `--warn-as-error`); `@@dec(...)` overwrites silently (`last-write-wins`). `getAutoDecoratorTargets` returns a `Map<Type, unknown>`, not a `Set`. `tspd gen-extern-signature` generates typed accessors.
- **Migration trap (`auto dec` -> `extern dec`):** `auto dec` keys state on `Symbol.for("dec:" + decoratorFqn)` (`src/core/auto-decorator.ts:15-17`), whereas `lib.createStateSymbol(name)` (`src/core/library.ts:78-80`) uses `Symbol.for(lib.name + "." + name)`. Keep `hasAutoDecorator`/`getAutoDecoratorValue`/`getAutoDecoratorTargets` readers working after switching to `extern dec` by writing through `setAutoDecorator(...)` (`src/core/auto-decorator.ts:74-82`):

```ts
// In lib/main.tsp (`using TypeSpec.Reflection;`, `features: [auto-decorators]`):
//   internal model TagOptions { label: string; }
//   auto dec tag(target: Model, options: valueof TagOptions);
// After upgrading to `extern dec tag(...)` with JS validation:
import { setAutoDecorator, type DecoratorContext, type Model } from "@typespec/compiler";
export function $tag(ctx: DecoratorContext, target: Model, options: { label: string }) {
  setAutoDecorator(ctx.program, "MyLib.tag", target, { options });
}
```

- **`internal model` (`src/core/checker.ts:4425-4467`, `src/server/completion.ts:508-509`):** Fits decorator option bags (`OutputOptions`, `TableOptions`, `ColumnOptions`): callers pass `#{ ... }` values, external type references fail (`invalid-ref`), and LSP completions hide it. `internal` does **not** filter models from `namespace.models` or `navigateProgram`, and does **not** emit C# `internal`; `TableOptions` is skipped because `Nami.Api.Schema.Emit.CSharp` has no `@csharpNamespace`/`@csharpOutput`.

### `union ... extends`, `typeref`, `declaration-expressions`, `DocData.sourceTarget`, and template augments

- **`union ... extends` (`src/core/checker.ts:8106-8212`):** Upper-bound constraint, not variant inheritance. `checkUnionVariantAgainstBaseType` checks **structural assignability** (`checkTypeAssignable`, no nominal `extends Base` required). Rejects `ModelExpression` (`extend-union`), including `alias Env = { ... }`; accepts non-expression `Model`, `Scalar`, `Enum`, and `Union` (including union expressions like `union U extends { a: 1 } | { a: 2 }`).
- **`typeref(Model.prop)` (N114 verified 2026-12-14):** Accepts models and `ModelProperty` targets, including self-referential `@index(typeref(SelfRow.id)) model SelfRow { id: string; }` with 0 cycles; typos fail at compile time. `TypeRefValue.target` is a cyclic AST node (`ModelProperty -> Model -> properties`); project `.kind`/`.name`/owner before `JSON.stringify`.
- **`declaration-expressions` (N111 trap):** Inline named models (`detail: model InlineDetail { ... }`) have `model.expression === true`: `navigateProgram` visits them while `namespace.models` skips them; keep off in `nami` until `nami-lint` migrates off `namespace.models`.
- **`DocData.sourceTarget` (`1.19.0`):** `getDocData`/`getReturnsDocData`/`getErrorsDocData` return optional `sourceTarget`. External `@@doc(Scalar, "...")` sits outside the declaration AST, so reporting on `sourceTarget` directly bypasses `#suppress` on the declaration; guard with `writtenOn` (`nami-lint/src/rules/confusable-identity-documented.ts:23-31`):

```ts
function writtenOn(decl: { node?: unknown }, target: DiagnosticTarget): boolean {
  if (!decl.node) return false;
  for (let n = target as { parent?: unknown } | undefined; n && typeof n === "object"; n = n.parent as { parent?: unknown } | undefined) {
    if (n === decl.node) return true;
  }
  return false;
}
// target: docData?.sourceTarget && writtenOn(scalar, docData.sourceTarget) ? docData.sourceTarget : scalar
```

- **Template augments (`1.19.0`):** `@@doc(Bar.a::type, "...")` on a template-parameter property fails with `augment-decorator-target`; target `Bar.a` or concrete type `Ref`.

### JSON Schema vs. OpenAPI 3.2, HTTP queries, `.mts`, and versioning

- **JSON Schema vs. OpenAPI 3.2 (`1.19.0`):** `tspconfig.yaml` sets `file-name: "{name}.schema.{ext}"` under `@typespec/json-schema` (12 files in `json-schema/raw/<Type>.schema.json`). `@typespec/json-schema` 1.19.0 emits `{ "type": ["string", "null"] }` for nullable primitives (`$ref | null` keeps `anyOf`) and **still ignores `@encodedName("application/json", ...)`** (measured 2026-12-14). `@typespec/openapi3` (`3.2.0`) honors `@encodedName` and keeps `anyOf`, so `scripts/emit-schemas.mjs` checks the 12 `json-schema/raw/` files exist and emits `json-schema/<tool>.{input,result}.json` from `openapi/nami.openapi.json`.
- **HTTP queries (`1.19.0`):** File-body and status-code queries return `[value, diagnostics]` instead of double-reporting; follow that tuple convention and let one caller report (`emitter.ts` discards `getAllHttpServices` diagnostics since `@typespec/http` validates separately).
- **`.mts` vs. `tsc -b`:** 1.19.0 imports `.mts` modules directly under Bun with zero build step (ideal for probes and `playground/neon`) while skipping TS type-checking; `nami` keeps `tsc -b` (`build:emitters`) for production emitters and `nami-lint`.
- **`@typespec/versioning`:** `@versioned` alone does not project JSON Schema or custom emitters; versioned views require `getVersioningMutators` (with `@typespec/compiler/experimental`'s `unsafe_mutateSubgraphWithNamespace`) across every emitter. `nami` ships one unversioned contract plus a content-derived wire revision.

## Silent valid-TypeSpec -> broken-emitter traps in nami

These compile with zero TypeSpec errors yet break or degrade `nami`'s C# 15 or TS output (verified 2026-12-14 against `emitters/csharp/src/` and `docs/typespec.md`):

| TypeSpec construct | C# output | TypeScript output | Remedy |
| --- | --- | --- | --- |
| `model ProbeStatus { status: string; }` | `CS0542` (member matches type) | Fine | Rename property or model |
| `removed: never;` | Invalid `public required void Removed` | `"removed": never;` | Omit property instead of `never` |
| `detail: { code: string; };` | Empty type name (`...Traces. Detail`) | `"detail": ;` | Extract a named `model` |
| `union U { a: string, b: float64, c: M }` | Silently emits `object` | `string \| number \| M` | Use `@discriminated` or supported mixed union |
| Model without `@csharpNamespace`/`@csharpOutput` | No declaration (`ANcpLua-EMIT-002`) | No declaration | Map namespace in `emit-config.tsp` |
| `@encode(string)` on `int32`, date, or `bytes` | Throws `String encoding needs a converter for ...` | `string` | Use `@encode(string)` on `int64`/`uint64` |
| Bare `int64`/`uint64` on a wire DTO | `long`/`ulong` JSON number | `number` (precision loss > `2^53 - 1`) | Add `@encode(string)` or `UnixNanos`/`DurationNs` |
| `model Tags is string[];` | Empty `class Tags {}` beside `IReadOnlyList<string>` | Nothing | Use `string[]` directly or an `alias` |
| Backticked non-C# names (`` `content-type` ``, `$schema`, `` `2fa` ``) | Invalid C# identifiers | Keys quoted, type names not | Use camelCase identifiers + `@encodedName` |

## Linter rules, code fixes, and suppressions

`tspconfig.yaml` enables `@typespec/http/all`, `@ancplua/typespec-nami-lint/all`, `@typespec/compiler/unused-using`, and `@typespec/compiler/unused-template-parameter`.

| Rule set (`--linter-ruleset`) | Rules in `@ancplua/typespec-nami-lint` |
| --- | --- |
| `wire` | `wire-name-snake-case` (fix: `nami-add-wire-name`), `http-param-snake-case`, `identity-binding`, `identity-edge-typed`, `confusable-identity-documented`, `wire-root-twin`, `duplicate-wire-name`, `duplicate-member-value` |
| `storage` | `storage-column-order` (fix: `nami-renumber-column-orders`), `storage-index-redundant`, `storage-index-composite`, `storage-index-budget` |
| `all` (adds hygiene) | `unreachable-declaration`, `duplicate-model-shape`, `suppression-reason` |

- **Suppressions (`scripts/check-suppressions.mjs`):** Carry accepted findings with `#suppress "<rule>" "<ledger id or reason>"` on the declaration. Built on TypeSpec 1.18+ `getSuppressions` (`used`) and `collectLinterDisables` (`undecidable`), the gate runs all emitters against a write-discarding host without CLI ruleset overrides and fails on unused, undecidable (disabled-rule), reasonless, or `suppression-reason` suppressions (`0` clean, `1` defect, `2` compile error).
- **`mise agent` fixes:** `agent-control/src/query.ts` wires `codefixes` / `tsp-plan` for `wire-name-snake-case` (`nami-add-wire-name`).

## Verifying facts and upgrading TypeSpec

1. **Check an API before coding:** Inspect `typespec-api-reference.json` or grep `node_modules/@typespec/compiler/dist` (`--include='*.d.ts'`).
2. **Test a hypothesis in <100 ms:** Run `bun run check --all-features --code '...'` in `ANcpLua/typespec` (`playground/neon`), or symlink `node_modules` -> `contracts/node_modules` in a temp folder with `main.tsp` + `kind: project` `tspconfig.yaml` and run `bun --bun node_modules/@typespec/compiler/cmd/tsp.js compile main.tsp`.
3. **Upgrade TypeSpec pins:** Edit `typespec-packages.json` when changing channel/packages, then run `mise run typespec:check` and `mise run typespec:update`. The updater refreshes `typespec-api-reference.json`, imports all entry points, verifies contract parity, and rolls back automatically if generated contracts change; intentional diffs require an explicit migration and `heavy ./eng/build.sh Check --Configuration Release`.
