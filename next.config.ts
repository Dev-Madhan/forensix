import type { NextConfig } from "next";
import "./src/env";

const nextConfig: NextConfig = {
  allowedDevOrigins: ["192.168.29.12"],
  reactCompiler: true,
  serverExternalPackages: ["sharp"],
  experimental: {
    serverActions: {
      bodySizeLimit: "120mb",
    },
    optimizePackageImports: ["@base-ui/react", "motion"],
  },
  images: {
    formats: ["image/avif", "image/webp"],
    minimumCacheTTL: 3600,
    localPatterns: [
      {
        pathname: "/api/**",
        search: "?**",
      },
      {
        pathname: "/api/**",
      },
      {
        pathname: "/**",
        search: "?**",
      },
      {
        pathname: "/**",
      },
    ],
    remotePatterns: [
      {
        protocol: "https",
        hostname: "lh3.googleusercontent.com",
        pathname: "/**",
      },
      {
        protocol: "https",
        hostname: "avatars.githubusercontent.com",
        pathname: "/**",
      },
      {
        protocol: "https",
        hostname: "*.googleusercontent.com",
        pathname: "/**",
      },
      {
        protocol: "https",
        hostname: "forensix-evidence.fly.storage.tigris.dev",
        pathname: "/**",
      },
      {
        protocol: "https",
        hostname: "*.fly.storage.tigris.dev",
        pathname: "/**",
      },
      {
        protocol: "https",
        hostname: "fly.storage.tigris.dev",
        pathname: "/**",
      },
      {
        protocol: "https",
        hostname: "*.storage.tigris.dev",
        pathname: "/**",
      },
      {
        protocol: "https",
        hostname: "storage.tigris.dev",
        pathname: "/**",
      },
    ],
  },
};

export default nextConfig;
