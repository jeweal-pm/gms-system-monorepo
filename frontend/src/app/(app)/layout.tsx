import type { ReactNode } from "react";
import { AppLayoutClient } from "./app-layout-client";

/** Protected pages depend on a live browser session; never prerender/cache their route payload. */
export const dynamic = "force-dynamic";

export default function AppLayout({ children }: Readonly<{ children: ReactNode }>) {
  return <AppLayoutClient>{children}</AppLayoutClient>;
}
