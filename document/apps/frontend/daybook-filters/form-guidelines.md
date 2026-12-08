# Form guidelines: daybook-filters (UI revision 1)

Status: **pending-review**.

Not a data-entry form: the Daybook has three filter dropdowns, status toggle chips and selection checkboxes, none of which are submitted or validated. They are outside the document's `react-hook-form` and must not mark the document dirty, and must stay enabled when the document `fieldset` is disabled (read-only documents) — today the overlay `fieldset` disables only the Summary panel when read-only; keep the Daybook outside any disabled `fieldset`. Changes apply immediately (no Apply button).
