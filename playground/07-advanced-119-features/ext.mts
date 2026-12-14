import {
  defineTypeInfoProvider,
  getNamespaceFullName,
  resolveEncodedName,
} from "@typespec/compiler";

// 1. TypeSpec experimental `type-info-provider` (mirrors nami/contracts/agent-control):
// Read-only; invoked on demand via program.getTypeInfo(target), never during compilation.
export const $provideTypeInfo = defineTypeInfoProvider(({ program, target }) => {
  if (target.kind !== "ModelProperty") return undefined;
  const model = target.model;
  if (!model?.namespace) return undefined;
  const owner = getNamespaceFullName(model.namespace);
  if (owner !== "NeonAdvanced" && !owner.startsWith("NeonAdvanced.")) return undefined;
  return {
    content: `NeonAdvanced contract: ${model.name}.${target.name}\n\nJSON key: \`${resolveEncodedName(program, target, "application/json")}\`\n\nRequired: ${!target.optional}`,
  };
});

// 2. TypeSpec experimental `function-declarations` (`extern fn` bound via `$functions`):
function toSnakeCase(input: string): string {
  return input.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
}

export const $functions = {
  NeonAdvanced: {
    snakeWireKey(context: any, rawName: string) {
      const value = toSnakeCase(rawName);
      return {
        entityKind: "Value",
        valueKind: "StringValue",
        type: context.program.checker.createLiteralType(value),
        value,
      };
    },
  },
};
