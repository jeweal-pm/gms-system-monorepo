import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Pager } from "@/features/memo-outstanding-vendor/components/parts";
import { REPORT_TABLE_SCROLL } from "@/features/trade-document/table-row";

const noop = () => undefined;

/** Owner 2026-12-04: report tables scroll inside a fixed-height box so the pager stays on screen. */
describe("UT-REPORT-SCROLL", () => {
  it("the box has a viewport-based max height and scrolls both ways", () => {
    expect(REPORT_TABLE_SCROLL).toBe("gms-head-band max-h-[max(20rem,calc(var(--app-vh)-23rem))] overflow-auto"); // + header band (owner 2026-12-14)
  });

  it.each([
    "src/features/memo-outstanding-vendor/components/outstanding-table.tsx",
    "src/features/os-payable/components/os-payable-table.tsx",
    "src/features/os-receivable/components/os-receivable-table.tsx",
    "src/features/aging-stock/components/aging-stock-table.tsx",
  ])("%s uses the scroll box and keeps its header on top", (file) => {
    const source = readFileSync(file, "utf8");
    expect(source).toContain("className={REPORT_TABLE_SCROLL}");
    // Owner 2026-12-15: a clipping frame hides the vertical scrollbar gutter (no white strip beside tinted rows).
    expect(source).toContain("className={cx(REPORT_TABLE_FRAME, ");
    expect(source).not.toContain('"overflow-x-auto rounded-gms-md');
    expect(source).toMatch(/<thead className=\{(pickerHead|cx\("gms-head sticky top-0 z-\[4\]", headBg\))\}>/);
  });

  it("pickerHead stays sticky at the top", async () => {
    const { pickerHead } = await import("@/features/trade-document/picker-ui");
    expect(pickerHead).toContain("sticky top-0");
  });
});

/** Owner design 2026-12-04: pagination controls. */
describe("UT-REPORT-PAGER design", () => {
  const markup = renderToStaticMarkup(createElement(Pager, { page: 1, pageSize: 25, total: 200, onPage: noop, onPageSize: noop }));

  it("page size: 32 px box, 9 px sides, chevron 8 px after the text, no native arrow", () => {
    expect(markup).toContain("h-8 cursor-pointer appearance-none rounded-[6px] border border-[#EDEDED] bg-gms-surface pr-[33px] pl-[9px] text-sm leading-5 text-[#1C252E]");
    expect(markup).toContain("absolute top-1/2 right-[9px] -translate-y-1/2 text-[#1C252E]");
    expect(markup).toContain(">25 / page</option>");
  });

  it("32 px square steps; current page filled #1C252E, others #637381, gap shown", () => {
    expect(markup).toContain("inline-flex size-8 shrink-0 items-center justify-center rounded-[6px] border border-[#EDEDED]");
    // Each button carries exactly one background, so the current page is never white on white.
    const current = /aria-current="page" class="([^"]*)"/.exec(markup)?.[1] ?? "";
    expect(current).toContain("bg-[#1C252E]");
    expect(current).not.toContain("bg-gms-surface");
    expect(markup).toMatch(/aria-current="page" class="[^"]*bg-\[#1C252E\][^"]*text-white/);
    expect(markup).toMatch(/aria-label="Page 2" class="[^"]*text-\[#637381\]/);
    expect(markup).toContain(">8</button>");
    expect(markup).toContain("…");
    expect(markup).toMatch(/aria-label="Previous page" class="[^"]*text-\[#1C252E\][^"]*"[^>]*disabled/);
  });
});
