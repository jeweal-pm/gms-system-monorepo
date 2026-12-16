import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { emptyUserForm, userFormSchema } from "@/features/user-permission/schema";

const usernameError = (username: string, mode: "create" | "edit" = "create") => {
  const result = userFormSchema(mode).safeParse({ ...emptyUserForm(), username, password: "pass1234", name: "Aom", locationIds: ["l1"] });
  return result.success ? null : (result.error.issues.find((issue) => issue.path[0] === "username")?.message ?? null);
};

describe("user permission: Email field (owner 2026-12-14)", () => {
  it("accepts email addresses (trimmed, any case)", () => {
    for (const value of ["aom@demo.com", "  Aom.S+1@Jeweal.co.th ", "a_b-c@sub.example.org"]) expect(usernameError(value)).toBeNull();
  });

  it("rejects anything that is not an email", () => {
    expect(usernameError("")).toBe("Email is required");
    for (const value of ["aom", "aom@", "@demo.com", "aom@demo", "aom@@demo.com", "aom @demo.com", "aom@demo..com", "aom@demo.c"]) {
      expect(usernameError(value), value).toBe("Enter a valid email address");
    }
    expect(usernameError(`${"a".repeat(60)}@demo.com`)).toBe("Email must be at most 64 characters");
  });

  it("edit mode does not re-check the existing sign-in name", () => {
    expect(usernameError("legacy-user", "edit")).toBeNull();
  });

  it("is labelled Email with an email input on create and when read-only", () => {
    const source = readFileSync("src/features/user-permission/components/personal-information-card.tsx", "utf8");
    expect(source).toContain('label="Email"\n              type="email"'.replace(/\n/g, source.includes("\r\n") ? "\r\n" : "\n"));
    expect(source).toContain('<TextField key="username-fixed" id="user-username" label="Email" required disabled value={username} readOnly />');
    expect(source).not.toContain('label="Username"');
  });
});
