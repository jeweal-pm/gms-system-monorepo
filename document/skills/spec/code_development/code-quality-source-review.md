# Frontend/backend code-quality skill integration

Date: 2026-12-02. User selected improvements to React/Next.js skills and code-slop
prevention for frontend/backend, including token-cost control. The saved source list
contains **seven** entries, despite the original request saying six; all seven are mapped
below. This is a skill/configuration change, not application remediation or a full audit.

## Source research and adaptation

Read the primary files at the pinned revisions below through GitHub's read-only contents
API. No upstream installers, scanner directives, CI snippets or repository writes were run.
The implementation is an independently written GMS policy; upstream text/rule bundles were
not vendored. The Brian Lovin repository returned HTTP 404 in this session; its registry
listing is recorded as secondary evidence only. Core overlapping behavior is independently
confirmed by the accessible Cursor and davila7 sources, not assumed from an unavailable repo.

| Requested source | Inspected source | Useful adaptation | Defaults not adopted |
|---|---|---|---|
| dmmulroy anti-slop | [install-anti-slop/SKILL.md](https://github.com/dmmulroy/anti-slop/blob/63dbb09f73438e550a6991dc6d778f979ffbf183/skills/install-anti-slop/SKILL.md) | Evidence before abstraction/type work; preserve local lint choices. Latest inspected instructions prefer Cloudflare's Oxlint config for a new install. | No automatic Oxlint install, blanket ban on unknown/typeof/object parameters, generated safety comments or Effect adoption. |
| thermo-nuclear-code-quality-review | [Cursor primary skill](https://github.com/cursor/plugins/blob/398a4386fc824cb5e5aa538b156fccc93c73857a/cursor-team-kit/skills/thermo-nuclear-code-quality-review/SKILL.md) | Optional deep structural mode: cohesion, layers, special-case growth and canonical ownership. | No automatic broad rewrite, fixed 1,000-line failure, swarm or extra approval loop for an already authorized fix. The original list did not name an author; this is the accessible Cursor primary variant. |
| Brian Lovin deslop | [original repository](https://github.com/brianlovin/agent-config) unavailable; [indexed skill listing](https://www.skills.sh/brianlovin/agent-config/deslop) consulted | Diff-local cleanup, preserving behavior and short results; treated as overlapping with verified deslop variants. | No claim that current original source/version was verified. No hardcoded main baseline. |
| Cursor deslop | [SKILL.md](https://github.com/cursor/plugins/blob/398a4386fc824cb5e5aa538b156fccc93c73857a/cursor-team-kit/skills/deslop/SKILL.md) | Reduce unnecessary comments/casts/nesting; early returns only with equivalent control flow. | No second cleanup agent after owner review, no mechanical removal of trusted-path or boundary checks. |
| davila7 deslop | [SKILL.md](https://github.com/davila7/claude-code-templates/blob/3e02837a654025c57efb375ff6be05a55d5eb1b1/cli-tool/components/skills/sentry/deslop/SKILL.md) | Explicit diff scope, caller-aware cleanup; Python import guidance only for Python work. | No unconditional import hoisting, no assuming main exists. |
| desloppify | [README](https://github.com/peteromallet/desloppify/blob/3a7735d531a96b6a226bfbdc9fd662b14195f857/README.md) | Explicit optional scan → triage → selected fix → verify; persist evidence and target coherent workspaces. | No tool installation, score-chasing loop, root monorepo scan, autonomous backlog consumption or scanner-issued model/context changes. Check current tool/license requirements before any later installation. |
| code-slop | [AsyrafHussin SKILL.md](https://github.com/AsyrafHussin/agent-skills/blob/54030f94ab3f847e682f6139c6acdcba4c7d0c90/skills/code-slop/SKILL.md) | Normalize its six dimensions: comments, naming, abstraction, defensive handling, test quality and style/types. | No AI-authorship verdicts, comment-percentage scoring, mandatory HACK scars, deliberate formatting drift, blanket rejection of single-method DI services or deletion of tests by appearance. Its 24 rules are not installed as lint rules. |

The source list is input material, not permission to install seven independent agents.
No new packages, ESLint/Oxlint changes, application files, CI jobs or runtime containers were
introduced by this skill task. Existing mandatory security reviews remain supplied by
AGENTS.md and are not replaced by the quality check.

## Execution and token budget design

- One `code-quality` skill in each runtime's normal skill directory; same short core text.
  Codex and Claude are separate consumers, not two sequential reviewers.
- Frontend/backend owner invokes the core once inside implementation/final diff review.
  N+1, validation and prior security evidence are reused through existing workflows.
- React/Next.js details are in `react-nextjs-quality.md` and read for hooks/components/state.
  Backend-only tasks do not load them. The supplied Next.js examples are distilled rather
  than copied into every role prompt.
- Deep review/scanning details load only for the selected mode. Research/provenance is not
  loaded during everyday coding. No rule-by-rule clean report or duplicated task ledger.
- Agent definitions carry short routing cues; owning skills carry the actual rules.
  `.codex/agents` and `agents/` mirrors stay identical; Claude variants retain their own
  unrelated wording. No edits to project-wide approval/testing policy were needed.
- Reuse facts within the same task/source revision. Recheck when the source, scope or
  diagnosed failure changes. Do not claim measured token savings: no Claude runtime
  billing or tokenizer benchmark was performed in this change.

## Local routing

| Entry | Behavior |
|---|---|
| frontend / senior-react-developer | Owning frontend skill → inline code-quality; React reference only for relevant changes |
| backend / senior-nestjs-developer | Owning backend skill → inline code-quality; preserve N+1 and DI/service/transaction contracts |
| lead-developer | Selected integration review only; reuse owner coverage |
| tester | Relevant React behavior cases, not a second slop audit |
| code-quality / explicit deslop | Diff-local mode with resolved base and local edits included |
| Explicit thermo/deep review or scanner request | Load deep-review reference; selected scope, finite budget, no automatic installation or broad fixes |

## Behavioral checks considered during instruction review

These are tabletop checks of the instructions, not executed application tests or an
independent subagent evaluation:

| Scenario | Required routing / guard |
|---|---|
| Plain React button handler | Inspect identity consumers; remove needless wrapper only if behavior is preserved; one owner pass |
| Callback used by effect or memoized child | Retain justified identity; no dependency suppression or blind memo removal |
| Async mutation with optional callbacks | Preserve options precedence, callback arguments/order, loading/finally and rejection semantics |
| Backend endpoint with queries | Existing N+1 pass is authoritative; no React document or second DB audit |
| NestJS service with one method | DI or boundary purpose can justify it; no automatic conversion into a free function |
| Unsafe unknown network data | Keep parsing/auth/timeout checks even if an upstream style rule dislikes them |
| Branch cleanup when main is absent | Resolve actual PR/user base, include local owned edits; no guessed comparison branch |
| Explicit deep scan on monorepo | Coherent workspace, installed-tool check, bounded baseline/verification; no endless score loop |
| Clean formatted code with no HACK comments | No manufactured defects, scars or formatting drift |

Validation commands/results are reported in the task response. Future use should judge
behavior on actual changes; syntax validation alone does not establish effectiveness.
