import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fieldGrid, sectionTitle } from "@/features/company-profile/components/profile-section";

/** Owner design 2026-12-04: Company Profile layout and spacing. */
describe("UT-CP-LAYOUT-1204", () => {
  const page = readFileSync("src/features/company-profile/company-profile-page.tsx", "utf8");
  it("section titles 14 / 500 / 20 #1C252E, 30 px to the fields (14 px label padding + 16 px); fields 16 px apart in a row, 20 px between rows", () => {
    expect(sectionTitle).toBe("mb-[30px] text-sm leading-5 font-medium text-[#1C252E]");
    expect(fieldGrid).toContain("gap-x-4 gap-y-5");
    expect(page).toContain('<p className={sectionTitle}>{tx("Company Logo")}</p>');
  });
  it("grey page, heading 20 / 16 px, white card 48 px top (owner 2026-12-04: +24 px), 24 px bottom, 40 px sides, logo column 200 px + 40 px", () => {
    expect(page).toContain('className="min-h-full bg-gms-page px-4 pb-6 sm:px-6"');
    expect(page).toContain("bg-gms-page px-4 pt-5 pb-4");
    expect(page).toContain("gap-x-10 rounded-gms-lg bg-gms-surface px-6 pt-12 pb-6 sm:px-10 lg:grid-cols-[200px_minmax(0,1fr)]");
  });
});

describe("UT-CP-ADDRESS-MAX (owner 2026-12-04)", () => {
  it("Address No.1 / No.2: maxLength 50, schema max 50, n / 50 counter", async () => {
    const { ADDRESS_MAX, companyProfileSchema } = await import("@/features/company-profile/schema");
    expect(ADDRESS_MAX).toBe(50);
    const shape = companyProfileSchema.shape;
    expect(shape.address.safeParse("x".repeat(50)).success).toBe(true);
    expect(shape.address.safeParse("x".repeat(51)).success).toBe(false);
    expect(shape.address2.safeParse("x".repeat(51)).success).toBe(false);
    const page = readFileSync("src/features/company-profile/company-profile-page.tsx", "utf8");
    expect(page.match(/maxLength=\{ADDRESS_MAX\}/g)).toHaveLength(2);
    expect(page).toContain("`${(address ?? \"\").length} / ${ADDRESS_MAX}`");
  });
});
