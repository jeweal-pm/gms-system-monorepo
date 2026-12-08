import type { PrintContext } from "@/features/export-print/data/reads";
import type { ComposeInput } from "@/features/export-print/model/job";
import { defaultSettings, effectiveInclude, type ExportSettings, type TargetDef } from "@/features/export-print/model/settings";

/** A compose input for a target with its default settings (tests only). */
export function composeInput(target: TargetDef, patch: Partial<Omit<ComposeInput, "settings">> & { settings?: Partial<ExportSettings> } = {}): ComposeInput {
  const settings = { ...defaultSettings(target), ...patch.settings };
  return {
    places: { weightPlaces: 2, pricePlaces: 2 },
    context: null,
    user: "Aom",
    now: new Date("2026-12-07T03:30:00Z"),
    ...patch,
    settings,
    include: patch.include ?? effectiveInclude(settings),
  };
}

export const CONTEXT: PrintContext = {
  company: {
    name: "Siam Gems Co., Ltd.",
    taxId: "0105555000000",
    address: "99 Silom Road",
    address2: "Floor 9",
    roadStreet: "Silom",
    city: "Bang Rak",
    state: "Bangkok",
    postcode: "10500",
    countryCode: "TH",
    phone: { country: "TH", e164: "+6621234567" },
    email: "sales@siamgems.test",
    website: "",
    currencyCode: "THB",
    logoVersion: "7",
    bankDetails: "Kasikorn Bank 123-4-56789-0",
    showBankDetailsOnInvoice: true,
  },
  document: { transactionKey: "quotation", name: "Quotation", declaration: "Prices are valid until the date shown." },
};

/** All texts of a view-model (cells, sub-lines, pairs, labels) as one string. */
export const texts = (value: unknown) => JSON.stringify(value);
