import assert from "node:assert/strict";
import { readdir, readFile, rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { NodeHost, compile, resolveCompilerOptions } from "@typespec/compiler";

const dir = dirname(fileURLToPath(import.meta.url));
const entrypoint = resolve(dir, "main.tsp");
const outDir = resolve(dir, "tsp-output");

await rm(outDir, { recursive: true, force: true });

const [options, configDiags] = await resolveCompilerOptions(NodeHost, {
  cwd: dir,
  entrypoint,
});
assert.equal(configDiags.length, 0, `Config diagnostics: ${configDiags.map((d) => d.message).join("; ")}`);

const program = await compile(NodeHost, entrypoint, options);
const errors = program.diagnostics.filter((d) => d.severity === "error");
assert.equal(errors.length, 0, `Compile errors: ${errors.map((e) => e.message).join("; ")}`);

// 1. file-name: "{name}.schema.{ext}" emits separate per-model files
const jsonSchemaDir = resolve(outDir, "json-schema");
const emittedFiles = (await readdir(jsonSchemaDir)).sort();
assert.deepEqual(emittedFiles, ["Cursor.schema.json", "QueryRequest.schema.json"]);

const reqJsonSchema = JSON.parse(await readFile(resolve(jsonSchemaDir, "QueryRequest.schema.json"), "utf8"));

// 2. Nullable shapes in JSON Schema 2020-12: primitive vs $ref
assert.deepEqual(reqJsonSchema.properties.serviceName.type, ["string", "null"]);
assert.ok(
  Array.isArray(reqJsonSchema.properties.cursor.anyOf) &&
    reqJsonSchema.properties.cursor.anyOf.some((v) => v.$ref === "Cursor.schema.json") &&
    reqJsonSchema.properties.cursor.anyOf.some((v) => v.type === "null"),
  `Expected anyOf with $ref + null, got: ${JSON.stringify(reqJsonSchema.properties.cursor)}`,
);

// 3. @encodedName divergence: json-schema ignores it, OpenAPI 3.2.0 honors it!
const openApiDir = resolve(outDir, "openapi3");
const openApiFiles = (await readdir(openApiDir)).filter((f) => f.endsWith(".json")).sort();
assert.ok(openApiFiles.length >= 1, `Expected OpenAPI JSON output in ${openApiDir}`);
const openApiDoc = JSON.parse(await readFile(resolve(openApiDir, openApiFiles[0]), "utf8"));
assert.equal(openApiDoc.openapi, "3.2.0");

const oaProps = openApiDoc.components.schemas.QueryRequest.properties;
assert.ok("spanCount" in reqJsonSchema.properties && !("span_count" in reqJsonSchema.properties),
  "Expected @typespec/json-schema to ignore @encodedName");
assert.ok("span_count" in oaProps && !("spanCount" in oaProps),
  "Expected @typespec/openapi3 3.2.0 to honor @encodedName");

console.log("PASS 03-json-schema-nullable-and-filenames:", {
  emittedFiles,
  primitiveNullableType: reqJsonSchema.properties.serviceName.type,
  refNullableShape: reqJsonSchema.properties.cursor.anyOf,
  openApiVersion: openApiDoc.openapi,
  encodedNameInJsonSchema: Object.keys(reqJsonSchema.properties),
  encodedNameInOpenApi32: Object.keys(oaProps),
});
