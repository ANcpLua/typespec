import type { DecoratorContext, Scalar } from "@typespec/compiler";

const validatedKeys = new Map<Scalar, string>();

export function $validatedTag(context: DecoratorContext, target: Scalar, tag: string): void {
  if (!/^[a-z][a-z0-9._-]+$/.test(tag)) {
    context.program.reportDiagnostic({
      code: "invalid-tag",
      severity: "error",
      message: `Tag '${tag}' must be lowercase dot/dash identifier.`,
      target,
    });
    return;
  }
  validatedKeys.set(target, tag);
}

export function getValidatedTag(target: Scalar): string | undefined {
  return validatedKeys.get(target);
}

export const $decorators = {
  NeonAutoDec: {
    validatedTag: $validatedTag,
  },
};
