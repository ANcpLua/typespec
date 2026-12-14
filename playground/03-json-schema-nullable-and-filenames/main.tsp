import "@typespec/http";
import "@typespec/json-schema";
import "@typespec/openapi3";

using TypeSpec.Http;
using TypeSpec.JsonSchema;

@service(#{ title: "Neon Schema Divergence Probe" })
namespace NeonSchemas;

@jsonSchema
model Cursor {
  token: string;
}

@jsonSchema
model QueryRequest {
  /** Primitive nullable -> JSON Schema 2020-12 compact type array ["string", "null"] */
  serviceName?: string | null;

  /** Reference nullable -> JSON Schema anyOf: [{ $ref }, { type: "null" }] */
  cursor?: Cursor | null;

  /**
   * @encodedName divergence trap:
   * - @typespec/json-schema IGNORES @encodedName -> emits "spanCount"
   * - @typespec/openapi3 (3.2.0) HONORS @encodedName -> emits "span_count"
   */
  @encodedName("application/json", "span_count")
  spanCount: int32;
}

@post
@route("/query")
op runQuery(@body body: QueryRequest): {
  @statusCode statusCode: 200;
  @body result: QueryRequest;
};
