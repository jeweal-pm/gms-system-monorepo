import { createHash } from "node:crypto";
import { HttpException } from "@nestjs/common";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SaveCompanyProfileInput } from "../../src/company-profile/company-profile.schemas";
import { CompanyProfileService } from "../../src/company-profile/company-profile.service";

/**
 * UT-CP-P40…P58: CompanyProfileService against an in-memory stand-in for Prisma and the logo file
 * (the persistence and file-system boundaries are mocked; SQL, CHECKs and the volume are covered by
 * the BT-CP runs in the SA testing document). `vi.mock` is hoisted above the imports.
 */

type Row = Record<string, unknown> & { id: number; version: number };

const db = vi.hoisted(() => ({
  row: null as Row | null,
  storedFiles: [] as Record<string, unknown>[],
  failCreateWith: null as unknown,
  /** Currency master rows (currency SA-CUR-05). */
  currencies: [] as { code: string; name: string; active: boolean }[],
  /** company-bank-accounts: `partner.company_bank_account` rows (soft delete). */
  accounts: [] as { id: string; position: number; bankName: string; accountDetails: string; showOnInvoice: boolean; deletedAt: Date | null; deletedBy: string | null; updatedBy: string }[],
}));
const files = vi.hoisted(() => ({ objects: new Map<string, Buffer>(), store: vi.fn(), read: vi.fn() }));

vi.mock("../../src/database/prisma-client", () => {
  const currency = {
    findMany: vi.fn(async () => [...db.currencies]),
    findUnique: vi.fn(async ({ where }: { where: { code: string } }) => {
      const row = db.currencies.find((entry) => entry.code === where.code);
      return row ? { active: row.active } : null;
    }),
  };
  type Account = (typeof db.accounts)[number];
  const companyBankAccount = {
    findMany: vi.fn(async () => db.accounts.filter((row) => row.deletedAt === null).sort((a, b) => a.position - b.position || (a.id < b.id ? -1 : 1))
      .map(({ id, position, bankName, accountDetails, showOnInvoice }) => ({ id, position, bankName, accountDetails, showOnInvoice }))),
    updateMany: vi.fn(async ({ where, data }: { where: { id: { in: string[] } }; data: Partial<Account> }) => {
      const rows = db.accounts.filter((row) => where.id.in.includes(row.id) && row.deletedAt === null);
      rows.forEach((row) => Object.assign(row, data));
      return { count: rows.length };
    }),
    update: vi.fn(async ({ where, data }: { where: { id: string }; data: Partial<Account> }) => Object.assign(db.accounts.find((row) => row.id === where.id)!, data)),
    createMany: vi.fn(async ({ data }: { data: Account[] }) => {
      db.accounts.push(...data.map((row) => ({ ...row, deletedAt: null, deletedBy: null })));
      return { count: data.length };
    }),
  };
  const tx = {
    currency,
    companyBankAccount,
    $queryRaw: vi.fn(async () => (db.row ? [{ version: db.row.version }] : [])),
    companyProfile: {
      findUnique: vi.fn(async () => db.row),
      create: vi.fn(async ({ data }: { data: Row }) => {
        if (db.failCreateWith) throw db.failCreateWith;
        if (db.row) throw Object.assign(new Error("unique"), { code: "P2002" });
        db.row = { ...data };
        return db.row;
      }),
      updateMany: vi.fn(async ({ where, data }: { where: { version: number }; data: Record<string, unknown> }) => {
        if (!db.row || db.row.version !== where.version) return { count: 0 };
        db.row = { ...db.row, ...data, version: db.row.version + 1 };
        return { count: 1 };
      }),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        db.row = { ...db.row!, ...data, version: db.row!.version + 1 };
        return db.row;
      }),
      count: vi.fn(async () => (db.row ? 1 : 0)),
      findUniqueOrThrow: vi.fn(async () => db.row),
    },
    storedFile: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        db.storedFiles.push({ ...data });
        return data;
      }),
      updateMany: vi.fn(async ({ where, data }: { where: { objectKey: string; status: string }; data: Record<string, unknown> }) => {
        const file = db.storedFiles.find((item) => item.objectKey === where.objectKey && item.status === where.status);
        if (!file) return { count: 0 };
        Object.assign(file, data);
        return { count: 1 };
      }),
    },
  };
  return {
    prisma: {
      currency,
      companyBankAccount,
      $transaction: vi.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)),
      companyProfile: {
        findUnique: vi.fn(async ({ select }: { select?: Record<string, boolean> }) => {
          if (!db.row) return null;
          if (!select) return db.row;
          return Object.fromEntries(Object.keys(select).map((key) => [key, db.row![key]]));
        }),
      },
    },
  };
});

vi.mock("../../src/company-profile/logo-storage", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/company-profile/logo-storage")>();
  return {
    ...actual,
    storeLogoFile: files.store.mockImplementation(async (data: Buffer, contentType: string) => {
      const key = `company-profile/${String(db.storedFiles.length + 1).padStart(8, "0")}.${contentType === "image/png" ? "png" : "jpg"}`;
      files.objects.set(key, data);
      const { createHash } = await import("node:crypto");
      return { key, sizeBytes: data.length, sha256: createHash("sha256").update(data).digest("hex") };
    }),
    readLogoFile: files.read.mockImplementation(async (key: string) => files.objects.get(key) ?? null),
  };
});

const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 7)]);

function input(overrides: Partial<SaveCompanyProfileInput> = {}): SaveCompanyProfileInput {
  return {
    name: "Test Co., Ltd.",
    taxId: "0105555000000",
    contactName: "Contact",
    phone: { country: "TH", e164: "+66812345678" },
    email: "admin@example.com",
    website: "",
    address: "1 Road",
    address2: "",
    roadStreet: "Sukhumvit Rd.",
    countryCode: "TH",
    state: "Bangkok",
    city: "Bangkok",
    postcode: "10110",
    currencyCode: "THB",
    bankDetails: "Bank: KBank\nAccount: 123-4-56789-0",
    showBankDetailsOnInvoice: true,
    expectedVersion: null,
    ...overrides,
  };
}

/** Partner envelope code and HTTP status of a thrown partner exception. */
async function failure(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    if (error instanceof HttpException) {
      const body = error.getResponse() as { error: { code: string; fieldErrors?: { path: string }[] } };
      return { status: error.getStatus(), code: body.error.code, paths: (body.error.fieldErrors ?? []).map((item) => item.path) };
    }
    throw error;
  }
  throw new Error("expected the call to fail");
}

let service: CompanyProfileService;

beforeEach(() => {
  db.row = null;
  db.storedFiles = [];
  db.failCreateWith = null;
  db.accounts = [];
  db.currencies = [{ code: "THB", name: "Thai Baht", active: true }, { code: "INR", name: "Indian Rupee", active: false }, { code: "USD", name: "US Dollar", active: true }];
  files.objects.clear();
  files.store.mockClear();
  files.read.mockClear();
  service = new CompanyProfileService();
});

describe("get and options", () => {
  it("UT-CP-P40 returns null before the first save", async () => {
    expect(await service.get()).toEqual({ profile: null });
  });

  it("UT-CP-P41 returns currencies from the currency master and the shared countries (currency SA-CUR-05)", async () => {
    const options = await service.options();
    expect(options.currencies).toContainEqual({ code: "INR", name: "Indian Rupee", active: false });
    expect(options.currencies.some((item) => item.code === "THB")).toBe(true);
    expect(options.countries.some((item) => item.code === "TH")).toBe(true);
  });

  it("UT-CUR-B11 accepts an active currency or the stored one, rejects an inactive new choice", async () => {
    expect(await failure(service.save("user-1", input({ currencyCode: "INR" })))).toMatchObject({ status: 400, code: "VALIDATION_ERROR", paths: ["currencyCode"] });
    await service.save("user-1", input({ currencyCode: "USD" }));
    db.currencies = db.currencies.map((entry) => (entry.code === "USD" ? { ...entry, active: false } : entry));
    const { profile } = await service.save("user-1", input({ currencyCode: "USD", name: "Renamed", expectedVersion: 1 }));
    expect(profile).toMatchObject({ currencyCode: "USD", name: "Renamed", version: 2 });
  });
});

describe("save", () => {
  it("UT-CP-P42 creates the single row on the first save with version 1 and the actor", async () => {
    const { profile } = await service.save("user-1", input());
    expect(profile).toMatchObject({ name: "Test Co., Ltd.", phone: { country: "TH", e164: "+66812345678" }, version: 1, updatedBy: "user-1", logo: null });
    expect(db.row).toMatchObject({ id: 1, phoneCountry: "TH", phoneE164: "+66812345678" });
  });

  it("UT-CP-P43 stores Road/Street and plain-text bank details, and returns them unchanged (SA-CP-12/13)", async () => {
    await service.save("user-1", input());
    expect(db.row).toMatchObject({ roadStreet: "Sukhumvit Rd.", bankDetails: "Bank: KBank\nAccount: 123-4-56789-0" });
    expect(db.row).not.toHaveProperty("terms");
    const { profile } = await service.get();
    expect(profile).toMatchObject({ roadStreet: "Sukhumvit Rd.", bankDetails: "Bank: KBank\nAccount: 123-4-56789-0" });
    expect(profile).not.toHaveProperty("terms");
    expect(profile).not.toHaveProperty("showTermsOnInvoice");
  });

  it("UT-CP-P44 answers CONFLICT for a second first save", async () => {
    await service.save("user-1", input());
    expect(await failure(service.save("user-2", input()))).toMatchObject({ status: 409, code: "CONFLICT" });
  });

  it("UT-CP-P45 updates with the current version and increments it", async () => {
    await service.save("user-1", input());
    const { profile } = await service.save("user-2", input({ name: "Renamed", expectedVersion: 1 }));
    expect(profile).toMatchObject({ name: "Renamed", version: 2, updatedBy: "user-2" });
  });

  it("UT-CP-P46 answers CONFLICT for a stale version and keeps the row", async () => {
    await service.save("user-1", input());
    expect(await failure(service.save("user-2", input({ name: "Stale", expectedVersion: 5 })))).toMatchObject({ status: 409, code: "CONFLICT" });
    expect(db.row?.name).toBe("Test Co., Ltd.");
  });

  it("UT-CP-P47 answers COMPANY_PROFILE_NOT_FOUND when updating before the first save", async () => {
    expect(await failure(service.save("user-1", input({ expectedVersion: 1 })))).toMatchObject({ status: 404, code: "COMPANY_PROFILE_NOT_FOUND" });
  });

  it("UT-CP-P48 rejects a country or currency outside the reference lists", async () => {
    expect(await failure(service.save("user-1", input({ countryCode: "ZZ", currencyCode: "ZZZ" })))).toMatchObject({ status: 400, code: "VALIDATION_ERROR", paths: ["countryCode", "currencyCode"] });
    expect(db.row).toBeNull();
  });

  it("UT-CP-P49 maps a database outage to PARTNER_UNAVAILABLE", async () => {
    db.failCreateWith = Object.assign(new Error("db down"), { code: "P1001" });
    expect(await failure(service.save("user-1", input()))).toMatchObject({ status: 503, code: "PARTNER_UNAVAILABLE" });
  });
});

describe("logo", () => {
  beforeEach(async () => {
    await service.save("user-1", input());
  });

  it("UT-CP-P50 stores a valid PNG, records its metadata and increments the version", async () => {
    const { profile } = await service.putLogo("user-1", 1, "image/png", png);
    const sha = createHash("sha256").update(png).digest("hex");
    expect(files.store).toHaveBeenCalledWith(png, "image/png");
    expect(profile).toMatchObject({ version: 2, logo: { version: sha.slice(0, 16), contentType: "image/png", sizeBytes: png.length } });
    expect(db.storedFiles[0]).toMatchObject({ bucket: "files", kind: "company-logo", contentType: "image/png", sizeBytes: BigInt(png.length), status: "ready", purgeAfter: null });
    expect(db.storedFiles[0]?.objectKey).toBe(db.row?.logoStorageKey);
  });

  it("UT-CP-P51 overwrites the logo on a second upload", async () => {
    await service.putLogo("user-1", 1, "image/png", png);
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
    const { profile } = await service.putLogo("user-1", 2, "image/jpeg", jpeg);
    expect(await files.objects.get(String(db.storedFiles[1]?.objectKey))).toEqual(jpeg);
    expect(profile.logo).toMatchObject({ contentType: "image/jpeg", sizeBytes: jpeg.length });
    expect(db.storedFiles).toHaveLength(2);
    expect(db.storedFiles[0]).toMatchObject({ status: "deleted", purgeAfter: null });
    expect(files.objects.get(String(db.storedFiles[0]?.objectKey))).toEqual(png);
  });

  it.each([
    ["an unsupported type", "image/gif", Buffer.from("GIF89a")],
    ["bytes that do not match the type", "image/jpeg", png],
    ["an empty file", "image/png", Buffer.alloc(0)],
  ])("UT-CP-P52 rejects %s with 415 and writes nothing", async (_label, type, data) => {
    expect(await failure(service.putLogo("user-1", 1, type, data))).toMatchObject({ status: 415, code: "UNSUPPORTED_MEDIA_TYPE" });
    expect(files.store).not.toHaveBeenCalled();
  });

  it("UT-CP-P53 rejects a file over 10 MB with 413", async () => {
    const big = Buffer.concat([png, Buffer.alloc(10 * 1024 * 1024)]);
    expect(await failure(service.putLogo("user-1", 1, "image/png", big))).toMatchObject({ status: 413, code: "PAYLOAD_TOO_LARGE" });
  });

  it("UT-CP-P54 answers CONFLICT for a stale version without touching the file", async () => {
    expect(await failure(service.putLogo("user-1", 9, "image/png", png))).toMatchObject({ status: 409, code: "CONFLICT" });
    expect(files.store).not.toHaveBeenCalled();
  });

  it("UT-CP-P55 serves the stored bytes with their type and version", async () => {
    await service.putLogo("user-1", 1, "image/png", png);
    const logo = await service.getLogo();
    expect(logo.data).toEqual(png);
    expect(logo.contentType).toBe("image/png");
    expect(logo.version).toHaveLength(16);
  });

  it("UT-CP-P56 answers COMPANY_LOGO_NOT_FOUND without metadata or when the file is missing", async () => {
    expect(await failure(service.getLogo())).toMatchObject({ status: 404, code: "COMPANY_LOGO_NOT_FOUND" });
    await service.putLogo("user-1", 1, "image/png", png);
    files.objects.delete(String(db.row?.logoStorageKey));
    expect(await failure(service.getLogo())).toMatchObject({ status: 404, code: "COMPANY_LOGO_NOT_FOUND" });
  });

  it("UT-CP-P57 hides the logo and marks metadata deleted while preserving uploaded bytes", async () => {
    await service.putLogo("user-1", 1, "image/png", png);
    const key = String(db.row?.logoStorageKey);
    const { profile } = await service.removeLogo("user-1", 2);
    expect(db.storedFiles[0]).toMatchObject({ status: "deleted", purgeAfter: null });
    expect(files.objects.get(key)).toEqual(png);
    expect(db.row?.logoStorageKey).toBeNull();
    expect(profile).toMatchObject({ version: 3, logo: null });
  });
});

describe("logo before the first save", () => {
  it("UT-CP-P58 answers COMPANY_PROFILE_NOT_FOUND", async () => {
    expect(await failure(service.putLogo("user-1", 1, "image/png", png))).toMatchObject({ status: 404, code: "COMPANY_PROFILE_NOT_FOUND" });
    expect(await failure(service.removeLogo("user-1", 1))).toMatchObject({ status: 404, code: "COMPANY_PROFILE_NOT_FOUND" });
  });
});

describe("company-bank-accounts (SA-CBA-04/05/09)", () => {
  const account = (bankName: string, accountDetails = "", showOnInvoice = false, id: string | null = null) => ({ id, bankName, accountDetails, showOnInvoice });

  it("UT-CBA-B07 options carry no bank list (rev 2); get keeps bankDetails / showBankDetailsOnInvoice and adds ordered bankAccounts", async () => {
    const options = await service.options();
    expect(options).not.toHaveProperty("banks");
    await service.save("user-1", input({ bankAccounts: [account("Siam Commercial Bank", "Acc 2"), account("Kasikornbank", "Acc 1", true)] }));
    const { profile } = await service.get();
    expect(profile).toMatchObject({ bankDetails: "Bank: KBank\nAccount: 123-4-56789-0", showBankDetailsOnInvoice: true });
    expect(profile!.bankAccounts).toEqual([
      { id: expect.any(String), position: 1, bankName: "Siam Commercial Bank", accountDetails: "Acc 2", showOnInvoice: false },
      { id: expect.any(String), position: 2, bankName: "Kasikornbank", accountDetails: "Acc 1", showOnInvoice: true },
    ]);
  });

  it("save without bankAccounts keeps the list; [] removes all (soft delete); the version moves once per save", async () => {
    const first = await service.save("user-1", input({ bankAccounts: [account("BBL", "A")] }));
    expect(first.profile.version).toBe(1);
    const kept = await service.save("user-2", input({ expectedVersion: 1 }));
    expect(kept.profile).toMatchObject({ version: 2, bankAccounts: [{ bankName: "BBL", accountDetails: "A" }] });
    const cleared = await service.save("user-2", input({ expectedVersion: 2, bankAccounts: [] }));
    expect(cleared.profile).toMatchObject({ version: 3, bankAccounts: [] });
    expect(db.accounts).toEqual([expect.objectContaining({ bankName: "BBL", deletedBy: "user-2", deletedAt: expect.any(Date) })]);
  });

  it("an unknown id is invalid_reference and nothing of the list changes", async () => {
    await service.save("user-1", input({ bankAccounts: [account("BBL", "A")] }));
    const result = await failure(service.save("user-1", input({ expectedVersion: 1, bankAccounts: [account("BBL", "A", false, "0190a6f1-0000-7000-8000-000000000001")] })));
    expect(result).toMatchObject({ status: 400, code: "VALIDATION_ERROR", paths: ["bankAccounts.0.id"] });
  });

  it("logo PUT and removeLogo return the profile with bankAccounts", async () => {
    await service.save("user-1", input({ bankAccounts: [account("UOB", "U")] }));
    const put = await service.putLogo("user-1", 1, "image/png", png);
    expect(put.profile.bankAccounts).toMatchObject([{ bankName: "UOB" }]);
    const removed = await service.removeLogo("user-1", 2);
    expect(removed.profile.bankAccounts).toMatchObject([{ bankName: "UOB" }]);
  });
});
