import { describe, expect, it } from "vitest";
import { dynamic } from "@/app/(app)/layout";

describe("protected app route rendering", () => {
  it("does not prerender protected routes independently of the live session", () => {
    expect(dynamic).toBe("force-dynamic");
  });
});
