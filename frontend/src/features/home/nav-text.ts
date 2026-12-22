import { useTranslations } from "next-intl";
import { useMemo } from "react";
import type { Messages } from "@/i18n/messages";

export type NavTextKey = keyof Messages["nav"];

/**
 * i18n FE-I18N-002: the navigation keeps its English labels as data (permissions, tab titles, breadcrumbs and tests use
 * them); the shell translates them only when it renders. Each English menu, group, breadcrumb or tab name maps to its
 * `nav.*` message. A label that is not listed (a page-specific breadcrumb) is shown as it is.
 */
export const NAV_TEXT_KEYS: Readonly<Record<string, NavTextKey>> = {
  Home: "home",
  Dashboard: "dashboard",
  Setup: "setup",
  Approve: "approve",
  "Main Menu": "mainMenu",
  "Pre-Sale": "preSale",
  Quotation: "quotation",
  Reserve: "reserve",
  Memo: "memo",
  "Memo Receive": "memoReceive",
  "Memo Return": "memoReturn",
  "Memo Out": "memoOut",
  "Memo Out Return": "memoOutReturn",
  "Memo Outstanding": "memoOutstanding",
  Vendor: "vendor",
  Customer: "customer",
  "Purchase Order": "purchaseOrder",
  "Purchase Order (PO)": "purchaseOrderPo",
  Purchase: "purchase",
  "Purchase Outstanding": "purchaseOutstanding",
  Inventory: "inventory",
  "Load to Stock": "loadToStock",
  "Merge/Split": "mergeSplit",
  "Stock Transfer Location": "stockTransferLocation",
  "Stock Adjustment": "stockAdjustment",
  "Barcode Printing": "barcodePrinting",
  Sale: "sale",
  Account: "account",
  Payable: "payable",
  Receivable: "receivable",
  "Account Outstanding": "accountOutstanding",
  "O/S Payable": "osPayable",
  "O/S Receivable": "osReceivable",
  Report: "report",
  "Stock Movement": "stockMovement",
  "Stock Card": "stockCard",
  "Stock Value": "stockValue",
  "Aging Stock": "agingStock",
  "Sale Report": "saleReport",
  "Compare With Costing": "compareWithCosting",
  "Shareholder Report": "shareholderReport",
  "Commission Report": "commissionReport",
  "Partner master": "partnerMaster",
  "Master Code": "masterCode",
  "Stone Master": "stoneMaster",
  // FE-I18N-004: the Stone Master pages (context panel, breadcrumbs, tab titles).
  "Stone Group": "stoneGroup",
  "Stone Name": "stoneName",
  Size: "size",
  Shape: "shape",
  Color: "color",
  Cutting: "cutting",
  Clarity: "clarity",
  Quality: "quality",
  "Stone Code": "stoneCode",
  Currency: "currency",
  "Location Master": "locationMaster",
  "Certificate Master": "certificateMaster",
  "Service Fee": "serviceFee",
  "Sale Person": "salePerson",
  Notifications: "notifications",
  "Document Setup": "documentSetup",
  "Approval Setup": "approvalSetup",
  // Setup › Approval: breadcrumb and tab title of the approval setup page.
  Approval: "approval",
  "Decimal Setup": "decimalSetup",
  "Company Profile": "companyProfile",
  "User and permission": "userAndPermission",
  Bank: "bank",
  Settings: "settings",
  Module: "module",
};

const DOC_SEPARATOR = " · ";
const NEW_PREFIX = "New ";

/** Plain helpers behind `useNavText` (tested without React). */
export function navTextOf(t: (key: NavTextKey) => string, newDocument: (name: string) => string) {
  const label = (text: string): string => {
    const key = Object.hasOwn(NAV_TEXT_KEYS, text) ? NAV_TEXT_KEYS[text] : undefined;
    return key ? t(key) : text;
  };
  /** A tab title (tab-state `tabTitle`): "Memo Out", "Memo Out · MO-1" or "New Memo Out"; the document number stays. */
  const title = (text: string): string => {
    if (Object.hasOwn(NAV_TEXT_KEYS, text)) return label(text);
    const at = text.indexOf(DOC_SEPARATOR);
    if (at > 0) return `${label(text.slice(0, at))}${text.slice(at)}`;
    if (text.startsWith(NEW_PREFIX)) {
      const name = text.slice(NEW_PREFIX.length);
      if (Object.hasOwn(NAV_TEXT_KEYS, name)) return newDocument(label(name));
    }
    return text;
  };
  return { label, title };
}

/** `label` translates a menu / group / breadcrumb name; `title` a tab title. English stays exactly as it was. */
export function useNavText() {
  const t = useTranslations("nav");
  const tabs = useTranslations("tabs");
  // Stable while the language stays, so callbacks that depend on it (tab toasts) do not change every render.
  return useMemo(() => navTextOf((key) => t(key), (name) => tabs("newDocument", { name })), [t, tabs]);
}
