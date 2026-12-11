import { describe, expect, it } from "vitest";
import { ALL_LOCATIONS, normalizeLocationSelection, toLocationOptions } from "@/features/user-permission/api";
import { emptyUserForm } from "@/features/user-permission/schema";

/** ADR-0068 Phase 1: the Location field lists "All locations" + the Location Master rows (backend-api-master). */
describe("user Location options (ADR-0068 D1)", () => {
  const A = "0193b6f0-1c2d-7e3f-8a4b-5c6d7e8f9a0b";
  const B = "0193b6f0-1c2d-7e3f-8a4b-5c6d7e8f9a0c";

  it("lists All locations first, then the master rows by id and name", () => {
    expect(toLocationOptions({ items: [{ id: A, name: "Safe A" }, { id: B, name: "Safe B" }] })).toEqual([
      { id: ALL_LOCATIONS, label: "All locations" }, { id: A, label: "Safe A" }, { id: B, label: "Safe B" },
    ]);
  });

  it("All locations is exclusive: choosing it clears the others; choosing a location drops it", () => {
    expect(normalizeLocationSelection([A], [A, ALL_LOCATIONS])).toEqual([ALL_LOCATIONS]);
    expect(normalizeLocationSelection([ALL_LOCATIONS], [ALL_LOCATIONS, B])).toEqual([B]);
    expect(normalizeLocationSelection([A], [A, B])).toEqual([A, B]);
    expect(normalizeLocationSelection([A], [])).toEqual([]);
  });

  it("a new user starts with no location (Q-UL-01: the admin must pick one)", () => {
    expect(emptyUserForm().locationIds).toEqual([]);
  });
});
