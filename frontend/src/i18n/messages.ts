import type { Locale } from "./config";
import en from "../../messages/en.json";
import th from "../../messages/th.json";

/** Statically imported (small JSON), so no file path is ever built from a request value. */
export const MESSAGES = { en, th } as const satisfies Record<Locale, typeof en>;
export type Messages = typeof en;
