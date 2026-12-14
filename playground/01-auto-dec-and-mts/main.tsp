import "./probe.mts";

using TypeSpec.Reflection;

namespace NeonAutoDec;

auto dec brand(target: Scalar, label: valueof string, ...tags: valueof string[]);
extern dec validatedTag(target: Scalar, tag: valueof string);

@brand("trace-id", "otel", "hex32")
@validatedTag("trace.id")
scalar TraceId extends string;

@brand("initial-label")
scalar OverriddenId extends string;

@@brand(OverriddenId, "augmented-last-write-wins", "override");
