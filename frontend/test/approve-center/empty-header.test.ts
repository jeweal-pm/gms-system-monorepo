import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ApprovalEmptyState, HeadedEmpty } from "@/features/approve-center/components/ApprovalTable";

/** Design source 01 (owner 2026-12-14): an empty Approve menu keeps its table header above "Nothing waiting". */
describe("UT-AP-EMPTY-HEAD", () => {
  it("HeadedEmpty draws the column header before the message", () => {
    const html = renderToStaticMarkup(createElement(HeadedEmpty, null, createElement(ApprovalEmptyState, { title: "Nothing waiting", text: "Every document in this menu has been reviewed." })));
    expect(html).toContain("<thead");
    expect(html).toContain("Document");
    expect(html.indexOf("<thead")).toBeLessThan(html.indexOf("Nothing waiting"));
  });

  it("every in-menu empty state (nothing waiting, no search match, off, no access, load error) is wrapped", () => {
    const page = readFileSync("src/features/approve-center/components/ApproveCenterPage.tsx", "utf8");
    expect(page.match(/<HeadedEmpty[ >]/g)?.length).toBe(5);
  });
});

describe("UT-AP-EMPTY-HEAD idle header", () => {
  it("shows a greyed select box and the sort arrows, with nothing clickable", () => {
    const html = renderToStaticMarkup(createElement(HeadedEmpty, null, createElement(ApprovalEmptyState, { title: "Nothing waiting", text: "x" })));
    expect(html).toContain("data-idle-check");
    expect(html.match(/<svg/g)?.length).toBeGreaterThanOrEqual(5);
    expect(html.slice(0, html.indexOf("</thead>"))).not.toMatch(/<(button|input)/);
  });
});

describe("UT-AP-IDLE-SEARCH (owner 2026-12-14)", () => {
  it("off, not-available and no-access menus show the same search box, disabled", () => {
    const page = readFileSync("src/features/approve-center/components/ApproveCenterPage.tsx", "utf8");
    expect(page.match(/toolbar=\{<IdleSearch menu=\{menu\} \/>\}/g)?.length).toBe(3);
    const idle = page.slice(page.indexOf("function IdleSearch"), page.indexOf("function Card("));
    expect(idle).toContain("disabled");
    expect(idle).toContain("h-9 w-full cursor-not-allowed rounded-gms-md border border-gms-border bg-gms-surface pr-9 pl-10");
    expect(idle).toContain("sm:w-[360px]");
  });
});
