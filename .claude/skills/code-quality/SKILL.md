---
name: code-quality
description: Check changed frontend/backend code for unnecessary complexity, duplicated behavior, dead code and weak error/type handling within an authorized implementation or review. Use as an inline owner check, not a full security audit or repository-wide cleanup.
---

# Code Quality

Apply this check inside the owning frontend/backend task. Inspect the diff and affected
callers; reuse facts already collected in this task. Preserve approved behavior and public
contracts. Fix only issues in the selected scope; record unrelated findings through the
existing project workflow. Do not infer authorization to refactor an entire module.

## Check the relevant risks once

- Keep comments focused on reasons/invariants and names focused on domain intent. Remove
  narration/debug leftovers only in the changed scope. Simplify nesting with early returns
  only when cleanup, ordering and error behavior stay the same.
- Prefer existing project primitives and installed library APIs. Verify a symbol, package,
  option or API exists before using it. Add an abstraction only for a concrete current need;
  avoid single-use wrappers, speculative plugin systems and parallel implementations.
- Keep one source of truth for data and decisions. Look for duplicate network requests,
  validation, state, permission logic and mapping layers. Preserve intentional security
  checks at separate trust boundaries; similar code alone does not prove redundancy.
- Remove only code proven unused through callers, exports, routes, dynamic loading and
  external contracts. Avoid placeholder handlers, fake success, silent catches, broad
  fallback data and compatibility paths without an actual supported consumer.
- Keep types, async results, error propagation and ownership explicit. Validate untrusted
  data at the boundary; do not hide a mismatch with unsafe casts, blanket lint suppression,
  unbounded retries, gratuitous optional chaining or non-null assertions.
- Keep queries, lists, pools, concurrency and caches bounded. Backend owns the existing
  N+1 review; reuse that result rather than launching another query audit here. Do not
  change decimal/financial calculation order or precision as cosmetic simplification.
- Match validation to changed observable behavior. Reuse existing passing evidence when
  applicable; do not weaken assertions, mock away the defect or claim a build proves a flow.
  Session instructions and AGENTS.md determine test execution and review requirements.

For React/Next.js hooks, state or component boundaries, read only the relevant section of
`document/skills/spec/code_development/react-nextjs-quality.md`. Backend-only work does not
load this frontend reference.

## Keep token and review cost bounded

One inline pass over the final changed code per owner; a parent integration pass checks only
cross-file/service interactions not already covered. Do not spawn a quality agent per risk,
chain cleanup/refactor/review roles, read every skill, repeat a clean pass on unchanged code,
or create a second report for the same finding. Share concise evidence and unresolved gaps
in the existing task/handoff. A changed scope or new diagnosed failure can justify a focused
follow-up under the existing remediation ledger. This check does not replace the project's
required focused security reviews and never automatically starts a full audit.

Return only material fixes, reasons, validation and remaining risks. If no safe improvement
is supported by the evidence, leave the code as it is.

## Deslop / deep-review routing

For an explicit branch deslop, structural quality audit or scanner request, read
`document/skills/spec/code_development/code-quality-deep-review.md` and select only that
mode. Resolve the actual diff base and include local owned changes; never hardcode main.
The source comparison lives in `document/skills/spec/code_development/code-quality-source-review.md`;
load it only when discussing provenance or updating this skill, not for routine coding.
Do not install upstream skill bundles or automatically invoke all researched skills.
