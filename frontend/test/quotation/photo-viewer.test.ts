import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { photoViewerBox, VIEWER_HEADER } from "@/features/quotation/components/items/ItemPhotoBox";

/** Owner 2026-12-16 (photo viewer spec): square viewer sized and placed from the screen, never from the photo. */
describe("photoViewerBox", () => {
  const card = { left: 300, top: 200, right: 572, bottom: 560 };

  it("opens 12 px right of the card at min(520, screen height − 82, room right − 28)", () => {
    expect(photoViewerBox(card, { width: 1920, height: 1080 })).toEqual({ mode: "beside", size: 520, left: 584, top: 200 });
    // Short screen: height − 82 wins.
    expect(photoViewerBox(card, { width: 1920, height: 500 }).size).toBe(418);
    // Little room on the right: room − 28 wins.
    expect(photoViewerBox(card, { width: 972, height: 1080 }).size).toBe(372);
  });

  it("keeps the panel on screen: its top moves up when the card sits low", () => {
    const low = photoViewerBox({ ...card, top: 900, bottom: 1200 }, { width: 1920, height: 1080 });
    expect(low.top).toBe(1080 - 16 - VIEWER_HEADER - 520);
  });

  it("moves under the card, centred, at most 420 px, when under 260 px fit on the right", () => {
    const narrow = photoViewerBox({ left: 24, top: 200, right: 296, bottom: 500 }, { width: 540, height: 1080 });
    expect(narrow).toEqual({ mode: "below", size: 420, left: 60, top: 508 });
    const tiny = photoViewerBox({ left: 0, top: 100, right: 300, bottom: 400 }, { width: 380, height: 800 });
    expect(tiny.size).toBe(348);
    expect(tiny.left).toBe(16);
    expect(tiny.top + VIEWER_HEADER + tiny.size).toBeLessThanOrEqual(800 - 16);
  });

  it("the photo is contained in the 4:3 preview and the 1:1 viewer; thumbnails stay cover", () => {
    const box = readFileSync("src/features/quotation/components/items/ItemPhotoBox.tsx", "utf8");
    expect(box).not.toContain("object-cover");
    expect(box.match(/absolute inset-0 size-full object-contain/g)).toHaveLength(2);
    expect(box).toContain('cx("relative aspect-square w-full", PHOTO_FRAME_BG)');
    expect(box).not.toContain("w-[560px]");
    expect(readFileSync("src/features/load-to-stock/components/load-row-panel.tsx", "utf8")).toContain("absolute inset-0 size-full object-contain");
    expect(readFileSync("src/features/quotation/components/items/LinePhotosField.tsx", "utf8")).toContain("object-cover");
  });
});
