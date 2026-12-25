"use client";

import { ChevronLeft, ChevronRight, Search, X, ZoomIn } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { useFormContext, useWatch } from "react-hook-form";
import { CrownIcon } from "@/components/ui/crown-icon";
import { useLinePhotoTarget } from "../../options-context";
import type { PhotoRef, QuotationFormValues } from "../../schema";
import { cx, IconButton } from "../ui";

/** Grey behind a contained photo (letterbox bands, transparent PNG). Shared with the Load to Stock photo box. */
export const PHOTO_FRAME_BG = "bg-[#EEF1F1]";

/** Height of the viewer's one-line header. */
export const VIEWER_HEADER = 56;

type Box = { left: number; top: number; right: number; bottom: number };

/**
 * Owner 2026-12-16 (photo viewer spec): a square image area, sized and placed from the screen, never from the photo.
 * - Wide: when at least 260 px fit right of the card, it opens 12 px right of the card; size = min(520, screen height − 82,
 *   room on the right − 28); its top follows the card, kept on screen.
 * - Narrow: it moves under the card (8 px below), centred on the screen, at most 420 px wide, at least 16 px above the
 *   screen's bottom edge.
 * `size` is the panel width and the image area's side; the header (VIEWER_HEADER) sits above it.
 */
export function photoViewerBox(card: Box, screen: { width: number; height: number }) {
  const wide = Math.min(520, screen.height - 82, screen.width - card.right - 28);
  const fit = (top: number, size: number) => Math.max(16, Math.min(top, screen.height - 16 - VIEWER_HEADER - size));
  if (wide >= 260) return { mode: "beside" as const, size: Math.floor(wide), left: card.right + 12, top: fit(card.top, wide) };
  const size = Math.floor(Math.max(0, Math.min(420, screen.width - 32, screen.height - 82)));
  return { mode: "below" as const, size, left: (screen.width - size) / 2, top: fit(card.bottom + 8, size) };
}

/** Places the viewer from the card and the screen, again on every resize and scroll (top layer, page CSS pixels). */
function useViewerPlacement(panelRef: RefObject<HTMLDivElement | null>, anchorRef: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!panel) return undefined;
    try {
      if (typeof panel.showPopover === "function" && !panel.matches(":popover-open")) panel.showPopover();
    } catch {
      // Not supported: it still shows in place.
    }
    const place = () => {
      const anchor = anchorRef.current;
      if (!anchor) return;
      const zoom = pageZoom(anchor);
      const box = photoViewerBox(cssRect(anchor.getBoundingClientRect(), zoom), { width: window.innerWidth / zoom, height: viewportHeight(zoom) });
      panel.style.left = `${box.left}px`;
      panel.style.top = `${box.top}px`;
      panel.style.width = `${box.size}px`;
      panel.dataset.mode = box.mode;
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [panelRef, anchorRef]);
}
import { cssRect, pageZoom, viewportHeight } from "@/lib/viewport";
import { useDocText } from "@/i18n/doc-text";

/**
 * Photos of the selected row, view only (owner 2026-10-26): browse one by one and open a larger view. Adding, removing
 * and choosing the main photo happen in the row panel (LinePhotosField). Design (owner 2026-10-31): no title row; the
 * photo sits in a light grey rounded area with plain < > arrows, a zoom button bottom-right and a crown on the main
 * photo; an empty area is dashed with "Add up to 5 photos"; Item Note below. The larger view opens beside the card.
 */
/**
 * Owner 2026-12-25: "Row 1" pill at the photo's top-left, so the photo box beside a table says which row it shows
 * (every transaction page with photos, Load to Stock and Merge/Split included). Only over a photo, never on the empty box.
 */
export function PhotoRowBadge({ row }: { row: number }) {
  const tx = useDocText();
  return (
    <span data-photo-row className="pointer-events-none absolute top-2.5 left-2.5 z-10 rounded-full bg-white px-2.5 py-0.5 text-xs font-medium text-[#1C252E] shadow-sm">
      {tx(`Row ${row}`)}
    </span>
  );
}

export function ItemPhotoBox({ index }: { index: number | null }) {
  const { control } = useFormContext<QuotationFormValues>();
  const lines = useWatch({ control, name: "lines" });
  const canAdd = useLinePhotoTarget().upload !== null;
  const tx = useDocText();
  // Owner 2026-11-30: before a row is picked the box shows the first row, so a row with photos shows its first one.
  const line = lines[index ?? 0];
  const photos = line?.photos ?? [];
  // A different row starts again at its main (first) photo.
  const [view, setView] = useState({ key: "", index: 0 });
  const [zoomed, setZoomed] = useState(false);
  const [lens, setLens] = useState<{ x: number; y: number } | null>(null);
  const current = view.key === line?.key ? view.index : 0;
  const shown = Math.min(current, Math.max(0, photos.length - 1));
  const photo = photos[shown];
  const title = line?.stoneCode || line?.stockId || line?.lot || tx("New item");
  const go = (step: number) => setView({ key: line?.key ?? "", index: (shown + step + photos.length) % photos.length });
  const card = useRef<HTMLDivElement>(null);

  return (
    // Owner design 2026-12-12: 181.33 wide at 1280 (× 2/3) = 272 here; padding 8 → 12, gap 5.33 → 8, radius 6.67 → 10,
    // border 0.67 → 1 px #EDEDED (owner 2026-12-17), white, vertical.
    <div className="relative w-[272px] shrink-0">
      <div ref={card} className="flex flex-col items-start gap-2 rounded-[10px] border border-[#EDEDED] bg-white p-3">
        {photo ? (
          <div className={cx("relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-lg border border-[#EEF0F2]", PHOTO_FRAME_BG)}>
            {/* Owner 2026-10-26 (Figma): the whole photo opens the larger view; a magnifier follows the pointer, drawn
                behind the crown and the < > buttons so those stay clickable. It replaces the system pointer (owner
                2026-10-31: no second, Windows zoom cursor on top of it), so the photo hides the cursor. */}
            <button
              type="button"
              aria-label={tx("View larger")}
              onClick={() => setZoomed(true)}
              onMouseMove={(event) => {
                const box = event.currentTarget.getBoundingClientRect();
                const zoom = pageZoom(); // < 1 below 1920 px (lib/viewport)
                setLens({ x: (event.clientX - box.left) / zoom, y: (event.clientY - box.top) / zoom });
              }}
              onMouseLeave={() => setLens(null)}
              className="absolute inset-0 z-0 flex cursor-none items-center justify-center px-10 py-6"
            >
              {/* Owner 2026-12-16: the whole photo shows (contain) on the frame's grey; small photos scale up to fit. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photo.url} alt={photo.name} className="absolute inset-0 size-full object-contain" />
              {lens && (
                <span
                  aria-hidden
                  style={{ left: lens.x, top: lens.y }}
                  className="pointer-events-none absolute flex size-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-[#1C252E] shadow-md"
                >
                  <Search className="size-5" />
                </span>
              )}
            </button>
            <PhotoRowBadge row={(index ?? 0) + 1} />
            {shown === 0 && <CrownIcon aria-label={tx("Main photo")} className="pointer-events-none absolute top-2.5 right-2.5 z-10 size-5 text-[#FFAB00]" />}
            {photos.length > 1 && <ArrowButtons onPrev={() => go(-1)} onNext={() => go(1)} />}
            <IconButton label={tx("Zoom in")} onClick={() => setZoomed(true)} className="absolute right-2.5 bottom-2.5 z-10 size-8 bg-white shadow-sm">
              <ZoomIn className="size-4" />
            </IconButton>
          </div>
        ) : (
          <div className="flex aspect-[4/3] flex-col items-center justify-center gap-4 rounded-lg border border-dashed border-[#E3E6EA] bg-[#F8F8F8] px-6 text-center text-sm text-[#6B7480] w-full">
            <span aria-hidden className="size-12 rounded-full border-2 border-dashed border-[#A9B1B9]" />
            {tx(canAdd ? "Add up to 5 photos" : "No photos")}
          </div>
        )}

        <div>
          <p className="text-xs font-medium text-[#1C252E]">{tx("Item Note")}</p>
          <p className="mt-1 text-sm break-words text-[#A9B1B9]">{line?.itemNote || "-"}</p>
        </div>
      </div>

      {zoomed && photo && (
        <PhotoViewer anchorRef={card} title={title} photos={photos} index={shown} onIndexChange={(i) => setView({ key: line?.key ?? "", index: i })} onClose={() => setZoomed(false)} />
      )}
    </div>
  );
}

function ArrowButtons({ onPrev, onNext, large = false }: { onPrev: () => void; onNext: () => void; large?: boolean }) {
  const size = large ? "size-6" : "size-5";
  const tx = useDocText();
  return (
    <>
      <IconButton label={tx("Previous photo")} onClick={onPrev} className="absolute top-1/2 left-1.5 z-10 -translate-y-1/2">
        <ChevronLeft className={size} />
      </IconButton>
      <IconButton label={tx("Next photo")} onClick={onNext} className="absolute top-1/2 right-1.5 z-10 -translate-y-1/2">
        <ChevronRight className={size} />
      </IconButton>
    </>
  );
}

/**
 * Larger view (design: "AL-LBUDEXVS1AAA · Side view · 1 / 3"). It opens as a panel beside the photo card, over the
 * table, without dimming the page. Escape, the close button or a click outside closes it; arrow keys browse.
 */
function PhotoViewer({
  anchorRef,
  title,
  photos,
  index,
  onIndexChange,
  onClose,
}: {
  anchorRef: RefObject<HTMLElement | null>;
  title: string;
  photos: PhotoRef[];
  index: number;
  onIndexChange: (index: number) => void;
  onClose: () => void;
}) {
  const photo = photos[index];
  const panelRef = useRef<HTMLDivElement>(null);
  useViewerPlacement(panelRef, anchorRef);
  const tx = useDocText();
  const go = (step: number) => onIndexChange((index + step + photos.length) % photos.length);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      if (event.key === "ArrowLeft" && photos.length > 1) onIndexChange((index - 1 + photos.length) % photos.length);
      if (event.key === "ArrowRight" && photos.length > 1) onIndexChange((index + 1) % photos.length);
    };
    const onDown = (event: MouseEvent) => {
      if (!panelRef.current?.contains(event.target as Node)) onClose();
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [index, photos.length, onClose, onIndexChange]);

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label={tx(`${title} photos`)}
      popover="manual"
      // Owner 2026-12-16: placed by useViewerPlacement (top layer); the 520 px width is only the first paint.
      className="fixed inset-auto z-40 m-0 flex w-[520px] flex-col overflow-hidden rounded-xl border border-[#E3E6EA] bg-white p-0 shadow-xl"
    >
      <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-[#EEF0F2] pr-3 pl-4">
        <p className="min-w-0 truncate text-sm text-[#1C252E]">
          <span className="font-semibold">{title}</span>
          {/* Owner 2026-10-31: the design's wording, "Side view · 2 / 3". */}
          <span className="text-[#6B7480]"> · {tx("Side view")} · {index + 1} / {photos.length}</span>
        </p>
        <IconButton label={tx("Close")} onClick={onClose}>
          <X className="size-4" />
        </IconButton>
      </header>
      <div className={cx("relative aspect-square w-full", PHOTO_FRAME_BG)}>
        {/* Owner 2026-12-16: square 1:1 area, the whole photo (contain), scaled up when small. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {photo && <img src={photo.url} alt={photo.name} className="absolute inset-0 size-full object-contain" />}
        {index === 0 && <CrownIcon aria-label={tx("Main photo")} className="absolute top-4 right-4 size-6 text-[#FFAB00]" />}
        {photos.length > 1 && <ArrowButtons onPrev={() => go(-1)} onNext={() => go(1)} large />}
      </div>
    </div>
  );
}
