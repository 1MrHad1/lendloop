import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // No secrets are exposed to the client. Only NEXT_PUBLIC_* reach the browser,
  // and the only one we use is the Convex deployment URL, which is public by design.
  env: {},
};

export default nextConfig;
