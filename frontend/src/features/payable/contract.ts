/**
 * Compile-time guard (payable SA rev 2): the master router's `payable` inputs / outputs must stay assignable to the
 * approved contract types in `types.ts`. No runtime code.
 */
import type { masterTrpc } from "@/lib/master-trpc";
import type * as T from "./types";
type C = ReturnType<typeof masterTrpc.useUtils>["client"]["payable"];
type Out<K extends keyof C> = C[K] extends { query: (...a: never[]) => Promise<infer R> } ? R : C[K] extends { mutate: (...a: never[]) => Promise<infer R> } ? R : never;
type In<K extends keyof C> = C[K] extends { query: (i: infer R, ...a: never[]) => unknown } ? R : C[K] extends { mutate: (i: infer R, ...a: never[]) => unknown } ? R : never;
type Is<A, B extends A> = B;
export type C1 = Is<T.Payable, Out<"get">>;
export type C2 = Is<T.PayableOptions, Out<"options">>;
export type C3 = Is<{ docNo: string }, Out<"nextNumber">>;
export type C4 = Is<T.PayablePage<T.PayableOutstandingRow>, Out<"outstanding">>;
export type C5 = Is<T.PayablePage<T.PayableListItem>, Out<"list">>;
export type C6 = Is<Pick<T.PayableWriteResult, "id" | "version" | "status" | "grandTotal">, Out<"create">>;
export type C7 = Is<Pick<T.PayableWriteResult, "id" | "version" | "status" | "grandTotal">, Out<"update">>;
export type D1 = Is<In<"create">, T.PayableInput>;
export type D2 = Is<In<"update">, T.PayableInput & { id: string; expectedVersion: number }>;
export type D3 = Is<In<"outstanding">, T.PayableOutstandingInput & { vendorId: string }>;
export type D4 = Is<In<"list">, T.PayableListInput>;
export type D5 = Is<In<"submit">, { id: string; expectedVersion: number }>;
export type D6 = Is<In<"reject">, { id: string; expectedVersion: number; reason: string }>;
export type D7 = Is<In<"requestRevision">, { id: string; expectedVersion: number; note: string }>;
export type D8 = Is<In<"options">, { vendorId?: string }>;
