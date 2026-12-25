"use client";

import { useEffect, useRef, useState } from "react";
import { dataRowCount, pageSize, type Cell, type DocColumn, type DocumentPrint, type Part, type PrintChrome, type PrintDoc, type ReportPrint, type ReportRow } from "../model/doc";
import { EN_CHROME } from "../model/print-text";
import { plural } from "../model/format";
import { code128Svg } from "../pdf/barcode";

/**
 * FE-EP-004 / 007 HTML preview (ui-spec S-03, UT-EP-13): page 1 of the same `PrintDoc` the PDF uses, with one sample
 * row and "… {n} more items in the file", scaled to fit the preview area. Its text is aria-hidden; the wrapper is
 * an image with a label.
 */

const cx = (...classes: (string | false | null | undefined)[]) => classes.filter(Boolean).join(" ");
const TONE: Record<NonNullable<Part["tone"]>, string> = { muted: "text-[#6B7480] text-[7px]", small: "text-[#6B7480] text-[6.5px]", danger: "text-[#D92D20] text-[7px]", strong: "font-semibold" };

function CellView({ cell, column, c = EN_CHROME }: { cell: Cell | undefined; column: DocColumn; c?: PrintChrome }) {
  if (!cell) return <td />;
  return (
    <td className={cx("px-1 py-1 align-top", column.align === "right" && "text-right", column.band && "bg-[#F5F2FB]")}>
      {cell.photo !== undefined ? (
        <span className="inline-flex size-[36px] items-center justify-center rounded-[4px] border border-[#E3E6EA] text-[6px] text-[#6B7480]">{c.photo}</span>
      ) : (
        <>
          <span className={cx(cell.strong && "font-medium")}>{cell.text}</span>
          {cell.lines?.map((part, index) => (
            <span key={index} className={cx("block", part.tone ? TONE[part.tone] : TONE.muted)}>
              {part.text}
            </span>
          ))}
        </>
      )}
    </td>
  );
}

function Head({ columns }: { columns: readonly DocColumn[] }) {
  return (
    <thead>
      <tr>
        {columns.map((column) => (
          <th
            key={column.key}
            className={cx(
              "px-1 py-1 text-left text-[7.5px] font-semibold",
              column.align === "right" && "text-right",
              column.band ? "bg-[#DED2F0] text-[#1C252E]" : "bg-[#D3E5E6] text-[#1C252E]",
            )}
          >
            {column.group ? `${column.group} ${column.label}` : column.label}
          </th>
        ))}
      </tr>
    </thead>
  );
}

function MoreRow({ count, span, noun, c = EN_CHROME }: { count: number; span: number; noun: string; c?: PrintChrome }) {
  if (count <= 0) return null;
  return (
    <tr>
      <td colSpan={span} className="px-1 py-2 text-center text-[7px] text-[#6B7480]">
        {c.more(count, noun)}
      </td>
    </tr>
  );
}

function DocumentPage({ doc, pages }: { doc: DocumentPrint; pages: number }) {
  const c = doc.chrome ?? EN_CHROME;
  const sample = doc.rows.slice(0, 1);
  const lowerShown = pages <= 1;
  return (
    <>
      <div className="flex gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-semibold">{doc.company?.name ?? ""}</p>
          {doc.company?.lines.map((line) => (
            <p key={line} className="text-[7.5px] text-[#6B7480]">
              {line}
            </p>
          ))}
        </div>
        <div className="w-[210px] text-right">
          <p className="text-[20px] leading-tight font-semibold">{doc.title}</p>
          <p>{c.no(doc.docNo)}</p>
          {doc.statusText && <p className="text-[7px] text-[#6B7480]">{doc.statusText}</p>}
          <span className="my-0.5 inline-block" dangerouslySetInnerHTML={{ __html: code128Svg(doc.docNo, 120, 18) }} />
          {doc.meta.map(([label, value]) => (
            <p key={label} className="flex justify-between gap-2">
              <span className="text-[#6B7480]">{label}</span>
              <span>{value}</span>
            </p>
          ))}
        </div>
      </div>
      <hr className="my-2 border-[#E3E6EA]" />
      {(doc.party || doc.shipTo || doc.partyPairs.length > 0) && (
        <div className="mb-2 flex gap-4">
          {[doc.party, doc.shipTo].map((block) =>
            block ? (
              <div key={block.label} className="min-w-0 flex-1">
                <p className="text-[7px] font-semibold text-[#6B7480]">{block.label}</p>
                <p className="font-semibold">{block.name}</p>
                {block.lines.map((line) => (
                  <p key={line} className="text-[7.5px] text-[#6B7480]">
                    {line}
                  </p>
                ))}
              </div>
            ) : null,
          )}
          <div className="ml-auto w-[160px]">
            {doc.partyPairs.map(([label, value]) => (
              <p key={label} className="flex justify-between">
                <span className="text-[#6B7480]">{label}</span>
                <span>{value}</span>
              </p>
            ))}
          </div>
        </div>
      )}
      <table className="w-full border-collapse">
        <Head columns={doc.columns} />
        <tbody>
          {sample.map((row, index) => (
            <tr key={index} className="border-b border-[#E3E6EA]">
              {doc.columns.map((column) => (
                <CellView key={column.key} cell={row[column.key]} column={column} c={c} />
              ))}
            </tr>
          ))}
          <MoreRow count={doc.rows.length - sample.length} span={doc.columns.length} noun={doc.noun} c={c} />
          {doc.totalLabel && (
            <tr className="bg-[#EEF5F5] font-semibold">
              <td colSpan={doc.columns.length} className="px-1 py-1">
                {doc.totalLabel}
              </td>
            </tr>
          )}
        </tbody>
      </table>
      {lowerShown && doc.lower && (
        <div className="mt-3 flex gap-6">
          <div className="min-w-0 flex-1">
            {doc.lower.note && (
              <>
                <p className="font-semibold">{c.note}</p>
                <p className="whitespace-pre-line text-[#6B7480]">{doc.lower.note}</p>
              </>
            )}
            {doc.lower.terms && (
              <div className="mt-2 rounded border border-[#E3E6EA] p-1.5">
                <p className="font-semibold">{c.terms}</p>
                <p className="whitespace-pre-line text-[#6B7480]">{doc.lower.terms}</p>
              </div>
            )}
          </div>
          <div className="w-[240px]">
            {doc.lower.summary.map(([label, value]) => (
              <p key={label} className="flex justify-between">
                <span className="text-[#6B7480]">{label}</span>
                <span>{value}</span>
              </p>
            ))}
            {doc.lower.grandTotal && (
              <p className="mt-1 flex justify-between bg-[#EEF5F5] px-1 py-1 text-[#1C252E]">
                <span className="font-semibold">{c.grandTotal}</span>
                <span className="text-[12px] font-semibold">{doc.lower.grandTotal}</span>
              </p>
            )}
            {doc.lower.words && <p className="mt-1 text-right text-[7px] text-[#6B7480]">({doc.lower.words})</p>}
          </div>
        </div>
      )}
      {lowerShown && doc.signatures && <Signatures labels={doc.signatures} c={c} />}
    </>
  );
}

/** Owner 2026-12-11: pinned to the bottom of the sheet (mt-auto in the page column), as in the PDF. */
function Signatures({ labels, c = EN_CHROME }: { labels: readonly string[]; c?: PrintChrome }) {
  return (
    <div data-signatures className="mt-auto flex gap-6 pt-6">
      {labels.map((label) => (
        <div key={label} className="flex-1">
          <div className="mt-4 border-t border-[#6B7480]" />
          <p>{label}</p>
          <p className="text-[7px] text-[#6B7480]">{c.signDate}</p>
        </div>
      ))}
    </div>
  );
}

function ReportRowView({ row, columns, c }: { row: ReportRow; columns: readonly DocColumn[]; c: PrintChrome }) {
  if (row.type === "group")
    return (
      <tr className="bg-[#E9ECEE]">
        <td colSpan={columns.length} className="px-1 py-1">
          <span className="text-[9px] font-semibold">{row.title}</span>
          {row.parts.map((part, index) => (
            <span key={index} className={cx("ml-2", part.tone ? TONE[part.tone] : TONE.muted)}>
              {part.text}
            </span>
          ))}
        </td>
      </tr>
    );
  if (row.type === "row")
    return (
      <tr className="border-b border-[#E3E6EA]">
        {columns.map((column) => (
          <CellView key={column.key} cell={row.cells[column.key]} column={column} c={c} />
        ))}
      </tr>
    );
  return (
    <tr className={cx("bg-[#EEF5F5]", row.type === "total" && "font-semibold")}>
      {columns.map((column, index) =>
        index === 0 ? (
          <td key={column.key} className="px-1 py-1">
            {row.label}
          </td>
        ) : (
          <CellView key={column.key} cell={row.cells[column.key]} column={column} c={c} />
        ),
      )}
    </tr>
  );
}

function ReportPage({ doc }: { doc: ReportPrint }) {
  const c = doc.chrome ?? EN_CHROME;
  const firstRow = doc.rows.findIndex((row) => row.type === "row");
  const sample = doc.rows.slice(0, firstRow < 0 ? 0 : firstRow + 1);
  const total = doc.rows.filter((row) => row.type === "total");
  const more = dataRowCount(doc) - (firstRow < 0 ? 0 : 1);
  return (
    <>
      <div className="mb-2 flex gap-4">
        <div className="min-w-0 flex-1">
          <p className="text-[7px] tracking-wide text-[#6B7480]">{doc.kicker}</p>
          <p className="text-[16px] leading-tight font-semibold">{doc.title}</p>
          {doc.subtitle && <p className="text-[#6B7480]">{doc.subtitle}</p>}
        </div>
        <div className="w-[220px]">
          {doc.pairs.map(([label, value]) => (
            <p key={label} className="flex justify-between gap-2">
              <span className="text-[#6B7480]">{label}</span>
              <span className="text-right">{value}</span>
            </p>
          ))}
        </div>
      </div>
      {doc.cards && doc.cards.length > 0 && (
        <div className="mb-2 flex gap-2">
          {doc.cards.map((card) => (
            <div key={card.title} className={cx("flex-1 rounded border border-[#E3E6EA] p-1.5", card.tint && "bg-[#EEF5F5]")}>
              <p className="text-[7px] text-[#6B7480]">{card.title}</p>
              <p className="text-[12px] font-semibold">{card.value}</p>
              {card.lines?.map((line) => <p key={line}>{line}</p>)}
              {card.note && <p className="text-[7px] text-[#6B7480]">{card.note}</p>}
            </div>
          ))}
        </div>
      )}
      <table className="w-full border-collapse">
        <Head columns={doc.columns} />
        <tbody>
          {sample.map((row, index) => (
            <ReportRowView key={index} row={row} columns={doc.columns} c={c} />
          ))}
          <MoreRow count={more} span={doc.columns.length} noun={doc.noun} c={c} />
          {total.map((row, index) => (
            <ReportRowView key={`t${index}`} row={row} columns={doc.columns} c={c} />
          ))}
        </tbody>
      </table>
      {doc.signatures && <Signatures labels={doc.signatures} c={c} />}
    </>
  );
}

/** Scale that fits the page box into the area (portrait by height, landscape by width; never above 1). */
export function fitScale(page: { width: number; height: number }, area: { width: number; height: number }): number {
  if (area.width <= 0 || area.height <= 0) return 0.6;
  return Math.min(1, area.width / page.width, area.height / page.height);
}

export function PreviewPage({ doc, pages, label }: { doc: PrintDoc; pages: number; label: string }) {
  const area = useRef<HTMLDivElement>(null);
  const size = pageSize(doc.paper, doc.orientation);
  const [box, setBox] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const element = area.current;
    if (!element || typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setBox({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const scale = fitScale(size, box);
  return (
    <div ref={area} className="flex h-full min-h-[320px] w-full items-start justify-center overflow-auto">
      <div role="img" aria-label={label} style={{ width: size.width * scale, height: size.height * scale }} className="shrink-0">
        <div
          aria-hidden
          data-paper={`${doc.paper}-${doc.orientation}`}
          style={{ width: size.width, height: size.height, transform: `scale(${scale})`, transformOrigin: "top left", padding: 24 }}
          className="flex flex-col overflow-hidden border border-[#E3E6EA] bg-white text-[8px] leading-[1.35] text-[#1C252E]"
        >
          {doc.kind === "document" ? <DocumentPage doc={doc} pages={pages} /> : <ReportPage doc={doc} />}
        </div>
      </div>
    </div>
  );
}

/** "1 sample row · the PDF has {n} rows on {p} page(s)" (ui-spec Preview toolbar). */
export function toolbarCounts(doc: PrintDoc, pages: number | null): { rows: string; pages: string } {
  return { rows: dataRowCount(doc).toLocaleString("en-US"), pages: pages === null ? "…" : String(pages) };
}

export const pagesText = (pages: number | null) => (pages === null ? "… pages" : plural(pages, "page"));
