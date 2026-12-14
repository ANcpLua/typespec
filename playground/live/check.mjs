#!/usr/bin/env bun
/**
 * Instant live TypeSpec 1.19 syntax, TypeGraph, emitter, and C# 15 / guardrail playfield.
 *
 * Usage:
 *   bun run check                                  # checks playground/live/scratch.tsp
 *   bun run check path/to/file.tsp                 # checks any .tsp file
 *   bun run check --code 'model A { id: string; }' # inline snippet (auto-adds needed imports)
 *   echo 'model A { x: int32; }' | bun run check --stdin
 *
 * Options:
 *   --code <tsp>            Compile an inline TypeSpec snippet
 *   --stdin                 Read TypeSpec snippet from stdin
 *   --features <a,b>        Enable experimental compiler features (comma-separated)
 *   --all-features          Enable all 6 experimental TypeSpec 1.19 compiler features
 *   --emit <mode>           json-schema | openapi3 | both | none (default: both)
 *   --types                 Print resolved compiler TypeGraph (default: on)
 *   --no-types              Skip TypeGraph summary
 *   --csharp                Print C# 15 mapping preview + nami emitter guardrails (default: on)
 *   --no-csharp             Skip C# 15 preview + guardrails
 *   --ts                    Print TypeScript 7.1 wire-type preview (default: on)
 *   --no-ts                 Skip TypeScript 7.1 preview
 *   --type-info <Name>      Query program.getTypeInfo(target) for a qualified type or property
 *   --strict                Treat warnings as errors (--warn-as-error)
 *   --bare                  Do not auto-inject @typespec/http or @typespec/json-schema imports for --code/--stdin
 *   --watch                 Re-run automatically on file save
 *   --json                  Emit machine-readable JSON result
 *   -h, --help              Show usage and available experimental features
 */
import { mkdtemp, readdir, readFile, rm, symlink, watch, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  NodeHost,
  compile,
  formatDiagnostic,
  getDiscriminatedUnion,
  getDocData,
  getEncode,
  getMaxLength,
  getMaxValueAsNumeric,
  getMinLength,
  getMinValueAsNumeric,
  getPattern,
  getSourceLocation,
  isArrayModelType,
  isRecordModelType,
  navigateProgram,
  resolveCompilerOptions,
  resolveEncodedName,
} from "@typespec/compiler";
import { getAllHttpServices } from "@typespec/http";
import {
  getAddedOnVersions,
  getRemovedOnVersions,
  getRenamedFrom,
  getVersions,
} from "@typespec/versioning";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../..");
const defaultScratch = resolve(here, "scratch.tsp");
const { compilerFeatureNames, compilerFeatures } = await import(
  pathToFileURL(resolve(repoRoot, "node_modules/@typespec/compiler/dist/src/core/features.js")).href
);

function printHelp() {
  console.log(`TypeSpec 1.19 Live Syntax-Check Playfield (Bun)

Usage:
  bun run check [file.tsp] [options]
  bun run check --code '<typespec>' [options]
  cat contract.tsp | bun run check --stdin [options]

Options:
  --code <tsp>         Compile inline TypeSpec snippet (auto-imports http/json-schema if referenced)
  --stdin              Read TypeSpec snippet from stdin
  --features <list>    Comma-separated experimental features (sets kind: project)
  --all-features       Enable all experimental compiler features
  --emit <mode>        both (default) | json-schema | openapi3 | none
  --types / --no-types Show resolved compiler TypeGraph (default: on)
  --csharp / --no-csharp Show C# 15 mapping preview + emitter guardrails (default: on)
  --ts / --no-ts       Show TypeScript 7.1 wire-type preview (default: on)
  --type-info <name>   Query program.getTypeInfo(target) for a qualified type or property
  --strict             Fail on warnings too (warningAsError: true)
  --bare               Disable auto-import prelude for --code / --stdin
  --watch              Watch target file and re-check on every save
  --json               Print structured JSON report (for agents/scripts)
  -h, --help           Show this help

Experimental compiler features in installed @typespec/compiler (${compilerFeatureNames.length}):`);
  for (const name of compilerFeatureNames) {
    console.log(`  - ${name}: ${compilerFeatures[name].description}`);
  }
}

function parseArgs(argv) {
  const opts = {
    file: null,
    code: null,
    stdin: false,
    features: [],
    emit: "both",
    types: true,
    csharp: true,
    ts: true,
    typeInfo: null,
    strict: false,
    bare: false,
    watch: false,
    json: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") opts.help = true;
    else if (arg === "--code") opts.code = argv[++i] ?? "";
    else if (arg === "--stdin") opts.stdin = true;
    else if (arg === "--features") {
      const list = (argv[++i] ?? "").split(",").map((s) => s.trim()).filter(Boolean);
      opts.features.push(...list);
    } else if (arg === "--all-features") opts.features.push(...compilerFeatureNames);
    else if (arg === "--emit") opts.emit = argv[++i] ?? "both";
    else if (arg === "--types") opts.types = true;
    else if (arg === "--no-types") opts.types = false;
    else if (arg === "--csharp") opts.csharp = true;
    else if (arg === "--no-csharp") opts.csharp = false;
    else if (arg === "--ts") opts.ts = true;
    else if (arg === "--no-ts") opts.ts = false;
    else if (arg === "--type-info") opts.typeInfo = argv[++i] ?? "";
    else if (arg === "--strict") opts.strict = true;
    else if (arg === "--bare") opts.bare = true;
    else if (arg === "--watch") opts.watch = true;
    else if (arg === "--json") opts.json = true;
    else if (!arg.startsWith("-") && !opts.file) opts.file = arg;
    else throw new Error(`Unknown option: ${arg}`);
  }
  opts.features = [...new Set(opts.features)];
  for (const feature of opts.features) {
    if (!compilerFeatureNames.includes(feature)) {
      throw new Error(`Unknown compiler feature '${feature}'. Known: ${compilerFeatureNames.join(", ")}`);
    }
  }
  if (!["both", "json-schema", "openapi3", "none"].includes(opts.emit)) {
    throw new Error(`Invalid --emit '${opts.emit}'. Expected: both | json-schema | openapi3 | none`);
  }
  return opts;
}

function autoPrelude(source) {
  const lines = [];
  if (!/import\s+"@typespec\/http"/.test(source) && /(@route|@get|@post|@put|@delete|@patch|@query|@path|@header|@body|using\s+Http\b)/.test(source)) {
    lines.push('import "@typespec/http";');
    if (!/using\s+Http\b/.test(source)) lines.push("using Http;");
  }
  if (!/import\s+"@typespec\/json-schema"/.test(source) && /(@jsonSchema|using\s+TypeSpec\.JsonSchema\b)/.test(source)) {
    lines.push('import "@typespec/json-schema";');
    if (!/using\s+TypeSpec\.JsonSchema\b/.test(source)) lines.push("using TypeSpec.JsonSchema;");
  }
  if (!/import\s+"@typespec\/versioning"/.test(source) && /(@versioned|@added|@removed|@renamedFrom|using\s+Versioning\b)/.test(source)) {
    lines.push('import "@typespec/versioning";');
    if (!/using\s+Versioning\b/.test(source)) lines.push("using Versioning;");
  }
  if (!/using\s+TypeSpec\.Reflection\b/.test(source) && /\b(auto\s+dec|extern\s+dec)\b/.test(source)) {
    lines.push("using TypeSpec.Reflection;");
  }
  return lines.length > 0 ? `${lines.join("\n")}\n\n${source}` : source;
}

function isUserType(t) {
  if (!t.namespace) return true;
  let ns = t.namespace;
  while (ns) {
    if (ns.name === "TypeSpec") return false;
    ns = ns.namespace;
  }
  return true;
}

function fullName(t) {
  const parts = [];
  let ns = t.namespace;
  while (ns && ns.name) {
    parts.unshift(ns.name);
    ns = ns.namespace;
  }
  if (t.name) parts.push(t.name);
  return parts.join(".") || "<anonymous>";
}

function effectiveEncode(program, target, type) {
  const direct = getEncode(program, target);
  if (direct) return { encoding: direct.encoding, type: direct.type?.name, source: target.kind === "Scalar" ? "scalar" : "property" };
  if (type?.kind === "Scalar") {
    let cur = type;
    let depth = 0;
    while (cur) {
      const enc = getEncode(program, cur);
      if (enc) return { encoding: enc.encoding, type: enc.type?.name, source: depth === 0 ? "scalar" : `base(${cur.name})` };
      cur = cur.baseScalar;
      depth++;
    }
  }
  return null;
}

function nonNull(type) {
  if (type.kind !== "Union") return { inner: type, nullable: false };
  const members = [...type.variants.values()].map((v) => v.type);
  const nonNulls = members.filter((m) => !(m.kind === "Intrinsic" && m.name === "null"));
  if (nonNulls.length === 1 && nonNulls.length < members.length) {
    return { inner: nonNulls[0], nullable: true };
  }
  return { inner: type, nullable: members.some((m) => m.kind === "Intrinsic" && m.name === "null") };
}

function describeType(type) {
  if (!type) return "unknown";
  switch (type.kind) {
    case "Scalar":
      return type.name;
    case "Intrinsic":
      return type.name;
    case "String":
      return JSON.stringify(type.value);
    case "Number":
    case "Boolean":
      return String(type.value);
    case "Enum":
      return type.name || `enum { ${[...type.members.keys()].join(", ")} }`;
    case "Model":
      if (isArrayModelType(type)) return `${describeType(type.indexer.value)}[]`;
      if (isRecordModelType(type)) return `Record<${describeType(type.indexer.value)}>`;
      return type.name || `{ ${[...type.properties.keys()].join(", ")} }`;
    case "Union":
      if (type.name) return type.name;
      return [...type.variants.values()].map((v) => describeType(v.type)).join(" | ");
    default:
      return type.kind;
  }
}

function mapCSharpType(program, type, prop, optional = false) {
  const { inner, nullable } = nonNull(type);
  const suffix = nullable || optional ? "?" : "";
  if (inner.kind === "Scalar") {
    const enc = prop ? effectiveEncode(program, prop, inner) : effectiveEncode(program, inner, inner);
    let base = inner;
    while (base && !["string", "boolean", "int8", "int16", "int32", "int64", "uint8", "uint16", "uint32", "uint64", "float32", "float64", "decimal", "decimal128", "bytes", "utcDateTime", "offsetDateTime", "duration"].includes(base.name)) {
      base = base.baseScalar;
    }
    const table = {
      string: "string",
      boolean: "bool",
      int8: "sbyte",
      int16: "short",
      int32: "int",
      int64: "long",
      uint8: "byte",
      uint16: "ushort",
      uint32: "uint",
      uint64: "ulong",
      float32: "float",
      float64: "double",
      decimal: "decimal",
      decimal128: "decimal",
      bytes: "byte[]",
      utcDateTime: "DateTimeOffset",
      offsetDateTime: "DateTimeOffset",
      duration: "TimeSpan",
    };
    const cs = (base && table[base.name]) || inner.name;
    return `${cs}${suffix}${enc ? ` /* @encode(${enc.type ?? enc.encoding}) */` : ""}`;
  }
  if (inner.kind === "Intrinsic") return inner.name === "never" ? "void /* TRAP: never */" : inner.name;
  if (inner.kind === "String") return `string${suffix} /* const ${JSON.stringify(inner.value)} */`;
  if (inner.kind === "Enum") return `${inner.name || "/* ANON ENUM */"}${suffix}`;
  if (inner.kind === "Model") {
    if (isArrayModelType(inner)) return `IReadOnlyList<${mapCSharpType(program, inner.indexer.value, null)}>${suffix}`;
    if (isRecordModelType(inner)) return `IReadOnlyDictionary<string, ${mapCSharpType(program, inner.indexer.value, null)}>${suffix}`;
    return `${inner.name || "/* ANON MODEL */"}${suffix}`;
  }
  if (inner.kind === "Union") {
    return `${inner.name || "object /* UNTAGGED UNION */"}${suffix}`;
  }
  return `object${suffix}`;
}

function mapTypeScriptType(program, type, prop) {
  const { inner, nullable } = nonNull(type);
  const nullPart = nullable ? " | null" : "";
  if (inner.kind === "Scalar") {
    const enc = prop ? effectiveEncode(program, prop, inner) : effectiveEncode(program, inner, inner);
    if (enc?.type === "string") return `string${nullPart}`;
    let base = inner;
    while (base && !["string", "boolean", "int8", "int16", "int32", "int64", "uint8", "uint16", "uint32", "uint64", "float32", "float64", "decimal", "decimal128", "bytes", "utcDateTime", "offsetDateTime", "duration"].includes(base.name)) {
      base = base.baseScalar;
    }
    if (!base) return `unknown${nullPart}`;
    if (["string", "bytes", "utcDateTime", "offsetDateTime", "duration"].includes(base.name)) return `string${nullPart}`;
    if (base.name === "boolean") return `boolean${nullPart}`;
    return `number${nullPart}`;
  }
  if (inner.kind === "Intrinsic") return `${inner.name}${nullPart}`;
  if (inner.kind === "String") return `${JSON.stringify(inner.value)}${nullPart}`;
  if (inner.kind === "Number" || inner.kind === "Boolean") return `${String(inner.value)}${nullPart}`;
  if (inner.kind === "Enum") {
    const tsEnum = inner.name || [...inner.members.values()].map((m) => JSON.stringify(m.value ?? m.name)).join(" | ");
    return `${tsEnum}${nullPart}`;
  }
  if (inner.kind === "Model") {
    if (isArrayModelType(inner)) return `readonly (${mapTypeScriptType(program, inner.indexer.value, null)})[]${nullPart}`;
    if (isRecordModelType(inner)) return `Record<string, ${mapTypeScriptType(program, inner.indexer.value, null)}>${nullPart}`;
    return `${inner.name || "/* ANON MODEL */"}${nullPart}`;
  }
  if (inner.kind === "Union") {
    if (inner.name) return `${inner.name}${nullPart}`;
    return [...inner.variants.values()].map((v) => mapTypeScriptType(program, v.type, null)).join(" | ");
  }
  return `unknown${nullPart}`;
}

function versioningMeta(program, target) {
  const added = getAddedOnVersions(program, target)?.map((v) => v.name) ?? [];
  const removed = getRemovedOnVersions(program, target)?.map((v) => v.name) ?? [];
  const renamed = getRenamedFrom(program, target)?.map((r) => `${r.oldName}@${r.version.name}`) ?? [];
  if (added.length === 0 && removed.length === 0 && renamed.length === 0) return null;
  return { added, removed, renamed };
}

function pascal(s) {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

function inspectProgram(program, typeInfoQuery = null) {
  const scalars = [];
  const models = [];
  const unions = [];
  const enums = [];
  const versions = [];
  const guardrails = [];
  const csharpLines = [];
  const tsLines = [];
  let queriedTypeInfo = null;

  navigateProgram(program, {
    namespace(ns) {
      if (!isUserType(ns) || !ns.name) return;
      const [, versionMap] = getVersions(program, ns);
      if (versionMap) {
        const names = [...versionMap.getVersions().map((v) => v.name)];
        if (names.length > 0 && !versions.some((v) => v.namespace === fullName(ns))) {
          versions.push({ namespace: fullName(ns), versions: names });
        }
      }
    },
    scalar(s) {
      if (!isUserType(s)) return;
      const doc = getDocData(program, s);
      const loc = doc?.sourceTarget ? getSourceLocation(doc.sourceTarget) : null;
      const enc = effectiveEncode(program, s, s);
      const qualified = fullName(s);
      if (typeInfoQuery && (qualified === typeInfoQuery || s.name === typeInfoQuery)) {
        queriedTypeInfo = { target: qualified, content: program.getTypeInfo(s)?.content ?? null };
      }
      scalars.push({
        name: qualified,
        base: s.baseScalar?.name ?? null,
        encode: enc,
        min: getMinValueAsNumeric(program, s)?.toString() ?? null,
        max: getMaxValueAsNumeric(program, s)?.toString() ?? null,
        pattern: getPattern(program, s) ?? null,
        docTarget: loc ? loc.file.text.slice(loc.pos, loc.end).replace(/\s+/g, " ").slice(0, 48) : null,
      });
    },
    enum(e) {
      if (!isUserType(e) || !e.name) return;
      enums.push({
        name: fullName(e),
        members: [...e.members.values()].map((m) => ({ name: m.name, value: m.value ?? m.name })),
      });
      csharpLines.push(`public enum ${e.name} { ${[...e.members.keys()].map(pascal).join(", ")} }`);
      tsLines.push(`export type ${e.name} = ${[...e.members.values()].map((m) => JSON.stringify(m.value ?? m.name)).join(" | ")};`);
    },
    union(u) {
      if (!isUserType(u) || !u.name) return;
      const [disc] = getDiscriminatedUnion(program, u);
      const variants = [...u.variants.values()].map((v) => ({
        name: typeof v.name === "string" ? v.name : null,
        type: describeType(v.type),
        kind: v.type.kind,
        versioning: versioningMeta(program, v),
      }));
      unions.push({
        name: fullName(u),
        discriminated: disc
          ? { envelope: disc.options.envelope, discriminator: disc.options.discriminatorPropertyName }
          : null,
        variants,
      });
      const tsVariants = [...u.variants.values()].map((v) => mapTypeScriptType(program, v.type, null));
      tsLines.push(`export type ${u.name} = ${tsVariants.join(" | ")};`);
      if (disc && disc.options.envelope === "none") {
        const cases = [...u.variants.values()].map((v) => describeType(v.type));
        csharpLines.push(`// @discriminated(${disc.options.discriminatorPropertyName}, envelope: none) -> C# 15 union`);
        csharpLines.push(`public readonly union ${u.name}(${cases.join(", ")});`);
      } else if (!disc) {
        const kinds = new Set([...u.variants.values()].map((v) => v.type.kind));
        if (kinds.size > 1) {
          guardrails.push(`Union '${u.name}': untagged mixed union (${[...kinds].join("+")}) — nami C# emitter falls back to 'object'; use @discriminated(#{ envelope: "none" }) for a C# 15 union.`);
        }
      }
    },
    model(m) {
      if (!isUserType(m) || !m.name) return;
      if (isArrayModelType(m) && m.baseModel === undefined) {
        guardrails.push(`Model '${m.name}': 'model X is T[]' emits an empty class in nami C# emitter; prefer 'alias ${m.name} = T[];'.`);
      }
      const qualifiedModel = fullName(m);
      if (typeInfoQuery && (qualifiedModel === typeInfoQuery || m.name === typeInfoQuery)) {
        queriedTypeInfo = { target: qualifiedModel, content: program.getTypeInfo(m)?.content ?? null };
      }
      const props = [];
      const csProps = [];
      const tsProps = [];
      for (const p of m.properties.values()) {
        const wireName = resolveEncodedName(program, p, "application/json");
        const { inner, nullable } = nonNull(p.type);
        const enc = effectiveEncode(program, p, inner);
        const defVal = p.defaultValue ? p.defaultValue.value?.toString?.() ?? String(p.defaultValue.value) : null;
        const ver = versioningMeta(program, p);
        const qualifiedProp = `${qualifiedModel}.${p.name}`;
        if (typeInfoQuery && (qualifiedProp === typeInfoQuery || `${m.name}.${p.name}` === typeInfoQuery)) {
          queriedTypeInfo = { target: qualifiedProp, content: program.getTypeInfo(p)?.content ?? null };
        }
        props.push({
          name: p.name,
          wireName,
          type: describeType(p.type),
          optional: p.optional,
          nullable,
          default: defVal,
          encode: enc,
          versioning: ver,
          minLength: getMinLength(program, p) ?? null,
          maxLength: getMaxLength(program, p) ?? null,
          min: getMinValueAsNumeric(program, p)?.toString() ?? null,
          max: getMaxValueAsNumeric(program, p)?.toString() ?? null,
        });

        // Guardrails mirroring nami/docs/typespec.md
        if (pascal(p.name) === m.name) {
          guardrails.push(`${m.name}.${p.name}: property name equals enclosing model name -> C# CS0542.`);
        }
        if (inner.kind === "Intrinsic" && inner.name === "never") {
          guardrails.push(`${m.name}.${p.name}: 'never' property emits invalid 'void' property in C#.`);
        }
        if (inner.kind === "Model" && !inner.name && !isArrayModelType(inner) && !isRecordModelType(inner)) {
          guardrails.push(`${m.name}.${p.name}: anonymous inline model emits empty type name in C#/TS; extract a named model.`);
        }
        if (inner.kind === "Enum" && !inner.name) {
          guardrails.push(`${m.name}.${p.name}: anonymous inline enum declaration expression; extract a named enum for C# emission and linter visibility.`);
        }
        if (inner.kind === "Scalar") {
          // Stop at the first built-in integer scalar: int32 extends int64 in TypeSpec's stdlib,
          // so only scalars whose nearest built-in numeric base is int64 or uint64 exceed IEEE-754 safeint.
          const stdNumeric = new Set(["int8", "int16", "int32", "int64", "uint8", "uint16", "uint32", "uint64", "safeint"]);
          let base = inner;
          while (base && !stdNumeric.has(base.name)) base = base.baseScalar;
          if (base && (base.name === "int64" || base.name === "uint64") && (!enc || enc.type !== "string")) {
            guardrails.push(`${m.name}.${p.name}: bare ${base.name} without @encode(string) loses precision > 2^53 in JSON/JS.`);
          }
          if (base && (base.name === "int64" || base.name === "uint64") && enc?.source?.startsWith("base(") && p.defaultValue?.valueKind === "NumericValue") {
            guardrails.push(`${m.name}.${p.name}: inherited @encode(string) from ${enc.source} with numeric default — TypeSpec 1.19 emits a JSON number in OpenAPI (nami exact-schema.ts corrects this).`);
          }
        }
        if (/[A-Z]/.test(wireName)) {
          guardrails.push(`${m.name}.${p.name}: wire name '${wireName}' is not snake_case (add @encodedName("application/json", "...")).`);
        }
        if (!/^[A-Za-z_]\w*$/.test(p.name)) {
          guardrails.push(`${m.name}.${p.name}: non-identifier property name produces invalid C# identifier.`);
        }

        const csType = mapCSharpType(program, p.type, p, p.optional);
        const req = p.optional ? "" : "required ";
        csProps.push(`    [JsonPropertyName("${wireName}")] public ${req}${csType} ${pascal(p.name)} { get; init; }`);
        const tsType = mapTypeScriptType(program, p.type, p);
        tsProps.push(`  readonly ${JSON.stringify(wireName)}${p.optional ? "?" : ""}: ${tsType};`);
      }
      models.push({ name: qualifiedModel, properties: props });
      csharpLines.push(`public sealed class ${m.name}\n{\n${csProps.join("\n")}\n}`);
      tsLines.push(`export interface ${m.name} {\n${tsProps.join("\n")}\n}`);
    },
  });

  const [httpServices] = getAllHttpServices(program);
  const routes = [];
  for (const svc of httpServices) {
    for (const op of svc.operations) {
      routes.push({
        verb: op.verb.toUpperCase(),
        path: op.path,
        operation: op.operation.name,
        params: op.parameters.parameters.map((p) => `${p.type}:${p.name}`),
      });
    }
  }

  return {
    scalars,
    models,
    unions,
    enums,
    versions,
    routes,
    guardrails,
    csharpPreview: csharpLines.join("\n\n"),
    tsPreview: tsLines.join("\n\n"),
    typeInfo: queriedTypeInfo,
  };
}

async function collectFiles(dir, base = dir) {
  const out = {};
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      Object.assign(out, await collectFiles(full, base));
    } else {
      out[relative(base, full)] = await readFile(full, "utf8");
    }
  }
  return out;
}

export async function evaluateTypeSpec(opts) {
  const started = performance.now();
  const scratchDir = await mkdtemp(join(tmpdir(), "tsp-live-"));
  try {
    await symlink(resolve(repoRoot, "node_modules"), join(scratchDir, "node_modules"));

    let targetFile;
    let sourceLabel;
    let compileCwd;
    if (opts.code !== null || opts.stdin) {
      const raw = opts.stdin ? await new Response(Bun.stdin.stream()).text() : opts.code;
      const content = opts.bare ? raw : autoPrelude(raw);
      targetFile = join(scratchDir, "main.tsp");
      await writeFile(targetFile, content, "utf8");
      sourceLabel = opts.stdin ? "<stdin>" : "<inline>";
      compileCwd = scratchDir;
    } else {
      const candidate = opts.file ? (isAbsolute(opts.file) ? opts.file : resolve(process.cwd(), opts.file)) : defaultScratch;
      targetFile = candidate;
      sourceLabel = relative(process.cwd(), candidate) || candidate;
      compileCwd = dirname(candidate);
    }

    const outDir = join(scratchDir, "tsp-output");
    const emitters = [];
    const options = {};
    if (opts.emit === "json-schema" || opts.emit === "both") {
      emitters.push("@typespec/json-schema");
      options["@typespec/json-schema"] = {
        "file-type": "json",
        "seal-object-schemas": true,
        "file-name": "{name}.schema.{ext}",
      };
    }
    if (opts.emit === "openapi3" || opts.emit === "both") {
      emitters.push("@typespec/openapi3");
      options["@typespec/openapi3"] = {
        "file-type": "json",
        "output-file": "openapi.json",
        "openapi-versions": ["3.2.0"],
        "seal-object-schemas": true,
      };
    }

    if (compileCwd === scratchDir) {
      const configLines = ["kind: project"];
      if (opts.features.length > 0) {
        configLines.push("features:");
        for (const f of opts.features) configLines.push(`  - ${f}`);
      }
      await writeFile(join(scratchDir, "tspconfig.yaml"), `${configLines.join("\n")}\n`, "utf8");
    }

    const [resolvedOptions, configDiagnostics] = await resolveCompilerOptions(NodeHost, {
      cwd: compileCwd,
      entrypoint: targetFile,
      overrides: {
        emit: emitters,
        options,
        outputDir: outDir,
        noEmit: emitters.length === 0,
        warningAsError: opts.strict,
      },
    });
    if (opts.features.length > 0) {
      const existing = resolvedOptions.configFile?.features ?? [];
      resolvedOptions.configFile = {
        ...(resolvedOptions.configFile ?? { diagnostics: [], projectRoot: compileCwd }),
        kind: "project",
        features: [...new Set([...existing, ...opts.features])],
      };
    }

    const program = await compile(NodeHost, targetFile, resolvedOptions);
    const allDiagnostics = [...configDiagnostics, ...program.diagnostics];

    const elapsedMs = Math.round(performance.now() - started);
    const diagnostics = allDiagnostics.map((d) => ({
      severity: d.severity,
      code: d.code,
      message: d.message,
      formatted: formatDiagnostic(d, { pretty: false }),
    }));
    const errors = diagnostics.filter((d) => d.severity === "error");
    const warnings = diagnostics.filter((d) => d.severity === "warning");
    const inspected = inspectProgram(program, opts.typeInfo ?? null);
    const emitted = emitters.length > 0 && errors.length === 0 ? await collectFiles(outDir) : {};
    const ok = errors.length === 0 && (!opts.strict || warnings.length === 0);

    return {
      source: sourceLabel,
      elapsedMs,
      ok,
      features: opts.features,
      availableFeatures: compilerFeatureNames,
      diagnostics,
      errors,
      warnings,
      inspected,
      emitted,
    };
  } finally {
    await rm(scratchDir, { recursive: true, force: true });
  }
}

async function runCheck(opts) {
  const result = await evaluateTypeSpec(opts);
  const { source: sourceLabel, elapsedMs, ok, diagnostics, errors, warnings, inspected, emitted } = result;

  if (opts.json) {
    console.log(
      JSON.stringify(
        {
          source: sourceLabel,
          elapsedMs,
          ok,
          features: opts.features,
          errors,
          warnings,
          types: opts.types ? {
            scalars: inspected.scalars,
            models: inspected.models,
            unions: inspected.unions,
            enums: inspected.enums,
            versions: inspected.versions,
            routes: inspected.routes,
          } : undefined,
          typeInfo: opts.typeInfo ? inspected.typeInfo : undefined,
          guardrails: opts.csharp ? inspected.guardrails : undefined,
          csharpPreview: opts.csharp ? inspected.csharpPreview : undefined,
          tsPreview: opts.ts ? inspected.tsPreview : undefined,
          emitted,
        },
        null,
        2,
      ),
    );
    return ok ? 0 : 1;
  }

  const status = errors.length === 0 ? (warnings.length === 0 ? "OK" : "OK (with warnings)") : "FAIL";
  console.log(`=== TypeSpec 1.19 Live Check: ${status} (${elapsedMs} ms) | source: ${sourceLabel} ===`);
  if (opts.features.length > 0) console.log(`Features: ${opts.features.join(", ")}`);

  if (diagnostics.length > 0) {
    console.log(`\n-- Diagnostics (${errors.length} error, ${warnings.length} warning) --`);
    for (const d of diagnostics) console.log(d.formatted.trim());
  }

  if (opts.typeInfo && errors.length === 0) {
    console.log(`\n-- Type Info (${opts.typeInfo}) --`);
    console.log(inspected.typeInfo?.content ?? "(no $provideTypeInfo entry for this target)");
  }

  if (opts.types && errors.length === 0) {
    console.log("\n-- Resolved TypeGraph --");
    if (inspected.versions.length) {
      console.log("Versioned Namespaces:");
      for (const v of inspected.versions) {
        console.log(`  - ${v.namespace}: [${v.versions.join(" -> ")}]`);
      }
    }
    if (inspected.scalars.length) {
      console.log("Scalars:");
      for (const s of inspected.scalars) {
        const extras = [
          s.base ? `extends ${s.base}` : null,
          s.encode ? `@encode(${s.encode.type ?? s.encode.encoding} via ${s.encode.source})` : null,
          s.docTarget ? `docTarget=${JSON.stringify(s.docTarget)}` : null,
        ].filter(Boolean);
        console.log(`  - ${s.name} (${extras.join(", ")})`);
      }
    }
    if (inspected.unions.length) {
      console.log("Unions:");
      for (const u of inspected.unions) {
        const tag = u.discriminated ? `@discriminated(${u.discriminated.discriminator}, envelope=${u.discriminated.envelope})` : "untagged";
        console.log(`  - ${u.name} [${tag}]: ${u.variants.map((v) => (v.name ? `${v.name}: ${v.type}` : v.type)).join(" | ")}`);
      }
    }
    if (inspected.models.length) {
      console.log("Models:");
      for (const m of inspected.models) {
        console.log(`  - ${m.name}`);
        for (const p of m.properties) {
          const wire = p.wireName !== p.name ? ` -> wire "${p.wireName}"` : "";
          const def = p.default !== null ? ` = ${p.default}` : "";
          const enc = p.encode ? ` [@encode(${p.encode.type ?? p.encode.encoding})]` : "";
          const verParts = p.versioning
            ? [
                p.versioning.added.length ? `+${p.versioning.added.join(",")}` : null,
                p.versioning.removed.length ? `-${p.versioning.removed.join(",")}` : null,
                p.versioning.renamed.length ? `renamed:${p.versioning.renamed.join(",")}` : null,
              ].filter(Boolean)
            : [];
          const ver = verParts.length ? ` [${verParts.join(" ")}]` : "";
          console.log(`      ${p.name}${p.optional ? "?" : ""}: ${p.type}${def}${wire}${enc}${ver}`);
        }
      }
    }
    if (inspected.enums.length) {
      console.log("Enums:");
      for (const e of inspected.enums) {
        console.log(`  - ${e.name}: ${e.members.map((m) => `${m.name}=${JSON.stringify(m.value)}`).join(", ")}`);
      }
    }
    if (inspected.routes.length) {
      console.log("HTTP Routes:");
      for (const r of inspected.routes) {
        console.log(`  - ${r.verb} ${r.path} (${r.operation}${r.params.length ? ` | ${r.params.join(", ")}` : ""})`);
      }
    }
  }

  if (opts.csharp && errors.length === 0) {
    if (inspected.guardrails.length > 0) {
      console.log(`\n-- Emitter Guardrails (${inspected.guardrails.length}) --`);
      for (const g of inspected.guardrails) console.log(`  ! ${g}`);
    } else {
      console.log("\n-- Emitter Guardrails: 0 issues --");
    }
    if (inspected.csharpPreview.trim()) {
      console.log("\n-- C# 15 Mapping Preview --");
      console.log(inspected.csharpPreview);
    }
  }

  if (opts.ts && errors.length === 0 && inspected.tsPreview.trim()) {
    console.log("\n-- TypeScript 7.1 Wire Preview --");
    console.log(inspected.tsPreview);
  }

  const emittedEntries = Object.entries(emitted).sort(([a], [b]) => a.localeCompare(b));
  if (emittedEntries.length > 0) {
    console.log(`\n-- Emitted Artifacts (${emittedEntries.length} file${emittedEntries.length === 1 ? "" : "s"}) --`);
    for (const [name, content] of emittedEntries) {
      const lines = content.trimEnd().split("\n");
      console.log(`  [${name}] (${lines.length} lines, ${Buffer.byteLength(content)} bytes)`);
      const preview = lines.slice(0, 40).join("\n");
      console.log(preview);
      if (lines.length > 40) console.log(`  ... (${lines.length - 40} more lines; use --json to inspect full output)`);
    }
  }

  return ok ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    process.exit(0);
  }

  if (opts.watch) {
    const watchTarget = opts.file ? (isAbsolute(opts.file) ? opts.file : resolve(process.cwd(), opts.file)) : defaultScratch;
    console.log(`Watching ${watchTarget} (Ctrl+C to stop)...\n`);
    await runCheck(opts);
    let timer = null;
    for await (const _event of watch(watchTarget)) {
      if (timer) clearTimeout(timer);
      timer = setTimeout(async () => {
        console.log("\n" + "─".repeat(60));
        try {
          await runCheck(opts);
        } catch (err) {
          console.error(err);
        }
      }, 80);
    }
  } else {
    const code = await runCheck(opts);
    process.exit(code);
  }
}
