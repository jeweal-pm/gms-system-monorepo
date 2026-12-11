import { describe, expect, it } from "vitest";
import { locationKeysError } from "../../src/user-admin/location-options";

describe("UT-UL-01 locationKeysError (ADR-0068 D1)", () => {
  const id = "0193b6f0-1c2d-7e3f-8a4b-5c6d7e8f9a0b";
  it("accepts `all` alone or lower-case Location Master ids", () => {
    expect(locationKeysError(["all"])).toBeNull();
    expect(locationKeysError([id])).toBeNull();
  });
  it("refuses all + ids, the old static key, upper case and free text", () => {
    expect(locationKeysError(["all", id])).toBe("all_exclusive");
    expect(locationKeysError(["primary"])).toBe("unknown");
    expect(locationKeysError([id.toUpperCase()])).toBe("unknown");
    expect(locationKeysError(["Safe A"])).toBe("unknown");
  });
});
