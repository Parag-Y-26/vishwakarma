import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  serverExternalPackages: [
    '@deepseek-ai/cordis',
    '@deepseek-ai/dsh',
    '@deepseek-ai/dsh-credentials',
    '@deepseek-ai/dsh-credentials-local',
    '@deepseek-ai/dsh-sdk-client',
    '@deepseek-ai/dsh-session',
  ],
};

export default nextConfig;
