import { useTranslations } from "next-intl";
import type { CSSProperties, ReactNode } from "react";

/**
 * Page skeletons (owner 2026-12-14): a page that is still checking access or loading its document shows the shape of
 * what is coming — a shimmering outline of its header, fields and table — instead of a white page with "Loading…".
 * Each skeleton is one `role="status"` region with a screen-reader "Loading…" label; the bones are decorative.
 */

/** One shimmering placeholder block (globals.css `.gms-bone`; static with reduced motion). */
export function Bone({ className = "", style }: { className?: string; style?: CSSProperties }) {
  return <span aria-hidden className={`gms-bone block rounded-gms-sm ${className}`} style={style} />;
}

function Frame({ label, className = "", children }: { label?: string; className?: string; children: ReactNode }) {
  // i18n FE-I18N-003: the default screen-reader label follows the language.
  const t = useTranslations("common");
  return (
    <div role="status" aria-busy="true" aria-live="polite" data-page-skeleton className={`h-full min-h-0 bg-gms-page ${className}`}>
      <span className="sr-only">{label ?? t("loading")}</span>
      {children}
    </div>
  );
}

function Card({ className = "", children }: { className?: string; children: ReactNode }) {
  return <div className={`rounded-gms-lg border border-gms-border bg-gms-surface ${className}`}>{children}</div>;
}

/** A labelled field: short label over a 36 px input. */
function FieldBone({ wide }: { wide?: boolean }) {
  return (
    <div className="flex flex-col gap-2">
      <Bone className={`h-3 ${wide ? "w-28" : "w-20"}`} />
      <Bone className="h-9 w-full rounded-gms-md" />
    </div>
  );
}

const CELL_WIDTHS = ["w-6", "w-24", "w-40", "w-20", "w-16", "w-24", "w-20", "w-14"];

function TableBones({ rows, columns = 8, rowHeight = "h-14" }: { rows: number; columns?: number; rowHeight?: string }) {
  const cells = CELL_WIDTHS.slice(0, columns);
  return (
    <div className="overflow-hidden rounded-gms-md">
      <div className="flex h-11 items-center gap-6 border-b border-gms-border bg-gms-page px-4">
        {cells.map((width, index) => (
          <Bone key={index} className={`h-3 ${width} ${index === 2 ? "flex-1" : "shrink-0"}`} />
        ))}
      </div>
      {Array.from({ length: rows }, (_, row) => (
        <div key={row} className={`flex ${rowHeight} items-center gap-6 border-b border-gms-border px-4`}>
          {cells.map((width, index) => (
            <div key={index} className={`flex flex-col gap-1.5 ${index === 2 ? "flex-1" : "shrink-0"}`}>
              <Bone className={`h-3 ${index === 2 ? (row % 2 ? "w-3/5" : "w-4/5") : width}`} />
              {(index === 1 || index === 2) && <Bone className={`h-2.5 ${index === 2 ? "w-2/5" : "w-14"}`} />}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

/**
 * Transaction document (Quotation, Memo, PO, Purchase, Load to Stock, …): number + status and the action buttons,
 * the header fields, the item table with its photo tile, then Document Note beside Summary Value.
 */
export function DocumentFormSkeleton({ label }: { label?: string }) {
  return (
    <Frame label={label} className="flex flex-col gap-4 px-6 py-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="flex flex-col gap-2">
            <Bone className="h-3 w-24" />
            <Bone className="h-5 w-32" />
          </div>
          <Bone className="h-6 w-20 rounded-full" />
        </div>
        <div className="flex items-center gap-3">
          <Bone className="h-9 w-24 rounded-gms-md" />
          <Bone className="h-9 w-20 rounded-gms-md" />
          <Bone className="h-9 w-20 rounded-gms-md" />
        </div>
      </div>
      <Card className="grid grid-cols-2 gap-x-6 gap-y-4 p-4 lg:grid-cols-4">
        {Array.from({ length: 8 }, (_, index) => (
          <FieldBone key={index} wide={index % 3 === 0} />
        ))}
      </Card>
      <Card className="flex flex-col gap-4 p-4">
        <div className="flex items-center gap-3">
          <Bone className="h-4 w-14" />
          <Bone className="h-8 w-28 rounded-gms-md" />
        </div>
        <div className="flex gap-4">
          <div className="hidden w-[220px] shrink-0 flex-col gap-2 lg:flex">
            <Bone className="h-[190px] w-full rounded-gms-md" />
            <Bone className="h-3 w-20" />
          </div>
          <div className="min-w-0 flex-1">
            <TableBones rows={5} rowHeight="h-12" />
          </div>
        </div>
      </Card>
      <div className="flex flex-wrap gap-x-20 gap-y-6">
        <div className="flex min-w-0 flex-[1_1_280px] flex-col gap-2">
          <Bone className="h-3 w-28" />
          <Bone className="h-28 w-full rounded-gms-md" />
        </div>
        <div className="ml-auto flex min-w-0 flex-[0_1_440px] flex-col gap-3">
          <Bone className="h-4 w-32" />
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="flex items-center justify-between">
              <Bone className="h-3 w-24" />
              <Bone className="h-3 w-16" />
            </div>
          ))}
        </div>
      </div>
    </Frame>
  );
}

/** Report / outstanding list: title, the filter toolbar, a table of rows and the pager. */
export function ReportListSkeleton({ label, title = true }: { label?: string; title?: boolean }) {
  return (
    <Frame label={label} className="flex flex-col gap-4 px-6 py-6">
      {title && <Bone className="h-7 w-48" />}
      <Card className="flex min-h-0 flex-1 flex-col gap-4 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Bone className="h-9 w-[280px] rounded-gms-md" />
          <Bone className="h-9 w-32 rounded-gms-md" />
          <Bone className="h-9 w-28 rounded-gms-md" />
          <Bone className="h-9 w-[220px] rounded-gms-md" />
          <div className="ml-auto flex gap-2">
            {Array.from({ length: 3 }, (_, index) => (
              <Bone key={index} className="size-9 rounded-gms-md" />
            ))}
          </div>
        </div>
        <TableBones rows={9} />
        <div className="flex items-center justify-between">
          <Bone className="h-3 w-40" />
          <div className="flex gap-2">
            <Bone className="h-8 w-20 rounded-gms-md" />
            <Bone className="size-8 rounded-gms-md" />
          </div>
        </div>
      </Card>
    </Frame>
  );
}

/** Setup / master data pages: title, a search + add bar, and a list of records. */
export function SetupPageSkeleton({ label }: { label?: string }) {
  return (
    <Frame label={label} className="flex flex-col gap-4 px-6 py-6">
      <div className="flex items-center justify-between">
        <Bone className="h-7 w-44" />
        <Bone className="h-9 w-28 rounded-gms-md" />
      </div>
      <Card className="flex flex-col gap-4 p-4">
        <Bone className="h-9 w-[320px] max-w-full rounded-gms-md" />
        <TableBones rows={8} columns={6} rowHeight="h-12" />
      </Card>
    </Frame>
  );
}

/** Home and the Setup hub: a grid of menu cards. */
export function CardGridSkeleton({ label }: { label?: string }) {
  return (
    <Frame label={label} className="px-6 py-8 md:px-12">
      <div className="mx-auto flex max-w-[1035px] flex-col gap-6">
        <div className="flex flex-col gap-2">
          <Bone className="h-6 w-40" />
          <Bone className="h-3 w-64" />
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          {Array.from({ length: 6 }, (_, index) => (
            <Card key={index} className="flex h-[200px] flex-col gap-3 p-5">
              <Bone className="h-4 w-28" />
              {Array.from({ length: 3 }, (_, line) => (
                <Bone key={line} className="h-3" style={{ width: `${40 + ((index + line) % 3) * 12}%` }} />
              ))}
            </Card>
          ))}
        </div>
      </div>
    </Frame>
  );
}

export type SkeletonKind = "document" | "report" | "setup" | "cards";

/** Which skeleton a URL gets while its page loads. */
export function skeletonKindFor(pathname: string): SkeletonKind {
  const path = pathname.split(/[?#]/, 1)[0] ?? "/";
  if (path === "/" || path === "/setup") return "cards";
  if (path.startsWith("/setup/") || path.startsWith("/settings/")) return "setup";
  if (/^\/(report|approve)(\/|$)/.test(path) || /outstanding(\/|$)/.test(path)) return "report";
  return "document";
}

export function RouteSkeleton({ pathname }: { pathname: string }) {
  const kind = skeletonKindFor(pathname);
  if (kind === "cards") return <CardGridSkeleton />;
  if (kind === "setup") return <SetupPageSkeleton />;
  if (kind === "report") return <ReportListSkeleton />;
  return <DocumentFormSkeleton />;
}
