# BIS — TypeSpec 1.19 Living Verification Playbook (`playground/neon`)

> **Branch:** `ANcpLua/typespec@playground/neon` (never push to `main`)  
> **Toolchain verified 2026-12-14:** `@typespec/compiler@1.19.0`, `@typespec/http@1.19.0`, `@typespec/json-schema@1.19.0`, `@typespec/openapi@1.19.0`, `@typespec/openapi3@1.19.0`, `@typespec/tspd@0.78.0`, `@typespec/versioning@0.89.0` · **Bun 1.4.5** (`node` not required) · **.NET SDK 11.0.101** (`net11.0`, C# 15, `PublishAot`).

This fork strips Microsoft's upstream monorepo down to a fast, un-hobbled contract engineering workbench: 41 unused packages (Java, Python, Go, Rust, XML, website, IDE extensions, pnpm/turbo/chronus/CI scaffolding, and all upstream tests) are gone. Only the `src/`, `lib/`, and `package.json` of the 7 pinned packages remain in `packages/` (**397 files / 3.9 MB**, 0 test files) so compiler internals (`features.ts`, `checker.ts`, `auto-decorator.ts`) stay greppable while everything executes in milliseconds under Bun and `.NET 11`.

Every claim below is backed by an executable demo or live probe in `playground/`. Nothing here is theory.

---

## Quick Start

```sh
# Run all 11 executable verification steps (solution file check + Demos 01-07 + 12-probe matrix + strict live check + HTTP workbench smoke)
bun run verify

# Build all C# (.NET 11 / C# 15) demo projects in Release (0 warnings, 0 errors)
heavy dotnet build playground/TypeSpecPlayground.slnx -c Release

# Instant (<100 ms) live CLI syntax check + TypeGraph + C# 15 & TS 7.1 preview + guardrails
bun run check
bun run check --watch
bun run check --ts --type-info Playfield.StartedEvent --emit both
bun run check --all-features --emit none --code 'model S { @encode(string) ts: int64 = 9007199254740993; }'
bun run check --json --code 'model Foo { id: string; }'

# Instant browser + HTTP live workbench (Bun.serve at http://127.0.0.1:4190)
bun run play
bun run play:smoke

# Run all 12 fast capability/quirk probes (~250 ms)
bun run matrix
```

---

## 1. Executable Verification Map

| Suite | Command | Proves (Empirically Executed) | Targets |
| --- | --- | --- | --- |
| **01** `playground/01-auto-dec-and-mts/` | `bun run demo:01` | `auto dec` + `...rest` + `@@` last-write-wins + zero-build `.mts` decorator + programmatic `compile()` config trap | TypeSpec 1.19 · Bun TS |
| **02** `playground/02-encoded-int64-defaults/` | `bun run demo:02` | `@encode(string)` 64-bit defaults (`9007199254740993`), **confirmed 1.19 derived-scalar number bug**, JS precision loss, NativeAOT C# STJ round-trip | TypeSpec 1.19 · JSON Schema · .NET 11 AOT |
| **03** `playground/03-json-schema-nullable-and-filenames/` | `bun run demo:03` | `file-name: "{name}.schema.{ext}"`, nullable `["string","null"]` vs `$ref` `anyOf`, **`@encodedName` ignored by JSON Schema vs honored by OpenAPI 3.2.0** | TypeSpec 1.19 · JSON Schema · OpenAPI 3.2.0 |
| **04** `playground/04-doc-sourcetarget-lint/` | `bun run demo:04` | `getDocData().sourceTarget` across `/** */`, `@doc`, `@@doc` + **`#suppress` bypass bug** fixed by `writtenOn(...)` | TypeSpec 1.19 Compiler API |
| **05** `playground/05-typeref-and-csharp15-unions/` | `bun run demo:05` | **Closes both N114 `typeref` questions**, proves `union-extends` is a variant constraint (not inheritance), generates & runs **C# 15 `readonly union`** + TS union | TypeSpec 1.19 · .NET 11 C# 15 · Bun TS |
| **06** `playground/06-emitter-traps-guardrails/` | `bun run demo:06` | 4 valid-TypeSpec traps that silently break/degrade C# (`CS0542`, `never`, anonymous model, mixed union) + reusable `validateContractGuards()` | TypeSpec 1.19 · C# Emitter Guardrails |
| **07** `playground/07-advanced-119-features/` | `bun run demo:07` | `$provideTypeInfo` / `program.getTypeInfo`, compile-time `extern fn` feeding `@encodedName`, `declaration-expressions` N111 walk trap, `@typespec/versioning` `v1`→`v2` snapshots | TypeSpec 1.19 · Bun TS · Versioning |
| **Live** `playground/live/check.mjs` | `bun run check` | <100 ms live syntax/emitter/guardrail CLI (`--watch`, `--code`, `--all-features`, `--ts`, `--type-info`, `--emit`, `--json`) on `scratch.tsp` | TypeSpec 1.19 · JSON Schema · OpenAPI 3.2 · C# 15 · TS 7.1 |
| **Web** `playground/live/server.mjs` | `bun run play` | Zero-dep `Bun.serve` browser + HTTP live workbench (`http://127.0.0.1:4190`, presets, flag toggles, smoke-tested via `bun run play:smoke`) | TypeSpec 1.19 · C# 15 · TS 7.1 · OpenAPI 3.2 |
| **Matrix** `playground/live/syntax-matrix.mjs` | `bun run matrix` | 12 focused probes covering all 6 experimental flags + 1.19 quirks in ~250 ms | TypeSpec 1.19 Compiler API |

Rider solution: `playground/TypeSpecPlayground.slnx` has one solution folder per demo (its `.tsp`, runner and config files, plus the C# project in demos 02 and 05), `live`, and `Solution Items` for the root files. Rider's Solution view shows only what the `.slnx` lists, so `bun run verify` starts with `playground/solution-check.mjs`: it fails and prints the missing line when a playground file (tracked, or new and not ignored) is not listed, or a listed path is gone. Rider adds the line itself for a file created in its Solution view.

---

## 2. Compiler 1.19 Feature Flags & Two Silent Config Traps

Source of truth: `packages/compiler/src/core/features.ts:9-67`. TypeSpec 1.19.0 defines exactly **6** opt-in compiler features:

```yaml
# tspconfig.yaml
kind: project # REQUIRED — without `kind: project`, `features:` is rejected!
features:
  - "auto-decorators"
  - "typeref"
  - "union-extends"
  - "type-info-provider"
  - "function-declarations"
  - "declaration-expressions"
```

### Verified traps
1. **`kind: project` is mandatory for `features:`** (caught live in Demo 05): omitting `kind: project` fails config loading with `Property "features" can only be used in a project config (with kind: project)`.
2. **Programmatic `compile()` ignores `tspconfig.yaml`** (verified in Demo 01 & Demo 07): calling `compile(NodeHost, entry, { noEmit: true })` never reads `tspconfig.yaml` and emits `auto-decorator-disabled` / `typeref-disabled` / `union-extends-disabled`. Always load options through `resolveCompilerOptions(NodeHost, { cwd, entrypoint, overrides })` first.
3. **Library-scoped opt-in (`features.ts:54-63`):** `isCompilerFeatureEnabled` checks the package that owns the source file (`getLocationContext`). A contract library can enable experimental flags in its own `tspconfig.yaml` without forcing every consumer to list them.

---

## 3. `auto dec` + Zero-Build `.mts` Decorators (`playground/01-auto-dec-and-mts/`)

Run: `bun run demo:01`

### Best tricks verified
- **Zero-JS metadata decorators with `auto dec`:**
  ```typespec
  using TypeSpec.Reflection;
  auto dec brand(target: Scalar, label: valueof string, ...tags: valueof string[]);
  @brand("trace-id", "otel", "hex32")
  scalar TraceId extends string;
  @@brand(OverriddenId, "augmented-last-write-wins", "override");
  ```
  - Stores a uniform `{ paramName: value }` record (`...rest` packs into an array: `{ label: "trace-id", tags: ["otel", "hex32"] }`).
  - State key is `Symbol.for("dec:<fqn>")` (`packages/compiler/src/core/auto-decorator.ts:15-17`) — **seamless zero-breakage migration path** if an `auto dec` later grows validation logic and becomes `extern dec`.
  - Duplicate / `@@` augment is **last-write-wins** (overwrites the entire record).
  - **API trap:** `getAutoDecoratorTargets(program, fqn)` returns a `Map<Type, unknown>`, not a `Set` — iterate `.keys()` or `[target, data]` entries.
  - **Reflection trap:** `Scalar` / `Model` target constraints in `auto dec` / `extern dec` require `using TypeSpec.Reflection;`.
- **Single-file `.mts` TypeScript decorators with zero `tsc` build step:**
  `import "./probe.mts";` compiles and executes directly under Bun + TypeSpec 1.19 (`$decorators` export in `playground/01-auto-dec-and-mts/probe.mts`). Demo 01 verifies invalid tags emit custom compile-time diagnostic `invalid-tag` with no build step, no `dist/`, and no `tsconfig`.

---

## 4. `typeref` (Both N114 Questions Closed) & `union-extends` → C# 15 + TS (`playground/05-typeref-and-csharp15-unions/`)

Run: `bun run demo:05`

### N114 empirical answers (previously open in `nami/docs/typespec.md`)
Stdlib signature (`packages/compiler/lib/intrinsics.tsp:237`, `lib/std/types.tsp:96`):
```typespec
scalar TypeRef<T = unknown>;
extern fn typeref(target: unknown): valueof TypeRef;
```

1. **Does `typeref(SpanRow.traceId)` accept a `ModelProperty`?**  
   **YES.** `@@indexColumns(SpanRow, typeref(SpanRow.traceId), typeref(SpanRow.startedAtNs))` produces `TypeRefValue` entries with:
   `{ valueKind: "TypeRefValue", targetKind: "ModelProperty", targetName: "traceId", ownerModel: "SpanRow" }`.
   A typo (`typeref(SpanRow.trace_id_typo)`) fails at TypeSpec compile time (also verified in `live/syntax-matrix.mjs` probe 03).
2. **Does a model's OWN decorator referencing its own properties resolve without a cycle?**  
   **YES — 0 errors, 0 cycles.**
   ```typespec
   @indexColumns(typeref(SelfRow.id))
   model SelfRow { id: string; }
   ```
   Resolves cleanly to `ModelProperty("id", ownerModel: "SelfRow")`. Both direct `@` and augment `@@` work.
3. **Serialization trap:** `TypeRefValue.target` is a live cyclic AST node (`ModelProperty → Model → properties`). Never pass raw `auto dec` / `TypeRefValue` records into `JSON.stringify` — project `{ targetKind, targetName, ownerModel }` first.

### `union-extends` surprise (`packages/compiler/src/core/checker.ts:8054-8120`)
**Counter-intuitive rule:** `union X extends Base { ... }` is **NOT** variant inheritance (it does NOT copy variants from `Base`). It is a **variant upper-bound constraint**: `checkUnionVariantAgainstBaseType` verifies every variant in `X` is assignable to `Base`!

```typespec
model QueryEnvelope { tag: string; }
model QueryOk extends QueryEnvelope { tag: "ok"; rowCount: int32; elapsedMs: int64; }
model NotFoundError extends QueryEnvelope { tag: "notFound"; traceId: string; }
model RateLimitedError extends QueryEnvelope { tag: "rateLimited"; retryAfterSec: int32; }

union ExtendedQueryResult extends QueryEnvelope {
  ok: QueryOk,
  notFound: NotFoundError,
  rateLimited: RateLimitedError,
}
```
- Adding a rogue variant (`model Rogue { oops: int32; }`) fails immediately with `unassignable` (verified by Demo 05 negative probe).
- `union.baseType` exposes `QueryEnvelope` directly to emitters — compile-time proof that every case carries the discriminator/envelope!

### Dual C# 15 + TypeScript generation (compiled & executed live)
Demo 05 walks `ExtendedQueryResult.variants` and emits:
- **C# 15 (`csharp/GeneratedUnions.g.cs`):**
  ```csharp
  public sealed record QueryOk(int RowCount, long ElapsedMs);
  public sealed record NotFoundError(string TraceId);
  public sealed record RateLimitedError(int RetryAfterSec);
  public readonly union ExtendedQueryResult(QueryOk, NotFoundError, RateLimitedError);
  ```
  Consumed with an exhaustive switch (`null => "unset"`, **no `_ =>` wildcard** so adding a TypeSpec variant triggers `CS8509` with `TreatWarningsAsErrors=true`).
- **TypeScript (`ts/generated-unions.ts`):** discriminated union switched on `r.tag` with `const _exhaustive: never = r;`.
- Observed output: `CSHARP15_UNIONS_OK ok:42@7ms | notFound:0af76519 | rateLimited:15s | unset` and identical TS summary.

---

## 5. `@encode(string)` 64-Bit Defaults & NativeAOT C# (`playground/02-encoded-int64-defaults/`)

Run: `bun run demo:02`

Why string encoding is mandatory for `int64`/`uint64` JSON contracts: JS `Number("9007199254740993")` silently corrupts to `"9007199254740992"` (above `2^53 - 1`).

### Empirical TypeSpec 1.19.0 default matrix (measured in Demo 02 + Matrix probe 08)

| Declaration | Emitted JSON Schema `default` | Type | Action for `nami` |
| --- | --- | --- | --- |
| `@encode(string) bigId?: int64 = 9007199254740993;` | `"9007199254740993"` | `string` | Native 1.19 OK |
| `ownDuration?: DurationNs = 42;` (`DurationNs` has `@encode(string)`) | `"42"` | `string` | Native 1.19 OK |
| `@encode(string) optLimit?: int64 \| null = 7;` | `"7"` (outer node) | `string` | Native 1.19 OK (`nami` `db0f41e` keeps outer only) |
| `scalar DerivedDurationNs extends DurationNs; derivedDuration?: DerivedDurationNs = 5;` | `5` (**JSON number** beside `type: "string"`!) | `number` | **BUG IN 1.19.0** — keep base-scalar walker in `nami/contracts/emitters/csharp/src/exact-schema.ts` |

### NativeAOT C# pattern (`PublishAot=true`, zero reflection)
```csharp
[property: JsonNumberHandling(JsonNumberHandling.WriteAsString | JsonNumberHandling.AllowReadingFromString)]
long BigId
```
Combined with `[JsonSerializable(typeof(TelemetryPayload))]`, round-trips `9007199254740993L` losslessly as `"9007199254740993"`.

**Stdlib hierarchy trap (caught in `live/check.mjs`):** In TypeSpec stdlib, `int32` extends `int64` (`int8 → int16 → int32 → int64 → safeint/integer`). An emitter walking `scalar.baseScalar` to flag bare 64-bit integers must stop at the **nearest built-in scalar** (`int32` ≠ `int64`) instead of testing whether `int64` appears anywhere in the ancestor chain!

---

## 6. JSON Schema 2020-12 vs. OpenAPI 3.2.0 Divergence (`playground/03-json-schema-nullable-and-filenames/`)

Run: `bun run demo:03`

1. **Per-model files without post-splitting:** `file-name: "{name}.schema.{ext}"` emits clean `Cursor.schema.json` and `QueryRequest.schema.json`.
2. **Nullable representation split:**
   - Primitive `string | null` → `{ "type": ["string", "null"] }` (compact 2020-12 type array).
   - Model reference `Cursor | null` → `{ "anyOf": [{ "$ref": "Cursor.schema.json" }, { "type": "null" }] }`.
3. **`@encodedName` divergence trap (live proof):**
   On `@encodedName("application/json", "span_count") spanCount: int32;`:
   - `@typespec/json-schema@1.19.0` **ignores** `@encodedName` → emits property key `"spanCount"`.
   - `@typespec/openapi3@1.19.0` with `openapi-versions: ["3.2.0"]` **honors** `@encodedName` → emits `"openapi": "3.2.0"` and property key `"span_count"`.
   - This is why `nami`'s published MCP tool schemas must route through OpenAPI 3.2 (or rewrite wire names explicitly) rather than shipping raw `@typespec/json-schema` output.

---

## 7. Linter & Emitter Guardrails (`playground/04`, `06`, `07`, `live/`)

### `DocData.sourceTarget` + `#suppress` bypass (`playground/04-doc-sourcetarget-lint/`)
Run: `bun run demo:04`
- `/** ... */` (`SyntaxKind.Doc`, 51) and `@doc(...)` (`DecoratorExpression`, 5) live inside the `scalar` AST node (`writtenOnDeclaration: true`).
- `@@doc(AugmentedDocId, ...)` (`AugmentDecoratorStatement`, 4) lives outside the `scalar` (`writtenOnDeclaration: false`).
- **Trap:** Reporting a lint diagnostic blindly on `docData.sourceTarget` leaks **1 warning past `#suppress` written on the `scalar`**. Guarding with `writtenOn(scalar, docData.sourceTarget) ? docData.sourceTarget : scalar` brings leaked warnings to **0** (matches `nami` `59a40ba`).

### Declaration-expression walker trap (N111) & `augment-decorator-target` (`playground/07` & `live/syntax-matrix.mjs`)
Run: `bun run demo:07` / `bun run matrix`
- A named inline model (`detail: model InlineDetail { ... }`) has `model.expression === true`: **`navigateProgram` visits it, `namespace.models.has("InlineDetail")` is `false`!** Linter rules and emitters that iterate `ns.models` silently miss inline declaration expressions.
- Augmenting a template parameter (`@@doc(Bar.a::type, "...")`) is now an error (`augment-decorator-target`, matrix probe 10). Target `Bar.a` or the concrete type `Ref`.

### 4 Silent C# Emitter Traps (`playground/06-emitter-traps-guardrails/`)
Run: `bun run demo:06`

All 4 compile with **0 TypeSpec errors** while breaking or degrading C# codegen (mirroring upstream `http-server-csharp` failures). `validateContractGuards(program, ns)` catches all 4 before emission:

| Guard Code | Trigger in `.tsp` | Failure in C# Output |
| --- | --- | --- |
| `guard/cs0542-member-name` | `model Span { span: string; }` | PascalCase `Span` collides with enclosing type (`CS0542`) |
| `guard/never-property` | `impossible: never;` | No valid C# property type (`void` is illegal) |
| `guard/anonymous-inline-model` | `meta: { code: string; };` | Anonymous `Model` (`name === ""`) breaks named DTOs & STJ source-gen |
| `guard/mixed-primitive-model-union` | `union Mixed { raw: string, structured: CleanSpan }` | Naive emitters silently collapse to `object` (wrap primitives or tag explicitly) |

---

## 8. Advanced 1.19 APIs: `type-info-provider`, `extern fn`, `@typespec/versioning` (`playground/07-advanced-119-features/`)

Run: `bun run demo:07`

1. **`type-info-provider` (`$provideTypeInfo` + `program.getTypeInfo`):** Declared directly in `ext.mts` (zero build), queried on demand for IDE hover or agent tooling (`mise agent -- type-info`). Demo 07 returns:
   `NeonAdvanced contract: QueryStats.recordCount | JSON key: \`record_count\` | Required: true`.
2. **Compile-time `extern fn` (`function-declarations`):**
   ```typespec
   extern fn snakeWireKey(name: valueof string): valueof string;
   const computedWireKey = snakeWireKey("maxBatchBytes"); // -> "max_batch_bytes"
   @encodedName("application/json", computedWireKey)
   maxBatchBytes?: int32;
   ```
   Eliminates hand-typed duplicate `snake_case` literals in `@encodedName`!
3. **Concrete version snapshots (`@typespec/versioning` `getVersioningMutators` + `unsafe_mutateSubgraphWithNamespace`):**
   Projects `@renamedFrom(Versions.v2, "spanCount")`, `@removed(Versions.v2)`, `@added(Versions.v2)` into isolated versioned graphs:
   - `v1`: `["spanCount", "legacyFlag", "maxBatchBytes"]`
   - `v2`: `["recordCount", "traceRatio", "maxBatchBytes"]`

---

## 9. Contract-Generator Optimization Roadmap for `nami`

Derived directly from verified code in this branch:

1. **Replace stringly-typed column/field refs with `typeref`:** Both `@dec(typeref(Self.prop))` and `@@dec(Row, typeref(Row.prop))` compile cleanly (Demo 05). Renaming a field in `.tsp` becomes an instant compiler error instead of runtime/SQL drift.
2. **Replace pure-metadata `$dec` JS boilerplate with `auto dec`:** Identical `Symbol.for("dec:<fqn>")` state key guarantees non-breaking upgrade back to `extern dec` whenever custom validation is needed (Demo 01).
3. **Enforce union envelopes with `union-extends`:** `union X extends Envelope` prevents untagged/rogue variants at TypeSpec compile time and feeds clean `public readonly union` C# 15 generation (Demo 05).
4. **Compute wire keys with `extern fn` (or verify via guardrails):** `snakeWireKey` proves compile-time key derivation works directly inside `@encodedName` (Demo 07); `playground/live/check.mjs` catches missing `snake_case` or bare `int64` in <100 ms.
5. **Port `validateContractGuards` into `nami-lint`:** Catch `CS0542`, `never`, anonymous inline models, and mixed unions in TypeSpec lint (~50 ms) before `dotnet build`.
6. **Keep two intentional `nami` workarounds until upstream fixes them:**
   - Base-scalar `@encode(string)` default walker in `exact-schema.ts` (derived-scalar number bug, Demo 02).
   - OpenAPI 3.2 route for published MCP tool schemas (`@typespec/json-schema` ignores `@encodedName`, Demo 03).
