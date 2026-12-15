"use client";

import { usePathname } from "next/navigation";
import { RouteSkeleton } from "@/components/ui/page-skeleton";

/** Owner 2026-12-14: while a page's code loads, show the skeleton of that kind of page instead of a white screen. */
export default function AppLoading() {
  return <RouteSkeleton pathname={usePathname() ?? "/"} />;
}
