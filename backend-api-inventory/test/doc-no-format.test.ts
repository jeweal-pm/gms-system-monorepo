import { describe, expect, it } from "vitest";
import { formatDocNo as loadToStock } from "../src/modules/load-to-stock/repository";
import { formatDocNo as sale } from "../src/modules/sale/repository";
import { formatDocNo as transfer } from "../src/modules/stock-transfer-location/repository";

describe("formatDocNo (owner 2026-12-11)", () => {
  it.each([["load-to-stock", loadToStock], ["sale", sale], ["stock-transfer-location", transfer]])("%s: a numbering row gives prefix + separator + no", (_name, format) => {
    expect(format({ prefix: "LS", separator: "-", }, 1001, "XX")).toBe("LS-1001");
  });

  it.each([["load-to-stock", loadToStock, "LS"], ["sale", sale, "SL"], ["stock-transfer-location", transfer, "ST"]])("%s: no numbering row → Document Setup code + no", (_name, format, code) => {
    expect(format(null, 1, code)).toBe(`${code}1`);
    expect(format(null, 12)).toBe("12");
  });
});
