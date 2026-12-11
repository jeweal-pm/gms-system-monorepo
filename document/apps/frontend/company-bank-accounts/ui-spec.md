# UI specification: company-bank-accounts ("Select Bank")

- Feature ID / revision: `company-bank-accounts` / **UI revision 1** (2026-12-08)
- Status: **approved** 2026-12-08 (UI rev 1; evidence in the [central TODO](../../../task/todo/company-bank-accounts.md)): owner chat 2026-12-08 "อนุมัติ" (UI rev 1 + SA rev 1 + ADR-0067; all defaults Q-CBA-01…17 and Q-CBA-SA-01…07 accepted; owner decision: existing Bank Details field kept)
- Owner request (verbatim, 2026-12-08): "อยากให้เพิ่ม Select Bank ใน company profile เพิ่มหลัง หัวข้อ Company Currency ให้เพิ่ม Select Bank แต่เอา Set as default account ออก และนำพวก list bank ในนี้ไป list Bank ใน Receivable, Payable". Meaning: add a "Select Bank" section to Company Profile right after "Company Currency"; use the owner prototype "Option B (inline cards)" **without** "Set as default account"; the accounts listed there become the choices of the **Bank** field in Payable and Receivable. This is a requirement, **not approval**.
- Owner decision (2026-12-08, relayed by the coordinator; a scope decision, not approval of this revision): Company Bank Details textarea + "Need to show on invoice" unchanged; PDF Payment details keep `printContext.bankDetails`; the new list feeds only the Payable / Receivable Bank dropdown (D-06).
- Related records (extended, not duplicated): [company-profile UI rev 3](../company-profile/ui-spec.md) (page, `ProfileSection`, modes), [payable UI rev 2](../payable/ui-spec.md) Q-PA-01 and [receivable UI rev 1](../receivable/ui-spec.md) Q-RC-01 ("Company Profile bank accounts deferred", free-text Bank), [ADR-0061 D9](../../../adr/0061-payable-document.md) and [ADR-0062 D11](../../../adr/0062-receivable-document.md) (future nullable `bank_account_id` with `bank_name` kept as snapshot), [export-print](../export-print/ui-spec.md) / [ADR-0066](../../../adr/0066-client-side-export-print-pdfmake-excel.md) (PDF "Payment details" uses `bankDetails`).
- Backend: **requires-sa**. The SA bundle for the same feature ID is being written in parallel (**pending**, not yet linked as reviewed); this spec states only what the UI needs.
- Review bundle: this file, [open-questions](open-questions.md) (Q-CBA-01…17), [design-system](design-system.md), [conventions](conventions.md), [form-guidelines](form-guidelines.md), [data-fetching](data-fetching.md), [error-handling](error-handling.md), [dependencies](dependencies.md), [testing](testing.md), [flow](../../../diagram/company-bank-accounts-flow.md), [source/](source/)

## Source and evidence

| # | File | Size | Shows |
|---|---|---|---|
| P | [select-bank-B-inline.html](source/select-bank-B-inline.html) | 13,144 bytes | Owner prototype "Option B (inline cards)": exact CSS and behaviour of the prototype (header, count badge, Show all / Hide all, numbered collapsible cards, Default + On invoice pills, checkboxes, Bank select of 7 Thai banks, Account details textarea, dashed Add button, empty state, error "Choose a bank"). Loads Google Fonts (IBM Plex Sans): reference only, not used by the app |
| 365 | [365-select-bank-in-profile.png](source/365-select-bank-in-profile.png) | 2010×1160 | The section in page context: below "Company Bank Details" (textarea + "Need to show on invoice"), above "Terms and Conditions" |
| 366 | [366-card-expanded.png](source/366-card-expanded.png) | 1132×722 | Card #1 expanded (Set as default account + Show on invoice checked, Bank = Bangkok Bank, three-line Account details), card #2 collapsed |
| 367 | [367-cards-collapsed.png](source/367-cards-collapsed.png) | 1132×434 | Both cards collapsed: chevron, bank name, summary, "Show", pills, trash |
| 368 | [368-payable-bank-field.png](source/368-payable-bank-field.png) | 2308×876 | Current Payable PY-3 (Draft, locked panel): "Bank / Mobile Transfer" block with **Bank \*** free text "e.g. KBank", Date & Time, Attach Slip |

All images inspected with the image viewer on 2026-12-08. Provenance: **P** = prototype CSS/JS (exact for the prototype, mapped to app tokens); **E** = estimated from pixels; **C** = existing code/contract; **O** = owner requirement; **A** = assumption/proposal (see [open-questions](open-questions.md)). Screenshots 365–367 are prototype renders (365 still shows "Terms and Conditions", which company-profile rev 3 removed), so app tokens and the existing 860 px field column win over prototype pixels.

Code inspected (C, 2026-12-08): `frontend/src/features/company-profile/{company-profile-page.tsx,schema.ts,api.ts,hooks.ts,components/profile-section.tsx,components/plain-text-field.tsx}`; `frontend/src/features/settlement/{form.ts,components/payment-methods-panel.tsx}` (shared by Payable via `payable/components/payment-methods-panel.tsx` and Receivable); `frontend/src/features/export-print/targets/documents.ts` (`paymentDisabledReason`), `data/reads.ts`; `backend-api-master/prisma/schema.prisma` (`CompanyProfile` in schema `partner`, `payable_payment.bank_name VarChar(100)`), `backend-api-inventory/prisma/schema.prisma` (`receivable_payment.bank_name VarChar(100)`). **No bank master exists** in any schema or frontend module.

## Decisions in this revision

| ID | Decision | Basis |
|---|---|---|
| D-01 | New section **"Select Bank"** in Company Profile, placed **directly after "Company Currency"** and before "Company Bank Details". Screenshot 365 places it after Company Bank Details; the owner's written instruction wins (DV-01, Q-CBA-01). | O; 365 |
| D-02 | **"Set as default account" and the "Default" pill are removed.** There is no default account anywhere. | O |
| D-03 | The section follows prototype Option B: title + count badge, "Show all \| Hide all", description, numbered collapsible cards, dashed "+ Add another bank account", empty state. | P, 365–367 |
| D-04 | Each account = **Bank** (required, chosen from a fixed bank list), **Account details** (optional multi-line text), **Show on invoice** (checkbox). | P; Q-CBA-03/04 |
| D-05 | Accounts are part of the Company Profile form: edited in Edit/Setup mode, saved by the page **Save** with the other fields, restored by **Cancel**; read-only in View mode. Requires `company-profile:EDIT` to change. | C (D-03 of company-profile) |
| D-06 | **Owner decision 2026-12-08 (relayed by the coordinator):** the existing **Company Bank Details** textarea and its "Need to show on invoice" checkbox stay exactly as they are; their behaviour and the PDF "Payment details" source (`printContext.bankDetails`, ADR-0066) are **unchanged**. The Select Bank list is added alongside them and feeds **only** the Bank dropdown in Payable and Receivable. No export-print change in this revision. | O |
| D-07 | Payable and Receivable **Bank** becomes a **dropdown of the company bank accounts** (label `{Bank} · {summary}`), stored as the account reference plus a text snapshot. Saved documents keep showing their stored text. | O; ADR-0061 D9 / ADR-0062 D11 |
| D-08 | Data, bank list source, validation limits, permissions for Payable/Receivable reads, and the payment payload change are **requires-sa**. Independent UI can be built against typed fixtures after UI approval. | C |

## Company Profile — "Select Bank" section

### Placement and frame

| Region | Value | Prov. |
|---|---|---|
| Section | A `ProfileSection` (`id="company-bank-accounts"`) between `company-currency` and `company-bank`; 1 px `gms-border` divider above, 24 px padding above/below, like the other sections | C; O |
| Width | Content within the existing **860 px** form column (header row, cards, Add button). 365 shows the cards wider than the textarea; kept at 860 for alignment (DV-02, Q-CBA-16) | C; E |
| Header row | `h2` "Select Bank" (section title style 14/20/500 `#1C252E`, as `sectionTitle`) + count badge, then right-aligned **Show all** `\|` **Hide all**. Needs a `ProfileSection` `titleAdornment` / `actions` slot (or a sibling header in the section) | C; P |
| Count badge | Pill 24 px high, min-width 24, `gms-count-badge` bg / `gms-count-badge-text`, 12–13/600, number of cards; `aria-label="{n} bank accounts"` | P (30 px `#EEF0F2`), mapped to existing count-badge token |
| Show all / Hide all | Link buttons `gms-primary` 14/500, min 40 px hit height, 8 px padding, hover `gms-primary-subtle`; separator `\|` `gms-text-placeholder` `aria-hidden`. Hidden (visibility) when there are no cards | P |
| Description | "Bank accounts listed here appear in the Select Bank dropdown on other pages." 13–14 px `gms-text-secondary`, 8 px under the header, 24 px above the cards | P, 365 |

### Card list

| Part | Value | Prov. |
|---|---|---|
| Stack | Vertical, 16 px gap (prototype 20) | P |
| Row grid | `[number column 64 px][card]`; number "#1", "#2"… 20/600 `gms-text`, top padding aligned with the card title (prototype 88 px / 24 px — reduced to fit 860) | P; A |
| Card | `gms-surface-sunken` (#F3F3F3) bg, radius 16 (`rounded-gms-lg` or 16 px), 1 px transparent border; **new card** border `gms-primary` until the next add/remove/save | P (`#F2F4F4`, `.hl`) |
| Card header | min-height 64 px, padding 8 px 12 px 8 px 8 px, items centred, 8 px gap | P (76 px), 367 (≈66 px) |
| Toggle button | Fills the header left part: chevron 18 px (right = collapsed, down = expanded, 150 ms rotate, none under `prefers-reduced-motion`) · **bank name** 15–16/500 `gms-text` no-wrap · **summary** 13–14 `gms-text-secondary` single line with ellipsis, flexible · "Show"/"Hide" 14/500 `gms-primary`. Hover bg `#E9EBEB` (A: `gms-nav-active` darker step), radius 10 | P, 366/367 |
| Placeholder title | Bank not chosen yet: "New bank account" in `gms-text-subtle` 400 | P |
| Summary | See "Summary rule" below; "No account details yet" when empty | P |
| "On invoice" pill | Shown when Show on invoice is ticked (the flag is **stored only** in this revision; it does not affect any PDF, D-06, Q-CBA-02): 12/600, 2×8 px padding, radius full, `#E6F2F1`-like teal-soft bg (`gms-count-badge`) + `gms-primary-strong` text | P |
| ~~Default pill~~ | **Removed** (D-02) | O |
| Trash | Icon button 40×40, radius 10, `Trash2` (lucide) 20 px `gms-text-muted`; hover bg `gms-danger-subtle`, icon `gms-danger`; `aria-label="Remove bank account #{n}"`. Edit/Setup only | P |
| Body (expanded) | padding 0 24px 24px 48px (aligns with the bank name, prototype 0 40 32 52) | P |
| Show on invoice | `LabeledCheckbox` "Show on invoice" (only checkbox; "Set as default account" removed) | P; O |
| Bank \* | Existing `SelectField` (outlined notched label "Bank", required, placeholder "Select bank"), max-width 420 px (half of 860, prototype 520), 12–14 px above | C; P |
| Account details | Existing textarea style of `PlainTextField` with a visible label "Account details" (outlined label or label above as the prototype), placeholder "Account name, account no., branch, SWIFT code...", min-height 116 px, vertical resize, character counter "n / 1,000" right-aligned under it (A, like Address) | C; P; Q-CBA-04 |
| Add button | Full width, min-height 56 px, 1.5 px dashed `#B9C0C6` (A: `gms-text-placeholder`) border, radius 14, white bg, centred `Plus` 20 px + "Add another bank account" 15/500 `gms-primary`; hover bg `gms-primary-subtle` + `gms-primary` border. Label is "Add bank account" when the list is empty (A). Edit/Setup only; hidden at the maximum (Q-CBA-05) | P |
| Empty state | Bordered box 1 px `gms-border`, radius 14, padding 32 px 24 px, centred "No bank accounts yet." 14 `gms-text-secondary`; tools hidden; badge 0. View mode adds nothing else; Edit/Setup shows the Add button under it | P |

### Summary rule (shared helper, used by the card header and Payable/Receivable labels)

`lines = details.split(/\r?\n/).map(trim).filter(nonEmpty)`; if `lines.length > 1` → `lines.slice(1).join(" · ")` (the first line is normally the account name, e.g. the company name); else `lines[0]`; else `"No account details yet"` (card) / no summary (dropdown label). Exactly the prototype `summary()` (P). Example: "Bangkok Bank" + "Acc. no. 141-3-08765-4 · Silom Branch · SWIFT: BKKBTHBK".

### Behaviour

| Event | Result | Prov. |
|---|---|---|
| Page load (any mode) | Cards **collapsed**; expand state is local UI state, not saved, not dirty | P; A (Q-CBA-13) |
| Toggle (click, Enter, Space) | Expands/collapses that card; focus stays on the toggle; `aria-expanded` updates | P |
| Show all / Hide all | Expands / collapses every card; focus stays on the link | P |
| Add (Edit/Setup) | Appends a card `{bank: "", details: "", showOnInvoice: false}`, expanded, highlighted; focus moves to its Bank select; form becomes dirty | P |
| Remove (trash) | Removes the card immediately (pending until Save; Cancel restores). No confirm dialog. Focus → next card's toggle, else previous card's toggle, else the Add button; polite live region "Bank account #{n} removed". Numbers re-sequence | P; A (Q-CBA-07) |
| Bank change | Title shows the bank name; the error clears | P |
| Details typing | Summary updates live; counter updates | P |
| Show on invoice | Pill appears/disappears | P |
| Save with errors | Cards with an error **expand**; focus goes to the first invalid control in page order (after Company Currency, before Company Bank Details) | P (`err` forces open); C (`COMPANY_PROFILE_FIELD_ORDER`) |
| View mode | Cards toggle and Show all / Hide all still work (reading); controls disabled with the read-only look; no trash, no Add | C (D-03) |
| Order | Order of the list = numbering = dropdown order on other pages; no drag-reorder in this revision (Q-CBA-08) | A |

### Responsive

| Width | Layout |
|---|---|
| ≥ 1024 | As above, inside the second page column |
| 768–1023 | Same; summary may truncate earlier |
| < 768 | Number column 32 px (16/600); header wraps: toggle row (chevron, name, Show/Hide) and a second line with summary + pill; trash stays top-right; Bank select full width; header tools wrap under the title. No horizontal scroll |

## Payable and Receivable — Bank field

Shared component: `frontend/src/features/settlement/components/payment-methods-panel.tsx` (Bank / Mobile Transfer block), used by Payable (wrapper) and Receivable (C). Today: `<input name="payments.N.bankName" maxLength=100 placeholder="e.g. KBank">`, required, validation "Enter the bank." / "Keep the bank to 100 characters or fewer." (`settlement/form.ts`).

| Part | Revision 1 | Prov. |
|---|---|---|
| Control | Native `<select>` styled with the panel's `inputClass` (same 40 px box as today), label **"Bank \*"** unchanged, placeholder option "Select bank account" | O; C; A |
| Options | Company bank accounts in Company Profile order; option text `{Bank}` + (summary ? ` · {summary}` : ""). Source: the Payable / Receivable `options` read (requires-sa, Q-CBA-14) | O; A |
| Selected detail | Under the select, 12 px `gms-text-secondary`, wrapping: the full option text (the trigger may ellipsize in the ≈325 px panel) | A |
| Preselect | A **new** Bank method preselects the account when **exactly one** exists; otherwise nothing is preselected (no default account, D-02) | A (Q-CBA-09) |
| Empty list | Select disabled with "No bank accounts"; hint under it: "Add bank accounts in Company Profile." with the link **Company Profile** (`/setup/company-profile`, opens a new tab so the draft is kept; options refetch on window focus). Users without `company-profile:VIEW` see the hint text without the link | A (Q-CBA-11) |
| Validation | No account chosen on a Bank method with amount > 0 → "Choose a bank account." (replaces "Enter the bank."); the length message is removed | A |
| Edit of an existing draft whose bank is free text or a removed account | The stored text is shown under the select as "Previously entered: {text}"; the select starts empty and **must** be chosen before Save ("Choose a bank account.") | A (Q-CBA-10) |
| Read-only / approved / deleted documents, Approve Center preview, document PDF | **Unchanged**: show the stored snapshot text "{bank} · yyyy-mm-dd HH:mm" | C |
| Locked panel (Grand Total 0) | The disabled Bank block shows the disabled select | C |
| Stored value | `bankAccountId` (new) + the server-written text snapshot in `bankName` (Q-CBA-17); exact contract by SA | ADR-0061 D9 / ADR-0062 D11 |

## PDF "Payment details" and Company Profile print (export-print)

**Unchanged** (D-06, owner decision 2026-12-08). Document PDFs keep printing "Payment details" from `printContext.bankDetails` gated by "Need to show on invoice" (ADR-0066, `paymentDisabledReason`). Accounts of the Select Bank list, including their "Show on invoice" flag, are not printed anywhere in this revision; the Company Profile record print / Excel (FE-EP-011) is not changed. Any later use of the per-account flag is a new revision (Q-CBA-02).

## Revision 2 (owner 2026-12-10)

Owner chat, direct instruction (FE-CBA-008, BE-CBA-010). The layout follows the design images 374–376; the colours come from design-system `gms-*` tokens, not the design.

- **Bank** is a plain text input (`bankName`, required, trimmed, 1–100), not a list. The label "Bank *" sits above the field, which is at most 445 px wide. Placeholder "e.g. Kasikornbank". `companyProfile.options.banks` is no longer read. Errors: "Enter the bank name" and "Bank must be 100 characters or fewer". Account details are optional, with no Other-bank rule. A duplicate is the same bank (case-insensitive) with the same details.
- **Expanded card body**: 24 px gap between the Show on invoice row, the Bank field and Account details (full width). The Account details label uses `text-gms-label` / `text-gms-text`.
- **Header**: the typed bank name (trimmed, truncated) plus the details summary, as before.
- **Payable / Receivable Bank select**: options `{id, bankName, accountDetails}`, labelled `{bankName} · {summary}`. A `bankCode` from an older server is ignored.
- **Terms and Conditions** replaces "Company Bank Details". It keeps the same fields (`bankDetails`, `showBankDetailsOnInvoice`) and adds the description "Printed at the bottom of your documents.". The placeholder is "Enter the terms and conditions for your documents..." and the checkbox reads "Show on documents". The Company Profile record print section is titled "Terms and Conditions".
- **Export/Print**: the "Payment details" block and INCLUDE option become **"Terms & conditions"**, described as "Terms and conditions from Company Profile". They use the same text and the same gate. The disabled reason is "No terms and conditions to show in Company Profile". The INCLUDE key stays `payment` so saved settings keep applying. The "Note and terms" option behaves as before; its description now reads "Note of this {document}" so it does not repeat the terms. This supersedes D-06 for that block (above).

## Deviations from the design

| ID | Design shows | Implement instead | Why |
|---|---|---|---|
| DV-01 | Section after "Company Bank Details" (365) | After "Company Currency" | Owner's written instruction (Q-CBA-01) |
| DV-02 | Cards wider than the textarea; 88 px number column; prototype colours/fonts | 860 px field column; 64 px number column; app tokens and font | Consistency with company-profile rev 3 (Q-CBA-16) |
| DV-03 | "Set as default account" checkbox and "Default" pill | Removed | Owner (D-02) |
| DV-04 | "Terms and Conditions" section below (365) | Not present | Removed by company-profile rev 3; out of scope (Q-CBA-15) |
| DV-05 | Bank select: native prototype `<select>` | Existing `SelectField` | Reuse (C) |

## Component inventory

| ID | Component | Implementation | Notes |
|---|---|---|---|
| CBA-01 | `BankAccountsSection` | new `frontend/src/features/company-profile/components/bank-accounts-section.tsx` | `useFieldArray` of `bankAccounts`; header, tools, description, list, add, empty state; props `control`, `errors`, `readOnly`, `bankOptions`, `optionsStatus` |
| CBA-02 | `BankAccountCard` | same folder (`bank-account-card.tsx`) | number, toggle, pill, trash, body |
| CBA-03 | `bankAccountSummary`, `bankAccountLabel` | new `frontend/src/features/company-profile/bank-accounts.ts` (pure); imported by settlement | single source of the summary rule |
| CBA-04 | `ProfileSection` | extend with optional `actions?: ReactNode` (right side of the title row) and `titleAdornment?` (badge) | existing sections unchanged |
| CBA-05 | `BankAccountSelect` | new `frontend/src/features/settlement/components/bank-account-select.tsx` | used by the shared payment-methods panel; empty / legacy / error states |
| CBA-06 | Reused | `SelectField`, `LabeledCheckbox`, `PlainTextField` styles (`fieldFocusClass`, `readOnlyControlClass`), `Button`, lucide `ChevronRight`, `Plus`, `Trash2` | no new package |

## Dependencies and traceability

- Packages: none ([dependencies](dependencies.md)).
- TODO: FE-CBA-001…007 in [`document/task/todo/company-bank-accounts.md`](../../../task/todo/company-bank-accounts.md); tests TC-CBA / UT-CBA / IT-CBA in [testing](testing.md).
- Supersedes, once approved: Payable Q-PA-01 and Receivable Q-RC-01 "bank accounts deferred / free text" for **new** entries only; their other decisions are unchanged.
