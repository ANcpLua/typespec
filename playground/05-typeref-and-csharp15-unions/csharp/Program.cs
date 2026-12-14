using NeonUnions.Generated;

ExtendedQueryResult[] samples =
[
    new QueryOk(RowCount: 42, ElapsedMs: 7),
    new NotFoundError(TraceId: "0af7651916cd43dd8448eb211c80319c"),
    new RateLimitedError(RetryAfterSec: 15),
    default,
];

var summaries = samples.Select(Describe).ToArray();
Console.WriteLine("CSHARP15_UNIONS_OK " + string.Join(" | ", summaries));
return;

// Exhaustive C# 15 union switch: NO wildcard `_ =>` so adding a variant in TypeSpec breaks build with CS8509!
static string Describe(ExtendedQueryResult result) => result switch
{
    QueryOk ok => $"ok:{ok.RowCount}@{ok.ElapsedMs}ms",
    NotFoundError nf => $"notFound:{nf.TraceId[..8]}",
    RateLimitedError rl => $"rateLimited:{rl.RetryAfterSec}s",
    null => "unset",
};
