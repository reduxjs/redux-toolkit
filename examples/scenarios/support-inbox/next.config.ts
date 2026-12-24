import type { NextConfig } from 'next'

const config: NextConfig = {
  // This app is outside the repo's workspace
  turbopack: { root: import.meta.dirname },
  outputFileTracingRoot: import.meta.dirname,
  rewrites: async () => [
    { source: '/backend/:path*', destination: 'http://localhost:4330/:path*' },
  ],
}

export default config
