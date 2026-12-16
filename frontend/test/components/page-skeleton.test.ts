import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CardGridSkeleton, DocumentFormSkeleton, ReportListSkeleton, RouteSkeleton, SetupPageSkeleton, skeletonKindFor } from "@/components/ui/page-skeleton";

/** UT-SKELETON (owner 2026-12-14): pages show a skeleton of their layout instead of a white page with "Loading…". */
describe("page skeletons", () => {
  it("each kind is one busy status region with a screen-reader label and shimmering bones", () => {
    for (const element of [DocumentFormSkeleton, ReportListSkeleton, SetupPageSkeleton, CardGridSkeleton]) {
      const html = renderToStaticMarkup(createElement(element));
      expect(html).toContain('role="status"');
      expect(html).toContain('aria-busy="true"');
      expect(html).toContain('<span class="sr-only">Loading…</span>');
      expect(html.match(/gms-bone/g)!.length).toBeGreaterThan(10);
      expect(html.match(/role="status"/g)).toHaveLength(1);
    }
  });

  it("picks the skeleton by URL", () => {
    expect(skeletonKindFor("/")).toBe("cards");
    expect(skeletonKindFor("/setup")).toBe("cards");
    expect(skeletonKindFor("/setup/vendor")).toBe("setup");
    expect(skeletonKindFor("/account/account-outstanding/payable")).toBe("report");
    expect(skeletonKindFor("/memo/memo-outstanding/vendor?x=1")).toBe("report");
    expect(skeletonKindFor("/report/stock-movement/stock-card")).toBe("report");
    expect(skeletonKindFor("/approve/reserve")).toBe("report");
    expect(skeletonKindFor("/pre-sale/quotation")).toBe("document");
    expect(skeletonKindFor("/inventory/load-to-stock/abc")).toBe("document");
    expect(renderToStaticMarkup(createElement(RouteSkeleton, { pathname: "/setup/vendor" }))).toContain("data-page-skeleton");
  });

  it("the app route group has a loading.tsx and the bones shimmer (static with reduced motion)", () => {
    expect(readFileSync("src/app/(app)/loading.tsx", "utf8")).toContain("<RouteSkeleton pathname={usePathname() ?? \"/\"} />");
    const css = readFileSync("src/app/globals.css", "utf8");
    expect(css).toContain("animation: gms-bone-sweep 1.4s ease-in-out infinite;");
    expect(css).toContain("@media (prefers-reduced-motion: reduce) { .gms-bone { animation: none; background-image: none; } }");
  });

  it("no page falls back to a bare 'Loading…' paragraph", () => {
    const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(join(dir, entry.name)) : entry.name.endsWith(".tsx") ? [join(dir, entry.name)] : []));
    const bare = /<p className=(\{message\}|"p-10[^"]*")>Loading…<\/p>/;
    const hits = walk("src").filter((file) => bare.test(readFileSync(file, "utf8")));
    expect(hits).toEqual([]);
  });
});
