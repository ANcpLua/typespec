# Live TypeSpec 1.19 Syntax-Check Playfield

Instant (<150 ms) live compiler, TypeGraph, JSON Schema 1.19 / OpenAPI 3.2.0 emitter, C# 15 + TypeScript 7.1 preview, and `nami` guardrail workbench against the pinned `@typespec/*` 1.19.0 toolchain under Bun.

## Quick Commands

```sh
# 1. Check the editable scratchpad (playground/live/scratch.tsp)
bun run check

# 2. Live watch mode — edit playground/live/scratch.tsp and see instant output on every save
bun run check --watch

# 3. Interactive browser + HTTP live playground (http://127.0.0.1:4190, presets + feature toggles)
bun run playground/live/server.mjs
# Smoke-test the HTTP playground API without staying open:
bun run playground/live/server.mjs --smoke

# 4. One-liner inline syntax + guardrail check (auto-imports http / json-schema / versioning / reflection)
bun run check --code '@jsonSchema model Hit { @encode(string) ts: int64 = 9007199254740993; tag: string | null; }'

# 5. Test experimental 1.19 features (auto-decorators, typeref, union-extends, declaration-expressions, ...)
bun run check --all-features --emit none --code '
namespace Demo;
auto dec indexOn(target: Model, col: valueof TypeRef);
model SpanRow { trace_id: string; }
@@indexOn(SpanRow, typeref(SpanRow.trace_id));
'

# 6. Query a library's $provideTypeInfo provider live (mirrors nami `mise agent -- type-info`)
bun run check playground/07-advanced-119-features/main.tsp --emit none --type-info NeonAdvanced.QueryStats.recordCount

# 7. Machine-readable JSON output for agents
bun run check --json --code 'model Foo { id: string; }'

# 8. Run all 12 executable TypeSpec 1.19 capability & quirk probes (~230 ms)
bun run matrix
```

## What `check.mjs` & `server.mjs` Inspect Live

- **Diagnostics:** exact error/warning codes and source locations (`--strict` promotes warnings to errors).
- **Resolved TypeGraph (`--types`):** versioned namespaces (`@versioned`, `@added`, `@removed`, `@renamedFrom`), scalars (base scalar, effective `@encode`, `DocData.sourceTarget`), `@discriminated` vs. untagged unions, models (wire names via `@encodedName`, defaults, bounds), enums, and HTTP routes.
- **Type Info Provider (`--type-info <Target>`):** invokes `program.getTypeInfo(target)` on demand for any qualified scalar, model, or property.
- **C# 15 & TypeScript 7.1 Previews + Guardrails (`--csharp`, `--ts`):** flags exact `nami` generator traps before editing production contracts (`CS0542` prop==model name, `never` properties, anonymous inline models/enums, untagged mixed unions, bare `int64`/`uint64` without `@encode(string)`, inherited `@encode(string)` numeric default quirk, non-`snake_case` wire names, invalid C# identifiers).
- **Emitted Artifacts (`--emit both|json-schema|openapi3|none`):** emits JSON Schema 1.19 (`file-name: "{name}.schema.{ext}"`, `seal-object-schemas: true`) and OpenAPI `3.2.0` (`seal-object-schemas: true`) into a temporary directory that is removed on exit.
