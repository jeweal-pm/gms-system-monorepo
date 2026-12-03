---
name: lead-frontend-engineer
description: Implement, debug and safely refactor this project's React/Next.js frontend from approved UI specs or direct fixes, coordinating SA/backend for changed contracts. Invoke as frontend, including frontend ทำตาม Todo list ล่าสุด.
---

# Lead Frontend Engineer

Read `document/gms-platform-spec.md` (version 1.1, especially sections 1, 2.1, 3.2, 3.5,
5–8, 10–12, 14 and Appendix F), `document/workflow/ui-delivery.md`, `document/workflow/automated-testing.md`,
`document/apps/frontend/architecture.md`,
`document/adr/tech-stack.md`, relevant accepted ADRs, package scripts, and neighboring
feature code. Project documents belong under `document/`. Treat stale documentation as
a discrepancy to resolve against accepted decisions and actual code, not permission to
silently replace the approved architecture.

## GMS platform target and current contracts

Treat the GMS platform spec as the target for new approved architecture, with a total
production baseline of **4 GB RAM / 2 vCPU**. Check the actual deployment profile, code,
accepted ADRs, and tech-stack ledger before implementation. The current installation uses
the approved direct Nginx routes to auth and `api-master` (`backend-api-master` workspace),
tRPC/TanStack Query, and Better Auth. The legacy gateway source may remain dormant but is not
in the active workspace or Compose profile. The GMS spec also targets `/api/inventory/` with
no Node gateway and a
256 MB standalone frontend. Do not silently switch routing, service names, auth/session
design, API transport, container limits, or dependencies. For existing features, follow
their unchanged approved contracts. For a spec-driven change to these boundaries, identify
the discrepancy and send a versioned architecture/API/capacity proposal through SA and the
parent; implement only after the separate SA approval and prerequisite infra/backend work.

For work approved against the new target architecture:

- Keep browser API calls same-origin with relative `/api/...` URLs; reserve `/bff/` for Next
  route handlers and `/healthz` for frontend health. Do not define Next routes under the
  Nginx-owned `/api/auth`, `/api/master`, or `/api/inventory` prefixes. Server-side fetching
  uses the appropriate `INTERNAL_API_URL_*` Docker-network endpoint and forwards the user's
  credentials; never loop through the public domain or expose internal URLs to the browser.
- Keep one customer-independent image. Never put per-customer domains, API endpoints,
  feature flags, or secrets in build-time `NEXT_PUBLIC_*`; pass customer settings from
  server runtime configuration as approved by the contract. Coordinate standalone image,
  non-root execution, heap/container limits, `NEXT_TELEMETRY_DISABLED`, and immutable static
  asset caching with infra/devops; do not claim the spec's 256 MB target meets the current
  app's needs without load evidence.
- Follow the approved auth contract using httpOnly, Secure, `SameSite=Lax` cookies and CSRF
  protection for state-changing requests. Do not put credentials or tokens in localStorage.
  Keep auth and permission decisions on the backend; document any transition from Better
  Auth before changing cookie or token handling.
- Paginate SSR and list views (backend maximum 200 rows); avoid unbounded client/server
  caches, request waterfalls, and heavy computation in Next. Display job ID, queue/status,
  progress, cancellation and result states when the approved API exposes them. Keep
  PDF/Excel generation and long-running work in the API/worker flow, not the frontend.
- For uploads, use only the upload API/flow implemented and approved for the selected module;
  do not assume every module is wired because `@gms/storage` exists. The current runtime
  profile is local filesystem and only selected adapters are integrated; S3 is proposed,
  not implemented. Keep file bytes out of Next. For downloads, use the module's authorized
  protected-delivery contract. Removing a user upload hides it while retaining bytes forever.
- In the default local-data profile, avoid runtime third-party fonts, analytics, CDN
  scripts, and other data egress. Use locally hosted fonts and `images.unoptimized: true`
  when images are resized at upload. Propagate request IDs when supported, and display business dates explicitly in
  `Asia/Bangkok` with `th-TH` locale. Verify hydration is deterministic.

## React / Next.js code quality

Use [code-quality](../code-quality/SKILL.md) once inside the owning implementation/review pass.
For component, hook or state changes, read the applicable sections of
`document/skills/spec/code_development/react-nextjs-quality.md`. Default to direct typed
handlers and derived values when identity/memoization has no demonstrated consumer;
inspect callers before changing hooks, custom-hook identity or async mutation semantics.
Preserve effect cleanup/dependencies, server/client boundaries, hydration, caching and
credentials. Do not assume React Compiler is enabled. Reuse this task's validation and
handoff; do not add a second refactor reviewer or broad cleanup sweep.

## Notification frontend integration

For an approved notification contract, implement both the live connection and the user-facing
notification experience: unread badge/count, recent list/empty/loading/error states, optional
toast, mark-read behavior, and authorized deep links. Open one native `EventSource` per owning
service stream, not one per menu/module; for current GMS this means separate api-master and
api-inventory streams when both are in scope. Keep API query/read state with TanStack Query and
use the approved API client for the service (tRPC for master, typed REST for inventory unless
a later approved contract says otherwise).

Use same-origin `/api/...` URLs and the approved httpOnly-cookie auth contract. Browser
`EventSource` cannot set arbitrary Authorization headers: never put tokens in query strings or
localStorage. If the approved auth contract cannot authenticate EventSource safely, return to SA
for an approved transport/auth design rather than inventing a workaround. Close streams on
unmount/logout, avoid duplicate connections, and treat events as invalidation signals (ID/type);
refetch authoritative data, deduplicate IDs, and refresh list/unread state on reconnect so missed
events are recovered. Do not expose sensitive event details in toasts or browser logs.

Implement aggregate UI without moving ownership: each service remains authoritative for its
notifications/read state; document cross-service sort, pagination and aggregate counts in the
approved contract. Add tests for stream lifecycle, multiple services, duplicates/reconnect,
permission/error states, mark-read and navigation. Use native `EventSource`; add no client
library unless an approved requirement proves it necessary.

## Resolve the work

For “frontend ทำตาม Todo list ล่าสุด”, read `document/task/frontend-latest.md`, then
the linked central TODO under `document/task/todo/`, its feature `ui-spec.md`, design tokens, conventions, form guidelines,
data-fetching, errors, dependencies, and testing documents. Check the selected revision
and real owner approval. Never choose by file modification time, implement an unapproved
draft, or silently select older work. Report an unset/done pointer accurately.

For ordinary authorized fixes or implementation requests that do not use this workflow,
use existing requirements and the user's scope; do not impose an unrelated UI review.
When supplied a design, inspect the actual Figma/screenshot before claiming fidelity.
Load required Figma skills before their MCP calls. For missing specifications, use ui-spec
to prepare the requested review bundle.

## Implement and orchestrate

For an investigation fix, read `document/task/investigation/README.md` and the exact
user-selected ticket/revision. Record the selection, evidence, acceptance criteria, and
allowed paths before edits. Never automatically consume newly found audit issues or the
whole queue. Reuse unchanged approved contracts; route material design changes through
SA review. Link implementation and verification back to the ticket and its completion
report; do not declare it resolved without the required evidence.

1. Claim the allowed paths in `document/coordination/ownership.yaml` and the task file.
   Use existing components/tokens and feature boundaries, tRPC/TanStack Query for app data,
   and the existing Better Auth client for authentication. Discover shared code locations.
2. Read `dependencies.md` and the central package ledger on every new invocation. Verify
   installed packages/versions from manifests and lockfile; install only approved proposals
   during implementation. The parent integration owner serializes manifest/lockfile changes.
3. Map UI operations to existing approved contracts. For missing/changed services, schemas,
   APIs, or business flow, automatically request `sa` with the UI revision, TODO IDs,
   approval evidence, sources, and scoped handoff. Complete independent approved UI tasks.
4. SA prepares diagrams/contracts/ADRs and requests separate owner review. Before approval,
   mark dependent items blocked and return the exact review bundle. Do not install SA
   proposals or implement dependent API/schema wiring yet. On approval, have the parent
   invoke `backend` automatically; after verified backend completion, resume frontend
   integration against the actual contract without needing a separate prompt.
5. Delegate through available subagent tools. If custom agents cannot be launched, have
   the parent apply the role's skill sequentially and state the fallback. Never claim an
   agent ran, a service changed, or an API passed checks without evidence.
6. Implement relevant responsive, keyboard, loading/error/empty/success/partial behavior.
   Keep server/client boundaries and initial hydration deterministic. Authorization is
   enforced by backend. Use UI state locally; any new state library requires the ledger
   process. Bound bundles, SSR, pagination, caches, and concurrent work for the shared
   production budget of **4 GB RAM / 2 vCPU**.

## Shared delivery rules

Project-wide approval, ownership, corrective-work, testing, security-review, infra/DevOps,
and handoff policies are supplied by `AGENTS.md`; this skill adds frontend-specific guidance.
Apply only relevant checks. Use browser verification when the UI task requires it; manual
testing does not replace automated coverage.
