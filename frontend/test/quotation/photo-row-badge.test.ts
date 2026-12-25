import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LoadPhotoBox } from "@/features/load-to-stock/components/load-row-panel";
import { PhotoRowBadge } from "@/features/quotation/components/items/ItemPhotoBox";

/** Owner 2026-12-25: the photo box beside every transaction table carries a "Row n" pill at its top-left. */
describe("photo row badge", () => {
  it("names the row, top-left over the photo", () => {
    const html = renderToStaticMarkup(createElement(PhotoRowBadge, { row: 2 }));
    expect(html).toContain("Row 2");
    expect(html).toContain("absolute top-2.5 left-2.5");
  });

  it("Load to Stock / Merge-Split box: shown only when the selected row has a photo", () => {
    const withPhoto = renderToStaticMarkup(createElement(LoadPhotoBox, { row: { photoIds: ["f1"], itemNote: "" }, index: 2, photoUrl: (id: string) => `/p/${id}` }));
    expect(withPhoto).toContain("data-photo-row");
    expect(withPhoto).toContain("Row 3");
    expect(renderToStaticMarkup(createElement(LoadPhotoBox, { row: { photoIds: [], itemNote: "" }, index: 0 }))).not.toContain("data-photo-row");
    expect(renderToStaticMarkup(createElement(LoadPhotoBox, { row: null, index: null }))).not.toContain("data-photo-row");
  });

  it("transaction pages (ItemPhotoBox) show it only over a photo, not on the empty box", () => {
    const source = readFileSync("src/features/quotation/components/items/ItemPhotoBox.tsx", "utf8");
    expect(source.match(/<PhotoRowBadge row=\{\(index \?\? 0\) \+ 1\} \/>/g)).toHaveLength(1);
    expect(source).not.toContain("{line && <PhotoRowBadge");
  });

  it("is translated", () => {
    const th = JSON.parse(readFileSync("messages/th.json", "utf8")) as { doc: Record<string, string> };
    expect(th.doc.pkRowBadge).toBe("แถว {n}");
  });
});
