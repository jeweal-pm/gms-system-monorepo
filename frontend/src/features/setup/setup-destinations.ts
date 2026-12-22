import type { IconComponent } from "@/components/ui/design-icon";
import type { Messages } from "@/i18n/messages";
import { MASTER_CODE_MENU_KEYS, menuKeyFor, setupPlaceholderLink } from "@/features/home/navigation";
import { DEFAULT_STONE_SLUG, STONE_MENU_KEY, stonePageHref } from "@/features/stone-master/kinds";
import {
  CertificateMasterIcon,
  CompanyProfileIcon,
  CurrencyIcon,
  DecimalSetupIcon,
  ApprovalSetupIcon,
  DocumentSetupIcon,
  LocationMasterIcon,
  MasterCodeIcon,
  PartnerMasterIcon,
  SalePersonIcon,
  ServiceFeeIcon,
  StoneFactoryIcon,
  StoneMasterIcon,
  UserPermissionIcon,
} from "./setup-icons";

/** Tile square colors (design-system tokens, owner designs 2026-10-16 and 2026-11-13). */
export type SetupTileColor = "indigo" | "green" | "emerald" | "red" | "blue" | "stone" | "neutral" | "violet" | "sky" | "orange" | "taupe";

/** `permission`: catalog keys; the tile shows when the user has VIEW on any (owner 2026-10-17). Undefined = always. */
export type SetupLinkDestination = { kind: "link"; id: string; label: string; href: string; icon: IconComponent; color: SetupTileColor; permission?: readonly string[] };
export type SetupMasterCodeEntry = { kind: "master-code"; id: string; label: string; icon: IconComponent; color: SetupTileColor; permission?: readonly string[] };
/** Shown faded and not clickable until the page exists (Stone Factory in the 2026-10-16 design). */
export type SetupUnavailableEntry = { kind: "unavailable"; id: string; label: string; icon: IconComponent; color: SetupTileColor; permission?: readonly string[] };

const permissionFor = (id: string): readonly string[] | undefined => {
  const key = menuKeyFor(id);
  return key ? [key] : undefined;
};

const placeholder = (slug: Parameters<typeof setupPlaceholderLink>[0], icon: IconComponent, color: SetupTileColor): SetupLinkDestination => ({
  kind: "link",
  id: slug,
  ...setupPlaceholderLink(slug),
  icon,
  color,
  permission: permissionFor(slug),
});

/**
 * Setup landing tiles in reading order (S3 + owner design 2026-10-16). Company Profile has its page
 * (company-profile FE-CP-001); Notifications and Document Setup are placeholders (Q-NAV-05); Stone
 * Factory is drawn faded in the design, so it is shown as not available yet. Every tile except Stone
 * Factory uses the owner's design SVGs (setup-icons.tsx, 2026-10-20/21).
 */
// Owner design 2026-11-13 colours: Company Profile #8173F6, User and Permission #129BE1, Document Setup #D86C0E, Decimal Setup #AD8D7F.
export const setupLandingTiles: (SetupLinkDestination | SetupMasterCodeEntry | SetupUnavailableEntry)[] = [
  { kind: "link", id: "company-profile", label: "Company Profile", href: "/setup/company-profile", icon: CompanyProfileIcon, color: "violet", permission: ["company-profile"] },
  { kind: "link", id: "user-permission", label: "User and Permission", href: "/setup/user-permission", icon: UserPermissionIcon, color: "sky", permission: ["user-and-permission"] },
  // Notifications removed from the Setup page (owner 2026-11-11).
  { kind: "master-code", id: "master-code", label: "Master Code", icon: MasterCodeIcon, color: "neutral", permission: MASTER_CODE_MENU_KEYS },
  // document-setup UI rev 1 (owner 2026-10-23): real page, gated by the new `document-setup` leaf.
  { kind: "link", id: "document-setup", label: "Document Setup", href: "/setup/document-setup", icon: DocumentSetupIcon, color: "orange", permission: ["document-setup"] },
  // approval-setup UI rev 1 (FE-AS-001, Q-AS-10): after Document Setup, gated by the `approval-setup` leaf
  // (BE-AS-001 / FE-AS-011: VIEW opens it read-only, EDIT switches).
  { kind: "link", id: "approval-setup", label: "Approval", href: "/setup/approval", icon: ApprovalSetupIcon, color: "emerald", permission: ["approval-setup"] },
  // decimal-setup UI rev 2 (FE-DEC-103): its own `decimal-setup` leaf (Q-DEC-14). Owner design 2026-11-13: own SVG.
  { kind: "link", id: "decimal-setup", label: "Decimal Setup", href: "/setup/decimal-setup", icon: DecimalSetupIcon, color: "taupe", permission: ["decimal-setup"] },
  { kind: "unavailable", id: "stone-factory", label: "Stone Factory", icon: StoneFactoryIcon, color: "stone" },
];

/**
 * Master Code modal tiles (S4). Partner Master opens the Vendor page (Q-NAV-04); the rest are placeholders.
 * Icons: the owner's design SVGs (setup-icons.tsx, 2026-10-20).
 */
export const masterCodeDestinations: SetupLinkDestination[] = [
  // Shown with VIEW on Vendor or Customer; the dialog opens Customer when only that one is allowed.
  { kind: "link", id: "partner-master", label: "Partner Master", href: "/setup/vendor", icon: PartnerMasterIcon, color: "neutral", permission: ["vendor", "customer"] },
  // currency UI rev 1 (owner 2026-10-26): real page, gated by the new `currency` leaf.
  { kind: "link", id: "currency", label: "Currency", href: "/setup/currency", icon: CurrencyIcon, color: "neutral", permission: ["currency"] },
  // stone-master FE-SM-002: real pages (Stone Group first); `stone-master:VIEW` (Q-SM-04).
  { kind: "link", id: "stone-master", label: "Stone Master", href: stonePageHref(DEFAULT_STONE_SLUG), icon: StoneMasterIcon, color: "neutral", permission: [STONE_MENU_KEY] },
  // location-master UI rev 1 (ADR-0053, owner 2026-11-16): real page, gated by the `location-master` leaf.
  { kind: "link", id: "location-master", label: "Location Master", href: "/setup/location-master", icon: LocationMasterIcon, color: "neutral", permission: ["location-master"] },
  placeholder("certificate-master", CertificateMasterIcon, "neutral"),
  placeholder("labor-name", ServiceFeeIcon, "neutral"),
  placeholder("sale-person", SalePersonIcon, "neutral"),
];

export type SetupTextKey = Exclude<keyof Messages["setup"], "title" | "unavailable" | "close">;

/**
 * i18n FE-I18N-004 (owner glossary 2026-12-21): each tile id → its `setup.*` message. The tiles keep their English
 * `label` as data (tests, permissions); the page shows the message.
 */
export const SETUP_TEXT_KEYS: Readonly<Record<string, SetupTextKey>> = {
  "company-profile": "companyProfile",
  "user-permission": "userPermission",
  "master-code": "masterCode",
  "document-setup": "documentSetup",
  "approval-setup": "approvalSetup",
  "decimal-setup": "decimalSetup",
  "stone-factory": "stoneFactory",
  "partner-master": "partnerMaster",
  currency: "currency",
  "stone-master": "stoneMaster",
  "location-master": "locationMaster",
  "certificate-master": "certificateMaster",
  "labor-name": "serviceFee",
  "sale-person": "salePerson",
};
