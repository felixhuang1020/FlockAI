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
        source: "/api/v1/conversations/:id/messages",
        destination: `${origin}/api/v1/conversations/:id/messages`,
      },
    ]
  },
}

export default nextConfig
