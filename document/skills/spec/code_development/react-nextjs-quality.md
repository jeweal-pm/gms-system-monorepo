# React / Next.js quality rules

Applies to scoped frontend implementation, debugging and behavior-preserving refactoring.
Derived from the owner's `improve-nextjs-skill.md`. Read only sections relevant to the task;
this reference is not a request for a fresh application-wide review.

## Establish the identity and behavior contract

Inspect the target and its actual consumers: props, custom-hook returns, effects, memoized
children, subscriptions, query keys and installed mutation-library callback types. Note the
behavior to preserve: loading/error/success/reset, abort and cleanup, in-flight concurrency,
callback ordering, return values and error propagation. Existing tests and approved
contracts are evidence; prose naming a hook is not proof its identity can change safely.

## Functions and memoization

Default to ordinary typed functions/arrow handlers when stable identity has no consumer.
Passing a handler as a prop alone is not justification for useCallback. Before removing it,
trace effect/useMemo/useCallback dependencies, React.memo children, subscription APIs and
custom hooks. Retain it when identity serves a verified purpose or a caller cannot yet be
inspected. A callback used only by an effect can often be defined inside that effect.
Never remove hook dependencies or disable exhaustive-deps to suppress reruns.

Calculate inexpensive derived values directly. Keep useMemo or React.memo when demonstrated
computation cost or a meaningful identity consumer warrants it. Do not strip memoization
across a file by pattern matching. Do not assume React Compiler is enabled just because the
installed React/Next version supports it; inspect actual config/build evidence. Memoization
is not a substitute for correctness or a fix for an effect loop.

## Effects and state

Effects synchronize external systems (subscriptions, browser APIs, connections); keep cleanup
and request lifecycle intact. Put user-triggered work in event handlers where semantics
permit. Derive values during render instead of mirroring state through an effect when the
values are truly equivalent. Preserve intentionally independent drafts/snapshots and resets.
Do not move side effects into render, replace a state transition with a ref to silence lint,
introduce stale closures, or duplicate TanStack Query's server state into local state without
a real requirement. Preserve concurrent mutation and out-of-order response behavior.

## Async mutations and TypeScript

Preserve public signatures, generics, inferred library types, optional callback invocation,
option-spread precedence, callback arguments/order, promise return/rejection and logging.
Removing a useCallback wrapper must not change these contracts. Preserve finally-based
loading cleanup, including rejection paths; do not simplify away concurrency safeguards.
Use the installed mutation library's signatures instead of recalling an incompatible
version. Avoid new any/unsafe casts to force a refactor through typecheck. Remove imports
that become unused; avoid unrelated formatting churn.

## Next.js and data ownership

Preserve existing Server/Client Component boundaries and use-client directives unless the
selected task needs a verified change. Narrow client boundaries when justified, checking
transitive imports and serialized props; do not expose secrets/server-only modules. Preserve
routing, request credentials, cache/revalidation semantics, authorization and hydration.
Do not change authenticated caching or make an async page force-static as cleanup.
Follow the project's existing tRPC/TanStack Query and API ownership; moving data fetching to
Server Components, Server Actions or an effect is not automatically an improvement.
No dependency upgrade, new hook library, React Compiler rollout or architecture redesign is
implied by this reference.

## Verification and output

Use the owner's existing validation pass; do not start a second review pipeline. For the
changed behavior, consider identity-sensitive effects/subscriptions, mount/unmount cleanup,
callbacks and rejection, duplicate/concurrent actions, query invalidation, and hydration as
applicable. Discover actual package scripts and installed versions. Report actual checks
and unverified behavior without claiming profiler or browser evidence that was not obtained.
Explain retained/removed memoization only where relevant; no per-hook report is required.

## Sources

Owner source: `document/skills/spec/code_development/improve-nextjs-skill.md`.
Official references consulted 2026-12-02; consult installed-version documentation when an
API detail is uncertain, rather than browsing for every routine edit:

- React useCallback: https://react.dev/reference/react/useCallback
- React effects and derived state: https://react.dev/learn/you-might-not-need-an-effect
- React Compiler overview: https://react.dev/learn/react-compiler/introduction
- Next.js Server/Client Components: https://nextjs.org/docs/app/getting-started/server-and-client-components

Current manifests inspected: Next 16.4.6, React 19.3.0. These are observations, not a permanent
version mandate. No React Compiler enablement was found in the inspected next.config.ts.
