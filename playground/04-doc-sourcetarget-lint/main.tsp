namespace NeonDocs;

/** Confusable identity documented via JSDoc */
scalar DirectJsDocId extends string;

@doc("Confusable identity documented via @doc")
scalar DirectAtDocId extends string;

#suppress "neon-lint/vague-doc" "Intentional short doc verified on declaration"
scalar AugmentedDocId extends string;

@@doc(AugmentedDocId, "Short doc placed externally via @@doc");
