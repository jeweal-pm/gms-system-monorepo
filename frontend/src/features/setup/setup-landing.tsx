"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { MasterCodeDialog } from "./master-code-dialog";
import { useMenuAccess } from "@/features/home/use-menu-access";
import { useTranslations } from "next-intl";
import { SETUP_TEXT_KEYS, setupLandingTiles } from "./setup-destinations";
import { SetupTileButton, SetupTileLink, SetupTileUnavailable } from "./setup-tile";

/**
 * Setup landing `/setup` (N-10, S3): centred `<h1>` and four tiles (3 links + the Master Code
 * button that opens the modal). `?dialog=master-code` (context panel "Partner master", revision 2)
 * opens the modal on arrival and is then removed from the URL. Tiles are 144 px wide with a 32 px gap
 * (pitch 176) and wrap to two columns when the content area is narrower than 704 px (FE-NAV-010):
 * 16 px gutters at ≥ md leave 672 px for the row (4 × 144 + 3 × 32); 24 px gutters below md (2 columns).
 */
export function SetupLanding() {
  const router = useRouter();
  const canView = useMenuAccess();
  const masterCodeRequested = useSearchParams().get("dialog") === "master-code";
  // AppShell mounts this only after the session check, so the parameter is read on the client.
  const [isMasterCodeOpen, setIsMasterCodeOpen] = useState(masterCodeRequested);
  const masterCodeButtonRef = useRef<HTMLButtonElement>(null);
  const t = useTranslations("setup");
  const label = (tile: { id: string; label: string }) => (Object.hasOwn(SETUP_TEXT_KEYS, tile.id) ? t(SETUP_TEXT_KEYS[tile.id]) : tile.label);

  // Drop the parameter so a reload or Back does not reopen the modal after it was closed.
  useEffect(() => {
    if (masterCodeRequested) router.replace("/setup", { scroll: false });
  }, [masterCodeRequested, router]);

  function closeMasterCode(returnFocus: boolean) {
    setIsMasterCodeOpen(false);
    if (returnFocus) masterCodeButtonRef.current?.focus();
  }

  return (
    // Owner design 2026-11-13: a white 8 px-radius card on the #F9F9F9 page, 24 px from the sides and bottom, right under
    // the breadcrumb row; the tiles sit 60 px under the title.
    <div data-setup-page className="flex min-h-full flex-col bg-gms-page px-6 pb-6">
      <div data-setup-card className="@container flex-1 rounded-gms-md bg-gms-surface px-6 pt-11 pb-12 md:px-4">
      <h1 className="text-center text-gms-title font-semibold text-gms-text">{t("title")}</h1>
      <ul className="mx-auto mt-[60px] grid w-fit grid-cols-[repeat(2,144px)] gap-x-8 gap-y-16 @min-[672px]:grid-cols-[repeat(4,144px)]">
        {setupLandingTiles.filter((tile) => canView(tile.permission)).map((tile) => (
          <li key={tile.id}>
            {tile.kind === "link" ? (
              <SetupTileLink variant="landing" href={tile.href} label={label(tile)} icon={tile.icon} color={tile.color} />
            ) : tile.kind === "unavailable" ? (
              <SetupTileUnavailable variant="landing" label={label(tile)} icon={tile.icon} color={tile.color} />
            ) : (
              <SetupTileButton ref={masterCodeButtonRef} variant="landing" label={label(tile)} icon={tile.icon} color={tile.color} onClick={() => setIsMasterCodeOpen(true)} />
            )}
          </li>
        ))}
      </ul>
      </div>
      <MasterCodeDialog open={isMasterCodeOpen} onClose={closeMasterCode} />
    </div>
  );
}
