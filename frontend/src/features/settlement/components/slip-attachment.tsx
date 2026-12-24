"use client";

import { Paperclip, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { fileSizeText, type SlipRef } from "../form";
import { rememberSlipName, SlipUploadError, SLIP_UPLOAD_FAILED } from "../slip";
import { useDocText } from "@/i18n/doc-text";

/**
 * R-06 Attach Slip (payable FE-PA-008, shared by receivable FE-RC-008): optional, one JPEG / PNG ≤ 5 MB on the Bank
 * method. It uploads at once through the domain's `upload`; the chip opens a larger view; × removes it. A type / size
 * problem shows under the link; an upload failure goes to the page toast and the method is kept without a slip.
 */
export function SlipAttachment({
  slip,
  readOnly,
  onChange,
  onToast,
  upload,
  slipUrl,
}: {
  slip: SlipRef | null;
  readOnly: boolean;
  onChange: (slip: SlipRef | null) => void;
  onToast: (message: string) => void;
  /** The domain's upload (→ file id); not needed in read-only mode. */
  upload?: (file: File) => Promise<string>;
  slipUrl?: (fileId: string) => string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const tx = useDocText();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(false);
  const errorId = useId();

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setBusy(true);
    try {
      if (!upload || !slipUrl) throw new SlipUploadError(SLIP_UPLOAD_FAILED);
      const fileId = await upload(file);
      rememberSlipName(fileId, file.name);
      onChange({ fileId, name: file.name, sizeBytes: file.size, url: slipUrl(fileId) });
    } catch (caught) {
      if (caught instanceof SlipUploadError && caught.inline) setError(caught.message);
      else onToast(caught instanceof SlipUploadError ? caught.message : SLIP_UPLOAD_FAILED);
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  if (slip) {
    return (
      <>
        <SlipChip slip={slip} onPreview={() => setPreview(true)} onRemove={readOnly ? undefined : () => onChange(null)} />
        {preview && <SlipPreview slip={slip} onClose={() => setPreview(false)} />}
      </>
    );
  }
  if (readOnly) return null;
  return (
    <div>
      <button
        type="button"
        disabled={busy}
        onClick={() => inputRef.current?.click()}
        aria-describedby={error ? errorId : undefined}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0E5E63] hover:underline disabled:opacity-50"
      >
        <Paperclip aria-hidden className="size-3.5" /> {tx(busy ? "Uploading…" : "Attach Slip")}
      </button>
      <input ref={inputRef} type="file" accept="image/jpeg,image/png" className="sr-only" tabIndex={-1} aria-label={tx("Slip file")} onChange={(event) => void onFile(event.target.files?.[0])} />
      {error && (
        <p id={errorId} className="mt-1 text-xs text-[#DF1016]">
          {tx(error)}
        </p>
      )}
    </div>
  );
}

export function SlipChip({ slip, onPreview, onRemove }: { slip: SlipRef; onPreview: () => void; onRemove?: () => void }) {
  const tx = useDocText();
  return (
    <div className="flex items-center gap-2 rounded-[6px] border border-[#E3E6EA] p-1.5">
      <button type="button" onClick={onPreview} aria-label={`${tx("Preview")} ${slip.name}`} className="flex min-w-0 flex-1 items-center gap-2 text-left">
        {/* eslint-disable-next-line @next/next/no-img-element -- authenticated same-origin slip route */}
        <img src={slip.url} alt="" className="size-8 shrink-0 rounded object-cover" />
        <span className="min-w-0">
          <span className="block truncate text-xs font-medium text-[#1C252E]">{slip.name}</span>
          <span className="block text-[length:calc(10px+var(--gms-text-step))] text-gms-text-muted">{fileSizeText(slip.sizeBytes)} • {tx("Click to preview")}</span>
        </span>
      </button>
      {onRemove && (
        <button type="button" aria-label={`${tx("Remove")} ${slip.name}`} onClick={onRemove} className="text-gms-text-muted hover:text-[#1C252E]">
          <X aria-hidden className="size-4" />
        </button>
      )}
    </div>
  );
}

/** The larger view of a slip (modal; Esc / × / backdrop close). */
export function SlipPreview({ slip, onClose }: { slip: Pick<SlipRef, "name" | "url">; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const tx = useDocText();
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={`${tx("Slip")} ${slip.name}`} className="relative max-h-[calc(var(--app-vh)*0.9)] max-w-[calc(var(--app-vw)*0.9)] rounded-gms-lg bg-white p-4" onClick={(event) => event.stopPropagation()}>
        <button ref={closeRef} type="button" aria-label={tx("Close")} onClick={onClose} className="absolute top-2 right-2 rounded bg-white/80 p-1">
          <X aria-hidden className="size-5" />
        </button>
        {/* eslint-disable-next-line @next/next/no-img-element -- authenticated same-origin slip route */}
        <img src={slip.url} alt={`${tx("Slip")} ${slip.name}`} className="max-h-[calc(var(--app-vh)*0.8)] max-w-[calc(var(--app-vw)*0.85)] object-contain" />
      </div>
    </div>
  );
}
