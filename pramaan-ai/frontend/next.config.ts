import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Enables a lean, self-contained production image (`.next/standalone`).
  output: "standalone",
  // Optional same-origin proxy for local development on a non-3000 port.
  // Set API_PROXY_TARGET=http://127.0.0.1:8000 and
  // NEXT_PUBLIC_API_BASE_URL=/api/v1 to avoid cross-origin restrictions.
  async rewrites() {
    const target = process.env.API_PROXY_TARGET?.replace(/\/$/, "");
    if (!target) return [];
    return [{ source: "/api/v1/:path*", destination: `${target}/api/v1/:path*` }];
  },
};

export default nextConfig;
