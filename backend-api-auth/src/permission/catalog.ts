/**
 * Permission catalog v2 (ADR-0020 §3, user-permission SA revision 2).
 * 42 grantable leaves: Dashboard has VIEW/APPROVE/PRICE/PRINT/EXCEL, Document Setup has VIEW/EDIT
 * (document-setup SA rev 1, 2026-10-23), Decimal Setup has VIEW/EDIT (decimal-setup SA rev 1 / ADR-0040,
 * 2026-11-03), Approval has VIEW/EDIT (owner 2026-11-10), Stock Card has VIEW/PRINT/EXCEL (stock-card SA rev 1 /
 * ADR-0056, 2026-11-23), Aging Stock has VIEW/PRINT/EXCEL (aging-stock SA rev 1 / ADR-0061 D9, 2026-12-01: replaces the two
 * Closing Stock leaves), every other leaf has all nine actions, so
 * 5 + 2 + 2 + 2 + 3 + 3 + 36 x 9 = 341 applicable cells (Currency added by currency SA rev 1, 2026-10-26).
 * Owner 2026-11-10: menus follow the current modules — Setup rows in the Setup tile order, Approval added, and
 * labels renamed to what the app shows (keys, and so stored grants, unchanged). Sections and groups are UI structure only
 * and are never stored as grants. Changing the catalog is a code change; stored grants for
 * removed cells are ignored (filtered on read).
 */
export const PERMISSION_ACTIONS = ["VIEW", "ADD", "EDIT", "DELETE", "CANCEL", "APPROVE", "PRICE", "PRINT", "EXCEL"] as const;
export type PermissionActionValue = (typeof PERMISSION_ACTIONS)[number];

export type CatalogNodeKind = "section" | "group" | "leaf";
export type CatalogNode = {
  key: string;
  label: string;
  kind: CatalogNodeKind;
  actions?: PermissionActionValue[];
  children?: CatalogNode[];
};

export const CATALOG_VERSION = 2 as const;
export const MAX_CATALOG_LEAVES = 64;
export const MAX_GRANTS_PER_USER = MAX_CATALOG_LEAVES * PERMISSION_ACTIONS.length; // 576
export const KEY_PATTERN = /^[a-z0-9-]{1,64}$/;

const leaf = (key: string, label: string, actions: readonly PermissionActionValue[] = PERMISSION_ACTIONS): CatalogNode => ({ key, label, kind: "leaf", actions: [...actions] });
const group = (key: string, label: string, children: CatalogNode[]): CatalogNode => ({ key, label, kind: "group", children });
const section = (key: string, label: string, children: CatalogNode[]): CatalogNode => ({ key, label, kind: "section", children });

export const PERMISSION_CATALOG: readonly CatalogNode[] = [
  leaf("dashboard", "Dashboard", ["VIEW", "APPROVE", "PRICE", "PRINT", "EXCEL"]),
  section("setup", "SETUP", [
    leaf("company-profile", "Company Profile"),
    leaf("user-and-permission", "User and Permission"),
    leaf("notifications", "Notifications"),
    group("master-code", "Master Code", [
      leaf("vendor", "Vendor"),
      leaf("customer", "Customer"),
      leaf("currency", "Currency"),
      leaf("stone-master", "Stone Master"),
      leaf("location-master", "Location Master"),
      leaf("certificate-type", "Certificate Master"),
      leaf("labor-name", "Service Fee"),
      leaf("sale-person", "Sale Person"),
    ]),
    leaf("document-setup", "Document Setup", ["VIEW", "EDIT"]),
    // Setup › Approval (approval-setup, owner 2026-11-10): a settings page, VIEW and EDIT only; no grants copied.
    leaf("approval-setup", "Approval", ["VIEW", "EDIT"]),
    // Grants copied once from Document Setup by migration 20261103090000_decimal_setup_grants (owner Q-DEC-14).
    leaf("decimal-setup", "Decimal Setup", ["VIEW", "EDIT"]),
  ]),
  section("pre-sale", "PRE-SALE", [leaf("quotation", "Quotation"), leaf("reserve", "Reserve")]),
  section("memo", "Memo", [
    leaf("memo-receive", "Memo Receive"),
    leaf("memo-return", "Memo Return"),
    leaf("memo-out", "Memo Out"),
    leaf("memo-out-return", "Memo Out Return"),
    group("memo-outstanding", "Memo Outstanding", [
      leaf("memo-outstanding-vendor", "Vendor"),
      leaf("memo-outstanding-customer", "Customer"),
    ]),
  ]),
  section("purchase", "PURCHASE ORDER", [
    leaf("purchase-order", "Purchase Order (PO)"),
    leaf("purchase", "Purchase"),
    leaf("purchase-outstanding", "Purchase Outstanding"),
  ]),
  section("inventory", "INVENTORY", [
    leaf("load-to-stock", "Load to Stock"),
    leaf("merge-split", "Merge/Split"),
    leaf("stock-transfer-location", "Stock Transfer Location"),
    leaf("stock-adjustment", "Stock Adjustment"),
    leaf("barcode", "Barcode Printing"),
  ]),
  section("sale-section", "SALE", [leaf("sale", "Sale")]),
  section("account", "ACCOUNT", [
    leaf("payable", "Payable"),
    leaf("receivable", "Receivable"),
    group("account-outstanding", "Account Outstanding", [
      leaf("outstanding-payable", "O/S Payable"),
      leaf("outstanding-receivable", "O/S Receivable"),
    ]),
  ]),
  section("report", "REPORT", [
    // stock-card ADR-0056 D9: replace the two Stock Movement leaves; grants copied once by migration
    // 20261123100000_stock_card_grants (old primary VIEW/PRINT/EXCEL -> stock-card, old consignment -> stock-value). Stock Value has
    // no page or API yet (menu placeholder).
    group("stock-movement", "Stock Movement", [
      leaf("stock-card", "Stock Card", ["VIEW", "PRINT", "EXCEL"]),
      leaf("stock-value", "Stock Value"),
    ]),
    // aging-stock ADR-0061 D9: replaces group closing-stock (closing-stock-primary / -consignment); grants copied once by
    // migration 20261201100000_aging_stock_grants (union of VIEW / PRINT / EXCEL).
    leaf("aging-stock", "Aging Stock", ["VIEW", "PRINT", "EXCEL"]),
    group("sale-report", "Sale Report", [
      leaf("sale-report-costing", "Compare With Costing"),
      leaf("sale-report-shareholder", "Shareholder Report"),
      leaf("sale-report-commission", "Commission Report"),
    ]),
  ]),
];

// Validate the constant once at load. Leaf keys are unique (they are the grant namespace) and
// container keys are unique among containers; the two namespaces are separate, because the
// ADR-0020 section `purchase` and leaf `purchase` share a key. Leaves have actions and no
// children; containers have children and no actions.
const leafActions = new Map<string, ReadonlySet<PermissionActionValue>>();
const containerKeys = new Set<string>();
function register(nodes: readonly CatalogNode[], depth: number) {
  if (depth > 3) throw new Error("Permission catalog is nested too deeply");
  for (const node of nodes) {
    if (!KEY_PATTERN.test(node.key)) throw new Error("Invalid permission catalog key");
    if (node.kind === "leaf") {
      if (!node.actions || node.actions.length === 0 || node.children || leafActions.has(node.key)) throw new Error("Invalid permission catalog leaf");
      leafActions.set(node.key, new Set(node.actions));
    } else {
      if (!node.children || node.children.length === 0 || node.actions || containerKeys.has(node.key)) throw new Error("Invalid permission catalog container");
      containerKeys.add(node.key);
      register(node.children, depth + 1);
    }
  }
}
register(PERMISSION_CATALOG, 1);
if (leafActions.size > MAX_CATALOG_LEAVES) throw new Error("Permission catalog exceeds the leaf bound");

export const APPLICABLE_COUNT = [...leafActions.values()].reduce((total, actions) => total + actions.size, 0);
export const CATALOG_LEAF_KEYS: readonly string[] = [...leafActions.keys()];

export function catalogResponse() {
  return { version: CATALOG_VERSION, actions: [...PERMISSION_ACTIONS], nodes: PERMISSION_CATALOG, applicableCount: APPLICABLE_COUNT };
}

export function isGrantInCatalog(menuKey: string, action: string) {
  return leafActions.get(menuKey)?.has(action as PermissionActionValue) ?? false;
}

/** Parses `menuKey:ACTION`; returns null when the key is malformed or not a grantable leaf cell. */
export function parsePermissionKey(key: string): { menuKey: string; action: PermissionActionValue } | null {
  const separator = key.lastIndexOf(":");
  if (separator <= 0) return null;
  const menuKey = key.slice(0, separator);
  const action = key.slice(separator + 1);
  if (!KEY_PATTERN.test(menuKey) || !isGrantInCatalog(menuKey, action)) return null;
  return { menuKey, action: action as PermissionActionValue };
}

export function toPermissionKey(menuKey: string, action: string) {
  return `${menuKey}:${action}`;
}
