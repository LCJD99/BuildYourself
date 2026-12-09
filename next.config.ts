import type { NextConfig } from 'next';

const backendOrigin = process.env.V2_BACKEND_ORIGIN?.replace(/\/+$/, '');

const config: NextConfig = {
  agentRules: false,
  ...(process.env.BUILDYOURSELF_NEXT_DIST_DIR ? { distDir: process.env.BUILDYOURSELF_NEXT_DIST_DIR } : process.env.NEXT_PUBLIC_WORKSPACE_MODE === 'memory' ? { distDir: '.next-frontend' } : {}),
  async rewrites() {
    if (!backendOrigin) return [];
    return {
      beforeFiles: [{
        source: '/api/v2/:path*',
        destination: `${backendOrigin}/api/v2/:path*`,
      }],
    };
  },
};

export default config;
