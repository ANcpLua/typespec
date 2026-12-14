// Live TypeSpec 1.19 playfield — edit anything here and run:
//   bun run check                  (compile + types + C# 15 preview + JSON Schema + OpenAPI 3)
//   bun run check --watch          (auto re-check on every save)
//   bun run check --code '...'     (one-liner inline syntax check)
//   bun run matrix                 (run all 12 TypeSpec 1.19 capability & limit probes)
import "@typespec/http";
import "@typespec/json-schema";

using Http;
using TypeSpec.JsonSchema;

@service(#{ title: "Playfield Service" })
@jsonSchema
namespace Playfield;

@doc("Exact 64-bit integer serialized as decimal string to survive JSON/JS IEEE-754.")
@encode(string)
scalar DurationNs extends uint64;

@doc("Cursor opaque token.")
scalar Cursor extends string;

@discriminated(#{ envelope: "none", discriminatorPropertyName: "kind" })
union EngineEvent {
  started: StartedEvent,
  failed: FailedEvent,
}

model StartedEvent {
  kind: "started";
  @encodedName("application/json", "elapsed_ns")
  elapsedNs: DurationNs = 9007199254740993;
  cursor?: Cursor | null;
}

model FailedEvent {
  kind: "failed";
  @minLength(1)
  @maxLength(256)
  reason: string;
  retryable: boolean = false;
}

@route("/events")
interface Events {
  @get
  list(@query("max_bytes") @minValue(1024) @maxValue(1048576) maxBytes?: int32 = 32768): EngineEvent[];
}
