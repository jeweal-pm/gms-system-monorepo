import { HttpException } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import { decodeReserveLineCursor } from "../../src/inventory-internal/sale-reads";

const R = "00000000-0000-4000-8000-000000000001";
const b64 = (body: unknown) => Buffer.from(JSON.stringify(body), "utf8").toString("base64url");
const code = (value: string) => {
  try {
    decodeReserveLineCursor(value);
    return "ok";
  } catch (error) {
    if (!(error instanceof HttpException)) throw error;
    const body = error.getResponse() as { error: { code: string; fieldErrors?: { path: string; code: string }[] } };
    return `${error.getStatus()}:${body.error.code}:${body.error.fieldErrors?.map((f) => `${f.path}/${f.code}`).join(",")}`;
  }
};

/** INV-20261120-001 H2: a hand-built From Reserve cursor answers 400 cursor/invalid, never a database cast error (500). */
describe("From Reserve cursor (sale reserve-lines)", () => {
  it("accepts a real date and a line position 1…200", () => {
    expect(decodeReserveLineCursor(b64({ d: "2026-12-01", r: R, p: 1 }))).toEqual({ d: "2026-12-01", r: R, p: 1 });
    expect(code(b64({ d: "2024-02-29", r: R, p: 200 }))).toBe("ok");
  });

  it("refuses month 13, Feb 30 and positions outside 1…200", () => {
    for (const body of [{ d: "2026-13-01", r: R, p: 1 }, { d: "2026-02-30", r: R, p: 1 }, { d: "2026-12-01", r: R, p: 0 }, { d: "2026-12-01", r: R, p: 40000 }, { d: "2026-12-01", r: R, p: 1.5 }]) {
      expect(code(b64(body))).toBe("400:VALIDATION_ERROR:cursor/invalid");
    }
  });
});
