import type { NextConfig } from 'next';

const backendOrigin = process.env.V2_BACKEND_ORIGIN?.replace(/\/+$/, '');

const config: NextConfig = {
  agentRules: false,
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
