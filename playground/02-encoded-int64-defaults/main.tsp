import "@typespec/json-schema";

using TypeSpec.JsonSchema;

namespace NeonEncoded;

@encode(string)
scalar DurationNs extends int64;

scalar DerivedDurationNs extends DurationNs;

@jsonSchema
model TelemetryPayload {
  /** Direct @encode(string) on property above 2^53 (Number.MAX_SAFE_INTEGER = 9007199254740991) */
  @encode(string)
  bigId?: int64 = 9007199254740993;

  /** Own scalar carries @encode(string) directly */
  ownDuration?: DurationNs = 42;

  /** Nullable property with direct @encode(string) */
  @encode(string)
  optLimit?: int64 | null = 7;

  /** Derived scalar inherits @encode(string) from DurationNs — TypeSpec 1.19.0 bug trap! */
  derivedDuration?: DerivedDurationNs = 5;
}
