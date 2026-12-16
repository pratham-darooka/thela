import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  agentRules: false,
  devIndicators: false,
  experimental: {
    agentUpgrade: false,
  },
  transpilePackages: ["@thela/core", "@thela/adapters"],
  outputFileTracingIncludes: {
    "/*": ["../../examples/menus/*.json"],
    "/api/*": ["../../examples/menus/*.json"],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
