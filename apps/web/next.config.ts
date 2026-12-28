import type { NextConfig } from "next"

const nextConfig: NextConfig = {
  agentRules: false,
  experimental: { agentUpgrade: false },
  transpilePackages: ["@flockai/protocol", "@flockai/shared"],
}

export default nextConfig
