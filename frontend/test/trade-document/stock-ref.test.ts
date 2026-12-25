import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RefCell } from "@/features/trade-document/memo-stock-modal";
import { stockRef, stockRefLabel } from "@/features/trade-document/stock-ref";

/** UT-SR-01..03 (owner 2026-11-04, picker Ref. column): the stock item's source transaction. */

const memoReceive = { docNo: "MR-1002", docDate: "2026-10-29" };
const cell = (item: Parameters<typeof RefCell>[0]["item"]) =>
  renderToStaticMarkup(createElement("table", null, createElement("tbody", null, createElement("tr", null, createElement(RefCell, { item })))));

describe("UT-SR-01 stockRef / stockRefLabel", () => {
  it("uses the API's ref when present", () => {
    expect(stockRef({ ref: { type: "MEMO_RECEIVE", docNo: "MR-1003", docDate: "2026-11-01" }, memoReceive })).toEqual({ type: "MEMO_RECEIVE", docNo: "MR-1003", docDate: "2026-11-01", dateText: "01/11/2026" });
  });

  it("falls back to the memo receive before the backend sends ref", () => {
    expect(stockRef({ memoReceive })).toEqual({ type: "MEMO_RECEIVE", docNo: "MR-1002", docDate: "2026-10-29", dateText: "29/10/2026" });
    expect(stockRef({ ref: null, memoReceive })?.docNo).toBe("MR-1002");
    expect(stockRefLabel({ memoReceive })).toBe("MR-1002");
  });

  it("a Load source (future) keeps its type; no source → null / empty label", () => {
    expect(stockRef({ ref: { type: "LOAD", docNo: "LD-0001", docDate: "2026-11-04" } })?.type).toBe("LOAD");
    expect(stockRef({})).toBeNull();
    expect(stockRef({ ref: { type: "LOAD", docNo: "", docDate: "" } })).toBeNull();
    expect(stockRefLabel({ memoReceive: null })).toBe("");
  });
});

describe("UT-SR-02 RefCell", () => {
  it("bold transaction no. with the Doc Date under it", () => {
    expect(cell({ memoReceive })).toContain('<div class="font-medium">MR-1002</div><div class="mt-1 text-xs leading-4 text-gms-text-secondary">29/10/2026</div>');
    expect(cell({ memoReceive })).not.toContain("Load");
  });

  it("a Load no. renders the same way with a small Load hint; no source shows a dash", () => {
    expect(cell({ ref: { type: "LOAD", docNo: "LD-0001", docDate: "2026-11-04" } })).toContain('LD-0001<span class="ml-1.5 text-[length:calc(11px+var(--gms-text-step))] font-normal text-gms-text-secondary">Load</span>');
    expect(cell({})).toContain("<td class=\"px-3 py-2 align-middle\">—</td>");
  });
});

describe("UT-SR-03 From Stock column order", () => {
  it("Ref. comes right after Location (owner 2026-11-05)", async () => {
    const { readFileSync } = await import("node:fs");
    const source = readFileSync("src/features/trade-document/memo-stock-modal.tsx", "utf8");
    const at = (text: string) => source.indexOf(text);
    expect(at('title="Location" upper sort=')).toBeGreaterThan(-1);
    expect(at('title="Ref." sub="Doc Date" plainSub sort=')).toBeGreaterThan(at('title="Location" upper sort='));
    expect(at('title="Ref." sub="Doc Date" plainSub sort=')).toBeLessThan(at('title="Stone" sub="Shape · Size" upper sort='));
    expect(at("<RefCell item={item} />")).toBeGreaterThan(at("{item.location}</td>"));
    expect(source).not.toContain("from {item.memoReceive.docNo}");
  });
});

describe("UT-SR-04 From Stock first column", () => {
  it("is the Lot chip then Stone Code (bold), no Stock ID (lot-based-stock, owner Q-LOT-10)", async () => {
    const { readFileSync } = await import("node:fs");
    const source = readFileSync("src/features/trade-document/memo-stock-modal.tsx", "utf8");
    const fromStockPicker = source.split("function StockAdjustmentStockPicker")[0];
    expect(fromStockPicker).toContain('title="Lot" sub="Stone Code" plainSub sort={sortProps("lot")} />');
    expect(fromStockPicker).not.toContain("{item.stockId}");
    expect(fromStockPicker).not.toContain("Stock ID ·");
    expect(fromStockPicker).toContain("<LotCell lot={item.lot} stoneCode={item.stoneCode}");
  });
});

describe("UT-SR-05 Stock Adjustment From Stock first column", () => {
  it("is Lot over Stone Code, like the other From Stock pickers (owner 2026-12-08)", async () => {
    const { readFileSync } = await import("node:fs");
    const picker = readFileSync("src/features/trade-document/memo-stock-modal.tsx", "utf8").split("function StockAdjustmentStockPicker")[1]!;
    expect(picker).toContain('<PickerTh title="Lot" sub="Stone Code" plainSub sort={sortProps("lot")} />');
    expect(picker).not.toContain('title="Stock ID · Lot"');
    expect(picker).toContain("lot: (item) => item.attrs.lot,");
  });
});

describe("UT-SR-06 leading Lot text (owner 2026-12-08)", () => {
  it("a Lot that leads its cell is plain 14 / 20 / 500 text, no badge", async () => {
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { LotCell } = await import("@/features/trade-document/picker-ui");
    const html = renderToStaticMarkup(createElement("table", null, createElement("tbody", null, createElement("tr", null, createElement(LotCell, { lot: "1234", stoneCode: "AKP7.0MM" })))));
    expect(html).toContain('<span class="font-sans text-sm leading-5 font-medium text-[#1C252E]">1234</span>');
    expect(html).not.toContain("bg-gms-warning-subtle");
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("src/features/purchase/components/purchase-pickers.tsx", "utf8")).toContain("<PickerLotText>{row.lot}</PickerLotText>");
  });
});

describe("UT-SR-07 modal weight header (owner 2026-12-08)", () => {
  it("From Stock and Stock Adjustment pickers read Weight (Cts) (owner 2026-12-24)", async () => {
    const { readFileSync } = await import("node:fs");
    const source = readFileSync("src/features/trade-document/memo-stock-modal.tsx", "utf8");
    expect(source.match(/<PickerTh title="Weight \(Cts\)"/g)).toHaveLength(2);
    expect(source).not.toContain('title="Weight (ct)"');
  });
});

describe("UT-SR-08 Lot in transaction item tables (owner 2026-12-11)", () => {
  it("is plain 14 / 20 / 500 text like the From Stock picker, no badge", async () => {
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { Badge } = await import("@/features/quotation/components/ui");
    const lot = renderToStaticMarkup(createElement(Badge, { variant: "lot", children: "1234" }));
    expect(lot).toBe('<span class="font-sans text-sm leading-5 font-medium text-[#1C252E]">1234</span>');
    expect(renderToStaticMarkup(createElement(Badge, { children: "GIA" }))).toContain("bg-[#EEF0F2]");
  });
});
