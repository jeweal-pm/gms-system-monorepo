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
  const rows = errors as readonly (Record<string, FieldMessage> | undefined)[] | undefined;
  const map = new Map<string, string>();
  if (!Array.isArray(rows)) return map;
  rows.forEach((row: Record<string, FieldMessage> | undefined, index: number) => {
    for (const [field, error] of Object.entries(row ?? {})) if (error?.message) map.set(`payments.${index}.${field}`, error.message);
  });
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
