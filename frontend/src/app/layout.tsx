import type { Metadata } from "next";
import { IBM_Plex_Sans_Thai } from "next/font/google";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getMessages } from "next-intl/server";
import { AppProviders } from "@/providers/app-providers";
import { TEXT_SIZE_INIT_SCRIPT } from "@/lib/text-size";
import "./globals.css";

const ibmPlexSansThai = IBM_Plex_Sans_Thai({
  subsets: ["thai", "latin"],
  weight: ["300", "400", "500", "600", "700"],
  display: "swap",
  variable: "--font-ibm-plex-sans-thai",
});

export const metadata: Metadata = {
  title: "GMS | Gemstone Management System",
  description: "Gemstone Management System",
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // i18n (owner 2026-12-18): the cookie's language sets <html lang> and the messages every client component can read.
  const [locale, messages] = await Promise.all([getLocale(), getMessages()]);
  return (
    <html lang={locale} className={ibmPlexSansThai.variable} suppressHydrationWarning>
      <head>
        {/* Owner 2026-12-24: apply the saved text size before first paint (no flash). */}
        <script dangerouslySetInnerHTML={{ __html: TEXT_SIZE_INIT_SCRIPT }} />
      </head>
      <body>
        <NextIntlClientProvider locale={locale} messages={messages}>
          <AppProviders>{children}</AppProviders>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
