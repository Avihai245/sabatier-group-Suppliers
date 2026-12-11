import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  compress: true,
  experimental: {
    // Tree-shake barrel imports so client bundles only carry the icons/helpers actually used.
    optimizePackageImports: ["lucide-react", "date-fns"],
  },
  async headers() {
    return [
      { source: "/scrollcraft/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=604800, stale-while-revalidate=86400" }] },
      { source: "/:file(.*\\.(?:svg|png|ico|woff2))", headers: [{ key: "Cache-Control", value: "public, max-age=604800" }] },
    ];
  },
};

export default nextConfig;
