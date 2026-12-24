import type { NextConfig } from 'next'

const config: NextConfig = {
  reactStrictMode: true,
  agentRules: false,
  // The repo above has its own lockfile, so Next would pick the wrong root
  turbopack: { root: import.meta.dirname },
  outputFileTracingRoot: import.meta.dirname,
}

export default config
