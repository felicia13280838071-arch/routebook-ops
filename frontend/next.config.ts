import type { NextConfig } from "next";
const nextConfig: NextConfig = {
  turbopack: { root: process.cwd() },
  experimental: {
    // Base64 encoding and the JSON envelope make a 10 MB file larger in transit.
    proxyClientMaxBodySize: "15mb",
    // Planning can wait on a model or several map requests between progress events.
    proxyTimeout: 90_000,
  },
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${process.env.BACKEND_URL || "http://127.0.0.1:8000"}/api/:path*` }];
  },
};
export default nextConfig;
