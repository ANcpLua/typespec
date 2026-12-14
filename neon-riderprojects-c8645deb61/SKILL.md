---
name: nami-typespec
description: Use when authoring, changing, linting, debugging, or upgrading TypeSpec contracts, emitters, or lint rules in ANcpLua/nami (contracts/, .tsp, tspconfig.yaml, emit-config.tsp, emitters/csharp, emitters/ts-types, emitters/nami-lint, agent-control, emit-schemas.mjs, exact-schema.ts, bun run lint or compile, mise run lint:tsp, contracts:verify, typespec:check, typespec:update, agent -- type-info or codefixes, @encodedName, @encode(string), @discriminated, auto dec, typeref, DocData.sourceTarget, or prototyping TypeSpec 1.19 in ~/RiderProjects/typespec). Covers nami's contract pipeline, 15 nami-lint rules, 9 emitter hazards, TypeSpec 1.19 compiler quirks, and experimental feature boundaries. For consuming emitted C# 15 unions or closed classes use csharp-15 and csharp-union-types; for runtime or build diagnosis use debug-trace; for editing agent instruction files use editing-instructions.
---

# TypeSpec in `nami` (`1.19.0`)

Snapshot verified **2026-12-14** against `ANcpLua/nami` (`71ed3d9`), `@typespec/*@1.19.0`, `@typespec/versioning@0.89.0`, TypeScript `7.1.0-beta`, Bun `1.4.5` (`node` not required on `PATH`), `.NET SDK 11.0.101`, and `ANcpLua/typespec@playground/neon` (`afa440114`, tag `neon-playground-v1`). Re-check dated workarounds when upgrading `@typespec/*`.

## 1. Commands and fast feedback loops

Run contract commands under Bun from `nami/contracts` (or via `mise` from `nami/`):

| Goal | Command |
| --- | --- |
| Fast contract lint (`--no-emit --warn-as-error` + suppressions) | `mise run lint:tsp` or `bun run --cwd contracts lint` |
| Full contract regen (tests, suppressions, emitters, schemas, revision) | `bun run --cwd contracts compile` |
| Verify generated files match sources (CI parity gate) | `mise run contracts:verify` |
| Run `nami-lint` unit tests | `bun run --cwd contracts test:lint` |
| List or prune unused `#suppress` directives | `bun run --cwd contracts lint:suppressions` / `bun contracts/scripts/check-suppressions.mjs --fix` |
| Format `.tsp` sources | `bun run --cwd contracts format` |
| Query computed property wire metadata (`$provideTypeInfo`) | `mise run agent -- type-info Nami.Api.Contracts.Tools.ProjectedTrace.traceId` (`ModelProperty` under `Nami.Api.Contracts`; a `Model` name returns `undefined` and exits `2`) |
| Inspect / apply TypeSpec lint code fixes | `mise run agent -- codefixes` → `tsp-plan` → `apply <PLAN_ID>` |
| Check or update pinned `@typespec/*` packages | `mise run typespec:check` / `mise run typespec:update` |
| Focused single-area lint run (1.18+ CLI override) | `tsp compile main.tsp --no-emit --linter-ruleset @ancplua/typespec-nami-lint/storage` (or `/wire`) |
| Audit unreferenced generated types | `tsp compile main.tsp --no-emit --linter-rule '@ancplua/typespec-nami-lint/unreachable-declaration={"generatedTypes":"report"}'` |
| Sub-100 ms syntax & guardrail sandbox (`~/RiderProjects/typespec`) | `bun run check --watch`, `bun run check --all-features --code '...'`, `bun run play`, `bun run matrix` |

## 2. Contract layout and generation pipeline

`contracts/main.tsp` imports wire types (`common/`, `otel/`, `models/`, `api/routes.tsp`) plus `emit-config.tsp` (which applies `@@csharpNamespace` / `@@csharpOutput` augments so wire files stay language-independent).

`contracts/tspconfig.yaml` invokes four emitters, followed by two post-processors in `bun run compile`:

1. **`./emitters/csharp`** → `internal/nami.contracts/Nami/` (C# DTOs, STJ source-gen contexts, AOT union converters, `generated/exact-schema.json`) and project-local `Generated/*.g.cs` targets declared via `@@csharpOutput`.
2. **`./emitters/ts-types`** → `src/nami.mcp/src/contracts/generated/` (`api.ts`, `json.ts`, `serialization.ts`, tool catalog, protocol limits).
3. **`@typespec/openapi3`** (`openapi-versions: ["3.2.0"]`, `seal-object-schemas: true`, `omit-unreachable-types: false`) → `contracts/openapi/nami.openapi.json` (intermediate wire projection + `/health`).
4. **`@typespec/json-schema`** (`seal-object-schemas: true`, `file-name: "{name}.schema.{ext}"`) → `contracts/json-schema/raw/<Type>.schema.json` (12 per-type declaration files).
5. **`scripts/emit-schemas.mjs`** → normalizes the OpenAPI `3.2.0` wire projection into the 12 published `contracts/json-schema/<tool>.{input,result}.json` files, merging exact 64-bit integer patterns/defaults from `generated/exact-schema.json`.
6. **`scripts/emit-contract-revision.mjs`** → hashes the canonical wire schema (doc-only edits leave the revision unchanged; repeat builds stay byte-identical).

Edit `.tsp` sources and emitters rather than generated outputs.

**Why published MCP schemas route through OpenAPI 3.2.0 (observed 2026-12-14 on `1.19.0`):** `@typespec/json-schema@1.19.0` ignores `@encodedName("application/json", ...)` (emitting camelCase TypeSpec names like `spanCount`) and wire integer encodings, whereas `@typespec/openapi3@1.19.0` honors both (`span_count`). Re-check `playground/03-json-schema-nullable-and-filenames/run.mjs` on future `@typespec/json-schema` releases before dropping the OpenAPI route.

**Versioning posture:** `nami` ships one unversioned view plus a content-derived revision hash. Adding `@versioned` alone does not project per-version schemas in `@typespec/json-schema` or custom emitters; multi-version output requires resolving `getVersioningMutators` snapshots consistently across every emitter (demonstrated in `playground/07-advanced-119-features/run.mjs`, noting `unsafe_mutateSubgraphWithNamespace` lives under `@typespec/compiler/experimental`).

## 3. Authoring safe contracts

### Wire naming (`emitters/nami-lint/src/policy.ts`)
- Write `camelCase` identifiers in `.tsp` (C# receives `PascalCase`, TS receives the `.tsp` name) and attach `@encodedName("application/json", "snake_case")` for JSON body properties under `Nami.Api.Contracts`.
- Legitimate non-derived wire names (such as OTLP `InstrumentationScope.scopeName` → `"name"` or `sessions_with_genai`) live in `WIRE_NAME_EXCEPTIONS` in `emitters/nami-lint/src/policy.ts`.

### 64-bit integers (`int64` / `uint64`) and `@encode(string)`
- Pair 64-bit integers on JSON wire models with `@encode(string)` so values above JavaScript's `Number.MAX_SAFE_INTEGER` (`2^53 - 1 = 9007199254740991`, where `Number("9007199254740993")` silently rounds to `9007199254740992`) survive JSON round-trips. C# emits `[JsonNumberHandling(JsonNumberHandling.WriteAsString | JsonNumberHandling.AllowReadingFromString)]`.
- **TypeSpec `1.19.0` derived-scalar default bug (measured 2026-12-14, `ce3b277`):**

| `@encode(string)` placement | TypeSpec `1.19.0` default output | `nami` handling |
| --- | --- | --- |
| On property (`bigId?: int64 = 9007199254740993`) | `"9007199254740993"` (string) | Native `1.19.0` OK |
| On own scalar (`DurationNs`) | `"42"` (string) | Native `1.19.0` OK |
| On nullable property (`int64 \| null = 7`) | `"7"` on outer node | `emit-schemas.mjs` (`db0f41e`) rewrites outer union node only (no inner duplicate) |
| Inherited from base scalar (`scalar Derived extends DurationNs; x?: Derived = 5`) | **`5` (JSON number beside `type: "string"`)** | Keep base-scalar walker in `emitters/csharp/src/exact-schema.ts` until fixed upstream |

- **Stdlib integer inheritance trap (`intrinsics.tsp:31-71`):** In TypeSpec's stdlib, `int8 → int16 → int32 → int64 → integer`, `uint8 → uint16 → uint32 → uint64 → integer`, and `safeint extends int64`. When walking `scalar.baseScalar` to detect 64-bit integers, stop at the **nearest built-in scalar** rather than checking whether `int64`/`uint64` appears anywhere in the ancestor chain.
  - **Known latent bug in `nami` (`2026-12-14`):** `emitters/csharp/src/exact-schema.ts:4-9` (`kind()`) walks `baseScalar` straight to `int64`/`uint64` without stopping at `int32`/`uint32`/`safeint` — masked today because the C# emitter throws on `@encode(string)` for 32-bit ints, but fix `kind()` to stop at the first stdlib scalar before adding any encoded 32-bit or `safeint` scalar.

### Unions and nullables
- Tagged wire unions use `@discriminated` (`kind`, no implicit envelope) and emit C# 15 `public readonly union Name(...)` with an explicit AOT `JsonConverter<T>` that rejects empty/default unions on serialization (`emitters/csharp/src/emitter.ts:518`).
- Mixed primitive/object value unions (`@slotValue`, such as `OtlpAttributeValue`) emit C# 15 `closed class` (`emitters/csharp/src/mixed-union.ts:119`).
- JSON Schema 2020-12 nullable shapes diverge by target: `string | null` emits `type: ["string", "null"]`, while `$ref | null` emits `anyOf: [{ $ref }, { type: "null" }]`.

### Nine valid-TypeSpec hazards in `nami`'s emitters (checked 2026-12-14)
TypeSpec compiles all nine with zero diagnostics while `nami`'s emitters produce broken or degraded output (the first four are reproduced in `playground/06-emitter-traps-guardrails/run.mjs`; the remaining five were verified in emitter sources):

| `.tsp` construct | Failure in `nami` output | Safe pattern |
| --- | --- | --- |
| Property PascalCases to enclosing model (`model Span { span: string; }`) | C# `CS0542` member/type name collision | Rename the property (keep wire key via `@encodedName` if needed) |
| `prop: never;` | C# emits invalid `void` property | Omit the property or model absence via optionality / union variants |
| Inline anonymous model (`detail: { code: string; };`) | Empty C# type name / broken TS (`"detail": ;`) | Extract a named `model` |
| Untagged mixed primitive + model union as property type | C# silently falls back to `object` with no diagnostic | Use `@discriminated` (or `@slotValue` for explicit closed-class value bags) |
| Model without `namespace` or `@@csharpNamespace` | Declaration omitted while references remain | Declare under a mapped namespace or add `@@csharpNamespace` in `emit-config.tsp` |
| `@encode(string)` on dates, `bytes`, or 32-bit integers | C# emitter throws `String encoding needs a converter for …` | Restrict `@encode(string)` to `int64`/`uint64` unless adding a C# converter (and fixing `exact-schema.ts`) |
| Bare `int64` / `uint64` without `@encode(string)` | JS/TS `number` silently corrupts values `> 2^53 - 1` | Add `@encode(string)` on JSON wire models |
| `model Tags is string[];` | C# emits empty `class Tags {}` beside `IReadOnlyList<string>` | Use `string[]` directly or `alias` |
| Non-identifier names (`` `content-type` ``, `$schema`, `` `2fa` ``) | Invalid C# identifiers | Use clean camelCase identifiers + `@encodedName("application/json", ...)` |

## 4. `nami-lint` rules, code fixes, and suppressions

Configured in `contracts/tspconfig.yaml`: `@typespec/http/all`, `@typespec/compiler/unused-using`, `@typespec/compiler/unused-template-parameter`, and `@ancplua/typespec-nami-lint/all` (plus narrower rulesets `/wire` and `/storage` for focused runs).

| Group | Rules (`emitters/nami-lint/src/rules/`) |
| --- | --- |
| `wire` (8) | `wire-name-snake-case` (fix: `nami-add-wire-name`), `http-param-snake-case`, `identity-binding`, `identity-edge-typed`, `confusable-identity-documented`, `wire-root-twin`, `duplicate-wire-name`, `duplicate-member-value` |
| `storage` (4) | `storage-column-order` (fix: `nami-renumber-column-orders` — check DuckDB schema hash impact before applying), `storage-index-redundant`, `storage-index-composite`, `storage-index-budget` (`STORAGE_INDEX_BUDGET` in `policy.ts`) |
| `hygiene` (3) | `unreachable-declaration`, `duplicate-model-shape`, `suppression-reason` |

**Suppression contract (`scripts/check-suppressions.mjs`):** Carry an intentional exception as `#suppress "<rule>" "<ledger-id or reason>"` on the declaration. The gate fails on stale/unused suppressions, missing reasons, or any suppression of `suppression-reason` (used or unused). Currently `0` suppressions sit on `main` (`2026-12-14`).

## 5. Writing and modifying `nami` emitters, decorators, and lint rules

### `auto dec` vs `extern dec` (`emitters/csharp/lib/main.tsp`, `src/decorators.ts`)
- 23 of the 24 C# decorators (plus `tsBrand` in `emitters/ts-types`) are `auto dec`; `catalogValue` remains `extern dec` because its JS validates C# identifier syntax.
- Target type constraints (`Scalar`, `Model`, `ModelProperty`, `Union`) require `using TypeSpec.Reflection;`.
- Arguments are stored as `{ paramName: value }` (with `...rest` packed into an array, no-arg decorators as `{}`): renaming a `.tsp` parameter requires updating `DecoratorArguments` in `emitters/csharp/src/decorators.ts`.
- Duplicate inline `@dec` warns (failing under `--warn-as-error`), whereas `@@dec(...)` augments overwrite silently (`last-write-wins`).
- `getAutoDecoratorTargets(program, fqn)` returns a `Map<Type, unknown>` (not a `Set`).
- **State-key migration catch (`auto-decorator.ts:15-17` vs `library.ts:78-80`):** `auto dec` keys state on `Symbol.for("dec:" + decoratorFqn)`, whereas a standard `extern dec` calling `lib.createStateSymbol(name)` uses `Symbol.for(lib.name + "." + name)` — a different symbol. To migrate an `auto dec` to `extern dec` without breaking `hasAutoDecorator` / `getAutoDecoratorValue` readers, write state inside the `$decorator` via `setAutoDecorator(program, fqn, target, data)` rather than `createStateSymbol`.

### `internal model` for decorator option bags
- `emitters/csharp/lib/main.tsp:23-36` declares `OutputOptions`, `TableOptions`, and `ColumnOptions` as `internal model` so contracts can pass `#{ ... }` values while cross-package type references fail with `invalid-ref` (`checker.ts:4425-4467`) and LSP completions hide them.
- **Boundary:** `SymbolFlags.Internal` does **not** filter models out of `namespace.models` or `navigateProgram` (`checker.ts:5287-5289`), and it does not emit `internal` in C#. Those option models stay un-emitted only because `Nami.Api.Schema.Emit.CSharp` is not mapped as an output namespace.

### Linter and AST rules (`1.19.0`)
- **`DocData.sourceTarget` and `#suppress` (`confusable-identity-documented.ts`, `59a40ba`):** `getDocData(program, target).sourceTarget` points inside the declaration for `/** */` (`Doc`) and `@doc` (`DecoratorExpression`), but to an external `AugmentDecoratorStatement` for `@@doc(Target, "...")`. Reporting a lint diagnostic directly on an external `sourceTarget` bypasses `#suppress` written on the declaration; guard with an AST ancestry check (`writtenOn(target, docData.sourceTarget) ? docData.sourceTarget : target`).
- **Template parameter augments:** `@@doc(Bar.a::type, "...")` fails in `1.19.0` with `augment-decorator-target`. Target `Bar.a` (property) or the referenced type itself.
- **Prefer `navigateProgram` over `namespace.models`:** Inline declaration expressions (`model.expression === true`) are visited by `navigateProgram` but omitted from `namespace.models` (`N111`).
- **Diagnostic accessors:** Follow the `[value, diagnostics]` return convention and let one caller report diagnostics.

### Configuration and runtime traps
- `features:` in `tspconfig.yaml` requires `kind: project`.
- Passing a `kind: project` file through `--config` / `configPath` fails with `config-project-not-as-cli-config` (`config-to-options.ts:71-79`); let config discovery load it via `resolveCompilerOptions(NodeHost, { cwd, entrypoint, overrides })`.
- Calling `compile(NodeHost, entry, opts)` directly skips `tspconfig.yaml` and fails with `auto-decorator-disabled` / `typeref-disabled` / `union-extends-disabled`.
- **Package-scoped library features (`features.ts:54-63`):** A library's own `tspconfig.yaml` activates its `features:` when imported as a package (`import "./emitters/csharp"`), not when imported by file path (`lib/main.tsp`). Any diagnostic inside that `tspconfig.yaml` silently drops its `features`.
- **Production `.ts` vs scratch `.mts`:** Bun executes `.mts` decorator/provider modules directly with zero `tsc` step (useful for quick probes), but skips static TypeScript type-checking. `nami` keeps compiled `.ts` libraries built via `tsc -b` (`bun run build:emitters`, `f778109`) for all committed emitters and linters.

## 6. Experimental `1.19.0` feature governance (`features.ts:9-32`)

All six flags below are experimental compiler opt-ins in `1.19.0`. Isolate enabled flags inside library `tspconfig.yaml` files rather than the root project config where practical.

| Flag | Status in `nami` | Verified behavior & decision rule (`2026-12-14`) |
| --- | --- | --- |
| `auto-decorators` | **Active** (`emitters/csharp`, `emitters/ts-types`) | Replaces boilerplate state maps for data-only decorators (`23/24` C# + `tsBrand`). Watch param-name coupling and `setAutoDecorator` on `extern` migration. |
| `type-info-provider` | **Active** (`agent-control`) | Exports `$provideTypeInfo = defineTypeInfoProvider(...)` in `agent-control/src/index.ts:19-26`; queried via `program.getTypeInfo(...)` (`mise run agent -- type-info <Namespace.Model.property>` — answers `ModelProperty` targets under `Nami.Api.Contracts`). |
| `typeref` | **Verified candidate (`N114`)** | Empirically proven on `1.19.0` (`playground/05`): `typeref(SpanRow.traceId)` yields `TypeRefValue` targeting `ModelProperty`, rejects typos at compile time, and resolves self-referentially (`@indexColumns(typeref(SelfRow.id))`, 0 cycles). Concrete target: replace string `indexes?` / `uniqueIndexes?` in `TableOptions` (`emitters/csharp/lib/main.tsp:28`). Project `.name`/`.kind` before JSON serialization because `TypeRefValue.target` is cyclic. |
| `union-extends` | **Hold (situational)** | Enforces **structural** `checkTypeAssignable` against a base type (`checker.ts:8106-8120`) — not variant inheritance. Accepts named `Model`, `Scalar`, `Enum`, or `Union` (including union expressions like `string \| int32`), and rejects `ModelExpression` (including `alias Env = { ... }`, error `extend-union`). `nami` keeps alias spreads (`EngineEnvelope`) because C# 15 `readonly union` needs no base class and alias spreads avoid emitting an extra nominal base type. |
| `declaration-expressions` | **Hold (blocked on `N111`)** | Inline named models (`model.expression === true`) are skipped by `namespace.models` loops in `nami-lint`; keep off until whole-program rules migrate to `navigateProgram`. |
| `function-declarations` | **Hold for wire naming** | `extern fn` + `$functions` computes compile-time constants cleanly (`playground/07`), but avoid it for `@encodedName` casing: it still duplicates the property name as an unchecked string literal, reduces wire-key greppability, and `nami-lint`'s `wire-name-snake-case` + `nami-add-wire-name` already enforces casing without an experimental flag. |

## 7. Upgrading `@typespec/*` in `nami`

1. Check releases: `mise run typespec:check` (reads channel policy from `contracts/typespec-packages.json`, supports `--tag next` and `--offline`).
2. Apply compatible pins: `mise run typespec:update` (validates package identities, imports every entry point, refreshes `contracts/typespec-api-reference.json`, runs contract parity, and automatically rolls back on failure).
3. If an upgrade intentionally changes generated wire schemas or fixes a dated workaround above (derived-scalar `@encode(string)` defaults, `@typespec/json-schema` `@encodedName` support), re-run the matching probe in `~/RiderProjects/typespec` (`bun run verify`), migrate contracts/emitters explicitly, and finish with `mise run check` (`./eng/build.sh Check --Configuration Release`).
