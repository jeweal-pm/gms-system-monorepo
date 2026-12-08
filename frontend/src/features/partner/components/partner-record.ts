import type { RecordSection } from "@/features/export-print/targets/setup";
import type { PartnerEntity } from "../entity";

/**
 * export-print FE-EP-011 (replaces the partner print view, C-13): the saved customer / vendor as record sections for
 * the Export / Print record layout — information first, then every address expanded.
 */

/** Saved address as returned by a partner `get` (Tax ID only on invoice addresses). */
export type PrintAddress = {
  id: string;
  position: number;
  name: string;
  taxId?: string | null;
  address: string;
  countryCode: string;
  state: string;
  city: string;
  postcode: string;
  isDefault: boolean;
};

/** Saved partner fields shown in the information section. */
export type PrintPartner = {
  name: string;
  code: string | null;
  currencyCode: string;
  active: boolean;
  firstName: string;
  middleName: string | null;
  lastName: string | null;
  phone: { e164: string } | null;
  email: string;
};

export type PrintAddressSection = { title: string; nameLabel: string; withTaxId: boolean; addresses: readonly PrintAddress[] };

export function partnerSections(entity: PartnerEntity, partner: PrintPartner, addressSections: readonly PrintAddressSection[], labels: { currency: (code: string) => string; country: (code: string) => string }): RecordSection[] {
  const contact = [partner.firstName, partner.middleName, partner.lastName].filter(Boolean).join(" ");
  return [
    {
      title: `${entity.singular} Information`,
      pairs: [
        ["Code Name", partner.code ?? ""],
        ["Name", partner.name],
        ["Currency", labels.currency(partner.currencyCode)],
        ["Status", partner.active ? "Active" : "Inactive"],
        ["Contact", contact],
        ["Phone No.", partner.phone?.e164 ?? ""],
        ["Email", partner.email],
      ],
    },
    ...addressSections.flatMap((section) =>
      [...section.addresses]
        .sort((a, b) => a.position - b.position)
        .map((address) => ({
          title: `${section.title} #${address.position}${address.isDefault ? " (Default)" : ""}`,
          pairs: [
            [section.nameLabel, address.name] as const,
            ...(section.withTaxId ? [["Tax ID", address.taxId ?? ""] as const] : []),
            ["Address", address.address] as const,
            ["Country", labels.country(address.countryCode)] as const,
            ["State/Province", address.state] as const,
            ["City", address.city] as const,
            ["Postcode", address.postcode] as const,
          ],
        })),
    ),
  ];
}
