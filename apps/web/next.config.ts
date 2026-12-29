import path from "node:path"
import type { NextConfig } from "next"
import { internalApiOrigin } from "./src/lib/internal-api"

const nextConfig: NextConfig = {
  agentRules: false,
  poweredByHeader: false,
  devIndicators: false,
  output: "standalone",
  outputFileTracingRoot: path.resolve(__dirname, "../.."),
  // The app renders session-authorized <img> directly; skipping next/image also avoids tracing sharp/libvips.
  images: { unoptimized: true },

  experimental: { agentUpgrade: false },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
        ],
      },
    ]
  },
  transpilePackages: ["@flockai/protocol", "@flockai/shared", "@flockai/sdk"],
  async rewrites() {
    const origin = internalApiOrigin()
    return [
      { source: "/api/auth/:path*", destination: `${origin}/api/auth/:path*` },
      { source: "/api/v1/me", destination: `${origin}/api/v1/me` },
      {
        source: "/api/v1/me/:path+",
        destination: `${origin}/api/v1/me/:path+`,
      },
      {
        source: "/api/v1/search/:path+",
        destination: `${origin}/api/v1/search/:path+`,
      },
      {
        source: "/api/v1/conversations",
        destination: `${origin}/api/v1/conversations`,
      },
      {
        source: "/api/v1/conversations/:id",
        destination: `${origin}/api/v1/conversations/:id`,
      },
      {
        source: "/api/v1/conversations/:id/:path+",
        destination: `${origin}/api/v1/conversations/:id/:path+`,
      },
      {
        source: "/api/v1/model-connections",
        destination: `${origin}/api/v1/model-connections`,
      },
      {
        source: "/api/v1/model-connections/:path+",
        destination: `${origin}/api/v1/model-connections/:path+`,
      },
      {
        source: "/api/v1/agent-templates",
        destination: `${origin}/api/v1/agent-templates`,
      },
      {
        source: "/api/v1/agent-templates/:path+",
        destination: `${origin}/api/v1/agent-templates/:path+`,
      },
      {
        source: "/api/v1/agents/:path*",
        destination: `${origin}/api/v1/agents/:path*`,
      },
      {
        source: "/api/v1/agent-proposals",
        destination: `${origin}/api/v1/agent-proposals`,
      },
      {
        source: "/api/v1/agent-proposals/:path+",
        destination: `${origin}/api/v1/agent-proposals/:path+`,
      },
      {
        source: "/api/v1/agent-runs/:path+",
        destination: `${origin}/api/v1/agent-runs/:path+`,
      },
      {
        source: "/api/v1/attachments/:path+",
        destination: `${origin}/api/v1/attachments/:path+`,
      },
      { source: "/api/v1/users", destination: `${origin}/api/v1/users` },
      {
        source: "/api/v1/friendships",
        destination: `${origin}/api/v1/friendships`,
      },
      {
        source: "/api/v1/friendships/:id",
        destination: `${origin}/api/v1/friendships/:id`,
      },
    ]
  },
}

export default nextConfig
