---
name: refactor-nextjs
description: Refactor Next.js, React and TypeScript code for simplicity, maintainability and type safety. Use when reviewing or refactoring components, hooks, event handlers, unnecessary memoization, effects or state. Preserve existing behavior and public contracts.
---

# Refactor Next.js

## Objective
Prefer simple, readable, idiomatic code over premature optimization. Make the smallest safe change. Do not introduce abstractions or hooks without a concrete reason.

## Workflow
1. Inspect the target code and its consumers. Trace function references, props, hook dependencies, subscriptions and custom hook contracts.
2. Identify unnecessary memoization, redundant state, effects and complexity.
3. Apply minimal behavior-preserving changes. Follow existing project conventions.
4. Check imports, TypeScript types, lint, relevant tests and Next.js server/client boundaries. Run available project checks; report checks not run.
5. Summarize changes, reasons, retained optimizations and any unresolved risks.

## Rules

### useCallback
- Default to ordinary arrow functions, including async event handlers.
- Remove useCallback when no consumer relies on stable function identity.
- Inspect useEffect, useMemo, other useCallback dependencies, memoized children, custom hooks, subscriptions and external APIs before removing it.
- Passing a function as a prop alone does not justify useCallback. Retain it when stable identity has a demonstrated purpose, such as avoiding unnecessary renders of a memoized child.
- If a function is only used inside an effect, consider defining it inside that effect rather than memoizing it.
- Never remove required dependencies, disable exhaustive-deps, or introduce stale closures to avoid reruns.
- If a custom hook exposes a callback, inspect consumers before changing its identity contract. If uncertain, retain it and explain why.

### Example: event handlers
Before:
```tsx
const handleOpenDialog = useCallback(() => {
  setIsDialogOpen(true)
  setIsSuccess(false)
}, [])
```
After (when stable identity is not required):
```tsx
const handleOpenDialog = () => {
  setIsDialogOpen(true)
  setIsSuccess(false)
}
```

### Example: async mutation handler
When consumers do not require stable identity, remove the useCallback wrapper and dependency array, preserving all types, callbacks and async behavior:
```tsx
const handleApprove = async (
  payload: RollbackApprovalPayload[],
  options?: Parameters<typeof approveRollBackStatus>[1]
) => {
  setIsSubmitting(true)
  try {
    const result = await approveRollBackStatus({ payload }, {
      ...options,
      onSuccess: (data, variables, context) => {
        setIsSuccess(true)
        options?.onSuccess?.(data, variables, context)
      },
      onError: (error, variables, context) => {
        logger.error('rollback approval failed', error)
        setIsSuccess(false)
        options?.onError?.(error, variables, context)
      },
    })
    return result
  } finally {
    setIsSubmitting(false)
  }
}
```
Do not change mutation APIs, callback signatures, option precedence, error propagation, logging or loading/success transitions. Verify the installed mutation library's types rather than assuming a particular version.

### useMemo and React.memo
- Prefer direct calculations for inexpensive derived values.
- Retain memoization for demonstrated expensive calculations or necessary stable references.
- Do not remove React.memo blindly; inspect consumers and performance implications.
- Do not assume React Compiler is enabled.

### useEffect
- Use effects to synchronize with external systems, not as the default mechanism for business logic.
- Prefer event handlers for user-triggered actions and direct calculation for derived values.
- Preserve effect cleanup, dependencies, subscription behavior and request lifecycle.
- Do not move side effects into render.

### State and TypeScript
- Prefer a single source of truth. Remove redundant state only if semantics remain identical.
- Preserve loading, error, success and reset behavior, including concurrency semantics.
- Preserve public signatures, generics, return values and inferred library types. Do not introduce any or unsafe casts.
- Remove unused imports after refactoring.

### Next.js
- Preserve Server/Client Component boundaries and existing 'use client' directives unless a verified change is necessary.
- Do not expose secrets or server-only modules to client bundles.
- Preserve routing, caching, revalidation, authentication, authorization and hydration behavior.
- Do not upgrade dependencies or redesign architecture unless explicitly requested.

## Acceptance criteria
- Existing behavior and public interfaces remain unchanged, except explicitly approved changes.
- Every retained memoization has a concrete reason; every removed memoization has inspected consumers.
- No new type errors, lint errors, stale closures or effect loops.
- No unrelated edits or formatting churn.
- Report actual validation results; never claim unrun checks passed.

## Output
Provide a concise summary of modified files, removed/retained hooks and reasons, validation results, and remaining risks. If no safe simplification exists, leave the code unchanged and explain why.
