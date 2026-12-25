"use client";

import { Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useFieldArray, useWatch, type Control, type FieldErrors } from "react-hook-form";
import { cx } from "@/components/ui/button";
import { useDocText } from "@/i18n/doc-text";
import { BANK_ACCOUNTS_MAX } from "../bank-accounts";
import { emptyBankAccount, type CompanyProfileFormValues } from "../schema";
import { BankAccountCard, bankAccountDomId } from "./bank-account-card";
import { ProfileSection } from "./profile-section";

export const BANK_ACCOUNTS_SECTION_ID = "company-bank-accounts";
export const ADD_BANK_ACCOUNT_ID = "cp-bankAccounts-add";
export const BANK_ACCOUNTS_DESCRIPTION = "Bank accounts listed here appear in the Select Bank dropdown on other pages.";

/**
 * CBA-01 (company-bank-accounts UI revision 1, D-01…D-05; revision 2: the Bank is typed text, no list): the "Select Bank" section after Company Currency. Title + count
 * badge, Show all | Hide all, description, numbered collapsible cards, dashed Add (Edit/Setup, hidden at 20), empty
 * state. Part of the page form (`bankAccounts` field array): saved with Save, restored by Cancel. Expand state and the
 * new-card highlight are component state only, so they never make the form dirty. A card with an error opens.
 */
export function BankAccountsSection({
  control,
  errors,
  readOnly,
}: Readonly<{
  control: Control<CompanyProfileFormValues>;
  errors: FieldErrors<CompanyProfileFormValues>["bankAccounts"];
  readOnly: boolean;
}>) {
  const tx = useDocText();
  const { fields, append, remove } = useFieldArray({ control, name: "bankAccounts", keyName: "key" });
  const values = useWatch({ control, name: "bankAccounts" }) ?? [];
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const [highlight, setHighlight] = useState<string | null>(null);
  const [pendingAdd, setPendingAdd] = useState<number | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const focusTarget = useRef<string | null>(null);

  // A card with an error stays open after the error is fixed (derived from props during render, no effect).
  const errorKeys = fields.filter((_, index) => errors?.[index]).map((field) => field.key).join(" ");
  const [seenErrorKeys, setSeenErrorKeys] = useState("");
  if (errorKeys !== seenErrorKeys) {
    setSeenErrorKeys(errorKeys);
    if (errorKeys) setExpanded((current) => new Set([...current, ...errorKeys.split(" ")]));
  }
  // The card just added: open and highlighted.
  if (pendingAdd !== null && fields[pendingAdd]) {
    const key = fields[pendingAdd].key;
    setPendingAdd(null);
    setExpanded((current) => new Set([...current, key]));
    setHighlight(key);
  }

  // Focus moves after the list renders (Add → the new Bank field; Remove → next / previous toggle / Add).
  useEffect(() => {
    const id = focusTarget.current;
    const element = id ? document.getElementById(id) : null;
    if (element && !element.closest("[hidden]")) {
      focusTarget.current = null;
      element.focus();
    }
  });

  const count = fields.length;
  const canAdd = !readOnly && count < BANK_ACCOUNTS_MAX;
  const listError = errors?.message ?? errors?.root?.message;

  function add() {
    const index = fields.length;
    append(emptyBankAccount(), { shouldFocus: false });
    setPendingAdd(index);
    setAnnouncement("");
    focusTarget.current = bankAccountDomId(index, "bank");
  }

  function removeAt(index: number) {
    remove(index);
    setHighlight(null);
    setAnnouncement(`Bank account #${index + 1} removed`);
    const rest = count - 1;
    focusTarget.current = index < rest ? bankAccountDomId(index, "toggle") : index > 0 ? bankAccountDomId(index - 1, "toggle") : ADD_BANK_ACCOUNT_ID;
  }

  function toggle(key: string) {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  const linkClass = "inline-flex min-h-10 items-center rounded-gms-sm px-2 text-sm font-medium text-gms-primary hover:bg-gms-primary-subtle focus-visible:outline-2 focus-visible:outline-gms-primary";

  return (
    <ProfileSection
      id={BANK_ACCOUNTS_SECTION_ID}
      title="Select Bank"
      titleAdornment={
        <span aria-label={tx(`${count} bank accounts`)} className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-gms-count-badge px-2 text-xs font-semibold text-gms-count-badge-text">
          {count}
        </span>
      }
      actions={
        <div className={cx("flex items-center", count === 0 && "invisible")} aria-hidden={count === 0 || undefined}>
          <button type="button" className={linkClass} onClick={() => setExpanded(new Set(fields.map((field) => field.key)))} tabIndex={count === 0 ? -1 : undefined}>
            {tx("Show all")}
          </button>
          <span aria-hidden className="text-gms-text-placeholder">
            |
          </span>
          <button type="button" className={linkClass} onClick={() => setExpanded(new Set())} tabIndex={count === 0 ? -1 : undefined}>
            {tx("Hide all")}
          </button>
        </div>
      }
    >
      <p className="mt-2 mb-6 text-sm text-gms-text-secondary">{tx(BANK_ACCOUNTS_DESCRIPTION)}</p>
      {count === 0 ? (
        <div className="rounded-[14px] border border-gms-border px-6 py-8 text-center text-sm text-gms-text-secondary">{tx("No bank accounts yet.")}</div>
      ) : (
        <div className="flex flex-col gap-4">
          {fields.map((field, index) => (
            <BankAccountCard
              key={field.key}
              index={index}
              value={values[index] ?? emptyBankAccount()}
              control={control}
              errors={errors?.[index]}
              open={expanded.has(field.key) || Boolean(errors?.[index])}
              highlighted={highlight === field.key}
              readOnly={readOnly}
              onToggle={() => toggle(field.key)}
              onRemove={() => removeAt(index)}
            />
          ))}
        </div>
      )}
      {listError && (
        <p role="alert" className="mt-2 text-gms-label italic text-gms-danger">
          {tx(listError)}
        </p>
      )}
      {canAdd && (
        <button
          type="button"
          id={ADD_BANK_ACCOUNT_ID}
          onClick={add}
          className="mt-4 flex min-h-14 w-full items-center justify-center gap-2 rounded-[14px] border-[1.5px] border-dashed border-gms-text-placeholder bg-gms-surface text-[length:calc(15px+var(--gms-text-step))] font-medium text-gms-primary hover:border-gms-primary hover:bg-gms-primary-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gms-primary"
        >
          <Plus size={20} aria-hidden />
          {tx(count === 0 ? "Add bank account" : "Add another bank account")}
        </button>
      )}
      <p aria-live="polite" className="sr-only">
        {tx(announcement)}
      </p>
    </ProfileSection>
  );
}
