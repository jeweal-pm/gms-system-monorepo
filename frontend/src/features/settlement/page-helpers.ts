/**
 * receivable FE-RC-002: small page helpers shared by the Payable and Receivable pages (form error maps, focus, daybook
 * row shape). No domain client here.
 */

type FieldMessage = { message?: string } | undefined;

/** Row index → its message (form errors of `lines.N.<amountField>` / `.remark`). */
export function rowErrorMap(errors: unknown, count: number, amountField: string): Map<number, string> {
  const rows = errors as readonly (Record<string, FieldMessage> | undefined)[] | undefined;
  const map = new Map<number, string>();
  for (let index = 0; index < count; index += 1) {
    const text = rows?.[index]?.[amountField]?.message ?? rows?.[index]?.remark?.message;
    if (text) map.set(index, text);
  }
  return map;
}

/** `payments.N.<field>` → message. */
export function paymentErrorMap(errors: unknown): Map<string, string> {
  const map = new Map<string, string>();
  if (!errors || typeof errors !== "object") return map;
  // An array, or an object with index keys (+ `root`) when the resolver nests a field-array error (P-2).
  for (const [index, row] of Object.entries(errors as Record<string, unknown>)) {
    if (!/^\d+$/.test(index) || !row || typeof row !== "object") continue;
    for (const [field, error] of Object.entries(row as Record<string, FieldMessage>)) if (error?.message) map.set(`payments.${index}.${field}`, error.message);
  }
  return map;
}

/** Focus the first invalid control by its `name` (inputs are controlled, so rhf's `setFocus` can't reach them). */
export function focusField(name: string | undefined) {
  if (!name || typeof document === "undefined") return;
  const target = document.querySelector<HTMLElement>(`[name="${CSS.escape(name)}"]`) ?? (name === "payments" ? document.querySelector<HTMLElement>("[data-first-method]") : null);
  target?.focus();
}

type ReviewedItem = { reviewAction: "REVISE" | "REJECT" | null; reviewNote: string | null; updatedAt: string };

/** List rows carry `reviewAction` / `reviewNote`; the shared daybook reads `review`. */
export function withDaybookReview<Q extends { data?: { pages: readonly { items: readonly ReviewedItem[] }[] } }>(list: Q) {
  type Item = NonNullable<Q["data"]>["pages"][number]["items"][number];
  const data = list.data
    ? {
        pages: list.data.pages.map((page) => ({
          items: (page.items as readonly Item[]).map((item) => ({ ...item, review: item.reviewAction ? { action: item.reviewAction, note: item.reviewNote ?? "", at: item.updatedAt, byName: null } : null })),
        })),
      }
    : undefined;
  return { ...list, data };
}

/**
 * INV-20261204-001 P-7: the Outstanding Payable / Receivable button (dark) looks disabled until a party is chosen. The
 * disabled button lets the pointer through so the wrapper's tooltip ("Choose a vendor first.") shows on hover.
 */
export const PICKER_BUTTON_DISABLED = "disabled:pointer-events-none disabled:bg-[#F8F8F8] disabled:text-[#A2A39E] disabled:hover:bg-[#F8F8F8]";

/** P-7: the picker tooltip: the party hint until one is chosen. */
export const pickerTitle = (partyChosen: boolean, enabledHint: string, chooseFirst: string) => (partyChosen ? enabledHint : chooseFirst);
