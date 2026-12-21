"use client";

import { deletedInfo } from "@/features/trade-document/document-api";
import { flowOf } from "@/features/trade-document/flow-status";
import { fromMemoReceive, memoReceiveLoadError, useMemoReceiveAccess, useMemoReceiveDetail } from "../api";
import { MemoReceiveForm } from "./MemoReceiveForm";
import { DocumentFormSkeleton } from "@/components/ui/page-skeleton";
import { useDocText } from "@/i18n/doc-text";

const message = "p-10 text-gms-body text-gms-text-secondary";
const denied = "You don't have permission to view memo receives.";

/** `/memo/memo-receive`: no list page yet, so it opens a new memo receive. */
export function NewMemoReceivePage() {
  const access = useMemoReceiveAccess();
  const tx = useDocText();
  if (!access) return <DocumentFormSkeleton />;
  if (!access.view) return <p className={message}>{tx(denied)}</p>;
  return <MemoReceiveForm access={access} />;
}

/** `/memo/memo-receive/[id]`: a saved memo receive; the form reloads it itself after every write. */
export function EditMemoReceivePage({ id }: { id: string }) {
  const access = useMemoReceiveAccess();
  const detail = useMemoReceiveDetail(access?.view ? id : null);
  const tx = useDocText();
  if (!access || (access.view && detail.isPending)) return <DocumentFormSkeleton />;
  if (!access.view) return <p className={message}>{tx(denied)}</p>;
  if (detail.isError || !detail.data) return <p className={message}>{tx(detail.error ? memoReceiveLoadError(detail.error) : "This Memo Receive no longer exists.")}</p>;
  return <MemoReceiveForm key={`${id}:${detail.data.version}`} access={access} initial={fromMemoReceive(detail.data)} deleted={deletedInfo(detail.data)} flow={flowOf(detail.data)} />;
}
