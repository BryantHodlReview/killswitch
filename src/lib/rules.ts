export const SEVERITY_RANK: Record<string, number> = { info: 0, warning: 1, critical: 2 };

export type RuleCheck = {
  rule?: string;
  name?: string;
  observed?: unknown;
  op?: string;
  threshold?: unknown;
  expect?: unknown;
  passed?: boolean;
  expected?: unknown;
  severity?: string;
  detail?: string;
};

export type RuleResult = {
  rule: string;
  severity: string;
  passed: boolean;
  observed: unknown;
  expected: unknown;
  op: string | null;
  detail: string | null;
};

function num(v: unknown): unknown {
  if (typeof v === "boolean") return v;
  if (typeof v === "number") return v;
  if (typeof v === "string") {
    const cleaned = v.replace(/,/g, "").replace(/_/g, "").replace(/\$/g, "");
    const n = Number(cleaned);
    return Number.isFinite(n) && cleaned.trim() !== "" ? n : v;
  }
  return v;
}

export function evaluateRule(check: RuleCheck): RuleResult {
  const rule = String(check.rule || check.name || "unnamed");
  let severity = String(check.severity || "warning").toLowerCase();
  if (!(severity in SEVERITY_RANK)) severity = "warning";
  const observed = check.observed;
  const expected = check.threshold ?? check.expect;
  let op = check.op ?? null;
  let detail = check.detail ?? null;
  let passed = false;
  try {
    if ("passed" in check && op == null && !("expect" in check) && !("threshold" in check)) {
      passed = Boolean(check.passed);
      op = "probe";
    } else if (op == null && "expect" in check) {
      passed = num(observed) === num(check.expect) || observed === check.expect;
      op = "==";
    } else {
      const a = num(observed) as number | string | boolean;
      const b = num(expected) as number | string | boolean;
      if (op === ">=") passed = (a as number) >= (b as number);
      else if (op === "<=") passed = (a as number) <= (b as number);
      else if (op === ">") passed = (a as number) > (b as number);
      else if (op === "<") passed = (a as number) < (b as number);
      else if (op === "==") passed = a === b || observed === expected;
      else if (op === "!=") passed = !(a === b || observed === expected);
      else if (op === "in") passed = Array.isArray(expected) && expected.includes(observed);
      else if (op === "not_in") passed = Array.isArray(expected) && !expected.includes(observed);
      else if (op === "contains") {
        passed =
          (typeof observed === "string" && typeof expected === "string" && observed.includes(expected)) ||
          (Array.isArray(observed) && observed.includes(expected));
      } else {
        passed = false;
        detail = `${detail || ""} [unknown op ${JSON.stringify(op)}]`.trim();
      }
    }
  } catch (error) {
    passed = false;
    const name = error instanceof Error ? error.name : "Error";
    detail = `${detail || ""} [evaluation error: ${name}]`.trim();
  }
  return {
    rule,
    severity,
    passed: Boolean(passed),
    observed,
    expected: op !== "probe" ? expected : check.expected,
    op,
    detail,
  };
}
