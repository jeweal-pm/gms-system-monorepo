# Tech Stack

- **Last updated:** 2026-10-11
- **Owner:** Project team
- **Status:** Initial implementation aligned with accepted ADRs

ตารางนี้สรุป stack ที่ใช้งานใน monorepo ปัจจุบัน การเปลี่ยน core stack ต้องมี ADR และแก้เอกสารนี้พร้อม code ใน PR เดียวกัน

## Runtime และสถาปัตยกรรม

| หมวด | เทคโนโลยี | ขอบเขต |
|---|---|---|
| Runtime | Node.js 24.22.1 (LTS Krypton, security release 2026-10-20; owner 2026-10-26) | `.nvmrc` + every Dockerfile `node:24.22.1-bookworm-slim`; ใช้ pnpm 10.22.0 |
| Language | TypeScript 5.9, strict | frontend และ backend |
| Repository | pnpm monorepo | หนึ่ง repository สำหรับ frontend และ backend |
| Architecture | Microservices | NestJS gateway และ domain services; เริ่มจาก auth service |
| Network boundary | tRPC สำหรับ frontend app data; REST สำหรับ CRM integration และ Better Auth | ห้าม frontend เรียก internal service ตรง |
| Database | PostgreSQL 18.6 หรือ compatible | แบ่ง schema และเจ้าของข้อมูลตาม service |
| ORM | Prisma 7 | ใช้ Prisma Client และ committed migrations |

เหตุผลการตัดสินใจอยู่ใน [ADR-0001](0001-record-architecture-decisions.md), [ADR-0002](0002-use-typescript.md),
[ADR-0003](0003-use-postgresql.md), [ADR-0004 Frontend](0004-use-Nextjs-tanstack-for-Frontend.md),
[ADR-0006](0006-use-prisma-orm.md), [ADR-0007](0007-trpc-procedure.md) และ [ADR-0008](0008-use-better-auth.md)

## Core libraries

| หน้าที่ | เลือกใช้ | หมายเหตุ |
|---|---|---|
| Frontend | Next.js 16 App Router, React 19 | ดู ADR-0004 Frontend |
| Styling | Tailwind CSS 4 | ใช้ utility classes; CSS เพิ่มเฉพาะกรณี custom จริง ([ADR-0005](0005-use-tailwild-for-css-styling)) |
| Server state | TanStack Query 5 + tRPC 11 | ไม่เรียก internal API ด้วย fetch/axios จาก feature code |
| Form | react-hook-form + Zod 4 | validation ฝั่ง client และ server |
| UI icons | lucide-react | ติดตั้งอยู่ใน frontend; component sheet/UI kit ใหม่ต้องผ่าน dependency ledger ด้านล่าง |
| Authentication | Better Auth 1.7 | email/password, Argon2id, secure session cookie |
| Database client | Prisma 7 + PostgreSQL adapter | migration เป็นแหล่ง schema change |
| Logging | NestJS Logger / structured logs | ห้าม log password, credential หรือ API key |
| Email | ไม่มี | ระบบไม่ส่ง email; เอา SMTP, Mailpit และ `nodemailer` ออกตาม [ADR-0015](0015-remove-forgot-password-and-email.md) |

## Development และ deployment

| หมวด | เครื่องมือ |
|---|---|
| Package manager | pnpm 10.22.0; ห้ามสร้าง npm/yarn lockfile |
| Lint / format | ESLint, Prettier |
| Unit / integration | Vitest 5.0.3 (devDependency) ใน frontend, backend-api-partner, backend-api-gateway ตั้งแต่ 2026-10-16 (company-profile unit tests, โฟลเดอร์ `test/`); ยังไม่มี DOM test library และ integration test DB |
| UI / E2E | ยังไม่มี browser automation; เพิ่ม Playwright เมื่อเริ่มทำ E2E suite |
| Local dependencies | Docker Compose: PostgreSQL |
| Production | Docker Compose เป็น baseline สำหรับเริ่มระบบ; แยก environment และ secret ก่อน deploy |
| Production capacity | Host 4 GB RAM / 2 vCPU ([ADR-0024](0024-production-host-4gb-2vcpu.md), 2026-10-19); Compose service limits รวม 1.70 vCPU / 2944 MiB เพื่อกัน headroom ~1.1 GiB ให้ OS และ Docker ([capacity](../infra/capacity.md)) |

## Dependency proposals and implementation status

ใช้ร่วมกับ [UI delivery workflow](../workflow/ui-delivery.md) และ feature `dependencies.md`.
ตรวจ `package.json` และ `pnpm-lock.yaml` ก่อนเลือก library; ตาราง stack ด้านบนคือ baseline
ที่ติดตั้งอยู่ ไม่ใช่รายการเสนอใหม่. `ui-spec` และ `sa` เพิ่มรายการด้านล่างเมื่อมีดีไซน์/งานจริง
พร้อมเหตุผล ลิงก์เอกสารทางการ ความเข้ากันได้ และต้นทุน bundle/runtime บน host 4 GB / 2 vCPU.

| Package / workspace | Status | Purpose / feature / revision | Official evidence / alternatives | Bundle / host cost | ADR / review bundle | Owner approval evidence | Installed version |
|---|---|---|---|---|---|---|---|
| `next`, `eslint-config-next` in `frontend` | installed | Security patch 16.4.1 → 16.4.6 via `next upgrade --agent=security` (2026-11-17): the 7 moderate advisories fixed in 16.4.5 (release notes): GHSA-mfr8-8qww-v76h, GHSA-vc7v-qv4w-wrv8, GHSA-vvgp-ww4w-46vf, GHSA-rhh4-g77r-r9qj, GHSA-pc58-hwjq-p385, GHSA-7qx7-33qx-rqx2, GHSA-f3mh-rxg3-f5g2. The `/api/auth/[...path]` route handler forwards fetched responses (`return fetch(new Request(target, request))`), the self-hosted pattern in GHSA-pc58-hwjq-p385 (cross-client response injection), so 16.4.1 deployments should take this patch; the app does not use `use cache` / `unstable_cache` (GHSA-mfr8), Edge routes or middleware. 16.4.6 also gzips route-handler responses under the default `compress` (auth proxy only; negligible CPU). Same major, so no codemod. `next.config.ts` sets `experimental.agentUpgrade: "security"` | [16.4.5 release notes](https://github.com/vercel/next.js/releases/tag/v16.4.5), [16.4.6](https://github.com/vercel/next.js/releases/tag/v16.4.6), [npm](https://www.npmjs.com/package/next); alternative 16.4.5 (first fixed, 14 days old) | No bundle or host change expected (patch release) | none (patch of the installed framework, ADR-0004) | Owner 2026-11-17: "Run `next upgrade --agent=security` and follow its instructions" | 16.4.6 exact (released 2026-11-09, 8 days old at install, under the usual ≥ 14 days: a security release chosen by the upgrade tool); lockfile only re-keys next / @next/env / eslint-config-next / @next/eslint-plugin-next; `pnpm install --frozen-lockfile` passes |
| `body-parser` (transitive via `express@5.2.1`), root `pnpm-workspace.yaml` override `"body-parser@>=2.0.0 <2.4.0": 2.4.0` | installed | Security fix INV-20261110-001 (GHSA-27r3-jxmh-p828, compressed body + trailing bytes) for every Express JSON parser (auth, master) | GitHub advisory GHSA-27r3-jxmh-p828; alternative was an express/Nest bump (not needed, express 5.2.1 allows ^2.2.1) | none (patch release; adds `qs@6.17.1` used only by body-parser) | [INV-20261110-001](../task/investigation/INV-20261110-001-body-parser-compressed-request-crash.md) | owner 2026-11-13 "แก้ไข INV-20261110-001" | 2.4.0 |
| `nodemailer@^7.0.12`, `@types/nodemailer@^7.0.4` in `backend-api-auth` | removed | ระบบไม่ส่ง email แล้ว; feature `remove-forgot-password-email` SA revision 1 | n/a (removal) | ลด dependency และ SMTP egress; ไม่มี runtime เพิ่ม | [ADR-0015](0015-remove-forgot-password-and-email.md) | Owner instructed implementation of revision 1 on 2026-10-12 | Removed from manifest and lockfile 2026-10-12 |
| `libphonenumber-js` in `frontend` | installed | Per-country phone validation/formatting for PhoneField; feature `user-permission` UI revision 1, DEP-UP-01; needed only if Q-UP-09 requires per-country rules | [npm metadata](https://registry.npmjs.org/libphonenumber-js/latest) (MIT, no runtime deps, ESM, `sideEffects:false`), [README](https://gitlab.com/catamphetamine/libphonenumber-js); alternatives: Zod length/regex only, server-only validation | Client only, about 80 kB `min` metadata (estimate; lazy-load on route); no server/container cost | none; [user-permission dependencies](../apps/frontend/user-permission/dependencies.md); [company-profile DEP-CP-02](../apps/frontend/company-profile/dependencies.md) | Owner 2026-10-16 for `company-profile` revision 2: "Phone ให้ลง lib ที่นายแนะนำเลยเอาที่เขาใช้กันทั่วไป" | 1.13.14 exact (2026-10-16); used by company-profile; user-permission DEP-UP-01 may reuse it |
| `country-flag-icons` in `frontend` | installed | Flag icons in phone country selector; `user-permission` UI revision 1, DEP-UP-02; only if many countries are needed (Q-UP-09) | [npm metadata](https://registry.npmjs.org/country-flag-icons/latest) (MIT, no runtime deps, per-country React SVG exports); alternatives: inline SVG for an approved short list, no flag (flag emoji does not render on Windows) | Per imported country, small SVG (estimate a few hundred bytes to ~2 kB each); no runtime cost | none; [user-permission dependencies](../apps/frontend/user-permission/dependencies.md) | Owner 2026-10-17 "ทาง A" (PhoneField countries from libphonenumber-js + local flags; per-flag lazy chunks via generated `src/lib/flag-loaders.ts`) | 1.6.20 exact (2026-10-17) |
| `motion` in `frontend` | installed | Animated drag-and-drop reorder of the Stone Code parts (`Reorder` from `motion/react`); `stone-master` UI revision 1 follow-up | [motion.dev](https://motion.dev/docs/react-reorder) (MIT; deps `framer-motion`, `tslib`; peers React 18/19); reference component 21st.dev ddoemonn/reorder-list uses it; alternative considered: native FLIP with CSS transitions (no spring physics) | Client only, loaded on the Stone Code route (estimate 30–40 kB gzip); no server/container cost | none; [stone-master dependencies](../apps/frontend/stone-master/dependencies.md) | owner 2026-10-19: "frontend หน้า stone code อยากได้ drag and drop คล้ายๆแบบนี้ https://21st.dev/…/reorder-list อยากได้ animation คล้ายๆแบบนี้", then chose "ใช้ motion 14.0.0 (Recommended)" | 14.0.0 exact (released 2026-10-02, ≥ 14 days); lockfile gained motion, framer-motion, motion-dom, motion-utils 14.0.0; pnpm also re-keyed the better-auth/next snapshot (same versions); `pnpm install --frozen-lockfile` passes |
| `jose@6.2.12` in `backend-api-auth` | approved | EdDSA JWT verification and development-only mock token signing; `auth-license` SA revision 2, BE-LIC-001/005 | [Official jose API docs](https://github.com/panva/jose/tree/main/docs) and [v6.2.12 release](https://github.com/panva/jose/releases/tag/v6.2.12); exact direct version avoids custom JWT code | Existing auth process; no container. CPU/latency runtime measurements remain pending. | ADR-0013/0014, [auth-license bundle](../apps/backend/auth/license-integration/architecture.md) | Owner approved SA revision 2 on 2026-10-11 (`อนุมัติชุดนี้`) | Installed as exact direct dependency `6.2.12` |
| none new — new workspace `@gem-crm/backend-api-partner` reusing locked NestJS 12.1.2, Prisma 7.10.0 (+ `partialIndexes` preview), `@prisma/adapter-pg` 7.10.0, pg 8.23.1, zod 4.6.5, nestjs-pino 5.3.1 (pino 10.4.0), express 5.2.1 | installed (no new package) | `customer` SA rev 1 / UI rev 1, BE-CUS-001 | Rejected: `country-state-city`, `exceljs`, backend `libphonenumber-js`, `pg_trgm` | +1 container 0.35 vCPU / 512 MiB (measured idle RSS 80 MiB in the hardened image); +5 DB connections | [ADR-0018](0018-customer-master-partner-service.md), [bundle](../apps/backend/partner/customer/architecture.md) | Owner 2026-10-14T11:45+07:00 "อนุมัติ customer ทั้งชุด ใช้ค่าแนะนำ …" | 2026-10-14: lockfile gained importer `backend-api-partner` only (resolved versions above, all pre-existing); pnpm re-serialized one `eslint-plugin-import@2.32.0` snapshot peer key (same versions) |
| `@tiptap/react`, `@tiptap/pm`, `@tiptap/starter-kit`, `@tiptap/extensions` in `frontend` | removed | **Removed 2026-10-17** (`company-profile` SA revision 3, SA-CP-17: Bank Details became plain text, Terms removed). Was: rich-text editor for Company Bank Details and Terms; `company-profile` UI revision 1, DEP-CP-01 | [Next.js install guide](https://tiptap.dev/docs/editor/getting-started/install/nextjs) (client component, `immediatelyRender: false`), MIT; alternatives: Markdown textarea + toolbar (no package), Lexical | Client only, route-split; estimate ≈100–150 kB min+gzip incl. ProseMirror (measure at build); no server/container cost | none; [company-profile dependencies](../apps/frontend/company-profile/dependencies.md) | Owner 2026-10-16 "อนุมัติ company-profile revision 1" (Tiptap default, Q-CP-05) | 3.31.4 exact (2026-10-16) |
| `vitest@5.0.3` (devDependency, exact) in `frontend`, `@gem-crm/backend-api-partner`, `@gem-crm/backend-api-gateway` | installed | Unit tests in `test/` folders; `company-profile` (planned in the stack table: "เพิ่ม Vitest เมื่อเริ่มทำชุดทดสอบ") | [vitest.dev](https://vitest.dev/) MIT; released 2026-09-30 (newest ≥ 14 days); brings vite 8.3.4, rolldown, lightningcss as dev-only transitive packages | Dev/CI only; not in production images (devDependency; build stages unaffected). Runs with 2 workers | none | Owner 2026-10-16: "frontend backend ทำ unit test case ส่วนของ company-profile ให้ฉันด้วย" + selected "โค้ด test ในโฟลเดอร์ test/" (test runner as devDependency) | 5.0.3 exact |
| `pdfmake` in `frontend` | **installed 0.3.15** (exact, 2026-12-07, DEP-EP-01) | Client-side PDF for every Export / Print preview; `export-print` SA rev 1 / UI rev 1 | [npm](https://www.npmjs.com/package/pdfmake), [docs](https://pdfmake.github.io/docs/), MIT; advisories only < 0.3.6; alternatives jsPDF, server pdfkit worker | Lazy chunk ≈ 306 KB gzip; never import `build/vfs_fonts`; browser CPU/RAM only | [ADR-0066](0066-client-side-export-print-pdfmake-excel.md), [bundle](../apps/backend/shared/export-print/dependencies.md) | owner chat 2026-12-07 "อนุมัติ" (export-print UI 1 + SA 1, ADR-0066) | 0.3.15 |
| `write-excel-file` in `frontend` | **installed 4.1.1** (exact, 2026-12-07, DEP-EP-02) | Client-side XLSX for every Excel button | [npm](https://www.npmjs.com/package/write-excel-file), MIT; lockfile `fflate` 0.8.4 (≥ 0.8.3, GHSA-px8p-9vwx-vf98); alternatives ExcelJS, SheetJS | Lazy chunk ≈ 19 KB gzip + fflate | ADR-0066 | owner chat 2026-12-07 "อนุมัติ" (export-print UI 1 + SA 1, ADR-0066) | 4.1.1 |
| `read-excel-file` in `frontend` | approved-for-future, **not installed** (DEP-EP-03) | Future Excel imports; no consumer in rev 1 | [npm](https://www.npmjs.com/package/read-excel-file), MIT; re-check version at first use (9.3.20 reviewed) | none until used | ADR-0066 | owner chat 2026-12-07 "อนุมัติ" (export-print UI 1 + SA 1, ADR-0066) | — |
| IBM Plex Sans Thai WOFF assets in `frontend/public/fonts/ibm-plex-sans-thai/` | **added** (2026-12-07, DEP-EP-05) | Thai font embedded in PDFs (Regular / Medium / SemiBold + LICENSE.txt) | [@ibm/plex-sans-thai](https://www.npmjs.com/package/@ibm/plex-sans-thai) 1.1.0 `fonts/complete/woff`, OFL-1.1 (copied files, not a dependency) | ≈ 164 KB static, fetched on first PDF | ADR-0066 | owner chat 2026-12-07 "อนุมัติ" (export-print UI 1 + SA 1, ADR-0066) | 1.1.0 files |
| `next-intl` in `frontend` | **installed 4.17.4** (exact, 2026-12-18) | TH/EN UI language for the whole app, switched from the top-right flag menu. No locale routing: locale from the `NEXT_LOCALE` cookie (validated, default `en`), set by server action `setLocale` (httpOnly, SameSite=Lax, 1 year, Secure in production); messages statically imported from `frontend/messages/{en,th}.json`; `NextIntlClientProvider` in the root layout, `<html lang>` follows the locale. Config in `frontend/src/i18n/` | [next-intl docs (App Router without i18n routing)](https://next-intl.dev/docs/getting-started/app-router/without-i18n-routing), [npm](https://www.npmjs.com/package/next-intl), MIT; peers next ^16, react ^19; transitive message-extraction tooling (`@swc/core`, `@parcel/watcher`, `@formatjs/*`) used only at build/dev; `pnpm audit` showed no advisory in its chain; alternatives: `react-i18next`, hand-written context | Small client runtime (estimate ≈ 15 kB gzip incl. ICU formatter) + message JSON per locale; no server/container change | none (library added inside the frontend, ADR-0004) | owner chat 2026-12-18 "ก frontend ติดตั้ง Library i18n ของ nextjs สำหรับรองรับหลายภาษา เบื้องต้น เป็น ภาษาไทย กับ อังกฤษ" | 4.17.4 exact; dev containers share the root `node_modules` volume, so run a full `pnpm install --frozen-lockfile` at `/app` (never `--filter frontend`, which prunes the backend packages and stops auth/master) |

ข้อเสนอปัจจุบัน: `user-permission` UI revision 1 เสนอ `libphonenumber-js` และ `country-flag-icons`
แบบมีเงื่อนไข (status proposed, ยังไม่ติดตั้ง, รออนุมัติ UI และคำตอบ Q-UP-09); dialog/toast/table/checkbox/
multi-select ใช้ native element กับ stack ที่ติดตั้งแล้ว ไม่มี UI kit ใหม่. ตัวอย่าง Vendor sheet ไม่ใช่คำสั่งติดตั้ง.

- **proposed:** วิเคราะห์แล้ว แต่ยังไม่อนุมัติและยังไม่ติดตั้ง.
- **approved:** เจ้าของตรวจและอนุมัติ revision/package ที่ระบุแล้ว; บันทึกหลักฐานจริง.
- **installed:** frontend/backend ติดตั้งระหว่างทำงานที่อนุมัติแล้ว และตรวจ manifest/lockfile
  พร้อมบันทึกเวอร์ชันจริง; parent integration owner จัดการ shared files ทีละงาน.
- **rejected:** ข้อเสนอถูกปฏิเสธหรือแทนด้วยวิธีอื่น; เก็บเหตุผลและตัวเลือกที่เลือก.

Frontend ต้องอ่าน ledger และ `dependencies.md` ของ TODO ล่าสุดทุกครั้งที่เริ่มงาน.
Core stack, service, runtime/queue/cache ใหม่ หรือการเปลี่ยนสถาปัตยกรรมต้องมี ADR และการตรวจ
เอกสาร SA ก่อน code/migration/API wiring/dependency installation ที่เกี่ยวข้อง.
Approval ของ UI ไม่ครอบคลุมเอกสาร SA ที่สร้างภายหลัง และ approval ไม่ใช่หลักฐานการติดตั้ง.
การเปลี่ยน flow/API/schema/package choice ต้องอัปเดต revision และให้ตรวจส่วนที่เปลี่ยนใหม่.

## GMS platform migration dependency ledger (SA revision 1 approved 2026-10-20)

These entries are **proposed**, except existing installed libraries explicitly marked for
reuse. The current gateway/partner stack above remains the installed baseline. Source:
[SA review](../reviews/sa/2026-10-20-gms-platform-migration-rev1.md) and
[central TODO](../task/todo/gms-platform-migration.md). Owner approval evidence for this
SA revision: **none**. Exact new package/image versions and runtime measurements must be
recorded before installation; no proposal in this table is an installed dependency.

| Package or service | Status | Purpose and alternative | 4 GB / 2 vCPU cost and approval gate |
|---|---|---|---|
| tRPC 11 / TanStack Query in frontend and gateway | installed; proposed reuse in domain auth/master | Domain-hosted tRPC; [official adapters](https://trpc.io/docs/server/adapters); REST alternative for new inventory | No permanent gateway; migrate procedure parity under ADR-0025 |
| Better Auth 1.7.7 in auth/frontend | installed; approved reuse | Keep login/database session; separate access JWT and refresh contract under ADR-0026 | Existing auth process; version-locked integration prototype in progress |
| Better Auth JWT plugin bundled with installed version, or existing `jose` | existing `jose` selected for staged signer/JWKS; plugin not activated | Public-key access JWT/JWKS; [Better Auth plugin](https://better-auth.com/docs/plugins/jwt), [jose](https://github.com/panva/jose) | Existing auth signer/JWKS tests pass; login issuance, consumer verification, key rotation and capacity remain open |
| `jose@6.2.12` in auth; exact compatible verifier in master/inventory | auth installed; other workspaces proposed | Verify separate user JWT and existing signed-license token; Node crypto alternative | Bounded JWKS cache; parent serializes manifest/lockfile |
| Hono (`hono`) for `backend-api-inventory` | **installed 4.13.18** (exact pin, 2026-11-17, BE-LS-006; security release inside the 2-week window per INV-20261117-001: `bodyLimit` / `validator` fixes) | Typed HTTP routing, `hono/body-limit`, `streamSSE` (`hono/streaming`) for the first slice Load to Stock ([ADR-0052](0052-load-to-stock-in-backend-api-inventory.md), SA rev 1, [dependencies](../apps/backend/inventory/load-to-stock/dependencies.md)); no `serveStatic`, no validator middleware (Zod called in handlers) | 0.20 vCPU / 256 MiB / heap 160 MiB container, pool 5+1; `pnpm audit --prod` 2026-11-17: no Hono advisory |
| `@hono/node-server` in `backend-api-inventory` | **installed 2.1.7** (exact pin, 2026-11-17, BE-LS-006; 2.x instead of the proposed 1.x because the advisory database lists every 1.x ≥ 1.19.10 as affected by GHSA-rmxm-3fg6-px4f, patched in 2.1.3+; 2.1.7 also carries the raw-backslash path fix GHSA-jpvv-r467-5p4w; INV-20261117-001) | Node adapter (`serve`, graceful close); peer `hono ^4`; Node ≥ 20 | negligible; `serveStatic` not used |
| Redis and BullMQ worker | proposed later; versions not selected | Heavy queued work only; off-hours job alternative; [BullMQ docs](https://docs.bullmq.io/) | Redis 192 MiB + worker 512 MiB hard caps; measured fit and selected feature required |
| `@gms/storage` fs driver | approved for implementation; workspace package pending integration | Shared streaming interface; [GMS Appendix A](../gms-platform-spec.md) | [ADR-0030 / SA revision 3](0030-permanent-retention-for-user-uploaded-files.md) authorizes indefinite retention for all user-uploaded files/images; UI removal hides only; bytes and metadata remain permanently; no TTL or automated deletion; production disk budget and upload admission remain rollout prerequisites |
| AWS SDK v3 / `@aws-sdk/lib-storage` | proposed only for selected S3 profile | Multipart streaming; [AWS SDK guide](https://docs.aws.amazon.com/sdk-for-javascript/v3/developer-guide/) | No install for default fs profile; external residency/security review |
| Nginx upstream image | proposed, tag/digest not selected | Sole public ingress; [Nginx docs](https://nginx.org/en/docs/) | Target 32 MiB cap requires TLS/upload measurement; infra approval |
| PostgreSQL 18.6 Alpine current image | installed; target reuse/profile subject to infra | db-local default; managed PostgreSQL >=16 is alternate profile | Target 1024 MiB cap, total pool 30/40; data-volume migration and restore evidence |

The proposed online license check adds runtime `LICENSE_OFFLINE_GRACE_DAYS` (integer
0–7, default 2) to auth, with no new package. A transient outage can honor only a still-valid
signed eligible result until a fixed deadline; remote revocation may remain unknown for that
window. See the [license policy amendment](../spec/gms-license-offline-policy.md).

## Development security audit tooling

`sec-auditor` uses [Cloudflare security-audit-skill](https://github.com/cloudflare/security-audit-skill)
at commit `c1c8a8c1471069fb0e188eeaff69b8e8db6564a8`, installed project-locally under
`.codex/skills/sec-auditor/`. It adds no application package or runtime service. Original
Node JSON validators run in a bounded Linux container on Windows using the existing local
development image. Findings first enter `document/task/investigation/` for owner review;
implementation and any dependency change require a selected approved scope.
See [integration instructions](../skills/spec/sec-auditor-integration.md).

## Container infrastructure role

`infra` researches official, version-specific Docker/image/service configuration when an
ADR adds or changes containers. Its bundle is included in relevant SA approval; accepted
scoped work can then configure shared files through the parent integration owner. It checks
required inter-service traffic, secrets, permissions, writable volumes, isolation, backups
and the total 4 GB RAM / 2 vCPU budget. Reviews first stage findings in investigation.
It adds no application dependency or background watcher. See
[infra delivery](../workflow/infra-delivery.md) and [service index](../infra/service-index.md).

## CI and image delivery

`devops` acts as a senior DevOps engineer. GitHub Actions use Node from `.nvmrc`, pnpm from
packageManager and the frozen lockfile; CI runs existing lint/build/typecheck and quiet
Compose validation. A manual image workflow builds frontend/gateway/auth using pinned
upstream actions; GHCR publication is off by default and gated by named configuration.
No app package/test runner or production deployment is added. Build execution belongs on
GitHub runners rather than the 4 GB RAM / 2 vCPU production host.
See [GitHub configuration](../devops/github-configuration.md) and
[DevOps delivery](../workflow/devops-delivery.md).

## Cookie และ consent

ปัจจุบันใช้เฉพาะ cookie session ที่จำเป็นต่อการเข้าสู่ระบบตาม Better Auth ไม่มี analytics หรือ marketing tracking จึงยังไม่มี consent banner หรือ consent log หากจะเพิ่ม cookie/script ที่ไม่จำเป็น ต้องทบทวน [ADR-0009](0009-cookie-consent-approach.md) และ [Cookie & Consent Spec](../spec/0004-cookie-and-consent.md) กับ DPO/privacy owner ก่อนเปิดใช้

## เรื่องที่ต้องตัดสินใจก่อน production

- ตกลงกับทีม CRM ให้ส่ง `password` ผ่าน HTTPS และไม่ log รหัสผ่าน ([ADR-0015](0015-remove-forgot-password-and-email.md))
- ออกแบบเครื่องมือให้ admin reset รหัสผ่าน user ที่ลืมรหัส (ADR แยก; ตอนนี้ไม่มีทางกู้รหัสในระบบ)
- เปลี่ยน `AUTH_SECRET`, `CRM_API_KEY` และฐานข้อมูลเป็น secrets ที่จัดการภายนอก repository
- ให้ DPO ทบทวน consent banner และ privacy notice ก่อนเพิ่ม third-party cookies หรือ analytics
- ใช้ policy ล็อกบัญชีตาม [ADR-0012](0012-change-flow-login.md)
- ระบุ deployment topology, TLS termination, backup/restore และ monitoring สำหรับทุก service
- กำหนด trusted ingress/client-IP header สำหรับ rate limit; ห้ามรับ forwarded IP จาก client โดยตรง
