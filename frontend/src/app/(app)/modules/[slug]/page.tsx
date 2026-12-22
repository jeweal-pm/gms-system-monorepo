"use client";

import Link from "next/link";
import { redirect } from "next/navigation";
import { use } from "react";
import { TabPage } from "@/features/home/tabs/tab-host";
import { moduleBreadcrumbs, retiredModuleHref } from "@/features/home/navigation";
import { useNavText } from "@/features/home/nav-text";
import { useDocText } from "@/i18n/doc-text";

export default function ModulePlaceholderPage({ params }: Readonly<{ params: Promise<{ slug: string }> }>) {
  const slug = use(params).slug;
  // FE-I18N-004: the menu name and the notice follow the chosen language.
  const text = useNavText();
  const tx = useDocText();
  // aging-stock FE-AG-009: a retired placeholder (e.g. /modules/closing-stock) goes to its real page.
  const retired = retiredModuleHref(slug);
  if (retired) redirect(retired);
  const { label, breadcrumbs } = moduleBreadcrumbs(slug);

  return (
    <TabPage breadcrumbs={breadcrumbs}>
      <div className="mx-auto max-w-[760px] px-6 py-12 sm:px-10">
        <h1 className="text-gms-title font-semibold">{label ? text.label(label) : tx("Menu not found")}</h1>
        <p className="mt-2 text-gms-body text-[#687887]">{tx("This menu is part of the system layout, but its workflow is not available yet.")}</p>
        <Link className="mt-6 inline-block text-gms-body font-medium text-[#1477db] hover:underline" href="/">{tx("Back to Home")}</Link>
      </div>
    </TabPage>
  );
}
