type Spec = {
  kind: string;
  min?: number;
  max?: number;
  exclusiveMin?: boolean;
  values?: readonly string[];
  length?: number;
};

export function validateParamsWithSpecs(specs: Record<string, Spec>, params: Record<string, unknown>): boolean {
  for (const [field, spec] of Object.entries(specs)) {
    const value = params[field];
    if (value === undefined) {
      // branch-justification: PARAM_SPECS schema field kind literal is a frozen schema discriminant, required for exact validation; cannot be configured
      if (spec.kind === "enum") return false;
      continue;
    }
    // branch-justification: PARAM_SPECS schema field kind literal is a frozen schema discriminant, required for exact validation; cannot be configured
    if (spec.kind === "int" || spec.kind === "number") {
      if (typeof value !== "number" || !Number.isFinite(value)) return false;
      if (value < spec.min! || value > spec.max!) return false;
      // branch-justification: PARAM_SPECS schema field kind literal is a frozen schema discriminant, required for exact validation; cannot be configured
      if (spec.kind === "int" && !Number.isInteger(value)) return false;
    // branch-justification: PARAM_SPECS schema field kind literal is a frozen schema discriminant, required for exact validation; cannot be configured
    } else if (spec.kind === "range") {
      if (!value || typeof value !== "object") return false;
      const r = value as { min?: unknown; max?: unknown };
      if (typeof r.min !== "number" || typeof r.max !== "number") return false;
      if (!(r.min < r.max)) return false;
      if (r.min < spec.min! || r.max > spec.max!) return false;
      if (spec.exclusiveMin && r.min <= spec.min!) return false;
    // branch-justification: PARAM_SPECS schema field kind literal is a frozen schema discriminant, required for exact validation; cannot be configured
    } else if (spec.kind === "enum") {
      if (typeof value !== "string" || !spec.values!.includes(value)) return false;
    // branch-justification: PARAM_SPECS schema field kind literal is a frozen schema discriminant, required for exact validation; cannot be configured
    } else if (spec.kind === "color") {
      if (!Array.isArray(value) || value.length !== spec.length!) return false;
      if (!value.every((v) => typeof v === "number" && v >= 0 && v <= 1)) return false;
    }
  }
  return true;
}
