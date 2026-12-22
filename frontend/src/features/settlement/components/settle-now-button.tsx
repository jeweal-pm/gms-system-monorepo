"use client";

import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useDocText } from "@/i18n/doc-text";
import { prefillHref, singleParty, type PartyKey } from "../prefill";

export type SettleNowCopy = { label: string; party: string; documents: string; settledLabel: string };

/** Why the button is off, or null when it can open the document (owner 2026-12-07: one vendor / customer only). */
export function settleNowBlock<T>(rows: readonly T[], partyOf: (row: T) => string, settled: (row: T) => boolean, copy: SettleNowCopy, noRate: (row: T) => boolean = () => false): string | null {
  if (rows.length === 0) return null;
  if (singleParty(rows, partyOf) === null) return `Select ${copy.documents} of one ${copy.party} only.`;
  if (rows.some(settled)) return `${copy.settledLabel} ${copy.documents} can't be added. Clear them from the selection.`;
  // The Outstanding picker never lists a foreign document without an exchange rate (SA-PA-13 / receivable equivalent).
  if (rows.some(noRate)) return `Some selected ${copy.documents} have no exchange rate. Add the rate on the document first, or clear them from the selection.`;
  return null;
}

/**
 * "Pay now" (O/S Payable) / "Receive now" (O/S Receivable): opens the new Payable / Receivable with the selected documents
 * (settlement/prefill.ts). Disabled, with the reason as its tooltip, when the selection mixes parties or holds settled rows.
 */
export function SettleNowButton<T>({
  rows,
  partyKey,
  partyOf,
  idOf,
  settled,
  noRate,
  href,
  copy,
}: {
  rows: readonly T[];
  partyKey: PartyKey;
  partyOf: (row: T) => string;
  idOf: (row: T) => string;
  settled: (row: T) => boolean;
  /** A foreign document without a usable exchange rate (amount in company currency unknown). */
  noRate?: (row: T) => boolean;
  href: string;
  copy: SettleNowCopy;
}) {
  const router = useRouter();
  const tx = useDocText();
  if (rows.length === 0) return null;
  const block = settleNowBlock(rows, partyOf, settled, copy, noRate);
  const party = singleParty(rows, partyOf);
  return (
    <span className="inline-flex" title={block ? tx(block) : undefined}>
      <Button
        variant="primary"
        disabled={Boolean(block) || !party}
        className={block ? "pointer-events-none" : undefined}
        onClick={() => party && router.push(prefillHref(href, partyKey, party, rows.map(idOf)))}
      >
        {copy.label}
      </Button>
    </span>
  );
}
