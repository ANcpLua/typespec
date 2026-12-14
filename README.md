# ANcpLua/typespec (`playground/neon`)

Stripped, runnable **TypeSpec 1.19.0** source reference and instant live syntax-check playground tailored for `ANcpLua/nami` (`.NET 11` / C# 15 unions + TypeScript 7.1 / Bun).

- **Start here for the verified 1.19 contract reference:** [BIS.md](BIS.md)
- **Instant live syntax-check CLI & browser playground:** [playground/live/README.md](playground/live/README.md)

## Quick Start

```sh
bun install

# Instant live syntax, TypeGraph, C# 15 / TS 7.1 preview, JSON Schema 1.19 & OpenAPI 3.2.0 check
bun run playground/live/check.mjs
bun run playground/live/check.mjs --watch
bun run playground/live/check.mjs --code '@jsonSchema model Hit { @encode(string) ts: int64 = 9007199254740993; }'

# Interactive local browser + HTTP live playground (http://127.0.0.1:4190)
bun run playground/live/server.mjs

# 12 executable TypeSpec 1.19 capability & quirk probes (~230 ms)
bun run playground/live/syntax-matrix.mjs

# Full executable demo suite (Bun + .NET 11 / C# 15)
bun run verify
```

## Repository Layout

- **`packages/`** — Stripped read-only upstream TypeSpec 1.19 reference sources for only the 7 modules our stack uses (`compiler`, `http`, `json-schema`, `openapi`, `openapi3`, `tspd`, `versioning`). Upstream Java/Python/Go/Rust/XML emitters, website, IDE extensions, `tsp-openapi3` importer, init templates, changelogs, and test suites are removed.
- **`playground/live/`** — Instant live syntax-check CLI (`check.mjs`), editable scratchpad (`scratch.tsp`), 12-probe capability matrix (`syntax-matrix.mjs`), and local HTTP/browser playground (`server.mjs`).
- **`playground/01-auto-dec-and-mts/`** — `auto dec` vs. zero-build `.mts` decorators and `resolveCompilerOptions` feature gating.
- **`playground/02-encoded-int64-defaults/`** — `@encode(string)` 64-bit integer defaults (including inherited-base quirk) + `.NET 11` AOT C# roundtrip.
- **`playground/03-json-schema-nullable-and-filenames/`** — JSON Schema 1.19 `file-name` templates, `T | null` type arrays vs. OpenAPI `3.2.0` `@encodedName`.
- **`playground/04-doc-sourcetarget-lint/`** — `DocData.sourceTarget`, `@@doc`, and `#suppress` `writtenOn` guard.
- **`playground/05-typeref-and-csharp15-unions/`** — `typeref(Model.prop)` (N114), `union ... extends`, and exhaustive C# 15 `union` + TypeScript discriminated union generation.
- **`playground/06-emitter-traps-guardrails/`** — Reproducible emitter traps (`CS0542`, `never`, anonymous models, untagged mixed unions).
- **`playground/07-advanced-119-features/`** — `type-info-provider` (`$provideTypeInfo` + `program.getTypeInfo`), `function-declarations` (`extern fn` → `@encodedName`), `declaration-expressions` (N111 walk trap), and `@typespec/versioning` (`getVersioningMutators` v1/v2 snapshots).

> **Branch discipline:** All custom playground work lives exclusively on `playground/neon`; `main` tracks upstream `microsoft/typespec`.
