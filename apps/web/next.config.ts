import type { NextConfig } from "next"
import { internalApiOrigin } from "./src/lib/internal-api"

const nextConfig: NextConfig = {
  agentRules: false,
  experimental: { agentUpgrade: false },
  transpilePackages: ["@flockai/protocol", "@flockai/shared", "@flockai/sdk"],
  async rewrites() {
    const origin = internalApiOrigin()
    return [
      { source: "/api/auth/:path*", destination: `${origin}/api/auth/:path*` },
      { source: "/api/v1/me", destination: `${origin}/api/v1/me` },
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
        source: "/api/v1/agents/:path*",
        destination: `${origin}/api/v1/agents/:path*`,
      },
      {
        source: "/api/v1/agent-runs/:path+",
        destination: `${origin}/api/v1/agent-runs/:path+`,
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
