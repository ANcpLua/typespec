namespace NeonTraps;

/** Clean model: must pass all contract guards with 0 findings */
model CleanSpan {
  traceId: string;
  spanId: string;
  durationNs: int64;
}

/** Trap 1 (CS0542): PascalCase property "Span" collides with enclosing C# class/record "Span" */
model Span {
  span: string;
  traceId: string;
}

/** Trap 2 (never property): emits invalid C# `void` property type */
model BrokenNever {
  impossible: never;
}

/** Trap 3 (inline anonymous model): anonymous `Model` breaks named DTO / STJ source-gen emission */
model WithInlineBag {
  meta: {
    code: string;
    retryable: boolean;
  };
}

/** Trap 4 (mixed primitive + model union): naive C# emitters silently fall back to `object` */
union MixedPayload {
  raw: string,
  structured: CleanSpan,
}
