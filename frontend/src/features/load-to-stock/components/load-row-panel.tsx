"use client";

import { useNumberFormat } from "@/features/decimal-setup/number-format-provider";
import { EditorSection, ItemEditorShell } from "@/features/quotation/components/items/ItemEditorPanel";
import { PhotoGrid } from "@/features/quotation/components/items/LinePhotosField";
import { PhotoRowBadge } from "@/features/quotation/components/items/ItemPhotoBox";
import type { PhotoRef } from "@/features/quotation/schema";
import { Field, NumberInput, ReadonlyBox, SelectMenu, TextInput, type Option } from "@/features/quotation/components/ui";
import { toFixed } from "@/features/quotation/lib/decimal";
import { CER_TYPES } from "@/features/quotation/lib/options";
import { loadPhotoUrl, uploadLoadPhoto } from "../api";
import { ITEM_NOTE_MAX, LOT_MAX, PHOTO_MAX, rowCost, unitLabel, UNIT_COST_PLACES, type LoadFormValues, type LoadRowValues } from "../form";
import type { LoadOptions, PurchaseLineRef, StoneAttrs } from "../types";
import { rowLocationOptions } from "./load-table";
import { useDocText } from "@/i18n/doc-text";

const withCurrent = (names: readonly string[], current: string): Option[] => {
  const options = names.map((name) => ({ value: name, label: name }));
  return current && !names.includes(current) ? [{ value: current, label: current }, ...options] : options;
};

type StoneList = "stones" | "shapes" | "sizes" | "colors" | "clarities" | "cuttings" | "qualities";
type StonePart = "stone" | "shape" | "size" | "color" | "clarity" | "cutting" | "quality";
const PART_FIELDS: Record<StonePart, { label: string; list: StoneList }> = {
  stone: { label: "Stone", list: "stones" },
  shape: { label: "Shape", list: "shapes" },
  size: { label: "Size", list: "sizes" },
  color: { label: "Color", list: "colors" },
  clarity: { label: "Clarity", list: "clarities" },
  cutting: { label: "Cutting", list: "cuttings" },
  quality: { label: "Quality", list: "qualities" },
};

/**
 * L-09 row panel "More" (FE-LS-008, M-01…M-12), owner 2026-11-24: the Quotation row editor's frame and sections, docked
 * beside the Item card (ItemEditorDock). Info (Stock ID, Lot, Location *), Stone, Stone Quality, Certificate, Quantity &
 * Price (Price = read-only PU cost, Stock Price * starts at the PU price (owner 2026-12-24), Sale Price * empty (Q-LS-13); Pcs / Weight locked in
 * Merge), ≤ 5 photos and the note. Remove row / Close / Next row. Parcel is not shown (owner 2026-11-24).
 */
export function LoadRowPanel({ row, index, total, values, options, currency, readOnly, errors, onChange, onPrev, onNext, onRemove, onClose }: {
  row: LoadRowValues;
  index: number;
  total: number;
  values: Pick<LoadFormValues, "mode" | "sources">;
  options: LoadOptions | undefined;
  currency: string;
  readOnly: boolean;
  errors: Partial<Record<string, string>>;
  onChange: (patch: Partial<LoadRowValues>) => void;
  onPrev: () => void;
  onNext: () => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const nf = useNumberFormat();
  const tx = useDocText();
  const refs = new Map<string, PurchaseLineRef>(values.sources.map((ref) => [ref.purchaseLineId, ref]));
  const cost = rowCost(row, values.mode, refs);
  const merge = values.mode === "MERGE";
  const stone = options?.stone;
  const setAttr = (field: keyof StoneAttrs, value: string) => onChange({ attrs: { ...row.attrs, [field]: value } });
  const codeOptions: Option[] = (stone?.codes ?? []).map((code) => ({ value: code.id, label: code.code }));
  if (row.attrs.stoneCodeId && !codeOptions.some((option) => option.value === row.attrs.stoneCodeId)) codeOptions.unshift({ value: row.attrs.stoneCodeId, label: row.attrs.stoneCode });
  const pickCode = (id: string) => {
    const code = stone?.codes.find((candidate) => candidate.id === id);
    if (!code) return;
    onChange({ attrs: { ...row.attrs, stoneCodeId: code.id, stoneCode: code.code, stone: code.stone, shape: code.shape, size: code.size, color: code.color, clarity: code.clarity, cutting: code.cutting, quality: code.quality } });
  };
  const part = (field: StonePart) => {
    const { label, list } = PART_FIELDS[field];
    const current = String(row.attrs[field] ?? "");
    return (
      <Field label={tx(label)}>
        <SelectMenu compact portal value={current} options={withCurrent((stone?.[list] ?? []).map((item) => item.name), current)} onChange={(value) => setAttr(field, value)} />
      </Field>
    );
  };

  return (
    <ItemEditorShell
      index={index}
      total={total}
      readOnly={readOnly}
      title={row.attrs.stoneCode || (row.stockId ? `Stock ID ${row.stockId}` : tx("Load row"))}
      nextRowDisabled={index >= total - 1}
      onPrev={onPrev}
      onNext={onNext}
      onNextRow={onNext}
      onRemove={onRemove}
      onClose={onClose}
    >
      <div key={row.key} data-editor-row={index} className="space-y-1">
        {merge && <p className="pt-3 text-xs text-[#6B7480]">{tx("Merged row · pcs and weight come from the PU lines")}</p>}
        {/* FE-LS-018 (source 07): Stock ID (Auto until issued), Lot (optional, ≤ 40, pre-filled from the PU line), Location. */}
        <EditorSection title={tx("Info")}>
          <div>
            <Field label="Stock ID"><ReadonlyBox compact value={row.stockId} placeholder={tx("Auto")} /></Field>
            {!row.stockId && <p className="mt-1 pl-3 text-xs text-[#6B7480]">{tx("Issued on save, or on approval when approval is on")}</p>}
          </div>
          <Field label="Lot" error={errors.lot}><TextInput compact aria-label="Lot" maxLength={LOT_MAX} value={row.attrs.lot} onChange={(event) => setAttr("lot", event.target.value)} /></Field>
          <Field label={tx("Location")} required error={errors.location}>
            <SelectMenu compact portal value={row.location} placeholder="Select location" options={rowLocationOptions(options?.locations ?? [], row.location)} onChange={(location) => onChange({ location })} />
          </Field>
        </EditorSection>
        <EditorSection title={tx("Stone")}>
          <Field label={tx("Stone Code")} className="col-span-2">
            <SelectMenu compact portal value={row.attrs.stoneCodeId ?? ""} placeholder={row.attrs.stoneCode || "Select"} options={codeOptions} onChange={pickCode} />
          </Field>
          {part("stone")}
          {part("shape")}
          {part("size")}
        </EditorSection>
        <EditorSection title={tx("Stone Quality")}>
          {part("color")}
          {part("clarity")}
          {part("cutting")}
          {part("quality")}
        </EditorSection>
        <EditorSection title={tx("Certificate")}>
          <Field label={tx("Cer Type")}>
            <SelectMenu compact portal value={row.attrs.cerType} options={withCurrent(CER_TYPES.map((option) => option.value), row.attrs.cerType)} onChange={(value) => setAttr("cerType", value)} />
          </Field>
          <Field label={tx("Cer No.")}>
            <TextInput compact maxLength={60} value={row.attrs.cerNo} onChange={(event) => setAttr("cerNo", event.target.value)} />
          </Field>
        </EditorSection>
        <EditorSection title={tx("Quantity & Price")}>
          <Field label={tx("Pcs")} required error={errors.pcs}>
            <NumberInput compact decimals={0} value={row.pcs} readOnly={merge} onChange={(event) => onChange({ pcs: event.target.value })} />
          </Field>
          <Field label={tx("Weight (cts)")} required error={errors.weightCt}>
            <NumberInput compact decimals={nf.weightInputDecimals} value={row.weightCt} readOnly={merge} onChange={(event) => onChange({ weightCt: event.target.value })} />
          </Field>
          <Field label={tx("Price Unit")}><ReadonlyBox compact value={tx(unitLabel(cost.unit))} /></Field>
          <Field label={tx("Price")}><ReadonlyBox compact value={`${nf.money(toFixed(cost.unitCost, UNIT_COST_PLACES))} ${currency}`} /></Field>
          <Field label={tx("Stock Price")} required error={errors.stockPrice}>
            <NumberInput compact decimals={2} suffix={currency} value={row.stockPrice} placeholder="0.00" onChange={(event) => onChange({ stockPrice: event.target.value })} />
          </Field>
          <Field label={tx("Sale Price")} required error={errors.salePrice}>
            <NumberInput compact decimals={2} suffix={currency} value={row.salePrice} placeholder="0.00" onChange={(event) => onChange({ salePrice: event.target.value })} />
          </Field>
        </EditorSection>
        <EditorSection title={`${tx("Photos")} ${row.photoIds.length} / ${PHOTO_MAX}`}>
          <div className="col-span-2">
            <RowPhotos photoIds={row.photoIds} readOnly={readOnly} rowKey={row.key} onChange={(photoIds) => onChange({ photoIds })} />
          </div>
        </EditorSection>
        <EditorSection title={tx("Item Note")}>
          <RowNoteField value={row.itemNote} readOnly={readOnly} onChange={(itemNote) => onChange({ itemNote })} />
        </EditorSection>
      </div>
    </ItemEditorShell>
  );
}

/**
 * M-12 / L-02: ≤ 5 photos (JPEG/PNG ≤ 5 MB), remove keeps the file (ADR-0030). Owner 2026-11-30: the same photo grid as the
 * other pages' More panel (add files / drag and drop, main photo first, reorder).
 */
export function RowPhotos({ photoIds, readOnly, onChange, upload = uploadLoadPhoto, rowKey, photoUrl = loadPhotoUrl }: {
  photoIds: readonly string[];
  readOnly: boolean;
  onChange: (photoIds: string[]) => void;
  upload?: (file: File) => Promise<string>;
  /** Changes when the panel moves to another row. */
  rowKey?: unknown;
  /** Photo read link (merge-split reuses these tiles with its own photo route). */
  photoUrl?: (id: string) => string;
}) {
  const photos: PhotoRef[] = photoIds.map((id, position) => ({ id, name: `Photo ${position + 1}`, url: photoUrl(id) }));
  return (
    <PhotoGrid
      photos={photos}
      readOnly={readOnly}
      rowKey={rowKey}
      upload={async (file) => {
        const id = await upload(file);
        return { id, name: file.name, url: photoUrl(id) };
      }}
      onChange={(next) => onChange(next.map((photo) => photo.id).slice(0, PHOTO_MAX))}
    />
  );
}

/**
 * Item Note in the row panel: the same field frame as the other inputs (border, hover, focus ring, spacing).
 */
export function RowNoteField({ value, readOnly, onChange }: { value: string; readOnly: boolean; onChange: (value: string) => void }) {
  const tx = useDocText();
  return (
    <Field label={tx("Note")} className="col-span-2">
      <textarea
        rows={3}
        aria-label={tx("Note")}
        maxLength={ITEM_NOTE_MAX}
        value={value}
        readOnly={readOnly}
        placeholder={readOnly ? "-" : undefined}
        onChange={(event) => onChange(event.target.value)}
        className={NOTE_CLASS}
      />
      {!readOnly && <span className="mt-1 block text-right text-xs text-[#6B7480]">{value.length} / {ITEM_NOTE_MAX}</span>}
    </Field>
  );
}

/** TextInput's frame (ui.tsx controlClass, compact) for a multi-line note. */
const NOTE_CLASS =
  "block w-full resize-none rounded-gms-md border border-gms-border bg-gms-surface px-3 py-2 text-sm text-gms-text transition-colors placeholder:text-gms-text-placeholder hover:border-gms-text-placeholder outline-none focus:border-gms-primary focus:ring-2 focus:ring-gms-primary/20 read-only:cursor-default read-only:bg-gms-field-disabled read-only:hover:border-gms-border read-only:focus:border-gms-border read-only:focus:ring-0";

/**
 * L-02 photo box beside the Load table: the selected row's first photo, count and note. Owner 2026-12-15: the same box as
 * the transaction pages (ItemPhotoBox): 272 px, 12 px padding, 10 px radius, #EDEDED border, a 4:3 photo area that is
 * dashed with a circle and "Add up to 5 photos" when empty, 14 px text, Item Note below.
 */
export function LoadPhotoBox({ row, index, photoUrl = loadPhotoUrl }: { row: Pick<LoadRowValues, "photoIds" | "itemNote"> | null; index: number | null; photoUrl?: (id: string) => string }) {
  const first = row?.photoIds[0];
  const tx = useDocText();
  return (
    <div className="relative hidden w-[272px] shrink-0 lg:block">
      <div className="flex flex-col items-start gap-2 rounded-[10px] border border-[#EDEDED] bg-white p-3">
        {first ? (
          <div className="relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-lg border border-[#EEF0F2] bg-[#EEF1F1]">
            {/* eslint-disable-next-line @next/next/no-img-element -- same-origin protected photo route */}
            <img src={photoUrl(first)} alt={tx(`Row ${(index ?? 0) + 1} photo`)} className="absolute inset-0 size-full object-contain" />
            <PhotoRowBadge row={(index ?? 0) + 1} />
          </div>
        ) : (
          <div className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-4 rounded-lg border border-dashed border-[#E3E6EA] bg-[#F8F8F8] px-6 text-center text-sm text-[#6B7480]">
            <span aria-hidden className="size-12 rounded-full border-2 border-dashed border-[#A9B1B9]" />
            {tx(row ? `Row ${(index ?? 0) + 1} · no photos` : `Add up to ${PHOTO_MAX} photos`)}
          </div>
        )}
        {row && row.photoIds.length > 1 && <p className="text-xs text-[#6B7480]">{row.photoIds.length} {tx("photos")}</p>}
        <div>
          <p className="text-xs font-medium text-[#1C252E]">{tx("Item Note")}</p>
          <p className="mt-1 text-sm break-words text-[#A9B1B9]">{row?.itemNote || "-"}</p>
        </div>
      </div>
    </div>
  );
}
