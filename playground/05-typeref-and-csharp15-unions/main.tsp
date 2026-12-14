using TypeSpec.Reflection;

namespace NeonUnions;

auto dec indexColumns(target: Model, ...cols: valueof TypeRef[]);

model SpanRow {
  traceId: string;
  spanId: string;
  startedAtNs: int64;
}

// Probe A & B2: augment decorator referencing model properties via typeref(...)
@@indexColumns(SpanRow, typeref(SpanRow.traceId), typeref(SpanRow.startedAtNs));

// Probe C: typed metadata object referencing both model and property via typeref(...)
const spanTableMeta = #{
  rowType: typeref(SpanRow),
  primaryKey: typeref(SpanRow.traceId),
  sortKey: typeref(SpanRow.startedAtNs),
};

// Shared base contract enforced by TypeSpec 1.19 `union-extends`!
model QueryEnvelope {
  tag: string;
}

model QueryOk extends QueryEnvelope {
  tag: "ok";
  rowCount: int32;
  elapsedMs: int64;
}

model NotFoundError extends QueryEnvelope {
  tag: "notFound";
  traceId: string;
}

model RateLimitedError extends QueryEnvelope {
  tag: "rateLimited";
  retryAfterSec: int32;
}

// TypeSpec 1.19 experimental `union-extends`:
// Every variant MUST be assignable to QueryEnvelope (upper-bound constraint, NOT variant inheritance!).
union ExtendedQueryResult extends QueryEnvelope {
  ok: QueryOk,
  notFound: NotFoundError,
  rateLimited: RateLimitedError,
}
