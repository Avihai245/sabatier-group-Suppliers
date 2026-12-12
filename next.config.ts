import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  compress: true,
  experimental: {
    // Tree-shake barrel imports so client bundles only carry the icons/helpers actually used.
    optimizePackageImports: ["lucide-react", "date-fns"],
  },
  async headers() {
    const security = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "SAMEORIGIN" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
      { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
      // scripts and styles are first-party (Next inlines small bootstrap scripts/styles); nothing may frame the app
      { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; worker-src 'self' blob:; frame-src 'self'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'; object-src 'none'" },
    ];
    return [
      { source: "/:path*", headers: security },
      // personal links (sign / approve / invite / onboarding / upload) never leak through the Referer header
      { source: "/:area(sign|approve|invite|onboard|upload)/:path*", headers: [{ key: "Referrer-Policy", value: "no-referrer" }] },
      { source: "/scrollcraft/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=604800, stale-while-revalidate=86400" }] },
      { source: "/:file(.*\\.(?:svg|png|ico|woff2))", headers: [{ key: "Cache-Control", value: "public, max-age=604800" }] },
    ];
  },
};

export default nextConfig;
