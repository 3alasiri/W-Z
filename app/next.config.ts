import type { NextConfig } from "next";

const SUPA = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const prod = process.env.NODE_ENV === "production";

// سياسة المحتوى: مصادر محددة فقط (Supabase، خرائط OSM، صور Open Food Facts، خطوط Google)
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${prod ? "" : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  `img-src 'self' data: blob: ${SUPA} https://*.openfoodfacts.org https://tile.openstreetmap.org https://*.tile.openstreetmap.org`,
  `connect-src 'self' ${SUPA} ${SUPA.replace("https://", "wss://")}`,
  "media-src 'self' blob:",
  "frame-ancestors 'none'",
  "form-action 'self' https://checkout.moyasar.com https://api.moyasar.com",
  "base-uri 'self'",
  "object-src 'none'",
  ...(prod ? ["upgrade-insecure-requests"] : []),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(self), geolocation=(self), microphone=(), payment=(), usb=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  productionBrowserSourceMaps: false,
  reactStrictMode: true,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};
export default nextConfig;
