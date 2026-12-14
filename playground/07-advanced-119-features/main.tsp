import "@typespec/versioning";
import "./ext.mts";

using Versioning;

@versioned(Versions)
namespace NeonAdvanced;

enum Versions {
  v1,
  v2,
}

// 1. Experimental `function-declarations`: compile-time function bound in ext.mts ($functions)
extern fn snakeWireKey(name: valueof string): valueof string;

const computedWireKey = snakeWireKey("maxBatchBytes");

// 2. `@typespec/versioning` evolution: v1 -> v2 add, remove, rename
model QueryStats {
  @renamedFrom(Versions.v2, "spanCount")
  @encodedName("application/json", "record_count")
  recordCount: int32;

  @removed(Versions.v2)
  @encodedName("application/json", "legacy_flag")
  legacyFlag: boolean;

  @added(Versions.v2)
  @encodedName("application/json", "trace_ratio")
  traceRatio?: float64;

  @encodedName("application/json", computedWireKey)
  maxBatchBytes?: int32;
}

// 3. Experimental `declaration-expressions`: inline named model + anonymous enum
model DiagnosticEnvelope {
  severity: enum {
    info,
    warn,
    error,
  };
  detail: model InlineDetail {
    code: int32;
    message: string;
  };
}
