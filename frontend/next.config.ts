import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const allowedDevOrigins = (process.env.ALLOWED_DEV_ORIGINS ?? "").split(",").map((host) => host.trim()).filter(Boolean);

const nextConfig: NextConfig = {
  ...(allowedDevOrigins.length > 0 ? { allowedDevOrigins } : {}),
  experimental: {
    // `next upgrade --agent=security` (16.4.1 → 16.4.6, GHSA-mfr8-8qww-v76h): agent upgrades take security releases.
    agentUpgrade: "security",
  },
};

// i18n (owner 2026-12-18): next-intl without locale routing; the request config reads the NEXT_LOCALE cookie.
const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

export default withNextIntl(nextConfig);
